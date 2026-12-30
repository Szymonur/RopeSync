// Symulowane przejście (20 Hz) do testów Heightline bez urządzenia - tylko widok deweloperski.
// Wynik przechodzi przez te same funkcje co prawdziwa sesja (summarizeSession -> buildTimeline).
import type { DetectedEvent, SessionPoint } from "./heightline";

export interface SimulatedClimb {
    points: SessionPoint[];
    detections: DetectedEvent[];
    durationMs: number;
}

export const simulateClimb = (options: { withFall?: boolean; withBlock?: boolean; random?: () => number } = {}): SimulatedClimb => {
    const rnd = options.random ?? Math.random;
    const routeHeight = 10 + rnd() * 8; // 10-18 m
    const climbSpeed = 0.08 + rnd() * 0.05; // m/s
    const detections: DetectedEvent[] = [];
    const points: SessionPoint[] = [];

    // Plan: wpinki co ~1,7 m, opcjonalne odpadnięcie w 60% drogi i blok po nim
    const clipHeights: number[] = [];
    for (let h = 1.8; h < routeHeight - 0.5; h += 1.4 + rnd() * 0.8) clipHeights.push(h);
    const fallHeight = options.withFall ? routeHeight * 0.6 : null;
    const fallDrop = 2 + rnd() * 2;

    let t = 0;
    let h = 0;
    let clipIdx = 0;
    let fallDone = false;
    const push = (forceN: number) => {
        points.push({ tMs: t, altM: h + (rnd() - 0.5) * 0.15, forceN: forceN + (rnd() - 0.5) * 10 });
        t += 50;
    };
    const hold = (ms: number, forceN: number) => {
        const end = t + ms;
        while (t < end) push(forceN);
    };

    push(15);
    while (h < routeHeight) {
        if (clipIdx < clipHeights.length && h >= clipHeights[clipIdx]) {
            const start = t;
            hold(800 + rnd() * 1200, 60 + rnd() * 80);
            detections.push({ label: "clip", tStartMs: start, tEndMs: t, confidence: 0.75 + rnd() * 0.2 });
            clipIdx++;
        }
        if (fallHeight !== null && !fallDone && h >= fallHeight) {
            fallDone = true;
            const start = t;
            const from = h;
            const peak = 2200 + rnd() * 1500;
            while (h > from - fallDrop) {
                h -= 0.15;
                push(30);
            }
            hold(300, peak);
            hold(700, 600);
            detections.push({ label: "fall", tStartMs: start, tEndMs: t, confidence: 0.85 + rnd() * 0.1 });
            if (options.withBlock !== false) {
                const blockStart = t;
                hold(8000 + rnd() * 12000, 650 + rnd() * 100);
                detections.push({ label: "block", tStartMs: blockStart, tEndMs: t, confidence: 0.9 });
            }
            // powrót na drogę na linie
            while (h < from - 0.3) {
                h += 0.03;
                push(400);
            }
        }
        h += climbSpeed / 20;
        push(15 + rnd() * 10);
    }
    hold(4000, 20); // stanowisko
    while (h > 0) {
        h = Math.max(0, h - 0.05); // opuszczanie
        push(650);
    }
    hold(2000, 10);
    return { points, detections, durationMs: t };
};
