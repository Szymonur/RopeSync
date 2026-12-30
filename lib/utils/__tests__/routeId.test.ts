import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { normalizeName, routeIdFor } from "../routeId";

const sha256 = async (input: string) => createHash("sha256").update(input).digest("hex");

describe("routeIdFor", () => {
    it("daje to samo ID co serwer i seed (Sokoliki)", async () => {
        // Wartość wyliczona algorytmem z RopeSyncBackend/utils/routeId.ts
        const expected = createHash("sha256").update("Sokolik Duży-Rysa Babci").digest("hex");
        const id = await routeIdFor("Sokolik Duży", "Rysa Babci", sha256);
        expect(id.replace(/-/g, "").length).toBe(32);
        expect(id.substring(0, 8)).toBe(expected.substring(0, 8));
        expect(id[14]).toBe("4");
        expect(id[19]).toBe("8");
    });

    it("normalizuje odstępy w nazwach", async () => {
        expect(normalizeName("  Żółta   przewieszka ")).toBe("Żółta przewieszka");
        expect(await routeIdFor("Karma Dębiec", "  Żółta   przewieszka ", sha256)).toBe(
            await routeIdFor("Karma Dębiec", "Żółta przewieszka", sha256),
        );
    });
});
