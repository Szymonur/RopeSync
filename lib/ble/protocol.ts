// Protokół BLE RopeSync v2 - musi zgadzać się z firmware asekurującego
// (belayer_platformio/include/Protocol.h - tam pełny opis komunikatów).
// Telefon łączy się tylko z urządzeniem asekurującego; dane wspinacza dochodzą do niego przez nRF24.
//
// Ramka binarna (pierwszy bajt < 0x20), little-endian:
//   [0] typ (0x01 na żywo, 0x02 z pamięci urządzenia, 0x03 wyniki modelu), [1] wersja (2), [2] liczba próbek, [3] znacznik sesji
//   [4..] próbki po 37 B, 20 Hz:
//   uint32 seq, uint32 t_ms, uint8 status, int32 load_raw,
//   int16 ax, ay, az [0.01 m/s^2], int16 gx, gy, gz [1/16 deg/s],
//   int16 qw, qx, qy, qz [1/16384, orientacja względem odniesienia z CAL], float32 pressure_pa
// Wiadomości tekstowe: ACK:START:<tag>:<Hz>:<fw>, ACK:STOP:<tag>:<wysłane>:<przepełnienia>,
//   ACK:RATE:<Hz>, ACK:TARE, INFO:<wersja>:<Hz>:<fw>, META:<n>, END,
//   CAL:<tag>:<t_ms>:<load_tare_raw>:<load_counts_per_n>:<p0_pa>:<ref_qw>:<ref_qx>:<ref_qy>:<ref_qz>:<temp_c>
// Firmware 2.1+ (zwykły tryb): urządzenie samo liczy parametry przejścia, telefon pobiera podsumowanie
//   GETSUM:<uid> -> SUM, EV (zdarzenia z parametrami), PRF (profil wysokości 1 Hz), END:<uid>:<liczba EV>;
//   DEL:<uid> -> ACK:DEL:<uid>; MODE:DEV|USER -> ACK:MODE:<DEV|USER>

export const PROTOCOL_VERSION = 2;
export const PACKET_TYPE_LIVE = 0x01;
export const PACKET_TYPE_SYNC = 0x02;
export const PACKET_TYPE_PREDICTION = 0x03;
export const PACKET_HEADER_SIZE = 4;
export const SAMPLE_SIZE = 37;
// Wynik modelu: uint32 t_ms, 5 x uint8 prawdopodobieństwo (0-255), uint8 flagi
export const PREDICTION_SIZE = 10;
export const PREDICTION_LATE = 1 << 0;
// Kolejność klas modelu w ramce
export const MODEL_LABELS = ["block", "climbing", "clip", "fall", "shortRope"] as const;
export const MAX_SAMPLES_PER_PACKET = 6;
// Firmware wysyła na żywo po 2 próbki, w trybie SYNC po 4 (ramka 152 B) - potrzebne MTU >= 155
export const DEVICE_MAX_SAMPLES_PER_PACKET = 4;
export const REQUIRED_MTU = PACKET_HEADER_SIZE + DEVICE_MAX_SAMPLES_PER_PACKET * SAMPLE_SIZE + 3;

// Skale wartości całkowitych (natywne jednostki BNO055)
export const ACCEL_LSB_PER_MS2 = 100;
export const GYRO_LSB_PER_DPS = 16;
export const QUAT_LSB = 16384;

// Bity bajtu statusu próbki
export const STATUS = {
    LOAD_OK: 1 << 0, // tensometr działa
    IMU_OK: 1 << 1, // BNO055 działa
    BARO_OK: 1 << 2, // BMP280 działa
    LOAD_FRESH: 1 << 3, // nowy odczyt HX711 w tej próbce (0 = powtórzona poprzednia wartość)
    IMU_FRESH: 1 << 4,
    BARO_FRESH: 1 << 5,
    REF_OK: 1 << 6, // kwaternion względny (ESP ma odniesienie)
    SIMULATED: 1 << 7, // dane z symulatora, nie z czujników
} as const;

export const hasStatus = (status: number | null | undefined, bit: number): boolean =>
    status !== null && status !== undefined && (status & bit) !== 0;

// Wartości czujnika, którego bit *_OK jest wyzerowany, mają wartość null
export interface DeviceSample {
    seq: number;
    tDeviceMs: number;
    status: number;
    loadRaw: number | null;
    ax: number | null;
    ay: number | null;
    az: number | null;
    gx: number | null;
    gy: number | null;
    gz: number | null;
    qw: number | null;
    qx: number | null;
    qy: number | null;
    qz: number | null;
    pressurePa: number | null;
}

// Punkt odniesienia z ESP (raz na sesję + po każdym TARE). Pola null = nieznane.
export interface Calibration {
    sessionTag: number;
    tDeviceMs: number;
    loadTareRaw: number | null;
    loadCountsPerN: number | null;
    p0Pa: number | null;
    refQw: number | null;
    refQx: number | null;
    refQy: number | null;
    refQz: number | null;
    temperatureC: number | null;
}

// Wynik modelu dla jednego okna 1,5 s (tDeviceMs = koniec okna)
export interface ModelPrediction {
    tDeviceMs: number;
    // Prawdopodobieństwa 0-1 w kolejności MODEL_LABELS
    scores: number[];
    // Dane po przerwie w łączności ze wspinaczem - urządzenie nie włączało dźwięku
    late: boolean;
}

// Zdarzenie wykryte przez model w urządzeniu; ten sam numer przychodzi drugi raz z końcem
export interface Detection {
    nr: number;
    label: string;
    tStartMs: number;
    tEndMs: number | null;
    confidence: number; // 0-1
    sound: boolean;
}

// Sesja w pamięci urządzenia
export interface DeviceSession {
    uid: string;
    startUnixMs: number | null;
    durationMs: number;
    samples: number;
    events: number;
    downloaded: boolean;
    interrupted: boolean;
    // Firmware 2.1+: maks. wysokość i liczba zdarzeń według typu (null = starszy firmware / brak barometru)
    maxHeightM: number | null;
    counts: { clip: number; fall: number; block: number; shortRope: number } | null;
}

// Podsumowanie sesji policzone przez urządzenie (SUM). Wysokości w m względem startu, czasy w ms od startu.
export interface DeviceSummaryHeader {
    uid: string;
    startUnixMs: number | null;
    durationMs: number;
    maxHeightM: number | null;
    maxHeightTMs: number;
    maxForceN: number | null;
    maxForceTMs: number;
    minHeightM: number | null;
    events: number;
    lostPercent: number;
    interrupted: boolean;
    raw: boolean;
    simulated: boolean;
    firmware: string;
}

// Zdarzenie z parametrami (EV); ten sam nr może przyjść ponownie - obowiązuje ostatni
export interface DeviceEventParams {
    nr: number;
    label: string;
    tStartMs: number;
    tEndMs: number;
    heightM: number | null;
    peakForceN: number | null;
    fallDistanceM: number | null;
    confidence: number; // 0-1
    sound: boolean;
}

export type ParsedNotification =
    | { kind: "predictions"; sessionTag: number; predictions: ModelPrediction[] }
    | {
          kind: "samples";
          packetType: "live" | "sync";
          sessionTag: number;
          samples: DeviceSample[];
      }
    | { kind: "text"; message: DeviceMessage }
    | { kind: "invalid"; reason: string; length: number };

export type DeviceMessage =
    | { type: "ackStart"; sessionTag: number; sampleRateHz: number; firmware: string }
    | { type: "ackStop"; sessionTag: number; sentSamples: number; overruns: number }
    | { type: "ackRate"; sampleRateHz: number }
    | { type: "ackTare" }
    | { type: "info"; protocolVersion: number; sampleRateHz: number; firmware: string }
    | { type: "cal"; calibration: Calibration }
    | {
          type: "session";
          uid: string;
          sessionTag: number;
          isNew: boolean;
          startUnixMs: number | null;
          sampleRateHz: number;
          firmware: string;
      }
    | { type: "link"; connected: boolean; filledSamples: number }
    | { type: "detection"; sessionTag: number; detection: Detection }
    | { type: "deviceSession"; session: DeviceSession }
    | { type: "deviceSessionsEnd" }
    | { type: "error"; code: string }
    | {
          type: "meta";
          totalRecords: number;
          // null = starszy firmware (jedna sesja, bez numeru)
          uid: string | null;
          sessionTag: number | null;
          startUnixMs: number | null;
          sampleRateHz: number | null;
          interrupted: boolean;
          firmware: string | null;
      }
    | { type: "end"; uid: string | null; events: number | null }
    | { type: "ackMode"; developer: boolean }
    | { type: "ackDel"; uid: string }
    | { type: "summary"; summary: DeviceSummaryHeader }
    | { type: "eventParams"; uid: string; event: DeviceEventParams }
    | { type: "profile"; uid: string; firstSecond: number; heightsM: (number | null)[] }
    | { type: "unknown"; text: string };

const toInt = (value: string | undefined): number => {
    const parsed = Number.parseInt(value ?? "", 10);
    return Number.isFinite(parsed) ? parsed : 0;
};

const toOptNumber = (value: string | undefined): number | null => {
    if (value === undefined || value.trim() === "") return null;
    const parsed = Number(value);
    return Number.isFinite(parsed) ? parsed : null;
};

// Centymetry z urządzenia -> metry; puste pole = nieznane
const cmToM = (value: string | undefined): number | null => {
    const parsed = toOptNumber(value);
    return parsed === null ? null : parsed / 100;
};

// 0 = urządzenie nie znało daty
const toUnixMs = (value: string | undefined): number | null => {
    const parsed = toOptNumber(value);
    return parsed !== null && parsed > 0 ? parsed : null;
};

export const parseDeviceMessage = (text: string): DeviceMessage => {
    const parts = text.trim().split(":");
    if (parts[0] === "ACK") {
        switch (parts[1]) {
            case "START":
                return {
                    type: "ackStart",
                    sessionTag: toInt(parts[2]),
                    sampleRateHz: toInt(parts[3]),
                    firmware: parts.slice(4).join(":") || "unknown",
                };
            case "STOP":
                return {
                    type: "ackStop",
                    sessionTag: toInt(parts[2]),
                    sentSamples: toInt(parts[3]),
                    overruns: toInt(parts[4]),
                };
            case "RATE":
                return { type: "ackRate", sampleRateHz: toInt(parts[2]) };
            case "TARE":
                return { type: "ackTare" };
            case "MODE":
                return { type: "ackMode", developer: parts[2] === "DEV" };
            case "DEL":
                return { type: "ackDel", uid: parts[2] ?? "" };
        }
    }
    if (parts[0] === "INFO") {
        return {
            type: "info",
            protocolVersion: toInt(parts[1]),
            sampleRateHz: toInt(parts[2]),
            firmware: parts.slice(3).join(":") || "unknown",
        };
    }
    if (parts[0] === "CAL") {
        return {
            type: "cal",
            calibration: {
                sessionTag: toInt(parts[1]),
                tDeviceMs: toInt(parts[2]),
                loadTareRaw: toOptNumber(parts[3]),
                loadCountsPerN: toOptNumber(parts[4]),
                p0Pa: toOptNumber(parts[5]),
                refQw: toOptNumber(parts[6]),
                refQx: toOptNumber(parts[7]),
                refQy: toOptNumber(parts[8]),
                refQz: toOptNumber(parts[9]),
                temperatureC: toOptNumber(parts[10]),
            },
        };
    }
    if (parts[0] === "SESSION") {
        return {
            type: "session",
            uid: parts[1] ?? "",
            sessionTag: toInt(parts[2]),
            isNew: parts[3] === "NEW",
            startUnixMs: toUnixMs(parts[4]),
            sampleRateHz: toInt(parts[5]),
            firmware: parts.slice(6).join(":") || "unknown",
        };
    }
    if (parts[0] === "LINK") {
        return { type: "link", connected: parts[1] === "1", filledSamples: toInt(parts[2]) };
    }
    if (parts[0] === "EVT") {
        return {
            type: "detection",
            sessionTag: toInt(parts[1]),
            detection: {
                nr: toInt(parts[2]),
                label: parts[3] ?? "unknown",
                tStartMs: toInt(parts[4]),
                tEndMs: toOptNumber(parts[5]),
                confidence: toInt(parts[6]) / 100,
                sound: parts[7] === "1",
            },
        };
    }
    if (parts[0] === "SES") {
        return {
            type: "deviceSession",
            session: {
                uid: parts[1] ?? "",
                startUnixMs: toUnixMs(parts[2]),
                durationMs: toInt(parts[3]),
                samples: toInt(parts[4]),
                events: toInt(parts[5]),
                downloaded: parts[6] === "1",
                interrupted: parts[7] === "1",
                maxHeightM: cmToM(parts[8]),
                counts:
                    parts.length >= 13
                        ? { clip: toInt(parts[9]), fall: toInt(parts[10]), block: toInt(parts[11]), shortRope: toInt(parts[12]) }
                        : null,
            },
        };
    }
    if (parts[0] === "SUM") {
        const flags = toInt(parts[11]);
        return {
            type: "summary",
            summary: {
                uid: parts[1] ?? "",
                startUnixMs: toUnixMs(parts[2]),
                durationMs: toInt(parts[3]),
                maxHeightM: cmToM(parts[4]),
                maxHeightTMs: toInt(parts[5]),
                maxForceN: toOptNumber(parts[6]),
                maxForceTMs: toInt(parts[7]),
                minHeightM: cmToM(parts[8]),
                events: toInt(parts[9]),
                lostPercent: toInt(parts[10]),
                interrupted: (flags & 1) !== 0,
                raw: (flags & 2) !== 0,
                simulated: (flags & 4) !== 0,
                firmware: parts.slice(12).join(":") || "unknown",
            },
        };
    }
    if (parts[0] === "EV") {
        return {
            type: "eventParams",
            uid: parts[1] ?? "",
            event: {
                nr: toInt(parts[2]),
                label: parts[3] ?? "unknown",
                tStartMs: toInt(parts[4]),
                tEndMs: toInt(parts[5]),
                heightM: cmToM(parts[6]),
                peakForceN: toOptNumber(parts[7]),
                fallDistanceM: cmToM(parts[8]),
                confidence: toInt(parts[9]) / 100,
                sound: parts[10] === "1",
            },
        };
    }
    if (parts[0] === "PRF") {
        return {
            type: "profile",
            uid: parts[1] ?? "",
            firstSecond: toInt(parts[2]),
            heightsM: (parts[3] ?? "").split(",").filter((v) => v !== "").map((v) => cmToM(v)),
        };
    }
    if (parts[0] === "SES_END") return { type: "deviceSessionsEnd" };
    if (parts[0] === "ERR") return { type: "error", code: parts[1] ?? "" };
    if (parts[0] === "META") {
        const hasUid = Boolean(parts[2]);
        return {
            type: "meta",
            totalRecords: toInt(parts[1]),
            uid: hasUid ? parts[2] : null,
            sessionTag: hasUid ? toInt(parts[3]) : null,
            startUnixMs: toUnixMs(parts[4]),
            sampleRateHz: hasUid ? toInt(parts[5]) : null,
            interrupted: parts[6] === "1",
            firmware: hasUid ? parts.slice(7).join(":") || null : null,
        };
    }
    if (parts[0] === "END") return { type: "end", uid: parts[1] || null, events: toOptNumber(parts[2]) };
    return { type: "unknown", text };
};

export const parseNotification = (bytes: Uint8Array): ParsedNotification => {
    if (bytes.length === 0) {
        return { kind: "invalid", reason: "pusta ramka", length: 0 };
    }

    // Tekst: drukowalne ASCII
    if (bytes[0] >= 0x20) {
        let text = "";
        for (let i = 0; i < bytes.length; i++) text += String.fromCharCode(bytes[i]);
        return { kind: "text", message: parseDeviceMessage(text) };
    }

    if (bytes.length < PACKET_HEADER_SIZE) {
        return { kind: "invalid", reason: "za krótki nagłówek", length: bytes.length };
    }

    const type = bytes[0];
    const version = bytes[1];
    const count = bytes[2];
    const sessionTag = bytes[3];

    if (type !== PACKET_TYPE_LIVE && type !== PACKET_TYPE_SYNC && type !== PACKET_TYPE_PREDICTION) {
        return { kind: "invalid", reason: `nieznany typ ramki ${type}`, length: bytes.length };
    }
    if (version !== PROTOCOL_VERSION) {
        return {
            kind: "invalid",
            reason: `nieobsługiwana wersja protokołu ${version} (aplikacja obsługuje v${PROTOCOL_VERSION})`,
            length: bytes.length,
        };
    }
    if (type === PACKET_TYPE_PREDICTION) {
        if (count === 0 || bytes.length !== PACKET_HEADER_SIZE + count * PREDICTION_SIZE) {
            return { kind: "invalid", reason: `długość ${bytes.length} nie pasuje do ${count} wyników modelu`, length: bytes.length };
        }
        const predictionView = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
        const predictions: ModelPrediction[] = new Array(count);
        for (let i = 0; i < count; i++) {
            const o = PACKET_HEADER_SIZE + i * PREDICTION_SIZE;
            predictions[i] = {
                tDeviceMs: predictionView.getUint32(o, true),
                scores: MODEL_LABELS.map((_, k) => predictionView.getUint8(o + 4 + k) / 255),
                late: (predictionView.getUint8(o + 9) & PREDICTION_LATE) !== 0,
            };
        }
        return { kind: "predictions", sessionTag, predictions };
    }
    if (count === 0 || count > MAX_SAMPLES_PER_PACKET) {
        return { kind: "invalid", reason: `niepoprawna liczba próbek ${count}`, length: bytes.length };
    }
    if (bytes.length !== PACKET_HEADER_SIZE + count * SAMPLE_SIZE) {
        // Najczęściej: MTU za małe i ramka została obcięta
        return { kind: "invalid", reason: `długość ${bytes.length} nie pasuje do ${count} próbek`, length: bytes.length };
    }

    const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
    const samples: DeviceSample[] = new Array(count);
    for (let i = 0; i < count; i++) {
        const o = PACKET_HEADER_SIZE + i * SAMPLE_SIZE;
        const status = view.getUint8(o + 8);
        const loadOk = (status & STATUS.LOAD_OK) !== 0;
        const imuOk = (status & STATUS.IMU_OK) !== 0;
        const baroOk = (status & STATUS.BARO_OK) !== 0;
        const acc = (offset: number) => (imuOk ? view.getInt16(o + offset, true) / ACCEL_LSB_PER_MS2 : null);
        const gyr = (offset: number) => (imuOk ? view.getInt16(o + offset, true) / GYRO_LSB_PER_DPS : null);
        const quat = (offset: number) => (imuOk ? view.getInt16(o + offset, true) / QUAT_LSB : null);
        samples[i] = {
            seq: view.getUint32(o, true),
            tDeviceMs: view.getUint32(o + 4, true),
            status,
            loadRaw: loadOk ? view.getInt32(o + 9, true) : null,
            ax: acc(13),
            ay: acc(15),
            az: acc(17),
            gx: gyr(19),
            gy: gyr(21),
            gz: gyr(23),
            qw: quat(25),
            qx: quat(27),
            qy: quat(29),
            qz: quat(31),
            pressurePa: baroOk ? view.getFloat32(o + 33, true) : null,
        };
    }

    return {
        kind: "samples",
        packetType: type === PACKET_TYPE_LIVE ? "live" : "sync",
        sessionTag,
        samples,
    };
};
