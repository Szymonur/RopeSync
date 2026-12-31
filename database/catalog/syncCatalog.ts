import type { SQLiteDatabase } from "expo-sqlite";
import api from "../../lib/api/client";
import {
    applyCatalogDelta,
    applyFullCatalog,
    CATALOG_CURSOR_KEY,
    CatalogDeleted,
    CatalogTables,
} from "./applyCatalog";

interface CatalogResponse {
    mode: "full" | "delta" | "unchanged";
    version?: string;
    cursor?: string;
    instanceId?: string | null;
    tables?: CatalogTables;
    deleted?: CatalogDeleted;
}

// Pobranie całego katalogu może potrwać dłużej niż zwykłe zapytanie
const CATALOG_TIMEOUT_MS = 60000;

// Identyfikator bazy na serwerze, z której pochodzą lokalne kursory synchronizacji
export const SERVER_INSTANCE_KEY = "server_instance";

const readState = async (db: SQLiteDatabase, key: string) =>
    (await db.getFirstAsync<{ value: string | null }>("SELECT value FROM sync_state WHERE key = ?", [key]))?.value ?? null;

const writeState = (db: SQLiteDatabase, key: string, value: string) =>
    db.runAsync(
        "INSERT INTO sync_state (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
        [key, value],
    );

// Baza na serwerze została zresetowana (albo nie wiadomo, z której pochodzą kursory): różnica od starego
// kursora nie pasowałaby do lokalnych danych - kasujemy kursory katalogu i przejść, następna
// synchronizacja pobierze wszystko od nowa (a przejścia usunięte z serwera znikną też z telefonu).
const resetSyncCursors = async (db: SQLiteDatabase) => {
    await db.runAsync("DELETE FROM sync_state WHERE key = ? OR key LIKE 'ascents_cursor_%'", [CATALOG_CURSOR_KEY]);
};

const fetchCatalog = async (cursor: string | null) =>
    (
        await api.get<CatalogResponse>("/sync/catalog", {
            params: cursor ? { since: cursor } : undefined,
            timeout: CATALOG_TIMEOUT_MS,
        })
    ).data;

// Synchronizacja katalogu (rejony, sektory, skały, drogi, słowniki) z serwerem.
// Pierwszy raz - pełny katalog; potem tylko różnica od kursora (GET /sync/catalog?since=).
// Seed z bundla zostaje "pierwszą paczką": aplikacja działa od razu, a katalog dociąga się przy pierwszej sieci.
// Zwraca true, gdy lokalne dane katalogu się zmieniły.
export async function syncCatalog(db: SQLiteDatabase): Promise<boolean> {
    let cursor = await readState(db, CATALOG_CURSOR_KEY);

    let data: CatalogResponse;
    try {
        data = await fetchCatalog(cursor);
        // Inna baza niż ta, z której jest kursor (albo kursor sprzed identyfikatorów) -> wszystko od nowa
        const knownInstance = await readState(db, SERVER_INSTANCE_KEY);
        if (data?.instanceId && data.instanceId !== knownInstance) {
            if (cursor) {
                console.warn("Katalog: baza na serwerze jest inna niż przy ostatniej synchronizacji - pobieram wszystko od nowa.");
                await resetSyncCursors(db);
                cursor = null;
                data = await fetchCatalog(null);
            }
            if (data?.instanceId) await writeState(db, SERVER_INSTANCE_KEY, data.instanceId);
        }
    } catch (error: any) {
        // Starszy backend bez tego endpointu - zostajemy przy katalogu lokalnym
        if (error?.response?.status === 404) return false;
        throw error;
    }

    if (!data?.tables || !data.cursor) return false;

    if (data.mode === "delta") {
        try {
            return (await applyCatalogDelta(db, data.tables, data.deleted ?? {}, data.cursor)) > 0;
        } catch (error) {
            // Różnica nie pasuje do lokalnych danych (np. konflikt nazw) - zamiast powtarzać błąd przy
            // każdej synchronizacji pobieramy pełny katalog
            console.warn("Katalog: nie udało się zastosować różnicy - pobieram pełny katalog.", error);
            data = await fetchCatalog(null);
            if (!data?.tables || !data.cursor) return false;
        }
    }

    // Zabezpieczenie: pusty katalog na serwerze nie może wyczyścić katalogu w telefonie
    const routes = data.tables.drogi;
    if (!Array.isArray(routes) || routes.length === 0) {
        console.warn("Katalog: serwer zwrócił pusty katalog dróg - pomijam podmianę.");
        return false;
    }
    await applyFullCatalog(db, data.tables, data.version ?? null, data.cursor);
    return true;
}
