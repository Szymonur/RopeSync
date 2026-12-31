import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";
import { OFFLINE_TOKEN } from "./offlineAccount";

const ACCESS_TOKEN_KEY = "jwt_access_token";
const REFRESH_TOKEN_KEY = "jwt_refresh_token";
const CURRENT_USER_ID = "current_user_id";
const IS_DEVELOPER = "is_developer";

// Wersja webowa: refresh token jest w ciasteczku HttpOnly ustawianym przez serwer - skrypty strony
// (także wstrzyknięte przez XSS) nie mogą go odczytać. W pamięci lokalnej przeglądarki zostaje tylko
// znacznik, że sesja istnieje, a access token żyje wyłącznie w pamięci karty i po przeładowaniu strony
// jest odtwarzany przez /auth/refresh. Aplikacja mobilna trzyma oba tokeny w SecureStore.
export const WEB_COOKIE_SESSION = "cookie-session";
const isWeb = Platform.OS === "web";
// Klucze, których na webie nie zapisujemy w localStorage (tylko pamięć karty)
const memoryOnlyOnWeb = (key: string) => key === ACCESS_TOKEN_KEY;

// --- FUNKCJE POMOCNICZE ---

// Pamięć podręczna: tokeny są czytane przy każdym zapytaniu HTTP,
// więc nie odpytujemy SecureStore (most natywny) za każdym razem.
const memoryCache = new Map<string, string | null>();

const saveItem = async (key: string, value: string, errorMessage: string): Promise<void> => {
    memoryCache.set(key, value);
    if (isWeb && memoryOnlyOnWeb(key)) return;
    try {
        if (Platform.OS === "web") {
            localStorage.setItem(key, value);
        } else {
            await SecureStore.setItemAsync(key, value);
        }
    } catch (error) {
        console.error(errorMessage, error);
    }
};

const getItem = async (key: string, errorMessage: string): Promise<string | null> => {
    if (memoryCache.has(key)) {
        return memoryCache.get(key) ?? null;
    }
    if (isWeb && memoryOnlyOnWeb(key)) return null;
    try {
        let value: string | null;
        if (Platform.OS === "web") {
            value = localStorage.getItem(key);
        } else {
            value = await SecureStore.getItemAsync(key);
        }
        memoryCache.set(key, value);
        return value;
    } catch (error) {
        console.error(errorMessage, error);
        return null;
    }
};

const removeItem = async (key: string, errorMessage: string): Promise<void> => {
    memoryCache.set(key, null);
    try {
        if (Platform.OS === "web") {
            localStorage.removeItem(key);
        } else {
            await SecureStore.deleteItemAsync(key);
        }
    } catch (error) {
        console.error(errorMessage, error);
    }
};

// --- ACCESS TOKEN ---

export const saveAccessToken = async (token: string): Promise<void> => {
    await saveItem(ACCESS_TOKEN_KEY, token, "Błąd podczas zapisywania Access Tokenu");
};

export const getAccessToken = async (): Promise<string | null> => {
    return await getItem(ACCESS_TOKEN_KEY, "Błąd podczas pobierania Access Tokenu");
};

export const removeAccessToken = async (): Promise<void> => {
    await removeItem(ACCESS_TOKEN_KEY, "Błąd podczas usuwania Access Tokenu");
};

// --- REFRESH TOKEN ---

// Na webie prawdziwy token jest w ciasteczku - zapisujemy tylko znacznik sesji
// (wyjątek: konto offline, którego "token" jest stałą, a nie sekretem)
const webSessionValue = (token: string) => (token === OFFLINE_TOKEN ? token : WEB_COOKIE_SESSION);

export const saveRefreshToken = async (token: string): Promise<void> => {
    await saveItem(REFRESH_TOKEN_KEY, isWeb ? webSessionValue(token) : token, "Błąd podczas zapisywania Refresh Tokenu");
};

export const getRefreshToken = async (): Promise<string | null> => {
    const value = await getItem(REFRESH_TOKEN_KEY, "Błąd podczas pobierania Refresh Tokenu");
    // Sesja webowa sprzed przejścia na ciasteczko: token leżał w localStorage - usuwamy go
    // (i stary access token); użytkownik zaloguje się ponownie i dostanie ciasteczko
    if (isWeb && value && value !== WEB_COOKIE_SESSION && value !== OFFLINE_TOKEN) {
        await removeItem(REFRESH_TOKEN_KEY, "Błąd podczas usuwania starego Refresh Tokenu");
        try {
            localStorage.removeItem(ACCESS_TOKEN_KEY);
        } catch {
            // brak dostępu do localStorage - nic do sprzątania
        }
        return null;
    }
    return value;
};

// Sesja webowa: refresh token w ciasteczku HttpOnly (klient wysyła żądania z credentials)
export const isWebCookieSession = (token: string | null | undefined): boolean => token === WEB_COOKIE_SESSION;

export const removeRefreshToken = async (): Promise<void> => {
    await removeItem(REFRESH_TOKEN_KEY, "Błąd podczas usuwania Refresh Tokenu");
};

// --- CURRENT USER ID ---

export const saveCurrentUserId = async (userId: string): Promise<void> => {
    await saveItem(CURRENT_USER_ID, String(userId), "Błąd podczas zapisywania akutlaniego id uzytkownika");
};

export const getCurrentUserId = async (): Promise<string | null> => {
    return await getItem(CURRENT_USER_ID, "Błąd podczas pobierania akutlaniego id uzytkownika");
};

export const removeCurrentUserId = async (): Promise<void> => {
    await removeItem(CURRENT_USER_ID, "Błąd podczas usuwania akutlaniego id uzytkownika");
};
// --- KONTO DEWELOPERSKIE ---

export const saveIsDeveloper = async (isDeveloper: boolean): Promise<void> => {
    await saveItem(IS_DEVELOPER, isDeveloper ? "1" : "0", "Błąd podczas zapisywania typu konta");
};

export const getIsDeveloper = async (): Promise<boolean> => {
    return (await getItem(IS_DEVELOPER, "Błąd podczas pobierania typu konta")) === "1";
};

export const removeIsDeveloper = async (): Promise<void> => {
    await removeItem(IS_DEVELOPER, "Błąd podczas usuwania typu konta");
};
