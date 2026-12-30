import { describe, expect, it } from "vitest";
import { gradeRank, pickHardest } from "../gradeRank";

// Ta sama funkcja jest na backendzie (utils/gradeRank.ts) - te same przypadki w test/unit backendu
describe("gradeRank - kolejność wycen (aplikacja)", () => {
    it("Kurtyka z VI.10 i wycenami łamanymi", () => {
        const order = ["IV", "V-", "V", "V+", "VI", "VI+", "VI.1", "VI.1+", "VI.4+/5", "VI.5", "VI.9", "VI.10"];
        for (let i = 1; i < order.length; i++) expect(gradeRank(order[i]), order[i]).toBeGreaterThan(gradeRank(order[i - 1]));
    });

    it("skala francuska", () => {
        const order = ["4a", "5c", "6a", "6a+", "6b", "6b+/6c", "6c", "7a", "8c+", "9a", "9c"];
        for (let i = 1; i < order.length; i++) expect(gradeRank(order[i]), order[i]).toBeGreaterThan(gradeRank(order[i - 1]));
    });

    it("najtrudniejsze przejście; przy remisie późniejsze", () => {
        expect(pickHardest([{ wycena: "6a", data: "2027-01-01" }, { wycena: "6a", data: "2027-01-05" }, { wycena: "grade" }])).toEqual({
            wycena: "6a",
            data: "2027-01-05",
        });
    });
});
