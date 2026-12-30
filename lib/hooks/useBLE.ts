import { useState, useEffect, useRef, useCallback } from "react";
import { Alert, Platform } from "react-native";
import { BleManager, ConnectionPriority, Device } from "react-native-ble-plx";
import { useSQLiteContext } from "expo-sqlite";
import { activateKeepAwakeAsync, deactivateKeepAwake } from "expo-keep-awake";
import { useQueryClient } from "@tanstack/react-query";
import { requestAndroid31Permissions } from "../utils/bluetoothPermissions";
import {
    BLE_TARGET_NAME,
    BLE_SERVICE_UUID,
    BLE_CHARACTERISTIC_UUID,
} from "../../constants/bluetooth";
import { encodeToBase64, base64ToArrayBuffer } from "../utils/base64";
import {
    Calibration,
    Detection,
    DeviceEventParams,
    DeviceMessage,
    DeviceSession,
    DeviceSummaryHeader,
    REQUIRED_MTU,
    STATUS,
    parseNotification,
} from "../ble/protocol";
import { deriveSample } from "../recording/derive";
import { DownloadPlan, RecorderStats, getSessionRecorder } from "../recording/SessionRecorder";
import { getSessionByDeviceUid, getSessionDetections } from "../recording/recordingStore";
import { detectionName } from "../../constants/detections";
import { useAuth } from "../../contexts/AuthContext";
import { RECORDING_SESSIONS_QUERY_KEY } from "./useRecordingSessions";

// Ostatnia próbka do podglądu. null = czujnik nie działa / brak kalibracji.
export interface SensorData {
    seq: number;
    status: number;
    altitude: number | null;
    pressure: number | null; // hPa
    force: number | null; // N (null, gdy tensometr nieskalibrowany)
    loadRaw: number | null;
    loadFresh: boolean;
    ax: number | null;
    ay: number | null;
    az: number | null;
    gx: number | null;
    gy: number | null;
    gz: number | null;
    qW: number | null;
    qX: number | null;
    qY: number | null;
    qZ: number | null;
    simulated: boolean;
}

const EMPTY_SENSOR_DATA: SensorData = {
    seq: 0,
    status: 0,
    altitude: null,
    pressure: null,
    force: null,
    loadRaw: null,
    loadFresh: false,
    ax: null,
    ay: null,
    az: null,
    gx: null,
    gy: null,
    gz: null,
    qW: null,
    qX: null,
    qY: null,
    qZ: null,
    simulated: false,
};

// Jeden BleManager na całą aplikację - kolejne instancje hooka nie tworzą nowych managerów
let sharedManager: BleManager | null = null;
const getBleManager = (): BleManager => {
    if (!sharedManager) {
        sharedManager = new BleManager();
    }
    return sharedManager;
};

// Jak często dane "na żywo" trafiają do stanu Reacta (czujnik nadaje znacznie częściej)
const UI_REFRESH_INTERVAL_MS = 100;
const ACK_TIMEOUT_MS = 3000;
// Koniec sesji przychodzi po wszystkich próbkach, które czekają u wspinacza na zasięg
const STOP_TIMEOUT_MS = 10000;
// Tyle ciszy w trakcie pobierania oznacza, że trzeba je przerwać
const DOWNLOAD_STALL_MS = 8000;
const MAX_LIVE_DETECTIONS = 20;
const KEEP_AWAKE_TAG = "ropesync-recording";

type SessionMessage = Extract<DeviceMessage, { type: "session" }>;

interface ActiveDownload {
    plan: DownloadPlan;
    // Pobranie uruchomione samoczynnie (po zakończeniu sesji, po ponownym połączeniu)
    auto: boolean;
    started: boolean;
    totalSamples: number;
    interrupted: boolean;
    lastDataMs: number;
}

const formatDuration = (ms: number) => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

// Podsumowanie sesji pobrane z urządzenia (GETSUM) - firmware 2.1+
export interface DeviceSummary {
    header: DeviceSummaryHeader;
    events: DeviceEventParams[];
    profile: [number, number][]; // [sekunda, wysokość m]
}

interface SummaryDownload {
    uid: string;
    header: DeviceSummaryHeader | null;
    events: DeviceEventParams[];
    profile: [number, number][];
    lastDataMs: number;
    resolve: (result: DeviceSummary | null, error?: string) => void;
}

type MessageWaiter = {
    predicate: (message: DeviceMessage) => boolean;
    resolve: (message: DeviceMessage | null) => void;
    timer: ReturnType<typeof setTimeout>;
};

// liveData: false - widok bez danych na żywo (zwykły użytkownik). Bez tego stan czujników jest
// przepisywany 10 razy na sekundę i cały ekran (razem z otwartymi formularzami) ciągle się przerysowuje.
// summaryMode: true - zwykły tryb urządzenia (MODE:USER): urządzenie samo liczy parametry przejścia,
// telefon nie nagrywa próbek, tylko pobiera podsumowanie (GETSUM). false - tryb deweloperski (MODE:DEV).
export const useBLE = ({ liveData = true, summaryMode = false }: { liveData?: boolean; summaryMode?: boolean } = {}) => {
    const manager = getBleManager();
    const db = useSQLiteContext();
    const recorder = getSessionRecorder(db);
    const queryClient = useQueryClient();
    const { currentUserId } = useAuth();

    const [isScanning, setIsScanning] = useState(false);
    const [connectedDevice, setConnectedDevice] = useState<Device | null>(null);
    const [sensorData, setSensorData] = useState<SensorData>(EMPTY_SENSOR_DATA);
    const [updateRate, setUpdateRate] = useState(0);
    const [deviceRateHz, setDeviceRateHz] = useState<number | null>(null);
    const [mtu, setMtu] = useState<number | null>(null);
    const [invalidPackets, setInvalidPackets] = useState(0);
    const [firmware, setFirmware] = useState<string | null>(null);

    // --- Synchronizacja (dane z pamięci ESP) ---
    const [isSyncing, setIsSyncing] = useState(false);
    const [syncProgress, setSyncProgress] = useState(0);
    const syncTotalRef = useRef(0);
    const syncReceivedRef = useRef(0);

    // --- Urządzenie asekurującego ---
    const [climberLinked, setClimberLinked] = useState<boolean | null>(null); // null = starszy firmware
    const [detections, setDetections] = useState<Detection[]>([]);
    const [deviceSessions, setDeviceSessions] = useState<DeviceSession[] | null>(null);
    const [downloadingUid, setDownloadingUid] = useState<string | null>(null);
    const deviceSessionRef = useRef<SessionMessage | null>(null);
    const incomingSessionsRef = useRef<DeviceSession[]>([]);
    const downloadRef = useRef<ActiveDownload | null>(null);
    // Trwające zamykanie pobierania - nowa sesja musi na nie poczekać
    const closingRef = useRef<Promise<unknown>>(Promise.resolve());
    // Sesje już raz uzupełniane w tym połączeniu - bez zapętlenia, gdy danych brakuje także w urządzeniu
    const autoDownloadedRef = useRef<Set<string>>(new Set());

    // --- Tryb podsumowań (firmware 2.1+, MODE:USER) ---
    // null = jeszcze nie wiadomo / starszy firmware bez MODE (wtedy dotychczasowe pobieranie próbek)
    const [summarySupported, setSummarySupported] = useState<boolean | null>(null);
    const summaryActiveRef = useRef(false);
    // Przejście trwające w urządzeniu (w trybie podsumowań telefon go nie nagrywa)
    const [activeDeviceSession, setActiveDeviceSession] = useState<{ uid: string; startedAtMs: number } | null>(null);
    const summaryDownloadRef = useRef<SummaryDownload | null>(null);

    // --- Nagrywanie ---
    const [recorderStats, setRecorderStats] = useState<RecorderStats>(recorder.getStats());
    const [isRecordingBusy, setIsRecordingBusy] = useState(false);

    // Ostatni odczyt trzymamy w refie, a do stanu przepisujemy go z ograniczoną częstotliwością
    const latestSensorRef = useRef<SensorData | null>(null);
    const sampleCountRef = useRef(0);
    const invalidPacketsRef = useRef(0);
    const connectedDeviceRef = useRef<Device | null>(null);
    const monitorSubscriptionRef = useRef<{ remove: () => void } | null>(null);
    const disconnectSubscriptionRef = useRef<{ remove: () => void } | null>(null);
    const scanTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
    const waitersRef = useRef<MessageWaiter[]>([]);
    const pendingLiveStartRef = useRef(false);
    const mtuRef = useRef<number | null>(null);
    const firmwareRef = useRef<string | null>(null);
    // Ostatnie odniesienie z ESP (CAL) - do podglądu wysokości i siły na żywo
    const calibrationRef = useRef<Calibration | null>(null);
    const userIdRef = useRef<number | null>(null);

    useEffect(() => {
        userIdRef.current = currentUserId ? Number(currentUserId) : null;
    }, [currentUserId]);

    useEffect(() => recorder.subscribe(setRecorderStats), [recorder]);

    const usesSummaries = summaryMode && summarySupported === true;
    const isRecording = usesSummaries
        ? activeDeviceSession !== null
        : recorderStats.sessionId !== null && recorderStats.mode === "live";
    // Początek trwającego przejścia (licznik czasu w widoku)
    const activeStartedAtMs = usesSummaries ? activeDeviceSession?.startedAtMs ?? null : recorderStats.startedAtMs;

    // Ekran nie gaśnie podczas nagrania i synchronizacji (Android ogranicza aplikacje w tle)
    useEffect(() => {
        if (isRecording || isSyncing) {
            activateKeepAwakeAsync(KEEP_AWAKE_TAG).catch(() => undefined);
            return () => {
                deactivateKeepAwake(KEEP_AWAKE_TAG).catch(() => undefined);
            };
        }
    }, [isRecording, isSyncing]);

    useEffect(() => {
        if (!connectedDevice || !liveData) return;
        const uiInterval = setInterval(() => {
            if (latestSensorRef.current) {
                setSensorData(latestSensorRef.current);
                latestSensorRef.current = null;
            }
        }, UI_REFRESH_INTERVAL_MS);
        const rateInterval = setInterval(() => {
            setUpdateRate(sampleCountRef.current);
            sampleCountRef.current = 0;
            setInvalidPackets(invalidPacketsRef.current);
        }, 1000);
        return () => {
            clearInterval(uiInterval);
            clearInterval(rateInterval);
        };
    }, [connectedDevice, liveData]);

    const refreshSessions = useCallback(() => {
        queryClient.invalidateQueries({ queryKey: RECORDING_SESSIONS_QUERY_KEY });
    }, [queryClient]);

    // --- Oczekiwanie na odpowiedzi tekstowe z ESP (ACK) ---

    const waitForMessage = (
        predicate: (message: DeviceMessage) => boolean,
        timeoutMs = ACK_TIMEOUT_MS,
    ): Promise<DeviceMessage | null> =>
        new Promise((resolve) => {
            const waiter: MessageWaiter = {
                predicate,
                resolve,
                timer: setTimeout(() => {
                    waitersRef.current = waitersRef.current.filter((w) => w !== waiter);
                    resolve(null);
                }, timeoutMs),
            };
            waitersRef.current.push(waiter);
        });

    const resolveWaiters = (message: DeviceMessage) => {
        const matching = waitersRef.current.filter((w) => w.predicate(message));
        if (matching.length === 0) return;
        waitersRef.current = waitersRef.current.filter((w) => !matching.includes(w));
        for (const waiter of matching) {
            clearTimeout(waiter.timer);
            waiter.resolve(message);
        }
    };

    // --- Sesje urządzenia asekurującego ---

    // Sesję zaczyna przycisk albo aplikacja - w obu przypadkach urządzenie przysyła SESSION
    const beginDeviceSession = async (message: SessionMessage) => {
        if (recorder.isRecording) {
            if (recorder.activeDeviceUid === message.uid && recorder.activeMode === "live") return;
            // Np. przycisk wciśnięty w trakcie pobierania starszej sesji
            if (recorder.activeMode === "sync") {
                await abortDownload();
                await closingRef.current;
            } else await recorder.stop({ aborted: true });
        }
        setDetections([]);
        const options = {
            mode: "live" as const,
            userId: userIdRef.current,
            firmware: message.firmware,
            sampleRateHz: message.sampleRateHz,
            mtu: mtuRef.current,
            sessionTag: message.sessionTag,
            deviceUid: message.uid,
        };
        try {
            if (message.isNew) {
                // start() zakłada sesję synchronicznie - pierwsza próbka przychodzi zaraz po SESSION
                await recorder.start(options);
            } else {
                const sessionId = await recorder.resume({ ...options, startedAtMs: message.startUnixMs });
                const saved = await getSessionDetections(db, sessionId);
                setDetections(
                    saved
                        .map((d) => ({
                            nr: d.nr,
                            label: d.etykieta,
                            tStartMs: d.t_start_ms,
                            tEndMs: d.t_end_ms,
                            confidence: d.pewnosc,
                            sound: d.dzwiek === 1,
                        }))
                        .reverse()
                        .slice(0, MAX_LIVE_DETECTIONS),
                );
                // CAL mógł przyjść, zanim baza odpowiedziała
                const cal = calibrationRef.current;
                if (cal && recorder.acceptsSessionTag(cal.sessionTag)) recorder.setCalibration(cal, Date.now());
            }
            refreshSessions();
        } catch (error) {
            console.error("Nie udało się założyć sesji:", error);
            Alert.alert("Błąd", "Nie udało się rozpocząć zapisu sesji w telefonie. Urządzenie zapisuje ją u siebie.");
        }
    };

    const finishLiveSession = async (message: Extract<DeviceMessage, { type: "ackStop" }>) => {
        if (recorder.activeMode !== "live") return;
        const uid = recorder.activeDeviceUid;
        deviceSessionRef.current = null;
        try {
            await recorder.stop({ deviceSentSamples: message.sentSamples, deviceOverruns: message.overruns });
        } catch (error) {
            console.error("Błąd zatrzymywania nagrania:", error);
            Alert.alert("Błąd", "Nie udało się poprawnie zakończyć sesji.");
        }
        refreshSessions();
        // Uzupełnia próbki zgubione w BLE oraz komplet zdarzeń i wyników modelu
        if (uid) await downloadDeviceSession(uid, true);
    };

    const downloadDeviceSession = async (uid: string, auto = false) => {
        if (!connectedDeviceRef.current || recorder.isRecording || downloadRef.current) return;
        if (auto) autoDownloadedRef.current.add(uid);
        const download: ActiveDownload = {
            plan: { uid, localId: null, fromSeq: 0, clockOffsetMs: null, storedBefore: 0 },
            auto,
            started: false,
            totalSamples: 0,
            interrupted: false,
            lastDataMs: Date.now(),
        };
        downloadRef.current = download;
        setDownloadingUid(uid);
        setSyncProgress(0);
        try {
            download.plan = await recorder.planDownload(uid);
            download.lastDataMs = Date.now();
            if (!(await sendData(`GET:${uid}:${download.plan.fromSeq}`, { silent: auto }))) await abortDownload();
        } catch (error) {
            console.error("Błąd pobierania sesji:", error);
            await abortDownload();
        }
    };

    // Przerwane pobieranie: zostaje to, co doszło; następnym razem zaczniemy od pierwszego braku
    const abortDownload = async () => {
        const download = downloadRef.current;
        downloadRef.current = null;
        setDownloadingUid(null);
        setIsSyncing(false);
        if (download?.started) {
            closingRef.current = recorder
                .finishDownload({ totalSamples: download.totalSamples, interrupted: true })
                .catch((error) => console.error("Błąd zamykania pobierania:", error));
            await closingRef.current;
            refreshSessions();
        }
    };

    const finishDownload = async (uid: string) => {
        const download = downloadRef.current;
        if (!download || download.plan.uid !== uid) return;
        downloadRef.current = null;
        setDownloadingUid(null);
        setIsSyncing(false);
        setSyncProgress(100);
        try {
            const closing = recorder.finishDownload({
                totalSamples: download.totalSamples,
                interrupted: download.interrupted,
            });
            closingRef.current = closing.catch(() => undefined);
            const result = await closing;
            refreshSessions();
            if (!result) return;
            // Ramki mogły zginąć także teraz: ponawiamy, dopóki przybywa próbek
            if (result.missing > 0 && result.stored > download.plan.storedBefore) {
                await downloadDeviceSession(uid, download.auto);
                return;
            }
            await sendData(`DONE:${uid}`, { silent: true });

            const found = await getSessionDetections(db, result.sessionId);
            const counts = new Map<string, number>();
            for (const d of found) counts.set(d.etykieta, (counts.get(d.etykieta) ?? 0) + 1);
            const summary = [...counts].map(([label, n]) => `${detectionName(label)}: ${n}`).join("\n");
            Alert.alert(
                "Sesja zapisana w telefonie",
                `Czas: ${formatDuration((result.stored + result.missing) * 50)}\n` +
                    `Próbki: ${result.stored} z ${result.stored + result.missing}\n\n` +
                    (summary || "Model nie wykrył żadnych zdarzeń."),
            );
        } catch (error) {
            console.error("Błąd zapisu pobranej sesji:", error);
            Alert.alert("Błąd", "Nie udało się zapisać pobranej sesji. Dane zostają w urządzeniu.");
        }
        await sendData("LIST", { silent: true });
    };

    // Po połączeniu: dokończ sesje, które telefon zaczął zapisywać, a stracił łączność
    const completeInterruptedSessions = async (sessions: DeviceSession[]) => {
        if (summaryActiveRef.current) return; // telefon nie nagrywał próbek - nie ma czego uzupełniać
        for (const session of sessions) {
            if (session.downloaded || autoDownloadedRef.current.has(session.uid)) continue;
            if (recorder.isRecording || downloadRef.current) return;
            if (!(await getSessionByDeviceUid(db, session.uid))) continue;
            await downloadDeviceSession(session.uid, true);
            return; // po zakończeniu przyjdzie nowa lista
        }
    };

    // --- Podsumowania sesji (firmware 2.1+) ---

    const finishSummaryDownload = (result: DeviceSummary | null, error?: string) => {
        const download = summaryDownloadRef.current;
        if (!download) return;
        summaryDownloadRef.current = null;
        setDownloadingUid(null);
        download.resolve(result, error);
    };

    // Pobiera podsumowanie przejścia (kilka KB zamiast tysięcy próbek). null = nie udało się.
    const downloadSummary = (uid: string): Promise<{ summary: DeviceSummary | null; error?: string }> =>
        new Promise((resolve) => {
            if (!connectedDeviceRef.current || summaryDownloadRef.current || downloadRef.current) {
                resolve({ summary: null, error: "BUSY_PHONE" });
                return;
            }
            summaryDownloadRef.current = {
                uid,
                header: null,
                events: [],
                profile: [],
                lastDataMs: Date.now(),
                resolve: (summary, error) => resolve({ summary, error }),
            };
            setDownloadingUid(uid);
            void sendData(`GETSUM:${uid}`, { silent: true }).then((sent) => {
                if (!sent) finishSummaryDownload(null, "SEND");
            });
        });

    // Telefon zapisał przejście - urządzenie oznacza sesję jako pobraną (usunie ją, gdy zabraknie miejsca)
    const markSessionSaved = async (uid: string) => {
        await sendData(`DONE:${uid}`, { silent: true });
        await sendData("LIST", { silent: true });
    };

    // Przejście odrzucone w aplikacji - usuwamy je z pamięci urządzenia. false = urządzenie nie potwierdziło.
    const deleteDeviceSession = async (uid: string): Promise<boolean> => {
        const ackPromise = waitForMessage(
            (m) => (m.type === "ackDel" && m.uid === uid) || (m.type === "error" && (m.code === "NOT_FOUND" || m.code === "BUSY")),
        );
        if (!(await sendData(`DEL:${uid}`, { silent: true }))) return false;
        const ack = await ackPromise;
        await sendData("LIST", { silent: true });
        // NOT_FOUND: sesji już nie ma - cel osiągnięty
        return ack?.type === "ackDel" || (ack?.type === "error" && ack.code === "NOT_FOUND");
    };

    useEffect(() => {
        if (!downloadingUid) return;
        const timer = setInterval(() => {
            const summaryDownload = summaryDownloadRef.current;
            if (summaryDownload) {
                if (Date.now() - summaryDownload.lastDataMs >= DOWNLOAD_STALL_MS) finishSummaryDownload(null, "TIMEOUT");
                return;
            }
            const download = downloadRef.current;
            if (!download || Date.now() - download.lastDataMs < DOWNLOAD_STALL_MS) return;
            abortDownload();
            Alert.alert("Pobieranie przerwane", "Urządzenie przestało odpowiadać. Spróbuj ponownie.");
        }, 1000);
        return () => clearInterval(timer);
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [downloadingUid]);

    // --- Obsługa ramek z ESP ---

    const handleMessage = (message: DeviceMessage) => {
        switch (message.type) {
            case "ackStart":
                setDeviceRateHz(message.sampleRateHz);
                firmwareRef.current = message.firmware;
                setFirmware(message.firmware);
                if (deviceSessionRef.current?.sessionTag === message.sessionTag) break; // założona przy SESSION
                // Starszy firmware (bez SESSION). Sesję zakładamy TU, synchronicznie: pierwsza ramka nowej sesji przychodzi zaraz po ACK
                if (pendingLiveStartRef.current && !recorder.isRecording) {
                    pendingLiveStartRef.current = false;
                    recorder
                        .start({
                            mode: "live",
                            userId: userIdRef.current,
                            firmware: message.firmware,
                            sampleRateHz: message.sampleRateHz,
                            mtu: mtuRef.current,
                            sessionTag: message.sessionTag,
                        })
                        .then(refreshSessions)
                        .catch((error) => {
                            console.error("Nie udało się założyć sesji:", error);
                            Alert.alert("Błąd", "Nie udało się rozpocząć zapisu sesji.");
                        });
                }
                break;
            case "session":
                deviceSessionRef.current = message;
                pendingLiveStartRef.current = false;
                if (summaryActiveRef.current) {
                    // Urządzenie zapisuje przejście samo - telefon tylko pokazuje, że trwa
                    if (message.isNew) setDetections([]);
                    setActiveDeviceSession({
                        uid: message.uid,
                        startedAtMs: message.isNew ? Date.now() : message.startUnixMs ?? Date.now(),
                    });
                    break;
                }
                void beginDeviceSession(message);
                break;
            case "ackStop":
                if (summaryActiveRef.current) {
                    deviceSessionRef.current = null;
                    setActiveDeviceSession(null);
                    void sendData("LIST", { silent: true });
                    break;
                }
                void finishLiveSession(message);
                break;
            case "ackMode":
                summaryActiveRef.current = summaryMode && !message.developer;
                setSummarySupported(true);
                break;
            case "summary": {
                const download = summaryDownloadRef.current;
                if (download && download.uid === message.summary.uid) {
                    download.header = message.summary;
                    download.lastDataMs = Date.now();
                }
                break;
            }
            case "eventParams": {
                const download = summaryDownloadRef.current;
                if (download && download.uid === message.uid) {
                    download.events.push(message.event);
                    download.lastDataMs = Date.now();
                }
                break;
            }
            case "profile": {
                const download = summaryDownloadRef.current;
                if (download && download.uid === message.uid) {
                    message.heightsM.forEach((h, i) => {
                        if (h !== null) download.profile.push([message.firstSecond + i, h]);
                    });
                    download.lastDataMs = Date.now();
                }
                break;
            }
            case "link":
                setClimberLinked(message.connected);
                break;
            case "detection": {
                const { detection } = message;
                if (recorder.isRecording && recorder.acceptsSessionTag(message.sessionTag)) {
                    recorder.addDetection(detection);
                }
                if (downloadRef.current) downloadRef.current.lastDataMs = Date.now();
                else {
                    setDetections((previous) =>
                        [detection, ...previous.filter((d) => d.nr !== detection.nr)]
                            .sort((a, b) => b.nr - a.nr)
                            .slice(0, MAX_LIVE_DETECTIONS),
                    );
                }
                break;
            }
            case "deviceSession":
                incomingSessionsRef.current.push(message.session);
                break;
            case "deviceSessionsEnd": {
                const sessions = incomingSessionsRef.current.reverse(); // najnowsze na górze
                incomingSessionsRef.current = [];
                setDeviceSessions(sessions);
                void completeInterruptedSessions(sessions);
                break;
            }
            case "error":
                if (summaryDownloadRef.current && (message.code === "NOT_FOUND" || message.code === "BUSY")) {
                    finishSummaryDownload(null, message.code);
                } else if (message.code === "NOT_FOUND" || message.code === "BUSY") {
                    const manual = downloadRef.current?.auto === false;
                    void abortDownload();
                    if (manual) {
                        Alert.alert(
                            "Nie pobrano sesji",
                            message.code === "BUSY"
                                ? "Trwa wspinanie. Pobierz sesję po jego zakończeniu."
                                : "Tej sesji nie ma już w pamięci urządzenia.",
                        );
                    }
                } else if (message.code === "NO_CLIMBER") {
                    Alert.alert(
                        "Brak łączności ze wspinaczem",
                        "Urządzenie asekurującego nie widzi urządzenia wspinacza. Sprawdź, czy jest włączone i w zasięgu.",
                    );
                }
                break;
            case "ackRate":
                setDeviceRateHz(message.sampleRateHz);
                break;
            case "info":
                setDeviceRateHz(message.sampleRateHz);
                firmwareRef.current = message.firmware;
                setFirmware(message.firmware);
                break;
            case "cal":
                // Przychodzi zaraz po ACK:START / ACK:TARE / META, przed próbkami, których dotyczy
                calibrationRef.current = message.calibration;
                if (recorder.isRecording && recorder.acceptsSessionTag(message.calibration.sessionTag)) {
                    recorder.setCalibration(message.calibration, Date.now());
                }
                break;
            case "meta":
                if (message.uid) {
                    const download = downloadRef.current;
                    if (!download || download.plan.uid !== message.uid || recorder.isRecording) break;
                    download.started = true;
                    download.totalSamples = message.totalRecords;
                    download.interrupted = message.interrupted;
                    download.lastDataMs = Date.now();
                    syncTotalRef.current = message.totalRecords;
                    syncReceivedRef.current = download.plan.fromSeq;
                    setIsSyncing(true);
                    recorder
                        .startDownload(download.plan, {
                            userId: userIdRef.current,
                            firmware: message.firmware,
                            sampleRateHz: message.sampleRateHz,
                            mtu: mtuRef.current,
                            sessionTag: message.sessionTag ?? 0,
                            expectedTotal: message.totalRecords,
                            startedAtMs: message.startUnixMs,
                        })
                        .catch((error) => {
                            console.error("Nie udało się założyć pobieranej sesji:", error);
                            void abortDownload();
                        });
                    break;
                }
                syncTotalRef.current = message.totalRecords;
                syncReceivedRef.current = 0;
                setIsSyncing(true);
                setSyncProgress(0);
                if (!recorder.isRecording) {
                    recorder
                        .start({
                            mode: "sync",
                            userId: userIdRef.current,
                            // Wersję firmware zna tylko ACK:START - przy synchronizacji bez wcześniejszej sesji brak
                            firmware: firmwareRef.current,
                            sampleRateHz: null,
                            mtu: mtuRef.current,
                            sessionTag: null,
                            expectedTotal: message.totalRecords,
                        })
                        .then(refreshSessions)
                        .catch((error) => console.error("Nie udało się założyć sesji synchronizacji:", error));
                }
                break;
            case "end": {
                const summaryDownload = summaryDownloadRef.current;
                if (summaryDownload && message.uid === summaryDownload.uid) {
                    finishSummaryDownload(
                        summaryDownload.header
                            ? { header: summaryDownload.header, events: summaryDownload.events, profile: summaryDownload.profile }
                            : null,
                        summaryDownload.header ? undefined : "NO_SUMMARY",
                    );
                    break;
                }
                if (message.uid) {
                    void finishDownload(message.uid);
                    break;
                }
                const total = syncTotalRef.current;
                const received = syncReceivedRef.current;
                setIsSyncing(false);
                setSyncProgress(100);
                if (recorder.activeMode === "sync") {
                    recorder
                        .stop({ deviceSentSamples: total })
                        .then(refreshSessions)
                        .catch((error) => console.error("Błąd zamykania sesji synchronizacji:", error));
                }
                Alert.alert(
                    "Synchronizacja zakończona",
                    `Odebrano ${received} z ${total} rekordów${received < total ? ` (brakuje ${total - received})` : ""}.`,
                );
                break;
            }
        }
        resolveWaiters(message);
    };

    const handleNotification = (base64Value: string, rxMs: number) => {
        const parsed = parseNotification(new Uint8Array(base64ToArrayBuffer(base64Value)));

        if (parsed.kind === "text") {
            handleMessage(parsed.message);
            return;
        }

        if (parsed.kind === "invalid") {
            invalidPacketsRef.current++;
            recorder.reportInvalidPacket();
            if (invalidPacketsRef.current <= 3) {
                console.warn(`Odrzucona ramka BLE: ${parsed.reason}`);
            }
            return;
        }

        if (parsed.kind === "predictions") {
            if (downloadRef.current) downloadRef.current.lastDataMs = Date.now();
            if (recorder.isRecording && recorder.acceptsSessionTag(parsed.sessionTag)) {
                recorder.addPredictions(parsed.predictions);
            }
            return;
        }

        const { samples } = parsed;
        if (samples.length === 0) return;

        if (parsed.packetType === "sync") {
            syncReceivedRef.current += samples.length;
            if (downloadRef.current) downloadRef.current.lastDataMs = Date.now();
            if (recorder.activeMode === "sync") {
                recorder.addSamples(samples, rxMs);
            }
            const total = syncTotalRef.current;
            if (total > 0) {
                const percent = Math.min(100, Math.floor((syncReceivedRef.current / total) * 100));
                setSyncProgress((previous) => (percent !== previous ? percent : previous));
            }
            return;
        }

        sampleCountRef.current += samples.length;
        const last = samples[samples.length - 1];
        const derived = deriveSample(last, calibrationRef.current);
        latestSensorRef.current = {
            seq: last.seq,
            status: last.status,
            altitude: derived.altRelM,
            pressure: last.pressurePa === null ? null : last.pressurePa / 100,
            force: derived.forceN,
            loadRaw: last.loadRaw,
            loadFresh: (last.status & STATUS.LOAD_FRESH) !== 0,
            ax: last.ax,
            ay: last.ay,
            az: last.az,
            gx: last.gx,
            gy: last.gy,
            gz: last.gz,
            qW: last.qw,
            qX: last.qx,
            qY: last.qy,
            qZ: last.qz,
            simulated: (last.status & STATUS.SIMULATED) !== 0,
        };

        if (recorder.activeMode === "live" && recorder.acceptsSessionTag(parsed.sessionTag)) {
            recorder.addSamples(samples, rxMs);
        }
    };

    const cleanupConnection = () => {
        monitorSubscriptionRef.current?.remove();
        monitorSubscriptionRef.current = null;
        disconnectSubscriptionRef.current?.remove();
        disconnectSubscriptionRef.current = null;
        latestSensorRef.current = null;
        connectedDeviceRef.current = null;
        pendingLiveStartRef.current = false;
        for (const waiter of waitersRef.current) {
            clearTimeout(waiter.timer);
            waiter.resolve(null);
        }
        waitersRef.current = [];
        setConnectedDevice(null);
        setUpdateRate(0);
        setIsSyncing(false);
        setDeviceRateHz(null);
        setFirmware(null);
        calibrationRef.current = null;
        deviceSessionRef.current = null;
        incomingSessionsRef.current = [];
        autoDownloadedRef.current = new Set();
        setClimberLinked(null);
        setDeviceSessions(null);
        setDetections([]);
        setActiveDeviceSession(null);
        setSummarySupported(null);
        summaryActiveRef.current = false;
        if (summaryDownloadRef.current) finishSummaryDownload(null, "DISCONNECTED");
    };

    // Przerwane połączenie: zamykamy otwartą sesję jako przerwaną (zapisane dane zostają)
    const abortActiveSession = () => {
        if (downloadRef.current) {
            void abortDownload();
            return;
        }
        if (!recorder.isRecording) return;
        recorder
            .stop({ aborted: true })
            .then(refreshSessions)
            .catch((error) => console.error("Błąd zamykania przerwanej sesji:", error));
    };

    useEffect(() => {
        // Połączenie, które przeżyło poprzednią instancję hooka (np. przeładowanie aplikacji),
        // jest niewidoczne dla tego ekranu, a urządzenie uważa telefon za podłączony - zrywamy je
        manager
            .connectedDevices([BLE_SERVICE_UUID])
            .then((devices) =>
                Promise.all(
                    devices
                        .filter((d) => d.id !== connectedDeviceRef.current?.id)
                        .map((d) => manager.cancelDeviceConnection(d.id).catch(() => undefined)),
                ),
            )
            .catch(() => undefined);

        return () => {
            // Ekran znika (wylogowanie, zmiana widoku konta) - połączenie musi zniknąć razem z nim,
            // inaczej urządzenie asekurującego nadal widzi podłączony telefon
            const device = connectedDeviceRef.current;
            if (device) {
                manager.cancelDeviceConnection(device.id).catch(() => undefined);
                connectedDeviceRef.current = null;
            }
            manager.stopDeviceScan();
            if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
            monitorSubscriptionRef.current?.remove();
            monitorSubscriptionRef.current = null;
            disconnectSubscriptionRef.current?.remove();
            disconnectSubscriptionRef.current = null;
            // Bez ekranu urządzenia nikt nie odbiera próbek - nagranie trzeba zamknąć
            if (recorder.isRecording) {
                recorder.stop({ aborted: true }).catch(() => undefined);
            }
        };
    }, [manager, recorder]);

    const startStreamingData = (device: Device) => {
        monitorSubscriptionRef.current?.remove();
        monitorSubscriptionRef.current = device.monitorCharacteristicForService(
            BLE_SERVICE_UUID,
            BLE_CHARACTERISTIC_UUID,
            (error, characteristic) => {
                if (error) {
                    // errorCode 2 = operacja anulowana (np. przy własnym rozłączeniu)
                    if (error.errorCode !== 2) {
                        console.warn("Błąd odbioru BLE:", error.message);
                    }
                    return;
                }
                if (characteristic?.value) {
                    handleNotification(characteristic.value, Date.now());
                }
            },
        );
    };

    const connectToDevice = async (device: Device) => {
        try {
            const connected = await device.connect();

            // Największa ramka (SYNC, 4 próbki) ma 152 B - potrzebne MTU >= 155
            const withMtu = await manager.requestMTUForDevice(connected.id, 512);
            mtuRef.current = withMtu.mtu ?? null;
            setMtu(mtuRef.current);

            if (Platform.OS === "android") {
                // Krótszy interwał połączenia = większa przepustowość (kosztem baterii)
                await manager
                    .requestConnectionPriorityForDevice(connected.id, ConnectionPriority.High)
                    .catch(() => undefined);
            }

            const discovered = await connected.discoverAllServicesAndCharacteristics();
            connectedDeviceRef.current = discovered;
            setConnectedDevice(discovered);

            sampleCountRef.current = 0;
            invalidPacketsRef.current = 0;
            setInvalidPackets(0);
            setUpdateRate(0);

            disconnectSubscriptionRef.current?.remove();
            disconnectSubscriptionRef.current = manager.onDeviceDisconnected(discovered.id, () => {
                const wasRecording = recorder.activeMode === "live" || (summaryActiveRef.current && deviceSessionRef.current !== null);
                const onDevice = recorder.activeDeviceUid !== null || summaryActiveRef.current;
                abortActiveSession();
                cleanupConnection();
                if (wasRecording) {
                    Alert.alert(
                        "Połączenie przerwane",
                        onDevice
                            ? "Urządzenie dalej analizuje i zapisuje wspinanie. Połącz się ponownie, a aplikacja uzupełni brakujące dane."
                            : "Sesja została zamknięta jako przerwana. Zapisane próbki są dostępne na liście sesji.",
                    );
                }
            });

            startStreamingData(discovered);
            // Wersja firmware, częstotliwość i odniesienie do podglądu (starszy firmware nie odpowie)
            // Najpierw data: urządzenie nie ma własnego zegara
            await sendData(`TIME:${Date.now()}`, { silent: true });
            // Tryb urządzenia według konta: zwykły (podsumowania) albo deweloperski (surowe próbki).
            // Firmware starszy niż 2.1 nie odpowie - zostaje dotychczasowe pobieranie próbek.
            const modeAck = waitForMessage((m) => m.type === "ackMode");
            await sendData(summaryMode ? "MODE:USER" : "MODE:DEV", { silent: true });
            if (!(await modeAck)) {
                summaryActiveRef.current = false;
                setSummarySupported(false);
            }
            await sendData("INFO", { silent: true });
            await sendData("LIST", { silent: true });

            if (mtuRef.current !== null && mtuRef.current < REQUIRED_MTU) {
                Alert.alert(
                    "Za małe MTU",
                    `Wynegocjowano MTU ${mtuRef.current}, a ramki wymagają co najmniej ${REQUIRED_MTU}. Dane będą odrzucane.`,
                );
            }
        } catch (e) {
            console.error("Błąd łączenia:", e);
            Alert.alert("Błąd", "Nie udało się połączyć z urządzeniem.");
        }
    };

    const scanForPeripherals = async () => {
        const hasPermissions = await requestAndroid31Permissions();
        if (!hasPermissions) {
            Alert.alert("Błąd", "Brak uprawnień Bluetooth");
            return;
        }

        const btState = await manager.state();
        if (btState !== "PoweredOn") {
            Alert.alert("Błąd", "Włącz Bluetooth w telefonie!");
            return;
        }

        setIsScanning(true);
        manager.startDeviceScan(null, null, (error, device) => {
            if (error) {
                console.error(error.message);
                setIsScanning(false);
                return;
            }

            if (device && device.name === BLE_TARGET_NAME) {
                manager.stopDeviceScan();
                if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
                setIsScanning(false);
                connectToDevice(device);
            }
        });

        if (scanTimeoutRef.current) clearTimeout(scanTimeoutRef.current);
        scanTimeoutRef.current = setTimeout(() => {
            manager.stopDeviceScan();
            setIsScanning(false);
        }, 10000);
    };

    const sendData = async (text: string, options: { silent?: boolean } = {}): Promise<boolean> => {
        const device = connectedDeviceRef.current;
        if (!device) return false;
        try {
            await device.writeCharacteristicWithResponseForService(
                BLE_SERVICE_UUID,
                BLE_CHARACTERISTIC_UUID,
                encodeToBase64(text),
            );
            return true;
        } catch (error) {
            if (options.silent) {
                console.warn(`Nie udało się wysłać ${text}:`, error);
                return false;
            }
            console.error("Błąd wysyłania komendy:", error);
            Alert.alert("Błąd", "Nie udało się wysłać polecenia do ESP.");
            return false;
        }
    };

    // --- Nagrywanie sesji na żywo ---

    const startRecording = async () => {
        if (!connectedDeviceRef.current || recorder.isRecording || isSyncing || downloadRef.current) return;
        if (summaryActiveRef.current && (deviceSessionRef.current || summaryDownloadRef.current)) return;
        setIsRecordingBusy(true);
        try {
            // W trybie podsumowań telefon nie zakłada własnego nagrania
            pendingLiveStartRef.current = !summaryActiveRef.current;
            const ackPromise = waitForMessage(
                (m) => m.type === "ackStart" || (m.type === "error" && m.code === "NO_CLIMBER"),
            );
            if (!(await sendData("START"))) {
                pendingLiveStartRef.current = false;
                return;
            }
            const ack = await ackPromise;
            if (ack?.type === "error") pendingLiveStartRef.current = false; // komunikat pokazał handleMessage
            if (!ack) {
                pendingLiveStartRef.current = false;
                Alert.alert(
                    "Brak odpowiedzi",
                    "ESP nie potwierdziło rozpoczęcia sesji. Sprawdź, czy wgrany jest aktualny firmware.",
                );
            }
        } finally {
            setIsRecordingBusy(false);
        }
    };

    const stopRecording = async () => {
        if (recorder.activeMode !== "live" && !(summaryActiveRef.current && deviceSessionRef.current)) return;
        setIsRecordingBusy(true);
        try {
            // Sesję zamyka finishLiveSession po ACK:STOP - tak samo jak po wciśnięciu przycisku
            const ackPromise = waitForMessage((m) => m.type === "ackStop", STOP_TIMEOUT_MS);
            if (!(await sendData("STOP"))) return;
            if (!(await ackPromise)) {
                Alert.alert(
                    "Brak potwierdzenia",
                    "Urządzenie jeszcze nie zakończyło sesji. Jeśli wspinacz wróci w zasięg, zakończy się sama; możesz też spróbować ponownie.",
                );
            }
        } finally {
            setIsRecordingBusy(false);
        }
    };

    // Częstotliwość próbkowania ESP (test przepustowości). Tylko poza nagraniem.
    const setSampleRate = async (hz: number) => {
        if (recorder.isRecording) return;
        const ackPromise = waitForMessage((m) => m.type === "ackRate");
        if (await sendData(`RATE:${hz}`)) {
            await ackPromise;
        }
    };

    const resetAltitude = () => {
        sendData("TARE");
    };

    // Wysyłka danych zapisanych w pamięci ESP (tryb SYNC)
    const triggerSync = async () => {
        if (!connectedDeviceRef.current) return;
        if (recorder.isRecording) {
            Alert.alert("Trwa nagrywanie", "Zakończ nagrywanie sesji przed synchronizacją.");
            return;
        }
        await sendData("SYNC");
    };

    const disconnectFromDevice = async () => {
        const device = connectedDeviceRef.current;
        if (!device) return;

        // Rozłączenie nie kończy sesji trwającej w urządzeniu asekurującego - uzupełni ją następne
        // połączenie. Starszy firmware bez telefonu nic nie zapisuje, więc tam ją kończymy.
        if (recorder.activeMode === "live" && recorder.activeDeviceUid === null) {
            await stopRecording();
        }

        // Własne rozłączenie - bez komunikatu o przerwanym połączeniu
        disconnectSubscriptionRef.current?.remove();
        disconnectSubscriptionRef.current = null;
        abortActiveSession();

        try {
            const isConnected = await manager.isDeviceConnected(device.id);
            if (isConnected) {
                await manager.cancelDeviceConnection(device.id);
            }
        } catch (error) {
            console.error("Błąd podczas rozłączania:", error);
        } finally {
            cleanupConnection();
        }
    };

    // --- Zdarzenia oznaczane ręcznie (trafiają do nagrywanej sesji) ---

    const recordPointEvent = (label: string, tMs: number) =>
        recorder.activeMode === "live" ? recorder.addPointEvent(label, tMs) : null;

    const openIntervalEvent = (label: string, tMs: number) =>
        recorder.activeMode === "live" ? recorder.openIntervalEvent(label, tMs) : null;

    const closeIntervalEvent = (eventId: string, tMs: number) => {
        recorder.closeIntervalEvent(eventId, tMs);
    };

    return {
        scanForPeripherals,
        sendData,
        disconnectFromDevice,
        resetAltitude,
        sensorData,
        isScanning,
        updateRate,
        deviceRateHz,
        firmware,
        mtu,
        invalidPackets,
        connectedDevice,
        // Urządzenie asekurującego
        climberLinked,
        detections,
        deviceSessions,
        downloadingUid,
        downloadDeviceSession,
        // Firmware 2.1+ w zwykłym trybie (null = jeszcze nie wiadomo)
        summarySupported,
        usesSummaries,
        downloadSummary,
        markSessionSaved,
        deleteDeviceSession,
        activeStartedAtMs,
        triggerSync,
        isSyncing,
        syncProgress,
        // Nagrywanie
        isRecording,
        isRecordingBusy,
        recorderStats,
        startRecording,
        stopRecording,
        setSampleRate,
        recordPointEvent,
        openIntervalEvent,
        closeIntervalEvent,
    };
};
