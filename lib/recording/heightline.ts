// Heightline: przebieg przejścia z urządzenia RopeSync w formacie timeline_data v2.
// heightlineFromDevice - z podsumowania urządzenia (zwykły tryb); summarizeSession - z surowych próbek (tryb deweloperski).
// Czyste funkcje bez zależności od Expo - testowane w Node (lib/recording/__tests__).
//
// Dwa źródła danych, jeden wynik:
//  1. docelowo urządzenie asekurującego liczy parametry zdarzeń samo i przysyła podsumowanie
//     (SUM + EV, wymagania: dokument „RopeSync-firmware-asekurujacy-wymagania”),
//  2. do tego czasu (i w trybie deweloperskim) aplikacja liczy je tutaj z surowych próbek sesji.
// Reguły obliczeń są te same w obu miejscach (HEIGHTLINE_RULES).
// Opis formatu: RopeSyncBackend/docs/timeline-format.md, walidacja serwera: utils/timeline.ts.

export const HEIGHTLINE_EVENT_TYPES = ["clip", "fall", "block", "shortRope"] as const;
export type HeightlineEventType = (typeof HEIGHTLINE_EVENT_TYPES)[number];

export interface HeightlineEvent {
    type: HeightlineEventType;
    tStartS: number;
    tEndS: number;
    heightM?: number | null;
    peakForceN?: number | null;
    fallDistanceM?: number | null;
    confidence?: number | null;
}

export interface TimelineV2 {
    version: 2;
    source: "device" | "simulation";
    sessionUid: string;
    startTime: string;
    durationS: number;
    routeLengthM: number | null;
    maxForceN: number | null;
    anchor: { tS: number; heightM: number } | null;
    events: HeightlineEvent[];
    profile?: [number, number][];
}

export const HEIGHTLINE_RULES = {
    smoothingWindowMs: 1000, // średnia krocząca wysokości (szum barometru): stanowisko, profil, najniższy punkt lotu
    heightBeforeMs: 500, // wysokość zdarzenia = mediana surowych odczytów z tylu ms przed jego początkiem
    fallForceTailMs: 1000, // siła szczytowa odpadnięcia: lina dociąga jeszcze po końcu zdarzenia
    fallDistanceTailMs: 2000, // najniższy punkt lotu może wypaść po końcu zdarzenia
    profileStepMs: 1000, // profil wysokości 1 Hz
};

// Styl przejścia: odpadnięcie lub blok = lina obciążona, więc nie OS / Flash / RP (zostaje AF, TR)
export const ROPE_LOADING_EVENTS: HeightlineEventType[] = ["fall", "block"];
export const CLEAN_STYLES = ["OS", "Flash", "RP"];

// --- Dane wejściowe z surowych próbek ---

export interface SessionPoint {
    tMs: number; // ms od startu sesji (zegar urządzenia)
    altM: number | null; // wysokość względem startu
    forceN: number | null;
}

export interface DetectedEvent {
    label: string;
    tStartMs: number;
    tEndMs: number | null;
    confidence: number | null; // 0-1
}

export interface SessionSummary {
    events: HeightlineEvent[];
    anchor: { tS: number; heightM: number } | null;
    routeLengthM: number | null;
    minHeightM: number | null;
    maxForceN: number | null;
    profile: [number, number][];
}

const round = (value: number, digits: number) => {
    const f = 10 ** digits;
    return Math.round(value * f) / f;
};

const median = (values: number[]): number | null => {
    if (values.length === 0) return null;
    const sorted = [...values].sort((a, b) => a - b);
    const mid = sorted.length >> 1;
    return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
};

const isHeightlineType = (label: string): label is HeightlineEventType =>
    (HEIGHTLINE_EVENT_TYPES as readonly string[]).includes(label);

// Średnia krocząca wysokości w oknie wyśrodkowanym na próbce; próbki bez barometru zostają null
export const smoothAltitude = (points: SessionPoint[], windowMs = HEIGHTLINE_RULES.smoothingWindowMs): (number | null)[] => {
    const half = windowMs / 2;
    const out: (number | null)[] = new Array(points.length).fill(null);
    let lo = 0;
    let hi = 0;
    let sum = 0;
    let count = 0;
    for (let i = 0; i < points.length; i++) {
        const t = points[i].tMs;
        while (hi < points.length && points[hi].tMs <= t + half) {
            const a = points[hi].altM;
            if (a !== null) {
                sum += a;
                count++;
            }
            hi++;
        }
        while (points[lo].tMs < t - half) {
            const a = points[lo].altM;
            if (a !== null) {
                sum -= a;
                count--;
            }
            lo++;
        }
        out[i] = points[i].altM === null || count === 0 ? null : sum / count;
    }
    return out;
};

// Indeksy próbek z t w [fromMs, toMs] (próbki posortowane po czasie)
const range = (points: SessionPoint[], fromMs: number, toMs: number): [number, number] => {
    let lo = 0;
    let hi = points.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (points[mid].tMs < fromMs) lo = mid + 1;
        else hi = mid;
    }
    let end = lo;
    while (end < points.length && points[end].tMs <= toMs) end++;
    return [lo, end];
};

// Podsumowanie sesji z surowych próbek i zdarzeń wykrytych przez model
export const summarizeSession = (
    rawPoints: SessionPoint[],
    detections: DetectedEvent[],
    sessionEndMs?: number,
): SessionSummary => {
    const points = [...rawPoints].sort((a, b) => a.tMs - b.tMs);
    const alt = smoothAltitude(points);
    const endMs = sessionEndMs ?? (points.length ? points[points.length - 1].tMs : 0);

    const events: HeightlineEvent[] = [];
    for (const d of [...detections].sort((a, b) => a.tStartMs - b.tStartMs)) {
        if (!isHeightlineType(d.label)) continue; // "climbing" to tło, nie zdarzenie
        const start = d.tStartMs;
        const end = Math.max(start, d.tEndMs ?? endMs);

        // Mediana SUROWYCH odczytów sprzed zdarzenia: średnia krocząca wciągnęłaby w nią już początek lotu
        const [b0, b1] = range(points, start - HEIGHTLINE_RULES.heightBeforeMs, start - 1);
        let height = median(
            points.slice(b0, b1).map((p) => p.altM).filter((v): v is number => v !== null),
        );
        if (height === null) {
            // Brak próbek tuż przed zdarzeniem (luka w łączności) - ostatnia znana wysokość
            for (let i = b0 - 1; i >= 0 && height === null; i--) height = alt[i];
        }

        const forceTail = d.label === "fall" ? HEIGHTLINE_RULES.fallForceTailMs : 0;
        const [f0, f1] = range(points, start, end + forceTail);
        let peak: number | null = null;
        for (let i = f0; i < f1; i++) {
            const f = points[i].forceN;
            if (f !== null && (peak === null || f > peak)) peak = f;
        }

        const event: HeightlineEvent = {
            type: d.label,
            tStartS: round(start / 1000, 2),
            tEndS: round(end / 1000, 2),
            heightM: height === null ? null : round(height, 2),
            peakForceN: peak === null ? null : round(peak, 1),
            confidence: d.confidence === null ? null : round(d.confidence, 2),
        };

        if (d.label === "fall") {
            const [l0, l1] = range(points, start, end + HEIGHTLINE_RULES.fallDistanceTailMs);
            let lowest: number | null = null;
            for (let i = l0; i < l1; i++) {
                const a = alt[i];
                if (a !== null && (lowest === null || a < lowest)) lowest = a;
            }
            event.fallDistanceM =
                height === null || lowest === null ? null : round(Math.max(0, height - lowest), 2);
        }
        events.push(event);
    }

    // Stanowisko = najwyższy punkt (model go nie wykrywa); długość drogi = maks. wysokość (start = 0)
    let maxIdx = -1;
    let minHeight: number | null = null;
    let maxForce: number | null = null;
    for (let i = 0; i < points.length; i++) {
        const a = alt[i];
        if (a !== null) {
            if (maxIdx < 0 || a > (alt[maxIdx] as number)) maxIdx = i;
            if (minHeight === null || a < minHeight) minHeight = a;
        }
        const f = points[i].forceN;
        if (f !== null && (maxForce === null || f > maxForce)) maxForce = f;
    }
    const anchor =
        maxIdx < 0 ? null : { tS: round(points[maxIdx].tMs / 1000, 2), heightM: round(alt[maxIdx] as number, 2) };

    // Profil 1 Hz: średnia wygładzonej wysokości w każdej sekundzie (sekundy bez danych pomijamy)
    const profile: [number, number][] = [];
    const step = HEIGHTLINE_RULES.profileStepMs;
    let bucket = -1;
    let sum = 0;
    let count = 0;
    const flush = () => {
        if (count > 0) profile.push([round((bucket * step) / 1000, 0), round(sum / count, 2)]);
    };
    for (let i = 0; i < points.length; i++) {
        const a = alt[i];
        if (a === null) continue;
        const b = Math.floor(points[i].tMs / step);
        if (b !== bucket) {
            flush();
            bucket = b;
            sum = 0;
            count = 0;
        }
        sum += a;
        count++;
    }
    flush();

    return {
        events,
        anchor,
        routeLengthM: anchor ? round(Math.max(0, anchor.heightM), 2) : null,
        minHeightM: minHeight === null ? null : round(minHeight, 2),
        maxForceN: maxForce === null ? null : round(maxForce, 1),
        profile,
    };
};

export const buildTimeline = (input: {
    sessionUid: string;
    startTimeMs: number;
    durationMs: number;
    summary: SessionSummary;
    source?: "device" | "simulation";
}): TimelineV2 => {
    const { summary } = input;
    const timeline: TimelineV2 = {
        version: 2,
        source: input.source ?? "device",
        sessionUid: input.sessionUid,
        startTime: new Date(input.startTimeMs).toISOString(),
        durationS: round(Math.max(0, input.durationMs) / 1000, 2),
        routeLengthM: summary.routeLengthM,
        maxForceN: summary.maxForceN,
        anchor: summary.anchor,
        events: summary.events,
    };
    if (summary.profile.length > 0) timeline.profile = summary.profile;
    return timeline;
};

// --- Pomocnicze dla UI i zapisu przejścia ---

export type EventCounts = Record<HeightlineEventType, number>;

export const countEvents = (events: { type: string }[]): EventCounts => {
    const counts: EventCounts = { clip: 0, fall: 0, block: 0, shortRope: 0 };
    for (const e of events) if (isHeightlineType(e.type)) counts[e.type]++;
    return counts;
};

export const ropeWasLoaded = (timeline: Pick<TimelineV2, "events"> | null | undefined): boolean =>
    !!timeline && timeline.events.some((e) => ROPE_LOADING_EVENTS.includes(e.type));

// Style, które można wybrać dla przejścia z tym przebiegiem
export const allowedStyles = <T extends string>(styles: T[], timeline: Pick<TimelineV2, "events"> | null | undefined): T[] =>
    ropeWasLoaded(timeline) ? styles.filter((s) => !CLEAN_STYLES.includes(s)) : styles;

// Podsumowanie pomiaru wysyłane z przejściem (tabela Pomiary_wyciagow na serwerze)
export const buildMeasurement = (input: {
    timeline: TimelineV2;
    measurementId: string; // unikalny globalnie (lokalny UUID sesji)
    deviceId: string | null; // numer sesji w pamięci urządzenia
    summary: Pick<SessionSummary, "minHeightM">;
    lostPercent?: number | null;
    firmware?: string | null;
}) => {
    const start = Date.parse(input.timeline.startTime);
    return {
        id_sesji: input.measurementId.slice(0, 64),
        id_urzadzenia: input.deviceId,
        start_pomiaru: new Date(start).toISOString(),
        koniec_pomiaru: new Date(start + input.timeline.durationS * 1000).toISOString(),
        max_wysokosc: input.timeline.routeLengthM,
        min_wysokosc: input.summary.minHeightM,
        max_sila: input.timeline.maxForceN,
        liczba_zdarzen: input.timeline.events.length,
        utracone_proc: input.lostPercent ?? null,
        oprogramowanie: input.firmware ?? null,
    };
};

// Odczyt timeline_data z bazy lub API (tekst JSON albo obiekt). Inny format niż v2 = brak danych.
export const parseTimeline = (value: unknown): TimelineV2 | null => {
    let data = value;
    if (typeof data === "string") {
        try {
            data = JSON.parse(data);
        } catch {
            return null;
        }
    }
    if (!data || typeof data !== "object") return null;
    const t = data as Partial<TimelineV2>;
    if (t.version !== 2 || !Array.isArray(t.events)) return null;
    return t as TimelineV2;
};

// --- Podsumowanie policzone przez urządzenie asekurującego (firmware 2.1+, GETSUM) ---

// Typy strukturalne (bez importu z lib/ble, żeby moduł został niezależny od protokołu)
export interface DeviceSummaryInput {
    header: {
        uid: string;
        startUnixMs: number | null;
        durationMs: number;
        maxHeightM: number | null;
        maxHeightTMs: number;
        maxForceN: number | null;
        minHeightM: number | null;
        lostPercent: number;
        simulated: boolean;
        firmware: string;
    };
    events: {
        nr: number;
        label: string;
        tStartMs: number;
        tEndMs: number;
        heightM: number | null;
        peakForceN: number | null;
        fallDistanceM: number | null;
        confidence: number;
    }[];
    // [sekunda od startu, wysokość m]
    profile: [number, number][];
}

export interface DeviceHeightline {
    summary: SessionSummary;
    timeline: TimelineV2;
    measurement: ReturnType<typeof buildMeasurement>;
}

// Urządzenie liczy parametry według HEIGHTLINE_RULES - tu tylko zmiana jednostek i układu.
// fallbackStartMs: chwila pobrania, gdy urządzenie nie znało daty (telefon nie był podłączony od włączenia).
export const heightlineFromDevice = (input: DeviceSummaryInput, fallbackStartMs: number): DeviceHeightline => {
    const { header } = input;
    // Ten sam numer zdarzenia może przyjść kilka razy (zdarzenie wznowione) - obowiązuje ostatni
    const byNr = new Map<number, DeviceSummaryInput["events"][number]>();
    for (const e of input.events) byNr.set(e.nr, e);

    const events: HeightlineEvent[] = [];
    for (const e of [...byNr.values()].sort((a, b) => a.tStartMs - b.tStartMs)) {
        if (!isHeightlineType(e.label)) continue;
        const event: HeightlineEvent = {
            type: e.label,
            tStartS: round(e.tStartMs / 1000, 2),
            tEndS: round(Math.max(e.tStartMs, e.tEndMs) / 1000, 2),
            heightM: e.heightM === null ? null : round(e.heightM, 2),
            peakForceN: e.peakForceN === null ? null : round(e.peakForceN, 1),
            confidence: round(e.confidence, 2),
        };
        if (e.label === "fall") event.fallDistanceM = e.fallDistanceM === null ? null : round(e.fallDistanceM, 2);
        events.push(event);
    }

    const anchor =
        header.maxHeightM === null ? null : { tS: round(header.maxHeightTMs / 1000, 2), heightM: round(header.maxHeightM, 2) };
    const profile = [...input.profile]
        .sort((a, b) => a[0] - b[0])
        .map(([t, h]): [number, number] => [round(t, 0), round(h, 2)]);

    const summary: SessionSummary = {
        events,
        anchor,
        routeLengthM: anchor ? round(Math.max(0, anchor.heightM), 2) : null,
        minHeightM: header.minHeightM === null ? null : round(header.minHeightM, 2),
        maxForceN: header.maxForceN === null ? null : round(header.maxForceN, 1),
        profile,
    };
    const startTimeMs = header.startUnixMs ?? fallbackStartMs;
    const timeline = buildTimeline({
        sessionUid: header.uid,
        startTimeMs,
        durationMs: header.durationMs,
        summary,
        source: header.simulated ? "simulation" : "device",
    });
    const measurement = buildMeasurement({
        timeline,
        // Numer sesji w urządzeniu + chwila startu: unikalne także między urządzeniami
        measurementId: `${header.uid}-${startTimeMs}`,
        deviceId: header.uid,
        summary,
        lostPercent: header.lostPercent,
        firmware: header.firmware,
    });
    return { summary, timeline, measurement };
};
