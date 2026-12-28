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
import { setAuthFailureHandler } from "../lib/api/client";
import { API_URL } from "../lib/api/baseUrl";
import { isOfflineSession } from "../lib/utils/offlineAccount";


// 1. Definiujemy kształt danych w naszym kontekście
interface AuthContextData {
    accessToken: string | null;
    refreshToken: string | null;
    currentUserId: string | null;
    isLoading: boolean;
    login: (
        accessToken: string,
        refreshToken: string,
        userId: string,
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
    const [isLoading, setIsLoading] = useState<boolean>(true);
    const queryClient = useQueryClient();

    useEffect(() => {
        const bootstrapAsync = async () => {
            try {
                const accessToken = await authStorage.getAccessToken();
                const refreshToken = await authStorage.getRefreshToken();
                const currentUserId = await authStorage.getCurrentUserId();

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
    ) => {
        queryClient.clear();
		try {
			await Promise.all([
        		authStorage.saveAccessToken(accesToken),
        		authStorage.saveRefreshToken(refreshToken),
        		authStorage.saveCurrentUserId(userId)
        	]);
		} catch (error) {
            console.error("Błąd podczas dodawania danych autoryzacji:", error);
		}
        setAccessToken(accesToken);
        setRefreshToken(refreshToken);
        setCurrentUserId(userId);
    }, [queryClient]);

    const logout = useCallback(async () => {
        // Unieważnij refresh token na serwerze (best-effort, nie blokuje wylogowania offline)
        authStorage
            .getRefreshToken()
            .then((token) => {
                if (!token || isOfflineSession(token)) return;
                return fetch(`${API_URL}/auth/logout`, {
                    method: "POST",
                    headers: { "Content-Type": "application/json" },
                    body: JSON.stringify({ refreshToken: token }),
                });
            })
            .catch(() => undefined);

        setAccessToken(null);
        setRefreshToken(null);
        setCurrentUserId(null);
        queryClient.clear();
        try {
            await Promise.all([
                authStorage.removeAccessToken(),
                authStorage.removeRefreshToken(),
                authStorage.removeCurrentUserId(),
            ]);
        } catch (e) {
            console.error("Błąd podczas usuwania danych autoryzacji:", e);
        }
    }, [queryClient]);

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
            isLoading,
            login,
            logout,
        }),
        [accessToken, refreshToken, currentUserId, isLoading, login, logout],
    );

    return (
        <AuthContext.Provider value={value}>
            {children}
        </AuthContext.Provider>
    );
};
