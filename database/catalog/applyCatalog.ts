import type { SQLiteDatabase } from "expo-sqlite";

export type CatalogRow = Record<string, string | number | boolean | null | undefined>;
export type CatalogTables = Record<string, CatalogRow[] | undefined>;
export type CatalogDeleted = Record<string, string[] | undefined>;

export const CATALOG_VERSION_KEY = "catalog_version";
// Kursor synchronizacji różnicowej (czas serwera z odpowiedzi GET /sync/catalog)
export const CATALOG_CURSOR_KEY = "catalog_cursor";

// Kolejność = kolejność wstawiania (rodzice przed dziećmi). Klucze odpowiadają
// odpowiedzi GET /sync/catalog na backendzie (routes/Sync.ts).
// replace: false -> przy pełnej podmianie tabela jest tylko uzupełniana (style są używane przez Przejscia).
const CATALOG_TABLES: { key: string; table: string; pk: string; columns: string[]; replace: boolean }[] = [
    { key: "typy_skaly", table: "Typy_skaly", pk: "materia", columns: ["materia"], replace: true },
    { key: "skale_linowe", table: "Skale_linowe", pk: "francuska", columns: ["francuska", "kurtyki", "yds", "przymiotnikowa"], replace: true },
    { key: "skale_boulderowe", table: "Skale_boulderowe", pk: "font", columns: ["font", "hueco", "krakowska_boulderowa"], replace: true },
    { key: "style_przejscia", table: "Style_przejscia", pk: "nazwa_stylu", columns: ["nazwa_stylu"], replace: false },
    {
        key: "rejony",
        table: "Rejony",
        pk: "id_rejonu",
        columns: ["id_rejonu", "nazwa_rejonu", "kraj", "szerokosc_geograficzna", "dlugosc_geograficzna", "czy_sztuczny"],
        replace: true,
    },
    { key: "sektory", table: "Sektory", pk: "id_sektoru", columns: ["id_sektoru", "nazwa_sektoru", "id_rejonu", "szerokosc_geograficzna", "dlugosc_geograficzna"], replace: true },
    { key: "skaly", table: "Skaly", pk: "id_skaly", columns: ["id_skaly", "id_sektoru", "nazwa_skaly", "szerokosc_geograficzna", "dlugosc_geograficzna", "materia"], replace: true },
    { key: "drogi", table: "Drogi", pk: "id_drogi", columns: ["id_drogi", "typ_drogi", "nazwa_drogi", "id_skaly", "data_utworzenia", "opis", "id_autora"], replace: true },
    { key: "drogi_sportowe_szczegoly", table: "Drogi_sportowe_szczegoly", pk: "id_drogi", columns: ["id_drogi", "dlugosc_drogi", "liczba_ringow", "stanowisko", "skala_linowa"], replace: true },
    { key: "trady_szczegoly", table: "Trady_szczegoly", pk: "id_drogi", columns: ["id_drogi", "dlugosc_drogi", "czy_stanowiska", "potrzebny_sprzet", "skala_linowa"], replace: true },
    { key: "bouldery_szczegoly", table: "Bouldery_szczegoly", pk: "id_drogi", columns: ["id_drogi", "wysokosc", "liczba_potrzebnych_crashpadow", "skala_boulderowa"], replace: true },
];

// Tabele z drogami dodanymi na telefonie, które czekają na wysłanie (Drogi.synced = 0)
const PENDING_ROUTE_TABLES = ["Drogi", "Drogi_sportowe_szczegoly", "Trady_szczegoly", "Bouldery_szczegoly"];

const CHUNK_SIZE = 100;

const toSqlValue = (value: CatalogRow[string]): string | number | null => {
    if (value === undefined || value === null) return null;
    if (typeof value === "boolean") return value ? 1 : 0;
    return value;
};

const upsertRows = async (
    db: SQLiteDatabase,
    spec: (typeof CATALOG_TABLES)[number],
    rows: CatalogRow[],
    mode: "insert" | "ignore" | "upsert",
) => {
    const { table, pk, columns } = spec;
    const rowPlaceholder = `(${columns.map(() => "?").join(", ")})`;
    const updates = columns.filter((c) => c !== pk).map((c) => `${c} = excluded.${c}`);
    // Droga z serwera o tym samym ID co droga dodana offline = droga już wysłana
    if (table === "Drogi") updates.push("synced = 1", "sync_error = NULL");
    const suffix =
        mode === "upsert"
            ? updates.length > 0
                ? ` ON CONFLICT (${pk}) DO UPDATE SET ${updates.join(", ")}`
                : ` ON CONFLICT (${pk}) DO NOTHING`
            : "";
    const verb = mode === "ignore" ? "INSERT OR IGNORE" : "INSERT";

    for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const part = rows.slice(i, i + CHUNK_SIZE);
        const values: (string | number | null)[] = [];
        for (const row of part) for (const column of columns) values.push(toSqlValue(row[column]));
        await db.runAsync(
            `${verb} INTO ${table} (${columns.join(", ")}) VALUES ${part.map(() => rowPlaceholder).join(", ")}${suffix}`,
            values,
        );
    }
};

const saveState = (db: SQLiteDatabase, key: string, value: string) =>
    db.runAsync(
        "INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [key, value],
    );

// Klucze obce są na czas zmian wyłączone - inaczej usunięcie drogi z katalogu skasowałoby
// kaskadowo przejścia użytkownika (Przejscia.id_drogi ON DELETE CASCADE).
const withForeignKeysOff = async (db: SQLiteDatabase, work: () => Promise<void>) => {
    await db.execAsync("PRAGMA foreign_keys = OFF;");
    try {
        await db.withTransactionAsync(work);
    } finally {
        await db.execAsync("PRAGMA foreign_keys = ON;");
    }
};

// PEŁNA podmiana katalogu (pierwsza synchronizacja): lokalne ID rejonów/sektorów/skał pochodzą z seeda
// (AUTOINCREMENT) i mogą różnić się od ID na serwerze - po podmianie są identyczne. ID dróg są
// deterministyczne, więc przejścia dalej wskazują na te same drogi. Drogi dodane offline, jeszcze
// niewysłane, są zachowywane i wracają do katalogu po podmianie.
export async function applyFullCatalog(
    db: SQLiteDatabase,
    tables: CatalogTables,
    version: string | null,
    cursor: string | null,
): Promise<void> {
    await withForeignKeysOff(db, async () => {
        const pendingIds = (
            await db.getAllAsync<{ id_drogi: string }>("SELECT id_drogi FROM Drogi WHERE synced = 0")
        ).map((r) => r.id_drogi);
        const pending: Record<string, CatalogRow[]> = {};
        // Nazwy skał dróg offline: ID skał z seeda mogą różnić się od serwerowych - po podmianie
        // przepinamy drogę na skałę o tej samej nazwie (ID drogi i tak pochodzi z nazwy skały)
        const pendingRockNames = new Map<string, string>();
        if (pendingIds.length > 0) {
            const rocks = await db.getAllAsync<{ id_drogi: string; nazwa_skaly: string }>(
                `SELECT d.id_drogi, s.nazwa_skaly FROM Drogi d JOIN Skaly s ON s.id_skaly = d.id_skaly WHERE d.synced = 0`,
            );
            for (const r of rocks) pendingRockNames.set(r.id_drogi, r.nazwa_skaly);
        }
        if (pendingIds.length > 0) {
            const placeholders = pendingIds.map(() => "?").join(", ");
            for (const table of PENDING_ROUTE_TABLES) {
                pending[table] = await db.getAllAsync<CatalogRow>(
                    `SELECT * FROM ${table} WHERE id_drogi IN (${placeholders})`,
                    pendingIds,
                );
            }
        }

        for (const { table, replace } of [...CATALOG_TABLES].reverse()) {
            if (replace) await db.execAsync(`DELETE FROM ${table};`);
        }
        for (const spec of CATALOG_TABLES) {
            await upsertRows(db, spec, tables[spec.key] ?? [], spec.replace ? "insert" : "ignore");
        }

        // Drogi dodane offline wracają (jeśli serwer już je ma - zostaje wersja z serwera)
        for (const table of PENDING_ROUTE_TABLES) {
            for (const row of pending[table] ?? []) {
                const columns = Object.keys(row);
                await db.runAsync(
                    `INSERT OR IGNORE INTO ${table} (${columns.join(", ")}) VALUES (${columns.map(() => "?").join(", ")})`,
                    columns.map((c) => toSqlValue(row[c])),
                );
            }
        }

        for (const [routeId, rockName] of pendingRockNames) {
            await db.runAsync(
                `UPDATE Drogi SET id_skaly = (SELECT id_skaly FROM Skaly WHERE nazwa_skaly = ? ORDER BY id_skaly LIMIT 1)
                 WHERE id_drogi = ? AND synced = 0 AND EXISTS (SELECT 1 FROM Skaly WHERE nazwa_skaly = ?)`,
                [rockName, routeId, rockName],
            );
        }

        if (version) await saveState(db, CATALOG_VERSION_KEY, version);
        if (cursor) await saveState(db, CATALOG_CURSOR_KEY, cursor);
    });
    await warnAboutOrphans(db);
}

// RÓŻNICA od kursora: upsert zmienionych wierszy i usunięcie tych, które serwer oznaczył nagrobkiem.
// Drogi dodane offline (synced = 0) nie są usuwane - serwer jeszcze o nich nie wie.
export async function applyCatalogDelta(
    db: SQLiteDatabase,
    tables: CatalogTables,
    deleted: CatalogDeleted,
    cursor: string,
): Promise<number> {
    let changed = 0;
    await withForeignKeysOff(db, async () => {
        // Usunięcia od dzieci do rodziców
        for (const spec of [...CATALOG_TABLES].reverse()) {
            const keys = deleted[spec.key] ?? [];
            for (let i = 0; i < keys.length; i += CHUNK_SIZE) {
                const part = keys.slice(i, i + CHUNK_SIZE);
                const guard = PENDING_ROUTE_TABLES.includes(spec.table)
                    ? ` AND id_drogi NOT IN (SELECT id_drogi FROM Drogi WHERE synced = 0)`
                    : "";
                const result = await db.runAsync(
                    `DELETE FROM ${spec.table} WHERE ${spec.pk} IN (${part.map(() => "?").join(", ")})${guard}`,
                    part,
                );
                changed += result.changes;
            }
        }
        for (const spec of CATALOG_TABLES) {
            const rows = tables[spec.key] ?? [];
            await upsertRows(db, spec, rows, "upsert");
            changed += rows.length;
        }
        await saveState(db, CATALOG_CURSOR_KEY, cursor);
    });
    return changed;
}

// Przejścia do dróg, których nie ma w katalogu, zostają (lista pokaże je bez nazwy drogi)
async function warnAboutOrphans(db: SQLiteDatabase) {
    const orphans = await db.getFirstAsync<{ count: number }>(
        `SELECT COUNT(*) AS count FROM Przejscia p
         LEFT JOIN Drogi d ON d.id_drogi = p.id_drogi
         WHERE d.id_drogi IS NULL`,
    );
    if (orphans && orphans.count > 0) {
        console.warn(`Katalog: ${orphans.count} przejść wskazuje na drogi spoza katalogu.`);
    }
}
