import React from "react";
import { StyleSheet, View } from "react-native";
import ThemedText from "./ThemedText";
import ThemedButton from "./ThemedButton";
import type { DeviceSession } from "../lib/ble/protocol";

// Sesje zapisane w pamięci urządzenia asekurującego. Pobrane zostają tam, dopóki nie zabraknie miejsca.

interface Props {
    sessions: DeviceSession[];
    downloadingUid: string | null;
    progress: number;
    disabled: boolean;
    onDownload: (uid: string) => void;
}

const formatDate = (ms: number | null) => {
    if (ms === null) return "Data nieznana";
    const d = new Date(ms);
    const pad = (n: number) => String(n).padStart(2, "0");
    return `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
};

const formatDuration = (ms: number) => {
    const seconds = Math.round(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

const DeviceSessionsPanel = ({ sessions, downloadingUid, progress, disabled, onDownload }: Props) => (
    <View style={styles.panel}>
        <ThemedText style={styles.title}>W pamięci urządzenia</ThemedText>
        {sessions.length === 0 && <ThemedText style={styles.text}>Brak zapisanych sesji.</ThemedText>}
        {sessions.map((s) => {
            const downloading = downloadingUid === s.uid;
            return (
                <View key={s.uid} style={styles.item}>
                    <View style={styles.info}>
                        <ThemedText style={styles.itemTitle}>{formatDate(s.startUnixMs)}</ThemedText>
                        <ThemedText style={styles.text}>
                            {formatDuration(s.durationMs)} · zdarzenia: {s.events}
                            {s.interrupted ? " · przerwana" : ""}
                            {s.downloaded ? " · pobrana" : ""}
                        </ThemedText>
                    </View>
                    <ThemedButton
                        onPress={() => onDownload(s.uid)}
                        disabled={disabled}
                        style={[styles.button, { opacity: disabled && !downloading ? 0.5 : 1 }]}
                    >
                        <ThemedText style={styles.buttonText}>
                            {downloading ? `${progress}%` : s.downloaded ? "Pobierz ponownie" : "Pobierz"}
                        </ThemedText>
                    </ThemedButton>
                </View>
            );
        })}
    </View>
);

export default DeviceSessionsPanel;

const styles = StyleSheet.create({
    panel: {
        marginBottom: 20,
        padding: 15,
        backgroundColor: "rgba(255, 152, 0, 0.1)",
        borderRadius: 10,
        borderWidth: 1,
        borderColor: "rgba(255, 152, 0, 0.3)",
    },
    title: { fontWeight: "bold", fontSize: 16, marginBottom: 6 },
    item: { flexDirection: "row", alignItems: "center", marginTop: 6, gap: 8 },
    info: { flex: 1 },
    itemTitle: { fontWeight: "bold", fontSize: 14 },
    text: { fontSize: 13, opacity: 0.85 },
    button: { backgroundColor: "#ff9800", paddingHorizontal: 12, marginVertical: 0 },
    buttonText: { color: "white", textAlign: "center", fontSize: 13 },
});
