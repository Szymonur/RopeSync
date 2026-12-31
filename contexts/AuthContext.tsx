import React, {
    createContext,
    useState,
    useEffect,
    useCallback,
    useMemo,
    ReactNode,
    useContext,
} from "react";
import { useQueryClient } from "@tanstack/react-query";
import * as authStorage from "../lib/utils/authStorage";
import api, { clientHeaders, setAuthFailureHandler } from "../lib/api/client";
import { API_URL } from "../lib/api/baseUrl";
import { isOfflineSession } from "../lib/utils/offlineAccount";


// 1. Definiujemy kształt danych w naszym kontekście
interface AuthContextData {
    accessToken: string | null;
    refreshToken: string | null;
    currentUserId: string | null;
    // Konto deweloperskie widzi narzędzia urządzenia (dane na żywo, nagrywanie, eksport CSV)
    isDeveloper: boolean;
    isLoading: boolean;
    login: (
        accessToken: string,
        refreshToken: string,
        userId: string,
        isDeveloper?: boolean,
    ) => Promise<void>;
    logout: () => Promise<void>;
}

// 2. Inicjujemy kontekst (domyślnie undefined)
export const AuthContext = createContext<AuthContextData | undefined>(
    undefined,
);

// 3. Custom Hook dla super-bezpiecznego typowania w komponentach
export const useAuth = (): AuthContextData => {
    const context = useContext(AuthContext);
    if (!context) {
        throw new Error("useAuth musi być użyty wewnątrz AuthProvider");
    }
    return context;
};

// 4. Typy dla propsów Providera
interface AuthProviderProps {
    children: ReactNode;
}

export const AuthProvider: React.FC<AuthProviderProps> = ({ children }) => {
    const [accessToken, setAccessToken] = useState<string | null>(null);
    const [refreshToken, setRefreshToken] = useState<string | null>(null);
    const [currentUserId, setCurrentUserId] = useState<string | null>(null);
    const [isDeveloper, setIsDeveloper] = useState<boolean>(false);
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const queryClient = useQueryClient();

    useEffect(() => {
        const bootstrapAsync = async () => {
            try {
                const accessToken = await authStorage.getAccessToken();
                const refreshToken = await authStorage.getRefreshToken();
                const currentUserId = await authStorage.getCurrentUserId();
                // Sesja offline zawsze deweloperska; zwykła - zapisana flaga, odświeżana niżej z serwera
                setIsDeveloper(isOfflineSession(refreshToken) || (await authStorage.getIsDeveloper()));

                if (accessToken) {
                    setAccessToken(accessToken);
                }
                if (refreshToken) {
                    setRefreshToken(refreshToken);
                }
                if (currentUserId) {
                    setCurrentUserId(currentUserId);
                }
            } catch (e) {
                console.error("Błąd inicjalizacji tokena:", e);
            } finally {
                setIsLoading(false);
            }
        };

        bootstrapAsync();
    }, []);

    const login = useCallback(async (
        accesToken: string,
        refreshToken: string,
        userId: string,
        developer: boolean = false,
    ) => {
        queryClient.clear();
		try {
			await Promise.all([
        		authStorage.saveAccessToken(accesToken),
        		authStorage.saveRefreshToken(refreshToken),
        		authStorage.saveCurrentUserId(userId),
        		authStorage.saveIsDeveloper(developer),
        	]);
		} catch (error) {
            console.error("Błąd podczas dodawania danych autoryzacji:", error);
		}
        setAccessToken(accesToken);
        // Web: w stanie trzymamy znacznik sesji z ciasteczka, nie sam token
        setRefreshToken(await authStorage.getRefreshToken());
        setCurrentUserId(userId);
        setIsDeveloper(developer);
    }, [queryClient]);

    const logout = useCallback(async () => {
        // Unieważnij refresh token na serwerze (best-effort, nie blokuje wylogowania offline)
        authStorage
            .getRefreshToken()
            .then((token) => {
                if (!token || isOfflineSession(token)) return;
                // Web: serwer bierze token z ciasteczka HttpOnly i je usuwa
                const cookieSession = authStorage.isWebCookieSession(token);
                return fetch(`${API_URL}/auth/logout`, {
                    method: "POST",
                    credentials: cookieSession ? "include" : "omit",
                    headers: { "Content-Type": "application/json", ...clientHeaders },
                    body: cookieSession ? undefined : JSON.stringify({ refreshToken: token }),
                });
            })
            .catch(() => undefined);

        setAccessToken(null);
        setRefreshToken(null);
        setCurrentUserId(null);
        setIsDeveloper(false);
        queryClient.clear();
        try {
            await Promise.all([
                authStorage.removeAccessToken(),
                authStorage.removeRefreshToken(),
                authStorage.removeCurrentUserId(),
                authStorage.removeIsDeveloper(),
            ]);
        } catch (e) {
            console.error("Błąd podczas usuwania danych autoryzacji:", e);
        }
    }, [queryClient]);

    // Flaga konta deweloperskiego może się zmienić na serwerze (albo sesja sprzed jej wprowadzenia
    // nie ma jej zapisanej) - po starcie aplikacji odświeżamy ją z /users/me (bez sieci zostaje zapisana)
    useEffect(() => {
        if (isLoading || !refreshToken || isOfflineSession(refreshToken)) return;
        let cancelled = false;
        api.get<{ user: { isDeveloper?: boolean } }>("/users/me")
            .then(({ data }) => {
                const developer = data?.user?.isDeveloper === true;
                if (cancelled) return;
                setIsDeveloper(developer);
                authStorage.saveIsDeveloper(developer).catch(() => undefined);
            })
            .catch(() => undefined);
        return () => {
            cancelled = true;
        };
    }, [isLoading, refreshToken]);

    // Serwer odrzucił refresh token -> wyloguj (RouteRedirects przeniesie na ekran logowania)
    useEffect(() => {
        setAuthFailureHandler(() => {
            // Sesja offline nie ma tokenu na serwerze - odrzucenie przez backend jej nie kończy
            if (isOfflineSession(refreshToken)) return;
            logout();
        });
        return () => setAuthFailureHandler(null);
    }, [logout, refreshToken]);

    const value = useMemo(
        () => ({
            accessToken,
            refreshToken,
            currentUserId,
            isDeveloper,
            isLoading,
            login,
            logout,
        }),
        [accessToken, refreshToken, currentUserId, isDeveloper, isLoading, login, logout],
    );

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};
