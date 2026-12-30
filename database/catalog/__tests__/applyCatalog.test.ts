import { DatabaseSync } from "node:sqlite";
import { describe, expect, it } from "vitest";
import { DATABASE_SCHEMA } from "../../schema";
import { applyCatalogDelta, applyFullCatalog, CATALOG_CURSOR_KEY } from "../applyCatalog";

// Adapter node:sqlite z tym samym API co expo-sqlite (tylko metody używane przez applyCatalog)
const openDb = () => {
    const raw = new DatabaseSync(":memory:");
    const db = {
        execAsync: async (sql: string) => raw.exec(sql),
        runAsync: async (sql: string, params: unknown[] = []) => {
            const r = raw.prepare(sql).run(...(params as never[]));
            return { changes: Number(r.changes), lastInsertRowId: Number(r.lastInsertRowid) };
        },
        getAllAsync: async <T,>(sql: string, params: unknown[] = []) => raw.prepare(sql).all(...(params as never[])) as T[],
        getFirstAsync: async <T,>(sql: string, params: unknown[] = []) =>
            (raw.prepare(sql).get(...(params as never[])) ?? null) as T | null,
        withTransactionAsync: async (work: () => Promise<void>) => {
            raw.exec("BEGIN");
            try {
                await work();
                raw.exec("COMMIT");
            } catch (e) {
                raw.exec("ROLLBACK");
                throw e;
            }
        },
    };
    raw.exec(DATABASE_SCHEMA);
    // Migracje 8 i 12 (sync_state, kolumny katalogu)
    raw.exec(`
        CREATE TABLE sync_state (key TEXT PRIMARY KEY, value TEXT);
        ALTER TABLE Rejony ADD COLUMN czy_sztuczny INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE Drogi ADD COLUMN id_autora INTEGER;
        ALTER TABLE Drogi ADD COLUMN synced INTEGER NOT NULL DEFAULT 1;
        ALTER TABLE Drogi ADD COLUMN sync_error TEXT;
        ALTER TABLE Przejscia ADD COLUMN sync_attempts INTEGER NOT NULL DEFAULT 0;
        ALTER TABLE Przejscia ADD COLUMN sync_error TEXT;
    `);
    return { raw, db: db as never };
};

const serverCatalog = () => ({
    typy_skaly: [{ materia: "Granit" }, { materia: "Sztuczna" }],
    skale_linowe: [
        { francuska: "6a", kurtyki: "VI", yds: "5.10a", przymiotnikowa: "E1" },
        { francuska: "6b", kurtyki: "VI.1", yds: "5.10c", przymiotnikowa: "E2" },
    ],
    skale_boulderowe: [],
    style_przejscia: [{ nazwa_stylu: "RP" }, { nazwa_stylu: "AF" }],
    rejony: [
        { id_rejonu: 1, nazwa_rejonu: "Sokoliki", kraj: "Polska", czy_sztuczny: 0 },
        { id_rejonu: 2, nazwa_rejonu: "Karma Dębiec", kraj: "Polska", czy_sztuczny: 1 },
    ],
    sektory: [
        { id_sektoru: 10, nazwa_sektoru: "Grupa Sokolików", id_rejonu: 1 },
        { id_sektoru: 20, nazwa_sektoru: "Ściana", id_rejonu: 2 },
    ],
    skaly: [
        { id_skaly: 100, id_sektoru: 10, nazwa_skaly: "Sokolik Duży", materia: "Granit" },
        { id_skaly: 200, id_sektoru: 20, nazwa_skaly: "Karma Dębiec", materia: "Sztuczna" },
    ],
    drogi: [{ id_drogi: "r1", typ_drogi: "Sport", nazwa_drogi: "Rysa", id_skaly: 100, data_utworzenia: "2026-01-01", opis: null, id_autora: null }],
    drogi_sportowe_szczegoly: [{ id_drogi: "r1", dlugosc_drogi: 20, liczba_ringow: 6, stanowisko: null, skala_linowa: "6a" }],
    trady_szczegoly: [],
    bouldery_szczegoly: [],
});

const count = (raw: DatabaseSync, sql: string) => (raw.prepare(sql).get() as { n: number }).n;

describe("synchronizacja katalogu", () => {
    it("pełna podmiana zastępuje seed, ale zachowuje drogę dodaną offline", async () => {
        const { raw, db } = openDb();
        // Seed z innymi ID niż serwer + droga dodana offline na ściance
        raw.exec(`
            PRAGMA foreign_keys = OFF;
            INSERT INTO Typy_skaly VALUES ('Sztuczna');
            INSERT INTO Skale_linowe VALUES ('vi.1', 'VI.1', 'Nieznana', 'Nieznana'), ('6b', 'VI.1', '5.10c', 'E2');
            INSERT INTO Rejony (id_rejonu, nazwa_rejonu) VALUES (7, 'Stary');
            INSERT INTO Sektory VALUES (70, 'S', 7, NULL, NULL);
            INSERT INTO Skaly VALUES (700, 70, 'Karma Dębiec', NULL, NULL, 'Sztuczna');
            INSERT INTO Drogi (id_drogi, typ_drogi, nazwa_drogi, id_skaly, synced) VALUES ('stara', 'Sport', 'Z seeda', 700, 1);
            INSERT INTO Drogi (id_drogi, typ_drogi, nazwa_drogi, id_skaly, synced, id_autora) VALUES ('nowa', 'Sport', 'Żółta', 700, 0, 1);
            INSERT INTO Drogi_sportowe_szczegoly (id_drogi, skala_linowa) VALUES ('nowa', '6b');
            INSERT INTO Style_przejscia VALUES ('RP');
            INSERT INTO Uzytkownicy VALUES (1, 'u', 'u@x.pl', 'h', 's', 'A', 'B');
            INSERT INTO Przejscia (id_przejscia, id_uzytkownika, nazwa_stylu, id_drogi) VALUES ('p1', 1, 'RP', 'nowa');
            PRAGMA foreign_keys = ON;
        `);

        await applyFullCatalog(db, serverCatalog(), "5", "2027-01-01T10:00:00.000Z");

        expect(count(raw, "SELECT COUNT(*) n FROM Rejony")).toBe(2);
        expect(count(raw, "SELECT COUNT(*) n FROM Drogi WHERE id_drogi = 'stara'")).toBe(0);
        expect(count(raw, "SELECT COUNT(*) n FROM Drogi WHERE id_drogi = 'nowa' AND synced = 0")).toBe(1);
        // skała z seeda (700) przepięta na serwerową o tej samej nazwie (200)
        expect(count(raw, "SELECT id_skaly n FROM Drogi WHERE id_drogi = 'nowa'")).toBe(200);
        expect(count(raw, "SELECT COUNT(*) n FROM Drogi_sportowe_szczegoly WHERE id_drogi = 'nowa'")).toBe(1);
        expect(count(raw, "SELECT COUNT(*) n FROM Skale_linowe WHERE francuska = 'vi.1'")).toBe(0);
        expect(count(raw, "SELECT czy_sztuczny n FROM Rejony WHERE id_rejonu = 2")).toBe(1);
        expect(count(raw, "SELECT COUNT(*) n FROM Przejscia")).toBe(1); // przejście nietknięte (bez kaskady)
        expect((raw.prepare("SELECT value FROM sync_state WHERE key = ?").get(CATALOG_CURSOR_KEY) as { value: string }).value).toBe(
            "2027-01-01T10:00:00.000Z",
        );
    });

    it("różnica: upsert, usunięcia z nagrobków, droga offline potwierdzona przez serwer", async () => {
        const { raw, db } = openDb();
        await applyFullCatalog(db, serverCatalog(), "5", "c1");
        raw.exec(`INSERT INTO Drogi (id_drogi, typ_drogi, nazwa_drogi, id_skaly, synced) VALUES ('nowa', 'Sport', 'Żółta', 200, 0),
                                                                                              ('offline2', 'Sport', 'Inna', 200, 0)`);

        const changed = await applyCatalogDelta(
            db,
            {
                drogi: [
                    { id_drogi: "r1", typ_drogi: "Sport", nazwa_drogi: "Rysa (poprawiona)", id_skaly: 100, data_utworzenia: "2026-01-01", opis: null, id_autora: null },
                    { id_drogi: "nowa", typ_drogi: "Sport", nazwa_drogi: "Żółta", id_skaly: 200, data_utworzenia: "2027-01-01", opis: null, id_autora: 1 },
                ],
                drogi_sportowe_szczegoly: [{ id_drogi: "nowa", dlugosc_drogi: 15, liczba_ringow: null, stanowisko: null, skala_linowa: "6b" }],
            },
            { skale_linowe: ["6a"], drogi: ["offline2"], rejony: ["999"] },
            "c2",
        );

        expect(changed).toBeGreaterThan(0);
        expect((raw.prepare("SELECT nazwa_drogi FROM Drogi WHERE id_drogi = 'r1'").get() as { nazwa_drogi: string }).nazwa_drogi).toBe(
            "Rysa (poprawiona)",
        );
        expect(count(raw, "SELECT synced n FROM Drogi WHERE id_drogi = 'nowa'")).toBe(1);
        expect(count(raw, "SELECT COUNT(*) n FROM Drogi WHERE id_drogi = 'offline2'")).toBe(1); // niewysłana - nie usuwamy
        expect(count(raw, "SELECT COUNT(*) n FROM Skale_linowe WHERE francuska = '6a'")).toBe(0);
        expect((raw.prepare("SELECT value FROM sync_state WHERE key = ?").get(CATALOG_CURSOR_KEY) as { value: string }).value).toBe("c2");
    });
});
