// Czyste funkcje formatujące eksport sesji (bez zależności od Expo - testowalne w Node)

import type {
    CalibrationRow,
    DetectionRow,
    MeasurementSession,
    PredictionRow,
    SampleRow,
    SessionEvent,
} from "./recordingStore";
import { compareDetections } from "./compare";
import { STATUS } from "../ble/protocol";
import { altitudeFromPressure, calibrationLookup } from "./derive";

export const EXPORT_SCHEMA_VERSION = 3;

// Jedna oś czasu w obu plikach: t_ms = milisekundy od startu sesji (zegar ESP).
// Pusta komórka = brak wartości (czujnik nie działał albo brak kalibracji).
export const SAMPLES_CSV_COLUMNS = [
    "seq",
    "t_ms",
    "status",
    "load_raw",
    "load_fresh",
    "force_n",
    "ax_ms2",
    "ay_ms2",
    "az_ms2",
    "gx_dps",
    "gy_dps",
    "gz_dps",
    "qw",
    "qx",
    "qy",
    "qz",
    "pressure_pa",
    "alt_rel_m",
] as const;

export const EVENTS_CSV_COLUMNS = ["label", "t_start_ms", "t_end_ms"] as const;

// float32 ma ok. 7 cyfr znaczących - więcej to tylko szum z konwersji na double
export const formatNumber = (value: number | null | undefined): string => {
    if (value === null || value === undefined || !Number.isFinite(value)) return "";
    if (Number.isInteger(value)) return String(value);
    return String(Number(value.toPrecision(7)));
};

export const csvField = (value: string | number | null | undefined): string => {
    if (value === null || value === undefined) return "";
    const text = typeof value === "number" ? formatNumber(value) : value;
    return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

export const samplesCsvHeader = (): string => SAMPLES_CSV_COLUMNS.join(",") + "\n";

// Siła i wysokość liczone od nowa z odniesienia obowiązującego w chwili próbki (CAL po TARE
// zmienia p0 od swojego t_ms). Bez zapisanych odniesień (sesje v1) - wartości z bazy.
export const samplesToCsv = (rows: SampleRow[], calibrations: CalibrationRow[] = []): string => {
    const calAt = calibrationLookup(calibrations.map((c) => ({ ...c, tDeviceMs: c.t_device_ms })));
    let out = "";
    for (const r of rows) {
        const cal = calAt(r.t_device_ms);
        const pressurePa = r.pressure_hpa === null ? null : r.pressure_hpa * 100;
        let force = r.force_n;
        let alt = r.alt_rel_m;
        if (cal) {
            force =
                r.load_raw !== null && cal.load_tare_raw !== null && cal.load_counts_per_n
                    ? (r.load_raw - cal.load_tare_raw) / cal.load_counts_per_n
                    : null;
            alt = altitudeFromPressure(pressurePa, cal.p0_pa);
        }
        const loadFresh = r.status === null || r.load_raw === null ? "" : r.status & STATUS.LOAD_FRESH ? "1" : "0";
        out +=
            r.seq +
            "," +
            r.t_device_ms +
            "," +
            (r.status ?? "") +
            "," +
            (r.load_raw ?? "") +
            "," +
            loadFresh +
            "," +
            formatNumber(force) +
            "," +
            formatNumber(r.ax) +
            "," +
            formatNumber(r.ay) +
            "," +
            formatNumber(r.az) +
            "," +
            formatNumber(r.gx) +
            "," +
            formatNumber(r.gy) +
            "," +
            formatNumber(r.gz) +
            "," +
            formatNumber(r.qw) +
            "," +
            formatNumber(r.qx) +
            "," +
            formatNumber(r.qy) +
            "," +
            formatNumber(r.qz) +
            "," +
            formatNumber(pressurePa === null ? null : Math.round(pressurePa * 100) / 100) +
            "," +
            formatNumber(alt === null ? null : Math.round(alt * 1000) / 1000) +
            "\n";
    }
    return out;
};

// Zdarzenia mają czas telefonu - przeliczamy go na oś próbek: t = t_telefonu - offsetMs.
// Zdarzenie punktowe: t_end_ms = t_start_ms. Pusty t_end_ms = przedział, którego nie dało się domknąć.
export const eventsToCsv = (events: SessionEvent[], offsetMs: number): string => {
    const toAxis = (phoneMs: number) => Math.round(phoneMs - offsetMs);
    const sorted = [...events].sort((a, b) => a.t_start_ms - b.t_start_ms);
    let out = EVENTS_CSV_COLUMNS.join(",") + "\n";
    for (const e of sorted) {
        const start = toAxis(e.t_start_ms);
        const end = e.rodzaj === "point" ? start : e.t_end_ms === null ? null : toAxis(e.t_end_ms);
        out += [csvField(e.etykieta), String(start), end === null ? "" : String(end)].join(",") + "\n";
    }
    return out;
};

// Zdarzenia wykryte przez model w urządzeniu. Osobny plik, żeby nie trafiły do etykiet
// treningowych (events.csv). Czas jest już na osi próbek.
export const detectionsToCsv = (rows: DetectionRow[]): string => {
    let out = "label,t_start_ms,t_end_ms,confidence,sound\n";
    for (const d of rows) {
        out += `${csvField(d.etykieta)},${d.t_start_ms},${d.t_end_ms ?? ""},${formatNumber(d.pewnosc)},${d.dzwiek}\n`;
    }
    return out;
};

// Surowe wyniki modelu (4 na sekundę) - do dobierania progów
export const predictionsToCsv = (rows: PredictionRow[]): string => {
    let out = "t_ms,p_block,p_climbing,p_clip,p_fall,p_shortRope,late\n";
    const p = (value: number) => value.toFixed(3);
    for (const r of rows) {
        out += `${r.t_device_ms},${p(r.p_block)},${p(r.p_climbing)},${p(r.p_clip)},${p(r.p_fall)},${p(r.p_short_rope)},${r.spoznione}\n`;
    }
    return out;
};

export interface ClockInfo {
    alignment: "min_receive_delay" | "session_start";
    offsetMs: number;
}

// Wyrównanie zegara ESP do zegara telefonu.
// Na żywo: najmniejsze opóźnienie odbioru (t_rx - t_device) = ramka, która doszła najszybciej.
// Synchronizacja (dane z pamięci ESP): brak wspólnego zegara - liczymy od startu sesji w telefonie.
export const resolveClock = (
    session: Pick<MeasurementSession, "tryb" | "rozpoczeto_ms">,
    minRxDelayMs: number | null,
): ClockInfo => {
    if (session.tryb === "live" && minRxDelayMs !== null) {
        return { alignment: "min_receive_delay", offsetMs: minRxDelayMs };
    }
    return { alignment: "session_start", offsetMs: session.rozpoczeto_ms };
};

const pad = (n: number, width = 2) => String(n).padStart(width, "0");

export const exportFolderName = (session: Pick<MeasurementSession, "id_sesji" | "rozpoczeto_ms">): string => {
    const d = new Date(session.rozpoczeto_ms);
    const stamp = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}-${pad(d.getHours())}${pad(
        d.getMinutes(),
    )}${pad(d.getSeconds())}`;
    return `ropesync_${stamp}_${session.id_sesji.slice(0, 8)}`;
};

export const buildMeta = (input: {
    session: MeasurementSession;
    clock: ClockInfo;
    samples: { count: number; firstSeq: number | null; lastSeq: number | null };
    events: SessionEvent[];
    calibrations: CalibrationRow[];
    detections: DetectionRow[];
    predictionCount: number;
    appVersion: string | null;
    exportedAtMs: number;
}) => {
    const { session, clock, samples, events, calibrations, detections } = input;
    const expectedFromSeq =
        samples.firstSeq !== null && samples.lastSeq !== null ? samples.lastSeq - samples.firstSeq + 1 : 0;
    return {
        schema_version: EXPORT_SCHEMA_VERSION,
        session_id: session.id_sesji,
        device_session_id: session.id_urzadzenia,
        mode: session.tryb,
        source: session.zrodlo,
        status: session.status,
        started_at: new Date(session.rozpoczeto_ms).toISOString(),
        ended_at: session.zakonczono_ms ? new Date(session.zakonczono_ms).toISOString() : null,
        user_id: session.id_uzytkownika,
        time_axis:
            "t_ms w samples.csv oraz t_start_ms / t_end_ms w events.csv to milisekundy od startu sesji (zegar ESP).",
        device: {
            firmware: session.firmware,
            protocol_version: session.protokol ?? 1,
            sample_rate_hz: session.czestotliwosc_hz,
            mtu: session.mtu,
            reported_sent_samples: session.wyslane_przez_urzadzenie,
            reported_overruns: session.przepelnienia_urzadzenia,
        },
        clock: {
            alignment: clock.alignment,
            // czas telefonu (ms epoki Unix) = t_ms + phone_offset_ms
            phone_offset_ms: clock.offsetMs,
            description:
                clock.alignment === "min_receive_delay"
                    ? "Zdarzenia przeliczone z czasu telefonu na oś ESP przez najmniejsze opóźnienie odbioru ramki BLE."
                    : "Dane z pamięci urządzenia (SYNC): brak wspólnego zegara z telefonem.",
        },
        samples: {
            file: "samples.csv",
            count: samples.count,
            first_seq: samples.firstSeq,
            last_seq: samples.lastSeq,
            missing_in_range: Math.max(0, expectedFromSeq - samples.count),
            dropped_total: session.utracone_probki,
            duplicates: session.zduplikowane_probki,
            invalid_packets: session.bledne_ramki,
        },
        // Punkty odniesienia z ESP: START sesji (t_ms = 0) i każde TARE
        calibrations: calibrations.map((c) => ({
            t_ms: c.t_device_ms,
            load_tare_raw: c.load_tare_raw,
            load_counts_per_n: c.load_counts_per_n,
            p0_pa: c.p0_pa,
            reference_quaternion:
                c.ref_qw === null ? null : { w: c.ref_qw, x: c.ref_qx, y: c.ref_qy, z: c.ref_qz },
            temperature_c: c.temp_c,
        })),
        status_bits: {
            "1": "LOAD_OK - tensometr działa (load_raw ważne)",
            "2": "IMU_OK - BNO055 działa (a, g, q ważne)",
            "4": "BARO_OK - BMP280 działa (pressure_pa ważne)",
            "8": "LOAD_FRESH - nowy odczyt HX711 w tej próbce; 0 = powtórzona poprzednia wartość",
            "16": "IMU_FRESH - nowy odczyt IMU w oknie",
            "32": "BARO_FRESH - nowy odczyt barometru w oknie",
            "64": "REF_OK - kwaternion względem odniesienia z calibrations",
            "128": "SIMULATED - dane z symulatora, nie z czujników",
        },
        sampling:
            "Próbka co 1/sample_rate_hz s. Przyspieszenie, prędkość kątowa, ciśnienie i siła (gdy HX711 jest szybszy) " +
            "to średnie z okna od poprzedniej próbki; kwaternion to ostatni odczyt w oknie.",
        events: {
            file: "events.csv",
            count: events.length,
            labels: Array.from(new Set(events.map((e) => e.etykieta))).sort(),
            unclosed_intervals: events.filter((e) => e.rodzaj === "interval" && e.t_end_ms === null).length,
        },
        // Model w urządzeniu asekurującego
        detections: {
            file: detections.length > 0 ? "detections.csv" : null,
            count: detections.length,
            predictions_file: input.predictionCount > 0 ? "predictions.csv" : null,
            predictions: input.predictionCount,
            description:
                "Zdarzenia wykryte przez model (nie są etykietami do uczenia). t_ms w predictions.csv to koniec okna 1,5 s; " +
                "late = 1: dane po przerwie w łączności, urządzenie nie włączało dźwięku.",
            // Porównanie ze zdarzeniami oznaczonymi ręcznie, tolerancja 1,5 s
            vs_manual: events.length > 0 ? compareDetections(events, detections, clock.offsetMs) : null,
        },
        units: {
            t_ms: "ms od startu sesji",
            status: "maska bitów, patrz status_bits",
            load_raw: "surowy odczyt HX711 (bez tary)",
            load_fresh: "1 = nowy odczyt HX711, 0 = powtórzony",
            force_n: "N = (load_raw - load_tare_raw) / load_counts_per_n; puste bez kalibracji tensometru",
            ax_ms2: "m/s^2, układ czujnika, z grawitacją (rozdzielczość 0,01)",
            ay_ms2: "m/s^2, układ czujnika, z grawitacją (rozdzielczość 0,01)",
            az_ms2: "m/s^2, układ czujnika, z grawitacją (rozdzielczość 0,01)",
            gx_dps: "deg/s, układ czujnika (rozdzielczość 1/16)",
            gy_dps: "deg/s, układ czujnika (rozdzielczość 1/16)",
            gz_dps: "deg/s, układ czujnika (rozdzielczość 1/16)",
            quaternion: "jednostkowy, w,x,y,z, orientacja względem reference_quaternion (start sesji)",
            pressure_pa: "Pa",
            alt_rel_m: "m względem p0_pa obowiązującego odniesienia (start sesji / TARE)",
        },
        note: session.notatka,
        app_version: input.appVersion,
        exported_at: new Date(input.exportedAtMs).toISOString(),
    };
};

// UTF-8 bez zależności od TextEncoder (na wypadek silnika JS bez niego)
export const utf8Encode = (text: string): Uint8Array => {
    if (typeof TextEncoder !== "undefined") {
        return new TextEncoder().encode(text);
    }
    const bytes: number[] = [];
    for (let i = 0; i < text.length; i++) {
        let code = text.charCodeAt(i);
        if (code >= 0xd800 && code <= 0xdbff && i + 1 < text.length) {
            const low = text.charCodeAt(i + 1);
            if (low >= 0xdc00 && low <= 0xdfff) {
                code = 0x10000 + ((code - 0xd800) << 10) + (low - 0xdc00);
                i++;
            }
        }
        if (code < 0x80) bytes.push(code);
        else if (code < 0x800) bytes.push(0xc0 | (code >> 6), 0x80 | (code & 63));
        else if (code < 0x10000)
            bytes.push(0xe0 | (code >> 12), 0x80 | ((code >> 6) & 63), 0x80 | (code & 63));
        else
            bytes.push(
                0xf0 | (code >> 18),
                0x80 | ((code >> 12) & 63),
                0x80 | ((code >> 6) & 63),
                0x80 | (code & 63),
            );
    }
    return Uint8Array.from(bytes);
};
