import React from "react";
import { StyleSheet, View } from "react-native";
import ThemedText from "./ThemedText";
import { detectionName } from "../constants/detections";
import type { Detection } from "../lib/ble/protocol";

// Zdarzenia wykryte na żywo przez model w urządzeniu asekurującego (najnowsze na górze)

const formatTime = (ms: number) => {
    const seconds = Math.floor(ms / 1000);
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, "0")}`;
};

const DetectionsPanel = ({ detections }: { detections: Detection[] }) => (
    <View style={styles.panel}>
        <ThemedText style={styles.title}>Wykryte przez model</ThemedText>
        {detections.length === 0 && <ThemedText style={styles.empty}>Jeszcze nic nie wykryto.</ThemedText>}
        {detections.map((d) => (
            <ThemedText key={d.nr} style={[styles.item, d.label === "fall" && styles.fall]}>
                {formatTime(d.tStartMs)} {detectionName(d.label)} ({Math.round(d.confidence * 100)}%)
                {d.tEndMs === null ? " · trwa" : ""}
                {d.sound ? " · dźwięk" : ""}
            </ThemedText>
        ))}
    </View>
);

export default DetectionsPanel;

const styles = StyleSheet.create({
    panel: { marginBottom: 20, padding: 15, borderRadius: 10, backgroundColor: "rgba(0,0,0,0.2)" },
    title: { fontWeight: "bold", fontSize: 16, marginBottom: 6 },
    empty: { opacity: 0.7, fontSize: 13 },
    item: { fontSize: 14, marginVertical: 1 },
    fall: { color: "#f44336", fontWeight: "bold" },
});
