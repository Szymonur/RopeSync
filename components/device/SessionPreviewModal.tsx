import { Modal, Platform, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import Ionicons from "@expo/vector-icons/Ionicons";

import ThemedView from "../ThemedView";
import ThemedText from "../ThemedText";
import ThemedButton from "../ThemedButton";
import HeightlineChart from "../HeightlineChart";
import EventCounts from "./EventCounts";
import { Colors } from "../../constants/Colors";
import { useTheme } from "../../contexts/ThemeContext";
import type { TimelineV2 } from "../../lib/recording/heightline";

// Podgląd przejścia zapisanego w urządzeniu: przebieg wysokości, zdarzenia, maks. siła.
// Stąd użytkownik zapisuje je jako przejście albo odrzuca.

const pad = (n: number) => String(n).padStart(2, "0");
const clock = (d: Date) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;

interface Props {
    visible: boolean;
    timeline: TimelineV2 | null;
    onClose: () => void;
    onSave: () => void;
    onDiscard: () => void;
}

const SessionPreviewModal = ({ visible, timeline, onClose, onSave, onDiscard }: Props) => {
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];
    const insets = useSafeAreaInsets();
    if (!timeline) return null;

    const start = new Date(timeline.startTime);
    const end = new Date(start.getTime() + timeline.durationS * 1000);
    const date = `${pad(start.getDate())}.${pad(start.getMonth() + 1)}.${start.getFullYear()}`;

    return (
        <Modal visible={visible} transparent animationType={Platform.OS === "web" ? "fade" : "slide"} onRequestClose={onClose} statusBarTranslucent>
            {/* Odstęp od paska stanu (modal jest pod nim - statusBarTranslucent) */}
            <View style={[styles.backdrop, { paddingTop: insets.top + 24 }]}>
                <ThemedView style={[styles.sheet, { paddingBottom: 20 + insets.bottom }]}>
                    <ScrollView contentContainerStyle={styles.content} showsVerticalScrollIndicator={false}>
                    <View style={styles.header}>
                        <ThemedText style={styles.title}>
                            {date}, {clock(start)} – {clock(end)}
                        </ThemedText>
                        <TouchableOpacity onPress={onClose} style={styles.close}>
                            <Ionicons name="close" size={26} color={theme.iconColour} />
                        </TouchableOpacity>
                    </View>

                    <ThemedText style={styles.stats}>
                        Wysokość {timeline.routeLengthM !== null ? `${timeline.routeLengthM.toFixed(1)} m` : "—"} · maks. siła{" "}
                        {timeline.maxForceN !== null ? `${(timeline.maxForceN / 1000).toFixed(2)} kN` : "—"}
                    </ThemedText>
                    <EventCounts events={timeline.events} />

                    <View style={styles.chart}>
                        <HeightlineChart timeline={timeline} height={200} />
                    </View>

                    <ThemedButton onPress={onSave}>
                        <ThemedText style={styles.buttonText}>Zapisz jako przejście</ThemedText>
                    </ThemedButton>
                    <View style={styles.row}>
                        <ThemedButton onPress={onDiscard} style={[styles.half, { backgroundColor: Colors.error }]}>
                            <ThemedText style={styles.buttonText}>Odrzuć</ThemedText>
                        </ThemedButton>
                        <ThemedButton onPress={onClose} style={[styles.half, { backgroundColor: "#555" }]}>
                            <ThemedText style={styles.buttonText}>Zamknij</ThemedText>
                        </ThemedButton>
                    </View>
                    </ScrollView>
                </ThemedView>
            </View>
        </Modal>
    );
};

export default SessionPreviewModal;

const styles = StyleSheet.create({
    backdrop: { flex: 1, justifyContent: "flex-end", backgroundColor: "rgba(0,0,0,0.45)" },
    sheet: { borderTopLeftRadius: 24, borderTopRightRadius: 24, paddingHorizontal: 20, paddingTop: 24, maxHeight: "100%" },
    content: { gap: 10 },
    header: { flexDirection: "row", justifyContent: "space-between", alignItems: "center" },
    title: { fontSize: 18, fontWeight: "800" },
    close: { padding: 6 },
    stats: { opacity: 0.85 },
    chart: { marginVertical: 6 },
    row: { flexDirection: "row", gap: 10 },
    half: { flex: 1 },
    buttonText: { color: "white", textAlign: "center", fontWeight: "700" },
});
