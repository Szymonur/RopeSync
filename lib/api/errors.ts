// Rodzaje błędów i ich obsługa w jednym miejscu.
// Aplikacja jest offline-first: brak sieci albo niedostępny serwer to normalna sytuacja, a nie błąd -
// dane czekają w telefonie i wysyłają się później. Czerwony LogBox (console.error) zostaje tylko
// dla prawdziwych błędów w kodzie.

// Serwer nie odpowiedział (brak sieci, wyłączony backend, timeout)
export class NetworkError extends Error {
    constructor(message = "Problem z połączeniem sieciowym.") {
        super(message);
        this.name = "NetworkError";
    }
}

export type ErrorKind =
    | "offline" //  brak odpowiedzi serwera
    | "server" //   serwer odpowiedział błędem 5xx albo przeciążeniem - chwilowe
    | "auth" //     sesja wygasła / brak uprawnień
    | "rejected" // serwer odrzucił dane (4xx) - ponawianie nic nie da
    | "bug"; //     wszystko inne: błąd w kodzie

const statusOf = (error: unknown): number | undefined => {
    const e = error as { status?: unknown; response?: { status?: unknown } } | null;
    const status = e?.status ?? e?.response?.status;
    return typeof status === "number" ? status : undefined;
};

export const errorKind = (error: unknown): ErrorKind => {
    if (error instanceof NetworkError) return "offline";
    const status = statusOf(error);
    if (status !== undefined) {
        if (status >= 500 || status === 408 || status === 429) return "server";
        if (status === 401 || status === 403) return "auth";
        if (status >= 400) return "rejected";
    }
    // Błąd axios bez odpowiedzi = serwer nieosiągalny
    if ((error as { isAxiosError?: boolean } | null)?.isAxiosError) return "offline";
    if (error instanceof Error && /network request failed|network error|timeout/i.test(error.message)) return "offline";
    return "bug";
};

// Serwer nieosiągalny albo chwilowo niedostępny - spróbujemy później, bez alarmu
export const isConnectivityProblem = (error: unknown) => {
    const kind = errorKind(error);
    return kind === "offline" || kind === "server";
};

// Komunikat dla użytkownika (Snackbar) zamiast technicznego błędu
export const userMessage = (error: unknown, fallback = "Coś poszło nie tak. Spróbuj ponownie.") => {
    switch (errorKind(error)) {
        case "offline":
            return "Brak połączenia z serwerem. Spróbuj ponownie, gdy będziesz online.";
        case "server":
            return "Serwer jest chwilowo niedostępny. Spróbuj ponownie za chwilę.";
        case "auth":
            return "Sesja wygasła. Zaloguj się ponownie.";
        default:
            return fallback;
    }
};

// Log tylko w wersji deweloperskiej i bez LogBoxa (console.log nie pokazuje komunikatu na ekranie)
export const devLog = (...args: unknown[]) => {
    if (typeof __DEV__ !== "undefined" && __DEV__) console.log(...args);
};

// Błąd w tle: problemy z siecią tylko do logu deweloperskiego, prawdziwe błędy - console.error
export const reportBackgroundError = (context: string, error: unknown) => {
    const kind = errorKind(error);
    if (kind === "bug") console.error(context, error);
    else devLog(`${context} [${kind}]`, error instanceof Error ? error.message : error);
    return kind;
};
