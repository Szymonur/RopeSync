import type { SQLiteDatabase } from "expo-sqlite";
import {
    getSamplesAfter,
    getSession,
    getSessionCalibrations,
    getSessionDetections,
    MeasurementSession,
} from "./recordingStore";
import { altitudeFromPressure, calibrationLookup } from "./derive";
import {
    buildMeasurement,
    buildTimeline,
    SessionPoint,
    SessionSummary,
    summarizeSession,
    TimelineV2,
} from "./heightline";

// Sesja z lokalnej bazy (pobrana z urządzenia albo nagrana na żywo) -> Heightline v2 + podsumowanie pomiaru.
// Tymczasowe źródło danych do czasu, aż urządzenie asekurującego będzie przysyłać gotowe podsumowanie.

const SAMPLES_CHUNK = 2000;

export interface SessionHeightline {
    session: MeasurementSession;
    summary: SessionSummary;
    timeline: TimelineV2;
    measurement: ReturnType<typeof buildMeasurement>;
}

export async function buildSessionHeightline(db: SQLiteDatabase, sessionId: string): Promise<SessionHeightline> {
    const session = await getSession(db, sessionId);
    if (!session) throw new Error("Nie znaleziono sesji.");

    const [calibrations, detections] = await Promise.all([
        getSessionCalibrations(db, sessionId),
        getSessionDetections(db, sessionId),
    ]);
    const calAt = calibrationLookup(calibrations.map((c) => ({ ...c, tDeviceMs: c.t_device_ms })));

    // Siła i wysokość z odniesienia obowiązującego w chwili próbki (jak w eksporcie CSV)
    const points: SessionPoint[] = [];
    let afterSeq = -1;
    for (;;) {
        const rows = await getSamplesAfter(db, sessionId, afterSeq, SAMPLES_CHUNK);
        if (rows.length === 0) break;
        for (const r of rows) {
            const cal = calAt(r.t_device_ms);
            let forceN = r.force_n;
            let altM = r.alt_rel_m;
            if (cal) {
                forceN =
                    r.load_raw !== null && cal.load_tare_raw !== null && cal.load_counts_per_n
                        ? (r.load_raw - cal.load_tare_raw) / cal.load_counts_per_n
                        : null;
                altM = altitudeFromPressure(r.pressure_hpa === null ? null : r.pressure_hpa * 100, cal.p0_pa);
            }
            points.push({ tMs: r.t_device_ms, altM, forceN });
        }
        afterSeq = rows[rows.length - 1].seq;
    }

    const lastSampleMs = points.length ? points[points.length - 1].tMs : 0;
    const summary = summarizeSession(
        points,
        detections.map((d) => ({
            label: d.etykieta,
            tStartMs: d.t_start_ms,
            tEndMs: d.t_end_ms,
            confidence: d.pewnosc,
        })),
        lastSampleMs,
    );

    const durationMs =
        session.zakonczono_ms !== null ? Math.max(lastSampleMs, session.zakonczono_ms - session.rozpoczeto_ms) : lastSampleMs;
    const timeline = buildTimeline({
        sessionUid: session.id_urzadzenia ?? session.id_sesji,
        startTimeMs: session.rozpoczeto_ms,
        durationMs,
        summary,
        source: session.zrodlo === "synthetic" ? "simulation" : "device",
    });

    const received = session.liczba_probek + session.utracone_probki;
    const measurement = buildMeasurement({
        timeline,
        measurementId: session.id_sesji,
        deviceId: session.id_urzadzenia,
        summary,
        lostPercent: received > 0 ? Math.round((session.utracone_probki / received) * 1000) / 10 : null,
        firmware: session.firmware,
    });

    return { session, summary, timeline, measurement };
}
