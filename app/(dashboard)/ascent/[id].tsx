import {
    StyleSheet,
    ActivityIndicator,
    View,
    TouchableOpacity,
    Alert,
	Platform
} from "react-native";
import { useLocalSearchParams, Stack } from "expo-router";
import { useRouter } from "expo-router";

import { useAscentDetails, useDeleteAscent } from "../../../lib/hooks/useAscents";

import ThemedView from "../../../components/ThemedView";
import ThemedText from "../../../components/ThemedText";
import Spacer from "../../../components/Spacer";
import ThemedTimeline from "../../../components/ThemedTimeline";
import { parseTimeline } from "../../../lib/recording/heightline";
import DelayedActivityIndicator from "../../../components/DelayedActivityIndicator";

import FontAwesome6 from "@expo/vector-icons/FontAwesome6";

import RouteTypeBadge from "../../../components/Badges/RouteTypeBadge";
import RouteGradeBadge from "../../../components/Badges/RouteGradeBadge";
import RouteStyleBadge from "../../../components/Badges/RouteStyleBadge";

import { useTheme } from "../../../contexts/ThemeContext";
import { Colors } from "../../../constants/Colors";

import { useAuth } from "../../../contexts/AuthContext";

import { useSnackbar } from "../../../contexts/SnackbarContext";

const AscentDetails = () => {
    const { id, userId: searchUserId } = useLocalSearchParams<{
        id: string;
        userId?: string;
    }>();
    const { showSnackbar } = useSnackbar();
    const router = useRouter();

    const { currentUserId: userId } = useAuth();
    const currentUserId = Number(userId);

    const { data: ascent, isLoading } = useAscentDetails(id, searchUserId ? Number(searchUserId) : undefined);
    const { mutate: deleteAscent } = useDeleteAscent();

    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];

    const handleDelete = () => {
		if (Platform.OS === 'web') {
		const confirmed = window.confirm(`Usuń przejście\n\nCzy na pewno chcesz usunąć przejście "${ascent?.nazwa_drogi}"?`);
				if (confirmed) {
					deleteAscent(id, {
                        onSuccess: () => {
                            router.back();
                        }
                    });
				}
		} else {
			Alert.alert(
				"Usuń przejście",
				`Czy na pewno chcesz usunąć przejście "${ascent?.nazwa_drogi}"?`,
				[
					{ text: "Anuluj", style: "cancel" },
					{
						text: "Usuń",
						style: "destructive",
						onPress: async () => {
                            if (ascent?.id_przejscia) {
                                deleteAscent(id, {
                                    onSuccess: () => {
                                        router.back();
                                        showSnackbar({
                                            message: `Przejscie drogi ${ascent?.nazwa_drogi} zostało usunięte`,
                                            type: "success",
                                        });
                                    },
                                    onError: () => {
                                        showSnackbar({
                                            message: "Nie udało się usunąć przejścia",
                                            type: "error",
                                        });
                                    }
                                });
                            }
						},
					},
				],
			);
		};
    };

    if (isLoading) {
        return (
            <ThemedView
                style={[styles.container, { justifyContent: "center" }]}
                safe
            >
                <DelayedActivityIndicator 
                    isLoading={isLoading} 
                    size="large" 
                    color={theme.iconColourFocused} 
                    style={{ marginTop: 20 }} 
                />
            </ThemedView>
        );
    }

    if (!ascent) {
        return (
            <ThemedView style={styles.container}>
                <Stack.Screen options={{ title: "Nie znaleziono" }} />
                <Spacer />
                <ThemedText
                    title
                    style={[styles.title, { textAlign: "center" }]}
                >
                    Podłącz się do internetu aby przejrzeć szczególy tego
                    przejscia!
                </ThemedText>
            </ThemedView>
        );
    }

    return (
        <ThemedView style={styles.container} scroll>
            <Stack.Screen
                options={{
                    title:
                        currentUserId !== ascent.id_uzytkownika &&
                        "username" in ascent
                            ? `${ascent.imie} ${ascent.nazwisko}`
                            : "Szczegóły",
                    headerRight: () =>
                        currentUserId === ascent.id_uzytkownika ? (
                            <TouchableOpacity
                                onPress={handleDelete}
                                style={{ marginRight: 20 }}
                            >
                                <FontAwesome6
                                    name="trash-can"
                                    color={theme.iconColour}
                                    size={22}
                                />
                            </TouchableOpacity>
                        ) : null,
                }}
            />
            <Spacer height={16} />
            <ThemedText title style={styles.title}>
                {ascent.nazwa_drogi}
            </ThemedText>
            <View style={styles.subtitle}>
                <RouteTypeBadge route_type={ascent.typ_drogi ?? ""} />
                <RouteGradeBadge route_grade={ascent.wycena ?? ""} />
                <RouteStyleBadge route_style={ascent.nazwa_stylu ?? ""} />
            </View>

            <Spacer height={28} />
            <ThemedText style={styles.noteLabel}>Notatka:</ThemedText>
            <ThemedText style={styles.note}>
                {ascent.notatka || "Brak notatki"}
				
            </ThemedText>
            {/* Wykres tylko dla przejść z urządzenia (format v2); ręczne przejścia nie mają przebiegu */}
            {parseTimeline(ascent.timeline_data) && (
                    <>
                        <Spacer height={10} />
                        <ThemedTimeline timelineData={ascent.timeline_data} />
                    </>
                )}

            <Spacer height={20} />
            <ThemedText style={{ opacity: 0.5, fontSize: 12 }}>
                ID Przejścia: {ascent.id_przejscia}
            </ThemedText>
            <Spacer height={40} />
        </ThemedView>
    );
};

export default AscentDetails;

const styles = StyleSheet.create({
    container: {
        flex: 1,
        paddingHorizontal: 20,
    },
    title: {
        fontSize: 28,
        fontWeight: "bold",
        marginBottom: 5,
    },
    subtitle: {
        display: "flex",
        flexDirection: "row",
        gap: 6,
    },
    noteLabel: {
        fontSize: 14,
        fontWeight: "bold",
        marginBottom: 5,
        opacity: 0.5,
    },
    note: {
        fontSize: 16,
        fontStyle: "italic",
        lineHeight: 24,
    },
    timeline: {
        height: 100,
    },
});
