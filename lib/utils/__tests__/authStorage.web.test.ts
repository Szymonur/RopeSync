// Wersja webowa: tokeny nie trafiają do localStorage (refresh token jest w ciasteczku HttpOnly serwera)
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Platform: { OS: "web" } }));
vi.mock("expo-secure-store", () => ({
    setItemAsync: vi.fn(),
    getItemAsync: vi.fn(),
    deleteItemAsync: vi.fn(),
}));

const store = new Map<string, string>();
const localStorageMock = {
    getItem: (k: string) => store.get(k) ?? null,
    setItem: (k: string, v: string) => void store.set(k, v),
    removeItem: (k: string) => void store.delete(k),
};

const load = async () => {
    vi.resetModules(); // świeża pamięć podręczna modułu = „przeładowanie strony”
    return await import("../authStorage");
};

const FAKE_JWT = "eyJhbGciOiJIUzI1NiJ9.eyJpZCI6MX0.sig";

beforeEach(() => {
    store.clear();
    (globalThis as any).localStorage = localStorageMock;
});

describe("authStorage w przeglądarce", () => {
    it("access token tylko w pamięci karty - nie w localStorage i nie po przeładowaniu", async () => {
        const auth = await load();
        await auth.saveAccessToken(FAKE_JWT);
        expect(await auth.getAccessToken()).toBe(FAKE_JWT);
        expect([...store.values()]).not.toContain(FAKE_JWT);

        const afterReload = await load();
        expect(await afterReload.getAccessToken()).toBeNull();
    });

    it("refresh token nigdy nie trafia do localStorage - zostaje tylko znacznik sesji", async () => {
        const auth = await load();
        await auth.saveRefreshToken(FAKE_JWT);
        expect([...store.values()]).not.toContain(FAKE_JWT);

        const afterReload = await load();
        const marker = await afterReload.getRefreshToken();
        expect(marker).toBe(afterReload.WEB_COOKIE_SESSION);
        expect(afterReload.isWebCookieSession(marker)).toBe(true);
    });

    it("stara sesja z tokenem w localStorage jest usuwana (ponowne logowanie da ciasteczko)", async () => {
        store.set("jwt_refresh_token", FAKE_JWT);
        store.set("jwt_access_token", FAKE_JWT);
        const auth = await load();
        expect(await auth.getRefreshToken()).toBeNull();
        expect(store.has("jwt_refresh_token")).toBe(false);
        expect(store.has("jwt_access_token")).toBe(false);
    });
});
