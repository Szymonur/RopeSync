// Porównanie zdarzeń oznaczonych ręcznie z wykrytymi przez model w urządzeniu.
// Czyste funkcje bez zależności od Expo - testowalne w Node.

import type { DetectionRow, SessionEvent } from "./recordingStore";

// Etykiety, które zna i człowiek, i model. Pozostałe ręczne (rest, anchor, excessSlack...)
// nie mają odpowiednika w modelu, więc nie wchodzą do porównania.
export const COMPARED_LABELS = ["fall", "shortRope", "clip", "block"] as const;

// Czas reakcji osoby oznaczającej i długość okna modelu
const TOLERANCE_MS = 1500;

export interface LabelComparison {
    label: string;
    manual: number; // oznaczone ręcznie
    detected: number; // z nich wykryte przez model
    missed: number;
    falseAlarms: number; // wykryte bez odpowiednika wśród ręcznych
    // Mediana (początek wykrycia - początek ręczny) dla trafionych; null, gdy brak
    medianDelayMs: number | null;
}

const median = (values: number[]): number | null => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

// offsetMs: czas telefonu zdarzeń ręcznych = offsetMs + oś próbek (resolveClock)
export const compareDetections = (
    manualEvents: Pick<SessionEvent, "etykieta" | "t_start_ms" | "t_end_ms">[],
    detections: Pick<DetectionRow, "etykieta" | "t_start_ms" | "t_end_ms">[],
    offsetMs: number,
): LabelComparison[] =>
    COMPARED_LABELS.map((label) => {
        const manual = manualEvents
            .filter((e) => e.etykieta === label)
            .map((e) => ({ start: e.t_start_ms - offsetMs, end: (e.t_end_ms ?? e.t_start_ms) - offsetMs }));
        const found = detections
            .filter((d) => d.etykieta === label)
            .map((d) => ({ start: d.t_start_ms, end: d.t_end_ms ?? d.t_start_ms }));
        const overlaps = (a: { start: number; end: number }, b: { start: number; end: number }) =>
            a.start <= b.end + TOLERANCE_MS && a.end + TOLERANCE_MS >= b.start;

        const delays: number[] = [];
        let detected = 0;
        for (const m of manual) {
            const match = found.find((d) => overlaps(m, d));
            if (!match) continue;
            detected++;
            delays.push(match.start - m.start);
        }
        return {
            label,
            manual: manual.length,
            detected,
            missed: manual.length - detected,
            falseAlarms: found.filter((d) => !manual.some((m) => overlaps(m, d))).length,
            medianDelayMs: median(delays),
        };
    });
