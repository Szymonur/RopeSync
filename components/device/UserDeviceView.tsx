import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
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

// Widok urządzenia dla zwykłego użytkownika: połącz z urządzeniem asekurującego, rozpocznij lub
// zakończ przejście i zsynchronizuj przejścia zapisane w pamięci urządzenia. Bez danych na żywo
// i narzędzi do nagrywania - te są w widoku deweloperskim.

const pad = (n: number) => String(n).padStart(2, "0");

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
        recorderStats,
        startRecording,
        stopRecording,
        deviceSessions,
        downloadingUid,
        syncProgress,
        downloadDeviceSession,
    } = useBLE();

    const elapsedMs = useElapsed(isRecording ? recorderStats.startedAtMs : null);
    const busy = isRecordingBusy || downloadingUid !== null;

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
                        ) : deviceSessions.length === 0 ? (
                            <ThemedText style={styles.muted}>Brak zapisanych przejść.</ThemedText>
                        ) : (
                            deviceSessions.map((session) => (
                                <SessionRow
                                    key={session.uid}
                                    session={session}
                                    downloading={downloadingUid === session.uid}
                                    progress={syncProgress}
                                    disabled={busy || isRecording}
                                    onSync={() => downloadDeviceSession(session.uid)}
                                />
                            ))
                        )}
                    </ThemedCard>
                </>
            )}
        </ThemedView>
    );
};

const SessionRow = ({
    session,
    downloading,
    progress,
    disabled,
    onSync,
}: {
    session: DeviceSession;
    downloading: boolean;
    progress: number;
    disabled: boolean;
    onSync: () => void;
}) => (
    <View style={styles.sessionRow}>
        <View style={styles.rowText}>
            <ThemedText style={styles.sessionTitle}>{formatDate(session.startUnixMs)}</ThemedText>
            <ThemedText style={styles.muted}>
                {formatDuration(session.durationMs)} · zdarzenia: {session.events}
                {session.interrupted ? " · przerwane" : ""}
            </ThemedText>
        </View>
        <ThemedButton
            onPress={onSync}
            disabled={disabled}
            style={[styles.smallButton, { opacity: disabled && !downloading ? 0.5 : 1 }]}
        >
            <ThemedText style={styles.smallButtonText}>
                {downloading ? `${progress}%` : session.downloaded ? "Synchronizuj ponownie" : "Synchronizuj"}
            </ThemedText>
        </ThemedButton>
    </View>
);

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
});
