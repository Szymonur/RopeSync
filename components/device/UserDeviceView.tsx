import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Alert, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSQLiteContext } from "expo-sqlite";
import Ionicons from "@expo/vector-icons/Ionicons";

import ThemedView from "../ThemedView";
import ThemedText from "../ThemedText";
import ThemedButton from "../ThemedButton";
import ThemedCard from "../ThemedCard";
import Spacer from "../Spacer";
import DelayedActivityIndicator from "../DelayedActivityIndicator";

import { useBLE } from "../../lib/hooks/useBLE";
import type { DeviceSession } from "../../lib/ble/protocol";
import { Colors } from "../../constants/Colors";
import { useTheme } from "../../contexts/ThemeContext";
import EventCounts from "./EventCounts";
import SessionPreviewModal from "./SessionPreviewModal";
import ManualAscentFormModal from "../ManualAscentFormModal";
import { buildSessionHeightline } from "../../lib/recording/sessionTimeline";
import { heightlineFromDevice, TimelineV2, buildMeasurement } from "../../lib/recording/heightline";
import {
    DeviceSessionState,
    getDeviceSessionStates,
    getSessionByDeviceUid,
    setDeviceSessionState,
} from "../../lib/recording/recordingStore";

// Widok urządzenia dla zwykłego użytkownika: połącz z urządzeniem asekurującego, rozpocznij lub
// zakończ przejście i zsynchronizuj przejścia zapisane w pamięci urządzenia. Bez danych na żywo
// i narzędzi do nagrywania - te są w widoku deweloperskim.

const pad = (n: number) => String(n).padStart(2, "0");

// Przebieg przejścia do podglądu i zapisu - z podsumowania urządzenia albo z pobranych próbek
type SessionPreview = { timeline: TimelineV2; measurement: ReturnType<typeof buildMeasurement> };

// Podsumowania pobrane w tym uruchomieniu aplikacji (urządzenie trzyma sesję do DONE / DEL)
const previewCache = new Map<string, SessionPreview>();

const SUMMARY_ERRORS: Record<string, string> = {
    BUSY: "Trwa przejście. Pobierz je po zakończeniu.",
    NOT_FOUND: "Tego przejścia nie ma już w pamięci urządzenia.",
    TIMEOUT: "Urządzenie przestało odpowiadać. Spróbuj ponownie.",
    DISCONNECTED: "Połączenie z urządzeniem zostało przerwane.",
    NO_SUMMARY: "Urządzenie nie przysłało podsumowania przejścia.",
};

const formatDate = (ms: number | null) => {
    if (ms === null) return "Data nieznana";
    const d = new Date(ms);
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}, ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const formatDuration = (ms: number) => {
    const seconds = Math.max(0, Math.round(ms / 1000));
    return `${Math.floor(seconds / 60)}:${pad(seconds % 60)}`;
};

// Czas trwającego przejścia odświeżany co sekundę
const useElapsed = (startedAtMs: number | null) => {
    const [now, setNow] = useState(Date.now());
    useEffect(() => {
        if (startedAtMs === null) return;
        const timer = setInterval(() => setNow(Date.now()), 1000);
        return () => clearInterval(timer);
    }, [startedAtMs]);
    return startedAtMs === null ? 0 : now - startedAtMs;
};

const UserDeviceView = () => {
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];
    const {
        scanForPeripherals,
        isScanning,
        connectedDevice,
        disconnectFromDevice,
        climberLinked,
        isRecording,
        isRecordingBusy,
        activeStartedAtMs,
        startRecording,
        stopRecording,
        deviceSessions,
        downloadingUid,
        syncProgress,
        downloadDeviceSession,
        usesSummaries,
        downloadSummary,
        markSessionSaved,
        deleteDeviceSession,
    } = useBLE({ liveData: false, summaryMode: true });

    const elapsedMs = useElapsed(isRecording ? activeStartedAtMs : null);
    const busy = isRecordingBusy || downloadingUid !== null;

    const db = useSQLiteContext();
    // Sesje już zapisane jako przejście albo odrzucone - nie pokazujemy ich na liście
    const [sessionStates, setSessionStates] = useState<Map<string, DeviceSessionState>>(new Map());
    // Przebieg przejścia (uid sesji w urządzeniu -> wynik)
    const [heightlines, setHeightlines] = useState<Record<string, SessionPreview>>(() => Object.fromEntries(previewCache));
    const [previewUid, setPreviewUid] = useState<string | null>(null);
    const [formUid, setFormUid] = useState<string | null>(null);
    const pendingPreviewRef = useRef<string | null>(null);

    const reloadStates = useCallback(async () => {
        setSessionStates(await getDeviceSessionStates(db));
    }, [db]);
    useEffect(() => {
        reloadStates().catch(() => undefined);
    }, [reloadStates]);

    const visibleSessions = useMemo(
        () => (deviceSessions ?? []).filter((s) => !sessionStates.has(s.uid)),
        [deviceSessions, sessionStates],
    );

    // Starszy firmware (bez podsumowań): po pobraniu próbek do telefonu liczymy Heightline tutaj
    useEffect(() => {
        if (usesSummaries || downloadingUid !== null || isRecording) return;
        let cancelled = false;
        (async () => {
            for (const session of visibleSessions) {
                if (cancelled || heightlines[session.uid]) continue;
                const local = await getSessionByDeviceUid(db, session.uid);
                if (!local || local.status === "recording" || local.liczba_probek === 0) continue;
                try {
                    const result = await buildSessionHeightline(db, local.id_sesji);
                    if (cancelled) return;
                    setHeightlines((prev) => ({ ...prev, [session.uid]: result }));
                    if (pendingPreviewRef.current === session.uid) {
                        pendingPreviewRef.current = null;
                        setPreviewUid(session.uid);
                    }
                } catch (error) {
                    console.error("Nie udało się policzyć przebiegu sesji:", error);
                }
            }
        })();
        return () => {
            cancelled = true;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [visibleSessions, downloadingUid, isRecording, db, usesSummaries]);

    // Kliknięcie w przejście: podgląd od razu albo najpierw pobranie z urządzenia
    const openSession = async (uid: string) => {
        if (heightlines[uid]) {
            setPreviewUid(uid);
            return;
        }
        if (!usesSummaries) {
            pendingPreviewRef.current = uid;
            downloadDeviceSession(uid);
            return;
        }
        const { summary, error } = await downloadSummary(uid);
        if (!summary) {
            if (error !== "BUSY_PHONE") {
                Alert.alert("Nie pobrano przejścia", SUMMARY_ERRORS[error ?? ""] ?? "Spróbuj ponownie.");
            }
            return;
        }
        const result = heightlineFromDevice(summary, Date.now());
        const preview = { timeline: result.timeline, measurement: result.measurement };
        previewCache.set(uid, preview);
        setHeightlines((prev) => ({ ...prev, [uid]: preview }));
        setPreviewUid(uid);
    };

    const discardSession = (uid: string) => {
        Alert.alert("Odrzucić przejście?", "Zniknie z listy i nie zostanie zapisane na Twoim koncie.", [
            { text: "Anuluj", style: "cancel" },
            {
                text: "Odrzuć",
                style: "destructive",
                onPress: async () => {
                    setPreviewUid(null);
                    // Znika z listy od razu; z pamięci urządzenia usuwa je DEL (starszy firmware - tylko lokalnie)
                    await setDeviceSessionState(db, uid, "odrzucona");
                    await reloadStates();
                    previewCache.delete(uid);
                    if (usesSummaries) await deleteDeviceSession(uid);
                },
            },
        ]);
    };

    const formData = formUid ? heightlines[formUid] : null;
    // Stały obiekt (useMemo) - formularz nie może dostawać "nowych" danych przy każdym renderze
    const deviceAscent = useMemo(() => {
        if (!formData) return undefined;
        // Data przejścia = dzień startu sesji (czas z telefonu przy synchronizacji, inaczej chwila pobrania)
        const d = new Date(formData.timeline.startTime);
        const date = Number.isNaN(d.getTime())
            ? new Date().toISOString().split("T")[0]
            : `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
        return { timeline: formData.timeline, measurement: formData.measurement, date };
    }, [formData]);
    const closeForm = useCallback(() => setFormUid(null), []);
    const onAscentSaved = useCallback(
        async (ascentId: string) => {
            if (!formUid) return;
            await setDeviceSessionState(db, formUid, "zapisana", ascentId);
            await reloadStates();
            previewCache.delete(formUid);
            // Urządzenie oznacza sesję jako zapisaną (zwolni miejsce, gdy będzie potrzebne)
            if (usesSummaries) await markSessionSaved(formUid);
        },
        [db, formUid, reloadStates, usesSummaries, markSessionSaved],
    );

    return (
        <ThemedView style={styles.container} scroll>
            {/* Połączenie */}
            <ThemedCard style={styles.card}>
                <View style={styles.row}>
                    <Ionicons
                        name={connectedDevice ? "bluetooth" : "bluetooth-outline"}
                        size={28}
                        color={connectedDevice ? Colors.success : theme.iconColour}
                    />
                    <View style={styles.rowText}>
                        <ThemedText style={styles.cardTitle}>
                            {connectedDevice ? "Połączono z urządzeniem" : "Brak połączenia"}
                        </ThemedText>
                        <ThemedText style={styles.muted}>
                            {connectedDevice
                                ? climberLinked === false
                                    ? "Urządzenie wspinacza poza zasięgiem"
                                    : "Urządzenie asekurującego RopeSync"
                                : "Włącz urządzenie asekurującego i połącz się z nim."}
                        </ThemedText>
                    </View>
                </View>
                <Spacer height={14} />
                {isScanning ? (
                    <DelayedActivityIndicator isLoading={isScanning} size="small" />
                ) : connectedDevice ? (
                    <ThemedButton onPress={() => disconnectFromDevice()} disabled={busy} style={styles.secondaryButton}>
                        <ThemedText style={styles.buttonText}>Rozłącz</ThemedText>
                    </ThemedButton>
                ) : (
                    <ThemedButton onPress={() => scanForPeripherals()}>
                        <ThemedText style={styles.buttonText}>Połącz z urządzeniem</ThemedText>
                    </ThemedButton>
                )}
            </ThemedCard>

            {connectedDevice && (
                <>
                    <Spacer height={16} />

                    {/* Przejście */}
                    <ThemedCard style={styles.card}>
                        <ThemedText style={styles.cardTitle}>Przejście</ThemedText>
                        <Spacer height={8} />
                        {isRecording ? (
                            <>
                                <ThemedText style={styles.timer}>{formatDuration(elapsedMs)}</ThemedText>
                                <ThemedText style={[styles.muted, styles.center]}>
                                    Trwa przejście. Urządzenie zapisuje zdarzenia.
                                </ThemedText>
                                <Spacer height={14} />
                                <ThemedButton onPress={stopRecording} disabled={busy} style={styles.stopButton}>
                                    <ThemedText style={styles.buttonText}>Zakończ przejście</ThemedText>
                                </ThemedButton>
                            </>
                        ) : (
                            <>
                                <ThemedText style={styles.muted}>
                                    Przed startem urządzenie wspinacza powinno wisieć nieruchomo, bez obciążenia liny.
                                    Przejście można też rozpocząć i zakończyć, przytrzymując przycisk na urządzeniu
                                    wspinacza przez 5 s.
                                </ThemedText>
                                <Spacer height={14} />
                                <ThemedButton
                                    onPress={startRecording}
                                    disabled={busy || climberLinked === false}
                                    style={{ opacity: busy || climberLinked === false ? 0.5 : 1 }}
                                >
                                    <ThemedText style={styles.buttonText}>Rozpocznij przejście</ThemedText>
                                </ThemedButton>
                            </>
                        )}
                    </ThemedCard>

                    <Spacer height={16} />

                    {/* Przejścia w pamięci urządzenia */}
                    <ThemedCard style={styles.card}>
                        <ThemedText style={styles.cardTitle}>Przejścia w urządzeniu</ThemedText>
                        <Spacer height={8} />
                        {deviceSessions === null ? (
                            <ThemedText style={styles.muted}>Wczytywanie listy przejść…</ThemedText>
                        ) : visibleSessions.length === 0 ? (
                            <ThemedText style={styles.muted}>Brak nowych przejść do zapisania.</ThemedText>
                        ) : (
                            visibleSessions.map((session) => (
                                <SessionRow
                                    key={session.uid}
                                    session={session}
                                    heightline={heightlines[session.uid] ?? null}
                                    downloading={downloadingUid === session.uid}
                                    progress={usesSummaries ? 0 : syncProgress}
                                    disabled={busy || isRecording}
                                    onOpen={() => openSession(session.uid)}
                                    onDiscard={() => discardSession(session.uid)}
                                />
                            ))
                        )}
                    </ThemedCard>
                </>
            )}

            <SessionPreviewModal
                visible={previewUid !== null}
                timeline={previewUid ? heightlines[previewUid]?.timeline ?? null : null}
                onClose={() => setPreviewUid(null)}
                onDiscard={() => previewUid && discardSession(previewUid)}
                onSave={() => {
                    setFormUid(previewUid);
                    setPreviewUid(null);
                }}
            />

            <ManualAscentFormModal
                visible={deviceAscent !== undefined}
                onClose={closeForm}
                deviceAscent={deviceAscent}
                onSaved={onAscentSaved}
            />
        </ThemedView>
    );
};

const SessionRow = ({
    session,
    heightline,
    downloading,
    progress,
    disabled,
    onOpen,
    onDiscard,
}: {
    session: DeviceSession;
    heightline: SessionPreview | null;
    downloading: boolean;
    progress: number;
    disabled: boolean;
    onOpen: () => void;
    onDiscard: () => void;
}) => {
    const height = heightline ? heightline.timeline.routeLengthM : session.maxHeightM;
    return (
        <View style={styles.sessionRow}>
            <TouchableOpacity style={styles.rowText} onPress={onOpen} disabled={disabled}>
                <ThemedText style={styles.sessionTitle}>
                    {formatDate(session.startUnixMs)} · {formatDuration(session.durationMs)}
                    {typeof height === "number" ? ` · ${height.toFixed(1)} m` : ""}
                </ThemedText>
                {downloading ? (
                    <ThemedText style={styles.muted}>{progress > 0 ? `Pobieranie… ${progress}%` : "Pobieranie…"}</ThemedText>
                ) : heightline ? (
                    <EventCounts events={heightline.timeline.events} />
                ) : session.counts ? (
                    <EventCounts counts={session.counts} />
                ) : (
                    <ThemedText style={styles.muted}>
                        {`zdarzenia: ${session.events}${session.interrupted ? " · przerwane" : ""}`}
                    </ThemedText>
                )}
            </TouchableOpacity>
            <View style={styles.rowActions}>
                <ThemedButton onPress={onOpen} disabled={disabled} style={[styles.smallButton, { opacity: disabled ? 0.5 : 1 }]}>
                    <ThemedText style={styles.smallButtonText}>{heightline ? "Szczegóły" : "Pobierz"}</ThemedText>
                </ThemedButton>
                <TouchableOpacity onPress={onDiscard} disabled={disabled} style={styles.discard}>
                    <Ionicons name="trash-outline" size={20} color={Colors.error} />
                </TouchableOpacity>
            </View>
        </View>
    );
};

export default UserDeviceView;

const styles = StyleSheet.create({
    container: { padding: 20 },
    card: { width: "100%" },
    row: { flexDirection: "row", alignItems: "center", gap: 14 },
    rowText: { flex: 1 },
    cardTitle: { fontSize: 17, fontWeight: "bold" },
    muted: { fontSize: 14, opacity: 0.75 },
    center: { textAlign: "center" },
    timer: { fontSize: 40, fontWeight: "bold", textAlign: "center", marginVertical: 6 },
    buttonText: { color: "white", textAlign: "center" },
    secondaryButton: { backgroundColor: "#555" },
    stopButton: { backgroundColor: Colors.error },
    sessionRow: { flexDirection: "row", alignItems: "center", gap: 10, paddingVertical: 10 },
    sessionTitle: { fontSize: 15, fontWeight: "600" },
    smallButton: { paddingVertical: 8, paddingHorizontal: 12 },
    smallButtonText: { color: "white", fontSize: 13, textAlign: "center" },
    rowActions: { flexDirection: "row", alignItems: "center", gap: 4 },
    discard: { padding: 8 },
});
