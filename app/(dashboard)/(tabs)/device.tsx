import { StyleSheet, View, Alert } from "react-native";
import { useState } from "react";
import { useNetwork } from "../../../contexts/NetworkContext";

import Spacer from "../../../components/Spacer";
import ThemedText from "../../../components/ThemedText";
import ThemedView from "../../../components/ThemedView";
import ThemedButton from "../../../components/ThemedButton";
import DelayedActivityIndicator from "../../../components/DelayedActivityIndicator";
import EventLogger from "../../../components/EventLogger";
import RecordingPanel from "../../../components/RecordingPanel";
import RecordingSessionsList from "../../../components/RecordingSessionsList";
import DetectionsPanel from "../../../components/DetectionsPanel";
import DeviceSessionsPanel from "../../../components/DeviceSessionsPanel";

import { useBLE } from "../../../lib/hooks/useBLE";
import { useAddAscent } from "../../../lib/hooks/useAscents";
import { useAuth } from "../../../contexts/AuthContext";
import { STATUS, hasStatus } from "../../../lib/ble/protocol";

// Wartość albo "—", gdy czujnik nie działa / brak kalibracji
const fmt = (value: number | null, digits: number) => (value === null ? "—" : value.toFixed(digits));

const DeviceScreen = () => {
    const { currentUserId: userId } = useAuth();
    const { mutateAsync: addAscent } = useAddAscent();
    const {
        scanForPeripherals,
        isScanning,
        connectedDevice,
        disconnectFromDevice,
        sensorData,
        updateRate,
        resetAltitude,
        triggerSync,
        isSyncing,
        syncProgress,
        deviceRateHz,
        firmware,
        mtu,
        invalidPackets,
        isRecording,
        isRecordingBusy,
        recorderStats,
        startRecording,
        stopRecording,
        setSampleRate,
        recordPointEvent,
        openIntervalEvent,
        closeIntervalEvent,
        climberLinked,
        detections,
        deviceSessions,
        downloadingUid,
        downloadDeviceSession,
    } = useBLE();

    // Przytrzymywany przycisk zdarzenia - przewinięcie ekranu przerwałoby zdarzenie
    const [isHoldingEvent, setIsHoldingEvent] = useState(false);


    const createMockTimeline = async () => {
        try {
            const mockId = `mock_${Date.now()}`;

            const mockData = {
                date: new Date().toISOString().split("T")[0],
                user: "mock_user",
                startTime: new Date().toISOString(),
                routeLenght: 15.5,
                timeline: [
                    {
                        timestamp: 25,
                        height: 2.5,
                        events: [{ type: "clip", clipingTime: 1.5, force: 0.1, belayRate: 8 }],
                    },
		            {
                    timestamp: 10,
                        height: 5.1,
                        events: [{ type: "clip", clipingTime: 0.6, force: 0.3, belayRate: 6 }],
                    },
                    {
                        timestamp: 25,
                        height: 8.2,
                        events: [{ type: "fall", force: 2.1, duration: 1.2, fallenDisnace: 3.5 }],
                    },
					{
                        timestamp: 45,
                        height: 12.0,
                        events: [{ type: "clip", clipingTime: 0.9, force: 0.4, belayRate: 9 }],
                    },
					{
                        timestamp: 70,
                        height: 12.0,
                        events: [{ type: "block", blockTime: 20}],
                    },
                    {
                        timestamp: 100,
                        height: 14.5,
                        events: [{ type: "anchor" }],
                    },
                ],
            };

            await addAscent({
                id_przejscia: mockId,
                data: mockData.date,
                notatka: "Automatycznie wygenerowany mock timeline",
                timeline_data: mockData,
                id_uzytkownika: Number(userId),
                synced: 0,
                deleted: 0,
                nazwa_stylu: "RP",
                id_drogi: "898831ac-8829-4271-8fa3-e839de942a2d",
            });

            Alert.alert("Sukces", "Utworzono mockowe przejście i zapisano dane w bazie.");
        } catch (error: any) {
            console.error("Błąd tworzenia mocka:", error);
            Alert.alert("Błąd", error.message);
        }
    };

    return (
        <ThemedView style={styles.container} scroll scrollEnabled={!isHoldingEvent}>
            <View style={styles.header}>
                <ThemedText title={true} style={styles.heading}>
                    {connectedDevice ? `Połączono z RopeSync 🟢` : "Brak połączenia 🔴"}
                </ThemedText>
            </View>

            {/* SEKCJA DEWELOPERSKA */}
            <View style={styles.mockSection}>
                <ThemedText style={{ marginBottom: 10, textAlign: "center", opacity: 0.7 }}>
                    Tryb deweloperski (Symulacja urządzenia)
                </ThemedText>
                <ThemedButton onPress={createMockTimeline} style={{ backgroundColor: "#6200ee" }}>
                    <ThemedText style={{ color: "white" }}>Generuj Mock Timeline</ThemedText>
                </ThemedButton>
            </View>

            <Spacer />

            {/* SKANOWANIE BLE */}
            {isScanning && (
                <DelayedActivityIndicator isLoading={isScanning} size="large" style={{ marginTop: 20 }} />
            )}
            {!connectedDevice && !isScanning && (
                <ThemedButton
                    onPress={() => scanForPeripherals()}
                    disabled={isScanning || !!connectedDevice}
                >
                    <ThemedText style={{ textAlign: "center", color: "white" }}>
                        {isScanning ? "Szukam RopeSync..." : "Połącz z urządzeniem"}
                    </ThemedText>
                </ThemedButton>
            )}

            <Spacer />

            {/* DANE Z URZĄDZENIA ORAZ SYNCHRONIZACJA */}
            {connectedDevice && (
                <View style={styles.dataContainer}>
                    <RecordingPanel
                        isRecording={isRecording}
                        isBusy={isRecordingBusy}
                        isSyncing={isSyncing || downloadingUid !== null}
                        climberLinked={climberLinked}
                        stats={recorderStats}
                        deviceRateHz={deviceRateHz}
                        receivedPerSecond={updateRate}
                        mtu={mtu}
                        invalidPackets={invalidPackets}
                        onStart={startRecording}
                        onStop={stopRecording}
                        onSetRate={setSampleRate}
                    >
                        <EventLogger
                            isRecording={isRecording}
                            sessionId={recorderStats.mode === "live" ? recorderStats.sessionId : null}
                            sessionStartedAtMs={recorderStats.startedAtMs}
                            onPointEvent={recordPointEvent}
                            onIntervalStart={openIntervalEvent}
                            onIntervalEnd={closeIntervalEvent}
                            onHoldChange={setIsHoldingEvent}
                        />
                    </RecordingPanel>

                    {isRecording && climberLinked !== null && <DetectionsPanel detections={detections} />}

                    {/* Sesje w pamięci urządzenia asekurującego */}
                    {deviceSessions !== null && (
                        <DeviceSessionsPanel
                            sessions={deviceSessions}
                            downloadingUid={downloadingUid}
                            progress={syncProgress}
                            disabled={isRecording || downloadingUid !== null}
                            onDownload={downloadDeviceSession}
                        />
                    )}

                    {/* Starszy firmware: jedna synchronizacja bez listy sesji */}
                    {climberLinked === null && deviceSessions === null && (
                    <View style={styles.syncBox}>
                        {!isSyncing ? (
                            <ThemedButton
                                onPress={triggerSync}
                                disabled={isRecording}
                                style={{ backgroundColor: "#ff9800", opacity: isRecording ? 0.5 : 1 }}
                            >
                                <ThemedText style={{ color: "white", textAlign: "center" }}>
                                    Rozpocznij synchronizację (Pobierz dane)
                                </ThemedText>
                            </ThemedButton>
                        ) : (
                            <View style={{ width: "100%", alignItems: "center" }}>
                                <ThemedText style={{ marginBottom: 8, fontWeight: "bold" }}>
                                    Pobieranie... {syncProgress}%
                                </ThemedText>
                                <View style={styles.progressBarBg}>
                                    <View style={[styles.progressBarFill, { width: `${syncProgress}%` }]} />
                                </View>
                            </View>
                        )}
                    </View>
                    )}

                    <ThemedText style={styles.dataTitle}>
                        Dane na żywo ( {updateRate} Hz )
                    </ThemedText>
                    <ThemedText style={styles.firmwareText}>
                        Firmware: {firmware ?? "—"}
                    </ThemedText>
                    {(sensorData.simulated || firmware?.startsWith("sim")) && (
                        <View style={styles.simBanner}>
                            <ThemedText style={styles.simBannerText}>
                                SYMULACJA – dane generowane, nie z czujników
                            </ThemedText>
                        </View>
                    )}

                    {/* Status czujników z bajtu statusu ostatniej próbki */}
                    <View style={styles.statusRow}>
                        <SensorChip label="Tensometr" ok={hasStatus(sensorData.status, STATUS.LOAD_OK)} />
                        <SensorChip label="IMU" ok={hasStatus(sensorData.status, STATUS.IMU_OK)} />
                        <SensorChip label="Barometr" ok={hasStatus(sensorData.status, STATUS.BARO_OK)} />
                    </View>

                    <View style={styles.dataBox}>
                        <ThemedText style={styles.dataLabel}>Wysokość względem startu:</ThemedText>
                        <ThemedText style={[styles.dataValue, { color: "#E91E63", fontSize: 32 }]}>
                            {fmt(sensorData.altitude, 2)} m
                        </ThemedText>
                        <ThemedText style={styles.dataSubText}>
                            Ciśnienie: {fmt(sensorData.pressure, 2)} hPa
                        </ThemedText>
                        <ThemedButton onPress={resetAltitude} style={{ marginTop: 10, backgroundColor: "#555" }}>
                            <ThemedText style={{ fontSize: 12, color: "white", textAlign: "center" }}>
                                Wyzeruj Wysokość (TARA)
                            </ThemedText>
                        </ThemedButton>
                    </View>

                    <View style={styles.dataBox}>
                        <ThemedText style={styles.dataLabel}>Siła naciągu:</ThemedText>
                        <ThemedText style={styles.dataValue}>{fmt(sensorData.force, 1)} N</ThemedText>
                        <ThemedText style={styles.dataSubText}>
                            HX711 surowo: {sensorData.loadRaw ?? "—"} {sensorData.loadFresh ? "(nowy)" : "(powtórzony)"}
                        </ThemedText>
                        {sensorData.force === null && sensorData.loadRaw !== null && (
                            <ThemedText style={styles.hintText}>
                                Tensometr nieskalibrowany – zapisywany jest tylko surowy odczyt.
                            </ThemedText>
                        )}
                    </View>

                    <View style={styles.dataBox}>
                        <ThemedText style={styles.dataLabel}>Przyspieszenie [m/s²]:</ThemedText>
                        <ThemedText style={styles.dataSubText}>
                            X: {fmt(sensorData.ax, 2)}  Y: {fmt(sensorData.ay, 2)}  Z: {fmt(sensorData.az, 2)}
                        </ThemedText>
                        <ThemedText style={[styles.dataLabel, { marginTop: 8 }]}>Prędkość kątowa [°/s]:</ThemedText>
                        <ThemedText style={styles.dataSubText}>
                            X: {fmt(sensorData.gx, 1)}  Y: {fmt(sensorData.gy, 1)}  Z: {fmt(sensorData.gz, 1)}
                        </ThemedText>
                    </View>

                    <View style={styles.dataBox}>
                        <ThemedText style={styles.dataLabel}>Orientacja względem startu (kwaternion):</ThemedText>
                        <ThemedText style={styles.dataSubText}>W: {fmt(sensorData.qW, 3)}</ThemedText>
                        <ThemedText style={styles.dataSubText}>X: {fmt(sensorData.qX, 3)}</ThemedText>
                        <ThemedText style={styles.dataSubText}>Y: {fmt(sensorData.qY, 3)}</ThemedText>
                        <ThemedText style={styles.dataSubText}>Z: {fmt(sensorData.qZ, 3)}</ThemedText>
                    </View>

                    <ThemedButton onPress={() => disconnectFromDevice()} style={{ backgroundColor: "#d32f2f" }}>
                        <ThemedText style={{ textAlign: "center", color: "white" }}>Rozłącz</ThemedText>
                    </ThemedButton>
                </View>
            )}

            <Spacer />
            <RecordingSessionsList />
        </ThemedView>
    );
};

const SensorChip = ({ label, ok }: { label: string; ok: boolean }) => (
    <View style={[styles.chip, { backgroundColor: ok ? "rgba(76,175,80,0.25)" : "rgba(244,67,54,0.25)" }]}>
        <ThemedText style={styles.chipText}>
            {ok ? "✓" : "✗"} {label}
        </ThemedText>
    </View>
);

export default DeviceScreen;

const styles = StyleSheet.create({
    container: { justifyContent: "center", alignItems: "center", padding: 20 },
    header: { marginBottom: 20 },
    heading: { fontWeight: "bold", fontSize: 20, textAlign: "center" },
    mockSection: {
        width: "100%",
        padding: 15,
        backgroundColor: "rgba(98, 0, 238, 0.1)",
        borderRadius: 15,
        marginBottom: 20,
        borderWidth: 1,
        borderColor: "rgba(98, 0, 238, 0.3)",
    },
    dataContainer: {
        width: "100%",
        padding: 15,
        backgroundColor: "rgba(100,100,100,0.1)",
        borderRadius: 15,
    },
    syncBox: {
        marginBottom: 20,
        padding: 15,
        backgroundColor: "rgba(255, 152, 0, 0.1)",
        borderRadius: 10,
        borderWidth: 1,
        borderColor: "rgba(255, 152, 0, 0.3)",
    },
    progressBarBg: {
        width: "100%",
        height: 20,
        backgroundColor: "#ccc",
        borderRadius: 10,
        overflow: "hidden",
    },
    progressBarFill: {
        height: "100%",
        backgroundColor: "#4CAF50",
    },
    dataTitle: { fontWeight: "bold", fontSize: 18, marginBottom: 15, textAlign: "center", color: "#4CAF50" },
    dataBox: { marginBottom: 15, padding: 10, backgroundColor: "rgba(0,0,0,0.2)", borderRadius: 10 },
    dataLabel: { fontWeight: "bold", fontSize: 16, marginBottom: 5 },
    dataValue: { fontSize: 24, fontWeight: "bold", color: "#2196F3", textAlign: "center" },
    dataSubText: { fontSize: 16, fontFamily: "monospace", marginVertical: 2 },
    hintText: { fontSize: 12, opacity: 0.7, marginTop: 4 },
    firmwareText: { fontSize: 12, opacity: 0.7, textAlign: "center", marginTop: -10, marginBottom: 10 },
    simBanner: {
        padding: 8,
        borderRadius: 8,
        backgroundColor: "rgba(255, 152, 0, 0.25)",
        borderWidth: 1,
        borderColor: "#ff9800",
        marginBottom: 10,
    },
    simBannerText: { textAlign: "center", fontWeight: "bold", fontSize: 13 },
    statusRow: { flexDirection: "row", justifyContent: "space-between", gap: 6, marginBottom: 12 },
    chip: { flex: 1, paddingVertical: 6, borderRadius: 8 },
    chipText: { textAlign: "center", fontSize: 13 },
});