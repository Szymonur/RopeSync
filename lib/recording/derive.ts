// Wartości pochodne liczone w telefonie z surowych danych i odniesienia z ESP (komunikat CAL).
// Czyste funkcje bez zależności od Expo - testowalne w Node.

import type { Calibration, DeviceSample } from "../ble/protocol";

export interface DerivedValues {
    // (load_raw - tara) / skala; null, gdy brak odczytu albo tensometr nieskalibrowany
    forceN: number | null;
    // wysokość względem p0 (start sesji / TARE) ze wzoru barometrycznego
    altRelM: number | null;
}

export const forceFromRaw = (loadRaw: number | null, cal: Calibration | null): number | null => {
    if (loadRaw === null || !cal || cal.loadTareRaw === null || !cal.loadCountsPerN) return null;
    return (loadRaw - cal.loadTareRaw) / cal.loadCountsPerN;
};

// Ten sam wzór co w symulatorze firmware: h = 44330 * (1 - (p / p0)^(1 / 5.255))
export const altitudeFromPressure = (pressurePa: number | null, p0Pa: number | null): number | null => {
    if (pressurePa === null || p0Pa === null || !(pressurePa > 0) || !(p0Pa > 0)) return null;
    return 44330 * (1 - Math.pow(pressurePa / p0Pa, 1 / 5.255));
};

export const deriveSample = (sample: Pick<DeviceSample, "loadRaw" | "pressurePa">, cal: Calibration | null): DerivedValues => ({
    forceN: forceFromRaw(sample.loadRaw, cal),
    altRelM: altitudeFromPressure(sample.pressurePa, cal?.p0Pa ?? null),
});

// Odniesienie obowiązujące w chwili tMs (ostatnie z t_device_ms <= tMs; przed pierwszym - pierwsze)
export const calibrationLookup = <T extends { tDeviceMs: number }>(calibrations: T[]) => {
    const sorted = [...calibrations].sort((a, b) => a.tDeviceMs - b.tDeviceMs);
    return (tMs: number): T | null => {
        if (sorted.length === 0) return null;
        let lo = 0;
        let hi = sorted.length - 1;
        let found = 0;
        while (lo <= hi) {
            const mid = (lo + hi) >> 1;
            if (sorted[mid].tDeviceMs <= tMs) {
                found = mid;
                lo = mid + 1;
            } else {
                hi = mid - 1;
            }
        }
        return sorted[found];
    };
};
