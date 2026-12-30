import { StyleSheet, View } from "react-native";
import Ionicons from "@expo/vector-icons/Ionicons";

import ThemedText from "../ThemedText";
import { Colors } from "../../constants/Colors";
import { countEvents, EventCounts as Counts } from "../../lib/recording/heightline";

// Ikonki zdarzeń przejścia (wpinki, odpadnięcia, bloki, krótka lina) - żeby odróżnić przejścia na liście

const ITEMS = [
    { key: "clip", icon: "link-outline", color: "#44AAFF", one: "wpinka", many: "wpinki" },
    { key: "fall", icon: "arrow-down-circle-outline", color: Colors.error, one: "odpadnięcie", many: "odpadnięcia" },
    { key: "block", icon: "pause-circle-outline", color: "#bb00b1", one: "blok", many: "bloki" },
    { key: "shortRope", icon: "warning-outline", color: Colors.warn, one: "krótka lina", many: "krótka lina" },
] as const;

// events - zdarzenia przebiegu; counts - gotowe liczby (lista sesji z urządzenia, bez pobierania)
const EventCounts = ({ events, counts: given }: { events?: { type: string }[]; counts?: Counts }) => {
    const counts = given ?? countEvents(events ?? []);
    const visible = ITEMS.filter((i) => counts[i.key] > 0);
    if (visible.length === 0) return <ThemedText style={styles.none}>Bez zdarzeń</ThemedText>;
    return (
        <View style={styles.row}>
            {visible.map((i) => (
                <View key={i.key} style={styles.item}>
                    <Ionicons name={i.icon} size={16} color={i.color} />
                    <ThemedText style={styles.text}>
                        {counts[i.key]} {counts[i.key] === 1 ? i.one : i.many}
                    </ThemedText>
                </View>
            ))}
        </View>
    );
};

export default EventCounts;

const styles = StyleSheet.create({
    row: { flexDirection: "row", flexWrap: "wrap", gap: 12 },
    item: { flexDirection: "row", alignItems: "center", gap: 4 },
    text: { fontSize: 13 },
    none: { fontSize: 13, opacity: 0.7 },
});
