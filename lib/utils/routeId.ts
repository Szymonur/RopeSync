// Deterministyczne ID drogi - ten sam algorytm co na serwerze (RopeSyncBackend/utils/routeId.ts):
// SHA-256 z "<nazwa skały>-<nazwa drogi>" (po normalizacji nazw) w układzie UUID 8-4-4-4-12.
// Dzięki temu droga dodana offline ma od razu docelowe ID, a przejście może na nią wskazywać,
// zanim droga trafi na serwer.

export const normalizeName = (value: string): string => value.trim().replace(/\s+/g, " ");

export const formatRouteId = (sha256Hex: string): string =>
    [
        sha256Hex.substring(0, 8),
        sha256Hex.substring(8, 12),
        "4" + sha256Hex.substring(13, 16),
        "8" + sha256Hex.substring(17, 20),
        sha256Hex.substring(20, 32),
    ].join("-");

export const routeIdInput = (rockName: string, routeName: string): string =>
    `${normalizeName(rockName)}-${normalizeName(routeName)}`;

// Funkcja skrótu przekazywana z zewnątrz (expo-crypto w aplikacji, node:crypto w testach)
export const routeIdFor = async (
    rockName: string,
    routeName: string,
    sha256: (input: string) => Promise<string>,
): Promise<string> => formatRouteId(await sha256(routeIdInput(rockName, routeName)));
