import {
    Modal,
    ScrollView,
    StyleSheet,
    TouchableOpacity,
    Platform,
    View,
    Keyboard,
    KeyboardEvent,
    ActivityIndicator,
} from "react-native";
import { memo, useEffect, useMemo, useRef, useState } from "react";
import {randomUUID} from "expo-crypto";

import ThemedButton from "./ThemedButton";
import ThemedText from "./ThemedText";
import ThemedTextInput from "./ThemedTextInput";
import ThemedView from "./ThemedView";
import Spacer from "./Spacer";
import { Colors } from "../constants/Colors";
import { useTheme } from "../contexts/ThemeContext";

import { useAscentStyles, useAddAscent } from "../lib/hooks/useAscents";
import { useRoutes } from "../lib/hooks/useRoutes";
import { useDebounce} from "../lib/hooks/useDebounce"

import DateTimePicker, { DateType } from 'react-native-ui-datepicker';

import { useSnackbar } from "../contexts/SnackbarContext";
import { useAuth } from "../contexts/AuthContext";
import { useNetwork } from "../contexts/NetworkContext";

import Ionicons from "@expo/vector-icons/Ionicons";
import NewRouteForm from "./NewRouteForm";
import HeightlineChart from "./HeightlineChart";
import { allowedStyles, countEvents, TimelineV2 } from "../lib/recording/heightline";
import type { Measurement } from "../types/ascent";
import type { CreatedRoute } from "../types/route";

export interface ManualAscentFormValues {
    data: string;
    id_drogi: string;
    notatka: string;
    nazwa_stylu: string;
}

interface ManualAscentFormModalProps {
    visible: boolean;
    onClose: () => void;
    onSuccess?: () => void;
    preselectedRouteId?: string;
    hideRouteSearch?: boolean;
    // Przejście z urządzenia RopeSync: przebieg (Heightline v2) i podsumowanie pomiaru zapisywane razem z nim
    deviceAscent?: { timeline: TimelineV2; measurement: Measurement; date: string };
    onSaved?: (ascentId: string) => void;
}

const getToday = () => new Date().toISOString().split("T")[0];

const formatDate = (date: DateType) => {
    if (!date) return getToday();
    const d = new Date(date.toString());
    const year = d.getFullYear();
    const month = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
};

const ManualAscentFormModal = ({
    visible,
    onClose,
    onSuccess,
    preselectedRouteId,
    hideRouteSearch,
    deviceAscent,
    onSaved,
}: ManualAscentFormModalProps) => {
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];
    const { currentUserId: userId } = useAuth();
    const { showSnackbar } = useSnackbar();

    const { data: allStyles = [] } = useAscentStyles();
    // Odpadnięcie lub blok z urządzenia wyklucza OS, Flash i RP
    const stylesList = useMemo(() => {
        const names = allowedStyles(allStyles.map((s) => s.nazwa_stylu), deviceAscent?.timeline);
        return allStyles.filter((s) => names.includes(s.nazwa_stylu));
    }, [allStyles, deviceAscent]);
    const addAscentMutation = useAddAscent();

    const [data, setData] = useState(getToday());
    const [note, setNote] = useState("");
    const [ascentStyle, setAscentStyle] = useState("RP");
    const [routeFilter, setRouteFilter] = useState("");

	const debouncedRouteFilter = useDebounce(routeFilter);

	const isWeb = Platform.OS === "web";

    const { data: routes = [] } = useRoutes(
        { nazwa_drogi: debouncedRouteFilter.trim() },
        { enabled: visible && !hideRouteSearch && debouncedRouteFilter.trim().length >= 2 }
    );

    const [selectedRouteId, setSelectedRouteId] = useState(
        preselectedRouteId || "",
    );

    const [routeFilterError, setRouteFilterError] = useState("");
    const [showNewRoute, setShowNewRoute] = useState(false);
    const [createdRoute, setCreatedRoute] = useState<CreatedRoute | null>(null);

    // Przejście z urządzenia: przy otwarciu formularza domyślnie data z sesji (potem można ją zmienić)
    const appliedSessionRef = useRef<string | null>(null);
    useEffect(() => {
        if (!visible) {
            appliedSessionRef.current = null;
            return;
        }
        const key = deviceAscent?.timeline.sessionUid ?? null;
        if (deviceAscent && appliedSessionRef.current !== key) {
            appliedSessionRef.current = key;
            setData(deviceAscent.date);
        }
    }, [visible, deviceAscent]);

    // Wybrany styl musi być dozwolony (np. po odpadnięciu RP znika z listy)
    useEffect(() => {
        if (stylesList.length > 0 && !stylesList.some((s) => s.nazwa_stylu === ascentStyle)) {
            setAscentStyle(stylesList.some((s) => s.nazwa_stylu === "RP") ? "RP" : stylesList[0].nazwa_stylu);
        }
    }, [stylesList, ascentStyle]);
    const [keyboardHeight, setKeyboardHeight] = useState(0);

    useEffect(() => {
        if (preselectedRouteId) {
            setSelectedRouteId(preselectedRouteId);
        }
    }, [preselectedRouteId]);

    useEffect(() => {
        const showEvent =
            Platform.OS === "ios" ? "keyboardWillShow" : "keyboardDidShow";
        const hideEvent =
            Platform.OS === "ios" ? "keyboardWillHide" : "keyboardDidHide";

        const keyboardDidShowListener = Keyboard.addListener(
            showEvent,
            (e: KeyboardEvent) => {
                setKeyboardHeight(e.endCoordinates.height);
            },
        );
        const keyboardDidHideListener = Keyboard.addListener(hideEvent, () => {
            setKeyboardHeight(0);
        });

        return () => {
            keyboardDidHideListener.remove();
            keyboardDidShowListener.remove();
        };
    }, []);

    useEffect(() => {
        const query = debouncedRouteFilter.trim();
        if (query.length === 1) {
            setRouteFilterError("Wpisz przynajmniej 2 znaki!");
        } else {
            setRouteFilterError("");
        }
    }, [debouncedRouteFilter]);

    const selectedRoute = useMemo(() => {
        const fromList = routes.find((route) => route.id_drogi === selectedRouteId);
        if (fromList) return fromList;
        if (createdRoute && createdRoute.id_drogi === selectedRouteId) {
            return { ...createdRoute, nazwa_rejonu: createdRoute.nazwa_skaly };
        }
        return undefined;
    }, [routes, selectedRouteId, createdRoute]);

    const canSubmit = useMemo(
        () =>
            data.trim().length > 0 &&
            selectedRouteId.trim().length > 0 &&
            ascentStyle.length > 0,
        [data, selectedRouteId, ascentStyle],
    );

    const resetForm = () => {
        setData(getToday());
        setNote("");
        setRouteFilter("");
        setSelectedRouteId(preselectedRouteId || "");
        setAscentStyle("RP");
        setShowNewRoute(false);
        setCreatedRoute(null);
    };

    const handleSubmit = async () => {
        if (!canSubmit || !userId) return;

        try {
            const ascentId = randomUUID();
            await addAscentMutation.mutateAsync({
                id_przejscia: ascentId,
                timeline_data: deviceAscent?.timeline ?? {},
                pomiar: deviceAscent?.measurement ?? null,
                data: data.trim(),
                id_drogi: selectedRouteId,
                notatka: note.trim(),
                id_uzytkownika: Number(userId),
                nazwa_stylu: ascentStyle,
                synced: 0,
            });

            if (onSaved) onSaved(ascentId);
            if (onSuccess) onSuccess();
            onClose();

            showSnackbar({
                message: "Przejście zostało zapisane",
                type: "success",
            });

            resetForm();
        } catch (error) {
            console.error("Błąd zapisu przejścia:", error);
            showSnackbar({
                message: "Wystąpił błąd podczas zapisywania",
                type: "error",
            });
        }
    };

return (
        <Modal
            visible={visible}
            transparent
            animationType={isWeb ? "fade" : "slide"} // Na webie "fade" wygląda lepiej niż wjeżdżanie z dołu
            onRequestClose={onClose}
            statusBarTranslucent
        >
            <View style={styles.backdrop}>
                <ThemedView
                    style={[
                        styles.sheet,
                        isWeb && styles.webSheet, // Dodajemy ograniczenie szerokości na webie
                        { paddingBottom: keyboardHeight > 0 ? keyboardHeight : 20 },
                    ]}
                >
                    <View style={styles.header}>
                        <ThemedText style={styles.title}>
                            {deviceAscent ? "Zapisz przejście z urządzenia" : "Dodaj przejście"}
                        </ThemedText>
                        <TouchableOpacity onPress={onClose} style={styles.closeButton}>
                            <Ionicons name="close" size={28} color={theme.iconColour} />
                        </TouchableOpacity>
                    </View>

                    <ScrollView
                        showsVerticalScrollIndicator={false}
                        keyboardShouldPersistTaps="handled"
                    >
                        {deviceAscent && (
                            <View style={styles.deviceSummary}>
                                <HeightlineChart timeline={deviceAscent.timeline} height={130} />
                                <ThemedText style={styles.selectedHint}>
                                    {deviceAscent.timeline.routeLengthM !== null ? `${deviceAscent.timeline.routeLengthM.toFixed(1)} m · ` : ""}
                                    wpinki: {countEvents(deviceAscent.timeline.events).clip} · odpadnięcia: {countEvents(deviceAscent.timeline.events).fall} · bloki: {countEvents(deviceAscent.timeline.events).block}
                                </ThemedText>
                            </View>
                        )}

                        {/* KONTENER DZIELĄCY EKRAN NA KOLUMNY (TYLKO WEB) */}
                        <View style={isWeb ? styles.webRowContainer : undefined}>
                            
                            {/* --- LEWA KOLUMNA: KALENDARZ --- */}
                            <View style={isWeb ? styles.webLeftColumn : undefined}>
                                <DateTimePicker
                                    mode="single"
                                    locale="pl"
                                    firstDayOfWeek={1}
                                    date={data}
                                    onChange={({ date }) => {
                                        if (date) setData(formatDate(date));
                                    }}
                                    styles={{
                                        day_label: { color: theme.text },
                                        month_selector_label: { color: theme.text },
                                        year_selector_label: { color: theme.text },
                                        weekday_label: { color: theme.text },
                                        selected: { backgroundColor: Colors.primary, borderRadius: 10 },
                                        selected_label: { color: 'white' },
                                        today: { borderColor: Colors.primary, borderWidth: 1, borderRadius: 10 },
                                        today_label: { color: Colors.primary }
                                    }}
                                />
                            </View>

                            {/* --- PRAWA KOLUMNA: RESZTA FORMULARZA --- */}
                            <View style={isWeb ? styles.webRightColumn : undefined}>
                                {!hideRouteSearch && selectedRoute && (
                                    // Wybrana (albo właśnie dodana) droga - wyraźna karta zamiast wyszukiwarki; X wraca do szukania
                                    <View style={[styles.selectedCard, { borderColor: theme.iconColourFocused, backgroundColor: theme.uiBackground }]}>
                                        <View style={styles.selectedCardText}>
                                            <ThemedText style={styles.selectedCardLabel}>
                                                {createdRoute?.id_drogi === selectedRoute.id_drogi ? "Nowa droga" : "Wybrana droga"}
                                            </ThemedText>
                                            <ThemedText style={styles.selectedCardName}>{selectedRoute.nazwa_drogi}</ThemedText>
                                            <ThemedText style={styles.selectedCardMeta}>
                                                {selectedRoute.nazwa_rejonu} • {selectedRoute.typ_drogi}
                                                {selectedRoute.wycena ? ` • ${selectedRoute.wycena}` : ""}
                                            </ThemedText>
                                        </View>
                                        <TouchableOpacity
                                            onPress={() => {
                                                setSelectedRouteId("");
                                                setCreatedRoute(null);
                                            }}
                                            style={styles.selectedCardClear}
                                            accessibilityLabel="Zmień drogę"
                                        >
                                            <Ionicons name="close-circle" size={28} color={theme.iconColour} />
                                        </TouchableOpacity>
                                    </View>
                                )}

                                {!hideRouteSearch && !selectedRoute && showNewRoute && (
                                    <NewRouteForm
                                        initialName={routeFilter.trim()}
                                        defaultPlace={deviceAscent ? "gym" : "rock"}
                                        onCancel={() => setShowNewRoute(false)}
                                        onCreated={(route) => {
                                            setCreatedRoute(route);
                                            setSelectedRouteId(route.id_drogi);
                                            setShowNewRoute(false);
                                        }}
                                    />
                                )}

                                {!hideRouteSearch && !selectedRoute && !showNewRoute && (
                                    <>
                                        <ThemedText style={styles.label}>Szukaj drogi</ThemedText>
                                        <ThemedTextInput
                                            value={routeFilter}
                                            onChangeText={setRouteFilter}
                                            placeholder="Wpisz nazwę drogi..."
                                            error={routeFilterError}
                                        />

                                        <ScrollView
                                            style={styles.routesList}
                                            nestedScrollEnabled={true}
                                            showsVerticalScrollIndicator={false}
                                            keyboardShouldPersistTaps="handled"
                                        >
                                            {routes.length === 0 && debouncedRouteFilter.length >= 2 ? (
                                                <ThemedText style={{ opacity: 0.7 }}>
                                                    Brak dróg pasujących do filtra.
                                                </ThemedText>
                                            ) : (
                                                routes.map((item) => {
                                                    const selected = selectedRouteId === item.id_drogi;
                                                    return (
                                                        <TouchableOpacity
                                                            key={item.id_drogi}
                                                            onPress={() => setSelectedRouteId(selectedRouteId == item.id_drogi ? "" : item.id_drogi)}
                                                            style={[
                                                                styles.routeItem,
                                                                {
                                                                    backgroundColor: selected ? theme.iconColourFocused : theme.uiBackground,
                                                                    borderColor: theme.iconColourFocused,
                                                                },
                                                            ]}
                                                        >
                                                            <ThemedText style={{ color: selected ? theme.background : theme.text, fontWeight: "700" }}>
                                                                {item.nazwa_drogi}
                                                            </ThemedText>
                                                            <ThemedText style={{ color: selected ? theme.background : theme.text, opacity: 0.8 }}>
                                                                {item.nazwa_rejonu} • {item.typ_drogi}   
																<ThemedText style={[ styles.selectedGrade, { color: selected ? theme.background : theme.text, opacity: 0.8 }]}>
																	{item.wycena ? ` • ${item.wycena}` : ""} 

																</ThemedText>
                                                            </ThemedText>
                                                        </TouchableOpacity>
                                                    );
                                                })
                                            )}
                                        </ScrollView>

                                        <TouchableOpacity onPress={() => setShowNewRoute(true)} style={styles.newRouteLink}>
                                            <Ionicons name="add-circle-outline" size={18} color={theme.iconColourFocused} />
                                            <ThemedText style={{ fontWeight: "700" }}>Nie ma drogi na liście? Dodaj nową</ThemedText>
                                        </TouchableOpacity>
                                    </>
                                )}

                                {hideRouteSearch && selectedRoute && (
                                    <ThemedText style={styles.selectedHint}>
                                        Wybrałeś: {selectedRoute.nazwa_drogi} • {selectedRoute.nazwa_rejonu} • {selectedRoute.typ_drogi}
                                        <ThemedText style={styles.selectedGrade}> {selectedRoute.wycena ? ` • ${selectedRoute.wycena}` : ""} </ThemedText>
                                    </ThemedText>
                                )}

                                <Spacer height={12} />
                                <ThemedText style={styles.label}>Styl przejścia</ThemedText>
                                <ScrollView horizontal showsHorizontalScrollIndicator={false} style={styles.stylesList}>
                                    {stylesList.map((style) => {
                                        const selected = style.nazwa_stylu === ascentStyle;
                                        return (
                                            <TouchableOpacity
                                                key={style.nazwa_stylu}
                                                onPress={() => setAscentStyle(style.nazwa_stylu)}
                                                style={[
                                                    styles.styleItem,
                                                    {
                                                        backgroundColor: selected ? theme.iconColourFocused : theme.uiBackground,
                                                        borderColor: theme.iconColourFocused,
                                                    },
                                                ]}
                                            >
                                                <ThemedText style={{ color: selected ? theme.background : theme.text, fontWeight: "700" }}>
                                                    {style.nazwa_stylu}
                                                </ThemedText>
                                            </TouchableOpacity>
                                        );
                                    })}
                                </ScrollView>

                                <Spacer height={12} />
                                <ThemedText style={styles.label}>Krótki opis</ThemedText>
                                <ThemedTextInput
                                    value={note}
                                    onChangeText={setNote}
                                    placeholder="Jak było?"
                                    multiline
                                    numberOfLines={4}
                                    style={styles.multilineInput}
                                />

                                <Spacer height={18} />
                                <ThemedButton
                                    onPress={handleSubmit}
                                    disabled={!canSubmit || addAscentMutation.isPending}
                                    style={{ opacity: !canSubmit || addAscentMutation.isPending ? 0.4 : 1 }}
                                >
                                    <View style={{ flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 10 }}>
                                        <ThemedText style={{ textAlign: "center", color: "white", fontWeight: "bold" }}>
                                            {addAscentMutation.isPending ? <ActivityIndicator size="small" color="white" /> : "Zapisz przejście"}
                                        </ThemedText>
                                    </View>
                                </ThemedButton>
                            </View>
                        </View>
                    </ScrollView>
                </ThemedView>
            </View>
        </Modal>
    );
};

// memo: rodzic (np. ekran urządzenia) może się często przerysowywać - formularz tylko przy zmianie propsów
export default memo(ManualAscentFormModal);


const styles = StyleSheet.create({
    backdrop: {
        flex: 1,
        justifyContent: "flex-end",
        backgroundColor: "rgba(0,0,0,0.45)",
    },
    sheet: {
        borderTopLeftRadius: 24,
        borderTopRightRadius: 24,
        padding: 20,
        maxHeight: "88%",
		display: "flex",
    },
    header: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 16,
    },
    title: {
        fontSize: 22,
        fontWeight: "800",
    },
    closeButton: {
        paddingVertical: 6,
        paddingHorizontal: 10,
    },
    closeText: {
        opacity: 0.8,
        fontWeight: "700",
    },
    label: {
        marginBottom: 6,
        fontWeight: "700",
    },
    routesList: {
        borderRadius: 12,
        overflow: "hidden",
        maxHeight: 240,
    },
    routeItem: {
        borderWidth: 1,
        borderRadius: 12,
        paddingHorizontal: 14,
        paddingVertical: 12,
        marginBottom: 10,
    },
    stylesList: {
        flexDirection: "row",
        marginBottom: 10,
    },
    styleItem: {
        borderWidth: 1,
        borderRadius: 20,
        paddingHorizontal: 16,
        paddingVertical: 8,
        marginRight: 10,
    },
    selectedHint: {
        opacity: 0.8,
        fontSize: 12,
    },
    multilineInput: {
        minHeight: 96,
        textAlignVertical: "top",
        paddingTop: 12,
    },
	webSheet: {
        width: "100%",
        maxWidth: 900, //
        alignSelf: "center",
        borderRadius: 24,
    },
    webRowContainer: {
        flexDirection: "row",
        gap: 30,
        alignItems: "flex-start",
    },
    webLeftColumn: {
        flex: 1,
        maxWidth: 350,
    },
    webRightColumn: {
        flex: 2,
    },
	selectedGrade: {
		textTransform: "uppercase",
	},
    deviceSummary: {
        marginBottom: 12,
        gap: 6,
    },
    selectedCard: {
        flexDirection: "row",
        alignItems: "center",
        borderWidth: 2,
        borderRadius: 14,
        paddingVertical: 12,
        paddingLeft: 14,
        paddingRight: 6,
    },
    selectedCardText: { flex: 1 },
    selectedCardLabel: { fontSize: 12, opacity: 0.7, fontWeight: "700", textTransform: "uppercase" },
    selectedCardName: { fontSize: 18, fontWeight: "800", marginVertical: 2 },
    selectedCardMeta: { opacity: 0.85 },
    selectedCardClear: { padding: 6 },
    newRouteLink: {
        flexDirection: "row",
        alignItems: "center",
        gap: 6,
        paddingVertical: 10,
    },
});
