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
    tables?: CatalogTables;
    deleted?: CatalogDeleted;
}

// Pobranie całego katalogu może potrwać dłużej niż zwykłe zapytanie
const CATALOG_TIMEOUT_MS = 60000;

// Synchronizacja katalogu (rejony, sektory, skały, drogi, słowniki) z serwerem.
// Pierwszy raz - pełny katalog; potem tylko różnica od kursora (GET /sync/catalog?since=).
// Seed z bundla zostaje "pierwszą paczką": aplikacja działa od razu, a katalog dociąga się przy pierwszej sieci.
// Zwraca true, gdy lokalne dane katalogu się zmieniły.
export async function syncCatalog(db: SQLiteDatabase): Promise<boolean> {
    const row = await db.getFirstAsync<{ value: string | null }>(
        "SELECT value FROM sync_state WHERE key = ?",
        [CATALOG_CURSOR_KEY],
    );
    const cursor = row?.value ?? null;

    let data: CatalogResponse;
    try {
        const response = await api.get<CatalogResponse>("/sync/catalog", {
            params: cursor ? { since: cursor } : undefined,
            timeout: CATALOG_TIMEOUT_MS,
        });
        data = response.data;
    } catch (error: any) {
        // Starszy backend bez tego endpointu - zostajemy przy katalogu lokalnym
        if (error?.response?.status === 404) return false;
        throw error;
    }

    if (!data?.tables || !data.cursor) return false;

    if (data.mode === "delta") {
        return (await applyCatalogDelta(db, data.tables, data.deleted ?? {}, data.cursor)) > 0;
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
