import { describe, expect, it } from "vitest";
import { altitudeFromPressure, calibrationLookup, deriveSample, forceFromRaw } from "../derive";
import type { Calibration } from "../../ble/protocol";

const cal: Calibration = {
    sessionTag: 1,
    tDeviceMs: 0,
    loadTareRaw: 1000,
    loadCountsPerN: 445.16,
    p0Pa: 100000,
    refQw: 1,
    refQx: 0,
    refQy: 0,
    refQz: 0,
    temperatureC: 20,
};

describe("wartości pochodne z odczytów (wysokość, siła)", () => {
    it("siła z tensometru: (surowy - tara) / skala; bez kalibracji null", () => {
        expect(forceFromRaw(1000 + 445.16 * 700, cal)).toBeCloseTo(700, 6);
        expect(forceFromRaw(1000, cal)).toBe(0);
        expect(forceFromRaw(null, cal)).toBeNull();
        expect(forceFromRaw(5000, null)).toBeNull();
        expect(forceFromRaw(5000, { ...cal, loadCountsPerN: null })).toBeNull();
    });

    it("wysokość ze wzoru barometrycznego - zgodna z firmware (10 m wyżej ≈ 118 Pa mniej)", () => {
        expect(altitudeFromPressure(100000, 100000)).toBe(0);
        const p10 = 100000 * Math.pow(1 - 10 / 44330, 5.255); // jak w DemoClimber (firmware)
        expect(altitudeFromPressure(p10, 100000)).toBeCloseTo(10, 6);
        expect(100000 - p10).toBeGreaterThan(110); // ok. 12 Pa na metr przy poziomie morza
        expect(100000 - p10).toBeLessThan(125);
        expect(altitudeFromPressure(null, 100000)).toBeNull();
        expect(altitudeFromPressure(0, 100000)).toBeNull();
    });

    it("deriveSample łączy oba", () => {
        expect(deriveSample({ loadRaw: 1000, pressurePa: 100000 }, cal)).toEqual({ forceN: 0, altRelM: 0 });
        expect(deriveSample({ loadRaw: 1000, pressurePa: 100000 }, null)).toEqual({ forceN: null, altRelM: null });
    });

    it("odniesienie obowiązujące w chwili próbki (po TARE nowe)", () => {
        const at = calibrationLookup([{ tDeviceMs: 30000, id: "tare" }, { tDeviceMs: 0, id: "start" }]);
        expect(at(-5)?.id).toBe("start"); // przed pierwszym - pierwsze
        expect(at(29999)?.id).toBe("start");
        expect(at(30000)?.id).toBe("tare");
        expect(calibrationLookup([])(10)).toBeNull();
    });
});
