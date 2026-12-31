import { isConnectivityProblem, reportBackgroundError } from "../../../lib/api/errors";
import { ApiRouteRepository } from "../api/ApiRouteRepository";
import { RouteListItem, RouteFilters, RouteDetails, NewRouteInput, CreatedRoute, GradeOption } from '../../../types/route';
import { SQLiteDatabase } from "expo-sqlite";
import { normalizeName } from "../../../lib/utils/routeId";
import { routeIdForRock } from "../../../lib/utils/routeIdExpo";
import { gradeRank } from "../../../lib/utils/gradeRank";
import { ApiRequestError } from "../api/APIAscentRepository";

// Klucz wyceny francuskiej (pojedynczej) - wiersze łamane ("6b+/6c") i stare klucze Kurtyki pomijamy
const FRENCH_KEY = /^[1-9][abc]?\+?$/;

// 4xx (poza autoryzacją, timeoutem i limitem) - ponawianie nic nie zmieni
const isPermanent = (error: unknown) =>
    error instanceof ApiRequestError &&
    error.status !== undefined &&
    error.status >= 400 &&
    error.status < 500 &&
    ![401, 403, 408, 429].includes(error.status);


export class MobileRouteRepository extends ApiRouteRepository {
    private db: SQLiteDatabase;

    constructor(db: SQLiteDatabase) {
        super();
        this.db = db;
    }

    async getRoutes(filters?: RouteFilters, signal?: AbortSignal): Promise<RouteListItem[]> {
        try {
            const values = [
                filters?.nazwa_drogi || null,
                filters?.skala || null,
                filters?.typ_drogi || null,
                filters?.id_sektoru ?? null
            ];
            return await this.db.getAllAsync<RouteListItem>(
                `SELECT 
					d.id_drogi,
					d.typ_drogi,
					d.nazwa_drogi,
					s.nazwa_skaly,
					COALESCE((SELECT sl_w.kurtyki FROM Skale_linowe sl_w WHERE sl_w.francuska = COALESCE(ds.skala_linowa, dt.skala_linowa)), db.skala_boulderowa) AS wycena,
					r.nazwa_rejonu
				FROM Drogi d
				JOIN Skaly s ON d.id_skaly = s.id_skaly
				JOIN Sektory sek ON s.id_sektoru = sek.id_sektoru
				JOIN Rejony r ON sek.id_rejonu = r.id_rejonu
				LEFT JOIN Drogi_sportowe_szczegoly ds ON d.id_drogi = ds.id_drogi
				LEFT JOIN Trady_szczegoly dt ON d.id_drogi = dt.id_drogi
				LEFT JOIN Bouldery_szczegoly db ON d.id_drogi = db.id_drogi
				WHERE 
					(?1 IS NULL OR d.nazwa_drogi LIKE '%' || ?1 || '%')
					AND (?2 IS NULL OR COALESCE((SELECT sl_w.kurtyki FROM Skale_linowe sl_w WHERE sl_w.francuska = COALESCE(ds.skala_linowa, dt.skala_linowa)), db.skala_boulderowa) = ?2)
					AND (?3 IS NULL OR d.typ_drogi = ?3)
          AND (?4 IS NULL OR sek.id_sektoru = ?4)`,
                values,
            );
        } catch (error: any) {
            throw new Error(`Wystąpił błąd podczas pobierania dróg z bazy danych.`);
        }
    }

    async getRouteDetails(routeId: string, signal?: AbortSignal): Promise<RouteDetails | null> {
        try {
            const query = `
                SELECT 
                    d.*, 
                    s.nazwa_skaly,
                    sek.nazwa_sektoru,
                    rej.nazwa_rejonu,
                    ds.dlugosc_drogi as sport_dlugosc,
                    ds.liczba_ringow,
                    ds.stanowisko,
                    ds.skala_linowa as sport_skala,
                    ts.dlugosc_drogi as trad_dlugosc,
                    ts.czy_stanowiska,
                    ts.potrzebny_sprzet,
                    ts.skala_linowa as trad_skala,
                    bs.wysokosc,
                    bs.liczba_potrzebnych_crashpadow,
                    bs.skala_boulderowa as boulder_skala,
                    COALESCE((SELECT sl_w.kurtyki FROM Skale_linowe sl_w WHERE sl_w.francuska = COALESCE(ds.skala_linowa, ts.skala_linowa)), bs.skala_boulderowa) as skala
                FROM Drogi d
                JOIN Skaly s ON d.id_skaly = s.id_skaly
                JOIN Sektory sek ON s.id_sektoru = sek.id_sektoru
                JOIN Rejony rej ON sek.id_rejonu = rej.id_rejonu
                LEFT JOIN Drogi_sportowe_szczegoly ds ON d.id_drogi = ds.id_drogi
                LEFT JOIN Trady_szczegoly ts ON d.id_drogi = ts.id_drogi
                LEFT JOIN Bouldery_szczegoly bs ON d.id_drogi = bs.id_drogi
                WHERE d.id_drogi = ?
            `;

            const result = await this.db.getFirstAsync<any>(query, [routeId]);
            if (!result) return null;

            return {
                ...result,
                dlugosc_drogi: result.sport_dlugosc || result.trad_dlugosc,
            };
        } catch (error: any) {
            throw new Error("Wystąpił błąd podczas pobierania szczegółów drogi z bazy danych.");
        }
    }

    async searchRoutes(query: string, signal?: AbortSignal): Promise<RouteListItem[]> {
        try {
            const sql = `
                SELECT 
                    d.id_drogi, 
                    d.nazwa_drogi, 
                    d.typ_drogi, 
                    s.nazwa_skaly,
                    s.id_sektoru,
                    sek.id_rejonu,
                    COALESCE((SELECT sl_w.kurtyki FROM Skale_linowe sl_w WHERE sl_w.francuska = COALESCE(ds.skala_linowa, ts.skala_linowa)), bs.skala_boulderowa) as wycena,
                    r.nazwa_rejonu
                FROM Drogi d
                JOIN Skaly s ON d.id_skaly = s.id_skaly
                JOIN Sektory sek ON s.id_sektoru = sek.id_sektoru
                JOIN Rejony r ON sek.id_rejonu = r.id_rejonu
                LEFT JOIN Drogi_sportowe_szczegoly ds ON d.id_drogi = ds.id_drogi
                LEFT JOIN Trady_szczegoly ts ON d.id_drogi = ts.id_drogi
                LEFT JOIN Bouldery_szczegoly bs ON d.id_drogi = bs.id_drogi
                WHERE d.nazwa_drogi LIKE ?
                ORDER BY d.nazwa_drogi ASC
                LIMIT 50
            `;
            return await this.db.getAllAsync<RouteListItem>(sql, [`%${query}%`]);
        } catch (error: any) {
            throw new Error("Wystąpił błąd podczas wyszukiwania dróg w bazie danych.");
        }
    }

    async getRoutesBySector(sectorId: number | null, signal?: AbortSignal): Promise<RouteListItem[]> {
        try {
            const query = `
                SELECT 
                    d.id_drogi, 
                    d.nazwa_drogi, 
                    d.typ_drogi, 
                    s.nazwa_skaly,
                    COALESCE((SELECT sl_w.kurtyki FROM Skale_linowe sl_w WHERE sl_w.francuska = COALESCE(ds.skala_linowa, ts.skala_linowa)), bs.skala_boulderowa) as wycena
                FROM Drogi d
                JOIN Skaly s ON d.id_skaly = s.id_skaly
                LEFT JOIN Drogi_sportowe_szczegoly ds ON d.id_drogi = ds.id_drogi
                LEFT JOIN Trady_szczegoly ts ON d.id_drogi = ts.id_drogi
                LEFT JOIN Bouldery_szczegoly bs ON d.id_drogi = bs.id_drogi
                WHERE s.id_sektoru = ?
                ORDER BY s.nazwa_skaly ASC, d.nazwa_drogi ASC
            `;
            return await this.db.getAllAsync<RouteListItem>(query, [sectorId]);
        } catch (error: any) {
            throw new Error("Wystąpił błąd podczas pobierania dróg dla sektora z bazy danych.");
        }
    }

    async getGrades(): Promise<GradeOption[]> {
        const rows = await this.db.getAllAsync<GradeOption>(
            "SELECT francuska, kurtyki, yds FROM Skale_linowe",
        );
        return rows
            .filter((r) => FRENCH_KEY.test(r.francuska))
            .sort((a, b) => gradeRank(a.francuska) - gradeRank(b.francuska));
    }

    // Offline-first: droga trafia od razu do lokalnego katalogu (synced = 0) z ID liczonym tak jak
    // na serwerze, więc przejście może na nią wskazywać jeszcze przed wysłaniem. Wysyłka w tle,
    // a jeśli się nie uda - dokończy ją useSyncManager (pushPendingRoutes).
    async createRoute(input: NewRouteInput, userId: number): Promise<CreatedRoute> {
        const name = normalizeName(input.nazwa_drogi);
        if (!name) throw new Error("Podaj nazwę drogi.");

        const rock = input.id_rejonu !== undefined
            ? await this.db.getFirstAsync<{ id_skaly: number; nazwa_skaly: string; czy_sztuczny: number }>(
                  `SELECT s.id_skaly, s.nazwa_skaly, r.czy_sztuczny
                   FROM Rejony r
                   JOIN Sektory sek ON sek.id_rejonu = r.id_rejonu
                   JOIN Skaly s ON s.id_sektoru = sek.id_sektoru
                   WHERE r.id_rejonu = ?
                   ORDER BY s.id_skaly LIMIT 1`,
                  [input.id_rejonu],
              )
            : await this.db.getFirstAsync<{ id_skaly: number; nazwa_skaly: string; czy_sztuczny: number }>(
                  `SELECT s.id_skaly, s.nazwa_skaly, r.czy_sztuczny
                   FROM Skaly s
                   JOIN Sektory sek ON sek.id_sektoru = s.id_sektoru
                   JOIN Rejony r ON r.id_rejonu = sek.id_rejonu
                   WHERE s.id_skaly = ?`,
                  [input.id_skaly ?? -1],
              );
        if (!rock) throw new Error(input.id_rejonu !== undefined ? "Nie znaleziono ścianki." : "Nie znaleziono skały.");
        if (rock.czy_sztuczny && input.typ_drogi !== "Sport") {
            throw new Error("Na sztucznej ściance można dodać tylko drogę sportową.");
        }

        const grade = await this.db.getFirstAsync<{ kurtyki: string }>(
            "SELECT kurtyki FROM Skale_linowe WHERE francuska = ?",
            [input.wycena],
        );
        if (!grade) throw new Error("Nieznana wycena.");

        const id = await routeIdForRock(rock.nazwa_skaly, name);
        const created: CreatedRoute = {
            id_drogi: id,
            nazwa_drogi: name,
            typ_drogi: input.typ_drogi,
            nazwa_skaly: rock.nazwa_skaly,
            wycena: grade.kurtyki,
        };

        // Ta sama droga już jest (z serwera albo dodana wcześniej) - idempotentnie zwracamy ją
        const existing = await this.db.getFirstAsync<{ id_drogi: string }>("SELECT id_drogi FROM Drogi WHERE id_drogi = ?", [id]);
        if (existing) return created;

        await this.db.withTransactionAsync(async () => {
            await this.db.runAsync(
                `INSERT INTO Drogi (id_drogi, typ_drogi, nazwa_drogi, id_skaly, opis, id_autora, synced)
                 VALUES (?, ?, ?, ?, ?, ?, 0)`,
                [id, input.typ_drogi, name, rock.id_skaly, input.opis ?? null, userId],
            );
            if (input.typ_drogi === "Sport") {
                await this.db.runAsync(
                    "INSERT INTO Drogi_sportowe_szczegoly (id_drogi, dlugosc_drogi, skala_linowa) VALUES (?, ?, ?)",
                    [id, input.dlugosc_drogi ?? null, input.wycena],
                );
            } else {
                await this.db.runAsync(
                    "INSERT INTO Trady_szczegoly (id_drogi, dlugosc_drogi, skala_linowa) VALUES (?, ?, ?)",
                    [id, input.dlugosc_drogi ?? null, input.wycena],
                );
            }
        });

        void this.pushRoute(id, { ...input, nazwa_drogi: name }, userId).catch(() => undefined);
        return created;
    }

    private async pushRoute(id: string, input: NewRouteInput, userId: number): Promise<void> {
        try {
            await super.createRoute({ ...input, id_drogi: id }, userId);
            await this.db.runAsync("UPDATE Drogi SET synced = 1, sync_error = NULL WHERE id_drogi = ?", [id]);
        } catch (error) {
            if (isPermanent(error)) {
                await this.db.runAsync("UPDATE Drogi SET sync_error = ? WHERE id_drogi = ?", [
                    `HTTP ${(error as ApiRequestError).status}`,
                    id,
                ]);
            }
            throw error;
        }
    }

    // Wysyła drogi dodane offline. Wywoływane przez useSyncManager PRZED wysyłką przejść,
    // bo serwer przyjmie przejście tylko do drogi, którą już zna.
    async pushPendingRoutes(): Promise<number> {
        const pending = await this.db.getAllAsync<{
            id_drogi: string;
            typ_drogi: NewRouteInput["typ_drogi"];
            nazwa_drogi: string;
            id_skaly: number;
            opis: string | null;
            id_autora: number | null;
            skala_linowa: string | null;
            dlugosc_drogi: number | null;
        }>(
            `SELECT d.id_drogi, d.typ_drogi, d.nazwa_drogi, d.id_skaly, d.opis, d.id_autora,
                    COALESCE(ds.skala_linowa, dt.skala_linowa) AS skala_linowa,
                    COALESCE(ds.dlugosc_drogi, dt.dlugosc_drogi) AS dlugosc_drogi
             FROM Drogi d
             LEFT JOIN Drogi_sportowe_szczegoly ds ON ds.id_drogi = d.id_drogi
             LEFT JOIN Trady_szczegoly dt ON dt.id_drogi = d.id_drogi
             WHERE d.synced = 0 AND d.sync_error IS NULL`,
        );
        let sent = 0;
        for (const route of pending) {
            try {
                await this.pushRoute(
                    route.id_drogi,
                    {
                        nazwa_drogi: route.nazwa_drogi,
                        typ_drogi: route.typ_drogi,
                        id_skaly: route.id_skaly,
                        wycena: route.skala_linowa ?? "",
                        dlugosc_drogi: route.dlugosc_drogi,
                        opis: route.opis,
                    },
                    route.id_autora ?? 0,
                );
                sent++;
            } catch (error) {
                // Serwer nieosiągalny - przerywamy, menedżer synchronizacji spróbuje później
                if (isConnectivityProblem(error)) throw error;
                reportBackgroundError(`Wysyłanie drogi ${route.id_drogi}`, error);
            }
        }
        return sent;
    }
}
