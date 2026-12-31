import { useEffect, useCallback, useRef } from "react";
import { AppState } from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import { useQueryClient } from "@tanstack/react-query";
import { useNetwork } from "../../contexts/NetworkContext";
import { useAuth } from "../../contexts/AuthContext";
import { MobileAscentRepository } from "../../database/repositories/mobile/AscentRepository";
import { MobileRouteRepository } from "../../database/repositories/mobile/RouteRepository";
import { WebAscentRepository } from "../../database/repositories/web/AscentRepository";
import { ApiRequestError } from "../../database/repositories/api/APIAscentRepository";
import { syncCatalog } from "../../database/catalog/syncCatalog";
import { isOfflineSession } from "../utils/offlineAccount";
import { devLog, isConnectivityProblem, reportBackgroundError } from "../api/errors";
import { useSnackbar } from "../../contexts/SnackbarContext";

const OUTAGE_MESSAGE = "Brak połączenia z serwerem. Zmiany zapisują się w telefonie i wyślą się automatycznie.";
import { parseTimeline } from "../recording/heightline";

// Zapytania React Query oparte o lokalny katalog - do odświeżenia po jego podmianie
const CATALOG_QUERY_KEYS = ["regions", "region", "sectors", "sector", "rocks", "rock", "routes", "route", "ascent-styles", "route-grades"];

// 4xx (poza autoryzacją, timeoutem i limitem zapytań) oznacza, że ponawianie nic nie zmieni
const isPermanentError = (error: unknown): error is ApiRequestError => {
    if (!(error instanceof ApiRequestError) || error.status === undefined) return false;
    const { status } = error;
    return status >= 400 && status < 500 && ![401, 403, 408, 429].includes(status);
};

export const useSyncManager = () => {
    const db = useSQLiteContext();
    const { isConnected, isInternetReachable } = useNetwork();
    const { currentUserId, refreshToken } = useAuth();
    // Konto testowe offline nie ma danych na serwerze - nie synchronizujemy
    const offline = isOfflineSession(refreshToken);
    const queryClient = useQueryClient();
    const isSyncing = useRef(false);
    const errorsResetForUser = useRef<number | null>(null);
    const { showSnackbar } = useSnackbar();
    // Komunikat o niedostępnym serwerze pokazujemy raz - aż do udanej synchronizacji
    const outageNotified = useRef(false);
    // Odrzucone przejścia zgłaszamy raz na uruchomienie aplikacji (i tak są ponawiane tylko raz)
    const rejectedNotified = useRef(false);

    const syncAscents = useCallback(async () => {
        if (!currentUserId || offline || !isConnected || isSyncing.current) return;

        const userId = Number(currentUserId);
        const repository = new MobileAscentRepository(db);
        const repositoryWeb = new WebAscentRepository();
        let localDataChanged = false;
        let catalogChanged = false;
        // Serwer nieosiągalny albo chwilowo niedostępny - kolejne kroki sieciowe pomijamy
        let unreachable = false;
        let pushed = 0;
        let rejected = 0;
        const report = (context: string, error: unknown) => {
            if (isConnectivityProblem(error)) unreachable = true;
            reportBackgroundError(context, error);
        };

        try {
            isSyncing.current = true;

            // Raz na uruchomienie aplikacji (i na użytkownika) ponów przejścia odrzucone wcześniej przez serwer
            if (errorsResetForUser.current !== userId) {
                await repository.resetSyncErrors(userId);
                errorsResetForUser.current = userId;
            }

            // 0. Katalog (rejony, sektory, skały, drogi) - przed przejściami, żeby przejścia
            //    pobierane z serwera trafiały już na aktualne drogi
            try {
                catalogChanged = await syncCatalog(db);
            } catch (error) {
                report("Synchronizacja katalogu", error);
            }

            // 0b. Drogi dodane offline - przed przejściami, bo serwer przyjmie przejście tylko do znanej drogi
            try {
                if (!unreachable) {
                    const sentRoutes = await new MobileRouteRepository(db).pushPendingRoutes();
                    if (sentRoutes > 0) {
                        catalogChanged = true;
                        pushed += sentRoutes;
                    }
                }
            } catch (error) {
                report("Wysyłanie nowych dróg", error);
            }

            // 1. Synchronizacja USUWANIA
            const deletions = unreachable ? [] : await repository.getUnsyncedDeletions(userId);
            for (const ascent of deletions) {
                try {
                    // 404 (już usunięte na serwerze) jest traktowane jako sukces w ApiAscentRepository
                    await repositoryWeb.deleteAscent(ascent.id_przejscia);
                    await repository.deleteAscentPermanently(ascent.id_przejscia);
                    pushed++;
                } catch (error) {
                    report(`Usuwanie przejścia ${ascent.id_przejscia} z serwera`, error);
                    if (unreachable) break;
                }
            }

            // 2. Synchronizacja DODAWANIA
            const unsynced = unreachable ? [] : await repository.getUnsyncedAscents(userId);
            for (const ascent of unsynced) {
                try {
                    await repositoryWeb.addAscent({
                        id_przejscia: ascent.id_przejscia,
                        id_uzytkownika: userId,
                        data: ascent.data,
                        id_drogi: ascent.id_drogi,
                        // Serwer przyjmuje tylko format v2 - stary timeline (sprzed Heightline v2) pomijamy
                        timeline_data: parseTimeline(ascent.timeline_data) ?? {},
                        notatka: ascent.notatka,
                        nazwa_stylu: ascent.nazwa_stylu,
                        pomiar: ascent.pomiar ?? null,
                    });

                    await repository.markAsSynced(ascent.id_przejscia);
                    pushed++;
                } catch (error) {
                    const permanent = isPermanentError(error);
                    try {
                        if (permanent) {
                            const reason = `HTTP ${error.status}${error.serverMessage ? `: ${error.serverMessage}` : ""}`;
                            await repository.markSyncFailed(ascent.id_przejscia, reason);
                        } else {
                            await repository.recordSyncAttempt(ascent.id_przejscia);
                        }
                    } catch (dbError) {
                        console.error("Nie udało się zapisać statusu synchronizacji:", dbError);
                    }
                    if (permanent) {
                        // Serwer odrzucił dane - ponowimy przy następnym uruchomieniu, ale to nie awaria aplikacji
                        rejected++;
                        devLog(
                            `Serwer odrzucił przejście ${ascent.id_przejscia} (droga ${ascent.id_drogi}, styl ${ascent.nazwa_stylu}): HTTP ${error.status} ${error.serverMessage ?? ""}`,
                        );
                    } else {
                        report(`Wysyłanie przejścia ${ascent.id_przejscia}`, error);
                        if (unreachable) break;
                    }
                }
            }

            // 3. Pobranie zmian z serwera (przejścia dodane / zmienione / usunięte np. przez web)
            if (!unreachable) try {
                // ID zsynchronizowane PRZED zapytaniem - tylko one mogą zostać uznane za usunięte na serwerze.
                // Przejścia wysyłane w tle w trakcie tej synchronizacji są dzięki temu bezpieczne.
                const syncedIdsBefore = await repository.getSyncedAscentIds(userId);
                const cursor = await repository.getSyncCursor(userId);

                let changes: Awaited<ReturnType<typeof repositoryWeb.getChanges>> | null = null;
                try {
                    changes = await repositoryWeb.getChanges(cursor ?? undefined);
                } catch (error) {
                    // Serwer odpowiedział błędem (np. starsza wersja bez /ascents/changes) -> stary mechanizm.
                    // Brak sieci przerywa ten krok.
                    if (!(error instanceof ApiRequestError)) throw error;
                }

                let added = 0;
                let removed = 0;

                if (changes) {
                    // 3a. Synchronizacja różnicowa
                    const { changed, skipped } = await repository.applyServerAscents(changes.ascents);
                    added = changed;

                    if (cursor) {
                        removed = await repository.removeSyncedAscentsLocal(changes.deletedIds);
                    } else {
                        // Pierwsza synchronizacja: serwer zwrócił komplet, więc zsynchronizowane
                        // lokalnie przejście, którego w nim nie ma, zostało usunięte na serwerze.
                        const serverIds = new Set(changes.ascents.map((a) => a.id_przejscia));
                        removed = await repository.removeSyncedAscentsLocal(
                            syncedIdsBefore.filter((id) => !serverIds.has(id)),
                        );
                    }

                    // Kursor przesuwamy tylko, gdy wszystko udało się zapisać - pominięte przejścia
                    // (droga nieznana lokalnie) zostaną pobrane ponownie przy następnej synchronizacji.
                    if (skipped === 0) {
                        await repository.setSyncCursor(userId, changes.cursor);
                    }
                } else {
                    // 3b. Starszy backend: porównanie list ID
                    const { ascents, missingIds } = await repositoryWeb.getSyncDiff(syncedIdsBefore);
                    added = await repository.addAscentsLocal(ascents);
                    removed = await repository.removeSyncedAscentsLocal(missingIds);
                }

                if (added > 0 || removed > 0) {
                    localDataChanged = true;
                }
            } catch (error) {
                report("Pobieranie zmian przejść z serwera", error);
            }
        } catch (error) {
            report("Synchronizacja", error);
        } finally {
            isSyncing.current = false;
        }

        // Komunikaty dla użytkownika (pasek u góry ekranu) zamiast błędów w konsoli
        if (unreachable) {
            if (!outageNotified.current) {
                outageNotified.current = true;
                showSnackbar({ message: OUTAGE_MESSAGE, type: "warn" });
            }
        } else {
            if (outageNotified.current && pushed > 0) {
                showSnackbar({ message: "Połączono z serwerem - zmiany zostały zsynchronizowane.", type: "success" });
            }
            outageNotified.current = false;
        }
        if (rejected > 0 && !rejectedNotified.current) {
            rejectedNotified.current = true;
            showSnackbar({
                message:
                    rejected === 1
                        ? "Nie udało się wysłać 1 przejścia - serwer odrzucił dane."
                        : `Nie udało się wysłać przejść (${rejected}) - serwer odrzucił dane.`,
                type: "warn",
            });
        }

        if (catalogChanged) {
            for (const key of CATALOG_QUERY_KEYS) {
                queryClient.invalidateQueries({ queryKey: [key] });
            }
            localDataChanged = true;
        }

        if (localDataChanged) {
            queryClient.invalidateQueries({ queryKey: ["ascents"] });
            queryClient.invalidateQueries({ queryKey: ["user-stats"] });
        }
    }, [db, isConnected, currentUserId, offline, queryClient, showSnackbar]);

    // Synchronizacja po odzyskaniu sieci / potwierdzeniu dostępu do internetu / zalogowaniu
    useEffect(() => {
        if (isConnected && isInternetReachable !== false) {
            syncAscents();
        }
    }, [isConnected, isInternetReachable, syncAscents]);

    // Synchronizacja po powrocie aplikacji na pierwszy plan
    useEffect(() => {
        const subscription = AppState.addEventListener("change", (state) => {
            if (state === "active") {
                syncAscents();
            }
        });
        return () => subscription.remove();
    }, [syncAscents]);

    return { syncAscents };
};
