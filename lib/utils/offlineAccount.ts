// Konto testowe działające bez backendu (np. dla testera urządzenia). Włączane w .env:
//   EXPO_PUBLIC_OFFLINE_LOGIN=dawid
//   EXPO_PUBLIC_OFFLINE_PASSWORD=...
//   EXPO_PUBLIC_OFFLINE_USER_ID=900001   (opcjonalnie)
// Bez tych zmiennych konto nie istnieje. Uwaga: zmienne EXPO_PUBLIC_* są wkompilowane w aplikację,
// więc to bramka dla wersji testowej, a nie zabezpieczenie - nie włączaj tego w wersji produkcyjnej.

// Zamiast tokenów JWT - po tej wartości rozpoznajemy sesję offline
export const OFFLINE_TOKEN = "offline-account";

const offlineLogin = process.env.EXPO_PUBLIC_OFFLINE_LOGIN?.trim() ?? "";
const offlinePassword = process.env.EXPO_PUBLIC_OFFLINE_PASSWORD?.trim() ?? "";
export const OFFLINE_USER_ID = process.env.EXPO_PUBLIC_OFFLINE_USER_ID?.trim() || "900001";

export const offlineAccountEnabled = offlineLogin.length > 0 && offlinePassword.length > 0;

export const matchesOfflineAccount = (login: string, password: string): boolean =>
    offlineAccountEnabled && login.trim().toLowerCase() === offlineLogin.toLowerCase() && password === offlinePassword;

export const isOfflineSession = (refreshToken: string | null | undefined): boolean => refreshToken === OFFLINE_TOKEN;

// Profil konta offline - nie istnieje na serwerze, więc składamy go lokalnie
export const offlineProfile = () => ({
    userId: OFFLINE_USER_ID,
    username: offlineLogin || "offline",
    email: "",
    firstName: "Konto",
    lastName: "testowe",
    isDeveloper: true,
});
