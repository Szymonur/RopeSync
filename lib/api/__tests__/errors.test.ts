import { describe, expect, it, vi } from "vitest";
import { errorKind, isConnectivityProblem, NetworkError, reportBackgroundError, userMessage } from "../errors";

// ApiRequestError z repozytoriów ma pole status; błąd axios bez odpowiedzi ma isAxiosError i brak response
const httpError = (status: number) => Object.assign(new Error(`HTTP ${status}`), { status });
const axiosNoResponse = () => Object.assign(new Error("Network Error"), { isAxiosError: true });

describe("klasyfikacja błędów (offline-first)", () => {
    it("brak odpowiedzi serwera = offline", () => {
        expect(errorKind(new NetworkError())).toBe("offline");
        expect(errorKind(axiosNoResponse())).toBe("offline");
        expect(errorKind(new TypeError("Network request failed"))).toBe("offline");
        expect(errorKind(Object.assign(new Error("timeout of 60000ms exceeded"), { code: "ECONNABORTED" }))).toBe("offline");
    });

    it("statusy HTTP", () => {
        expect(errorKind(httpError(503))).toBe("server");
        expect(errorKind(httpError(429))).toBe("server");
        expect(errorKind(httpError(401))).toBe("auth");
        expect(errorKind(httpError(400))).toBe("rejected");
        expect(errorKind({ response: { status: 500 } })).toBe("server");
    });

    it("inne wyjątki to błędy w kodzie", () => {
        expect(errorKind(new TypeError("Cannot read properties of undefined"))).toBe("bug");
        expect(isConnectivityProblem(new TypeError("x"))).toBe(false);
        expect(isConnectivityProblem(httpError(502))).toBe(true);
    });

    it("komunikaty dla użytkownika bez szczegółów technicznych", () => {
        expect(userMessage(new NetworkError())).toMatch(/Brak połączenia z serwerem/);
        expect(userMessage(httpError(500))).toMatch(/chwilowo niedostępny/);
        expect(userMessage(httpError(400), "Nie udało się.")).toBe("Nie udało się.");
    });

    it("w tle: problemy z siecią bez console.error (bez czerwonego LogBoxa), błędy w kodzie - console.error", () => {
        const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
        expect(reportBackgroundError("sync", new NetworkError())).toBe("offline");
        expect(reportBackgroundError("sync", httpError(400))).toBe("rejected");
        expect(spy).not.toHaveBeenCalled();
        expect(reportBackgroundError("sync", new TypeError("bug"))).toBe("bug");
        expect(spy).toHaveBeenCalledOnce();
        spy.mockRestore();
    });
});
