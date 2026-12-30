import { describe, expect, it } from "vitest";
import {
    allowedStyles,
    buildMeasurement,
    buildTimeline,
    countEvents,
    heightlineFromDevice,
    parseTimeline,
    SessionPoint,
    smoothAltitude,
    summarizeSession,
} from "../heightline";

// Syntetyczne przejście 20 Hz: wspinanie 0,1 m/s przez 150 s (15 m), wpinka w 30 s,
// odpadnięcie w 100 s (lot 3 m, szarpnięcie 3 kN w 101 s), blok 110-125 s (700 N), opuszczenie.
const makeClimb = (): SessionPoint[] => {
    const points: SessionPoint[] = [];
    for (let t = 0; t <= 170_000; t += 50) {
        let alt = Math.min(t, 150_000) / 10_000; // 0,1 m/s
        if (t >= 100_000 && t < 101_000) alt -= ((t - 100_000) / 1000) * 3; // lot 3 m w 1 s
        if (t >= 101_000 && t < 150_000) alt -= 3 - Math.min(3, (t - 101_000) / 10_000); // powrót na drogę
        if (t > 155_000) alt = Math.max(0, 15 - (t - 155_000) / 1000); // opuszczanie
        let force = 20;
        if (t >= 30_000 && t <= 31_300) force = 150;
        if (t >= 101_000 && t <= 101_200) force = 3000;
        if (t >= 110_000 && t <= 125_000) force = 700;
        points.push({ tMs: t, altM: alt, forceN: force });
    }
    return points;
};

const DETECTIONS = [
    { label: "climbing", tStartMs: 0, tEndMs: 150_000, confidence: 0.9 },
    { label: "clip", tStartMs: 30_000, tEndMs: 31_300, confidence: 0.91 },
    { label: "fall", tStartMs: 100_000, tEndMs: 100_900, confidence: 0.88 },
    { label: "block", tStartMs: 110_000, tEndMs: 125_000, confidence: 0.95 },
];

describe("summarizeSession", () => {
    const summary = summarizeSession(makeClimb(), DETECTIONS);

    it("pomija klasę 'climbing' i zachowuje kolejność zdarzeń", () => {
        expect(summary.events.map((e) => e.type)).toEqual(["clip", "fall", "block"]);
    });

    it("wpinka: wysokość tuż przed, czas trwania i siła maks.", () => {
        const clip = summary.events[0];
        expect(clip.heightM).toBeCloseTo(2.97, 1);
        expect(clip.tEndS - clip.tStartS).toBeCloseTo(1.3, 2);
        expect(clip.peakForceN).toBe(150);
        expect(clip.fallDistanceM).toBeUndefined();
    });

    it("odpadnięcie: siła szczytowa po końcu zdarzenia i spadek wysokości", () => {
        const fall = summary.events[1];
        expect(fall.heightM).toBeCloseTo(9.97, 1);
        expect(fall.peakForceN).toBe(3000);
        expect(fall.fallDistanceM).toBeGreaterThan(2.4);
        expect(fall.fallDistanceM).toBeLessThan(3.2);
    });

    it("blok: czas trwania", () => {
        const block = summary.events[2];
        expect(block.tEndS - block.tStartS).toBe(15);
        expect(block.peakForceN).toBe(700);
    });

    it("stanowisko i długość drogi = najwyższy punkt, maks. siła z całej sesji", () => {
        expect(summary.routeLengthM).toBeCloseTo(15, 0);
        expect(summary.anchor?.tS).toBeGreaterThan(145);
        expect(summary.anchor?.tS).toBeLessThan(156);
        expect(summary.maxForceN).toBe(3000);
        expect(summary.minHeightM).toBeLessThan(0.5);
    });

    it("profil 1 Hz", () => {
        expect(summary.profile.length).toBe(171);
        expect(summary.profile[0][0]).toBe(0);
        expect(summary.profile[50][1]).toBeCloseTo(5, 0);
    });

    it("zdarzenie po luce w łączności bierze ostatnią znaną wysokość", () => {
        const points = makeClimb().filter((p) => p.tMs < 29_000 || p.tMs > 31_000);
        const s = summarizeSession(points, [{ label: "clip", tStartMs: 30_000, tEndMs: 30_500, confidence: 0.8 }]);
        expect(s.events[0].heightM).toBeCloseTo(2.9, 0);
        expect(s.events[0].peakForceN).toBeNull();
    });

    it("bez barometru: wysokości i stanowisko puste, siła dalej liczona", () => {
        const points = makeClimb().map((p) => ({ ...p, altM: null }));
        const s = summarizeSession(points, DETECTIONS);
        expect(s.anchor).toBeNull();
        expect(s.routeLengthM).toBeNull();
        expect(s.profile).toEqual([]);
        expect(s.events[1].heightM).toBeNull();
        expect(s.events[1].fallDistanceM).toBeNull();
        expect(s.events[1].peakForceN).toBe(3000);
    });

    it("niedomknięte zdarzenie kończy się z końcem sesji", () => {
        const s = summarizeSession(makeClimb(), [{ label: "block", tStartMs: 160_000, tEndMs: null, confidence: 0.7 }]);
        expect(s.events[0].tEndS).toBe(170);
    });
});

describe("smoothAltitude", () => {
    it("wygładza szum i zostawia null tam, gdzie nie było odczytu", () => {
        const pts: SessionPoint[] = Array.from({ length: 21 }, (_, i) => ({
            tMs: i * 50,
            altM: i === 10 ? null : 5 + (i % 2 ? 0.2 : -0.2),
            forceN: null,
        }));
        const smooth = smoothAltitude(pts);
        expect(smooth[10]).toBeNull();
        expect(Math.abs((smooth[5] as number) - 5)).toBeLessThan(0.05);
    });
});

describe("buildTimeline / style / pomiar", () => {
    const summary = summarizeSession(makeClimb(), DETECTIONS);
    const timeline = buildTimeline({ sessionUid: "a1b2c3d4", startTimeMs: Date.UTC(2027, 0, 5, 17, 20), durationMs: 170_000, summary });

    it("format v2", () => {
        expect(timeline.version).toBe(2);
        expect(timeline.source).toBe("device");
        expect(timeline.startTime).toBe("2027-01-05T17:20:00.000Z");
        expect(timeline.durationS).toBe(170);
        expect(timeline.profile?.length).toBe(171);
    });

    it("liczniki zdarzeń do listy sesji", () => {
        expect(countEvents(timeline.events)).toEqual({ clip: 1, fall: 1, block: 1, shortRope: 0 });
    });

    it("odpadnięcie lub blok wyklucza OS, Flash i RP", () => {
        const styles = ["OS", "Flash", "RP", "AF", "TR"];
        expect(allowedStyles(styles, timeline)).toEqual(["AF", "TR"]);
        expect(allowedStyles(styles, { events: [timeline.events[0]] })).toEqual(styles);
        expect(allowedStyles(styles, null)).toEqual(styles);
    });

    it("podsumowanie pomiaru dla Pomiary_wyciagow", () => {
        const m = buildMeasurement({ timeline, measurementId: "uuid-1", deviceId: "a1b2c3d4", summary, lostPercent: 1.5 });
        expect(m.id_sesji).toBe("uuid-1");
        expect(m.koniec_pomiaru).toBe("2027-01-05T17:22:50.000Z");
        expect(m.max_wysokosc).toBe(timeline.routeLengthM);
        expect(m.max_sila).toBe(3000);
        expect(m.liczba_zdarzen).toBe(3);
    });

    it("parseTimeline: tekst JSON i obiekt v2, stary format odrzucony", () => {
        expect(parseTimeline(JSON.stringify(timeline))?.events.length).toBe(3);
        expect(parseTimeline(timeline)?.version).toBe(2);
        expect(parseTimeline({ timeline: [{ timestamp: 1, height: 2, events: [] }] })).toBeNull();
        expect(parseTimeline("nie json")).toBeNull();
        expect(parseTimeline(null)).toBeNull();
    });
});

describe("simulateClimb", () => {
    it("symulacja z odpadnięciem daje wpinki, lot i blok o sensownych parametrach", async () => {
        const { simulateClimb } = await import("../simulateClimb");
        let seed = 42;
        const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
        const sim = simulateClimb({ withFall: true, random });
        const s = summarizeSession(sim.points, sim.detections);
        const counts = countEvents(s.events);
        expect(counts.clip).toBeGreaterThan(3);
        expect(counts.fall).toBe(1);
        expect(counts.block).toBe(1);
        const fall = s.events.find((e) => e.type === "fall")!;
        expect(fall.fallDistanceM).toBeGreaterThan(1.5);
        expect(fall.peakForceN).toBeGreaterThan(2000);
        expect(s.routeLengthM).toBeGreaterThan(9.5);
    });
});

describe("heightlineFromDevice - podsumowanie policzone przez urządzenie", () => {
    const header = {
        uid: "0a1b2c3d",
        startUnixMs: Date.UTC(2027, 0, 5, 17, 20),
        durationMs: 412500,
        maxHeightM: 14.6,
        maxHeightTMs: 301200,
        maxForceN: 3120,
        minHeightM: -0.12,
        lostPercent: 3,
        simulated: false,
        firmware: "2.1.0",
    };
    const ev = (nr: number, label: string, tStartMs: number, tEndMs: number, extra: Record<string, number | null> = {}) => ({
        nr,
        label,
        tStartMs,
        tEndMs,
        heightM: 5,
        peakForceN: 100,
        fallDistanceM: null,
        confidence: 0.9,
        ...extra,
    });

    it("zdarzenia, stanowisko, profil i pomiar w formacie v2", () => {
        const { timeline, measurement } = heightlineFromDevice(
            {
                header,
                events: [
                    ev(2, "fall", 140000, 142300, { heightM: 8.2, peakForceN: 3120, fallDistanceM: 3.4 }),
                    ev(1, "clip", 25100, 26400, { heightM: 2.5, peakForceN: 110 }),
                    ev(3, "climbing", 0, 1000),
                ],
                profile: [[1, 0.3], [0, 0]],
            },
            0,
        );
        expect(parseTimeline(timeline)).not.toBeNull();
        expect(timeline.startTime).toBe("2027-01-05T17:20:00.000Z");
        expect(timeline.durationS).toBe(412.5);
        expect(timeline.routeLengthM).toBe(14.6);
        expect(timeline.anchor).toEqual({ tS: 301.2, heightM: 14.6 });
        expect(timeline.events.map((e) => e.type)).toEqual(["clip", "fall"]);
        expect(timeline.events[1]).toMatchObject({ heightM: 8.2, peakForceN: 3120, fallDistanceM: 3.4 });
        expect(timeline.events[0].fallDistanceM).toBeUndefined();
        expect(timeline.profile).toEqual([[0, 0], [1, 0.3]]);
        expect(measurement).toMatchObject({
            id_sesji: `0a1b2c3d-${header.startUnixMs}`,
            id_urzadzenia: "0a1b2c3d",
            max_wysokosc: 14.6,
            min_wysokosc: -0.12,
            max_sila: 3120,
            liczba_zdarzen: 2,
            utracone_proc: 3,
            oprogramowanie: "2.1.0",
        });
        expect(allowedStyles(["OS", "Flash", "RP", "AF", "TR"], timeline)).toEqual(["AF", "TR"]);
    });

    it("wznowione zdarzenie (ten sam numer) - obowiązuje ostatnia wersja", () => {
        const { timeline } = heightlineFromDevice(
            { header, events: [ev(1, "block", 150000, 160000), ev(1, "block", 150000, 170000)], profile: [] },
            0,
        );
        expect(timeline.events).toHaveLength(1);
        expect(timeline.events[0].tEndS).toBe(170);
        expect(timeline.profile).toBeUndefined();
    });

    it("bez daty i bez barometru", () => {
        const fallback = Date.UTC(2027, 0, 6, 10, 0);
        const { timeline, measurement } = heightlineFromDevice(
            { header: { ...header, startUnixMs: null, maxHeightM: null, minHeightM: null, simulated: true }, events: [], profile: [] },
            fallback,
        );
        expect(timeline.startTime).toBe(new Date(fallback).toISOString());
        expect(timeline.anchor).toBeNull();
        expect(timeline.routeLengthM).toBeNull();
        expect(timeline.source).toBe("simulation");
        expect(measurement.id_sesji).toBe(`0a1b2c3d-${fallback}`);
    });
});
