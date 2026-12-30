import React, { useEffect, useState, useMemo, useRef } from "react";
import {
    StyleSheet,
    View,
    ScrollView,
    ActivityIndicator,
    PanResponder,
	Platform
} from "react-native";
import ThemedText from "./ThemedText";
import Spacer from "../components/Spacer";
import Ionicons from "@expo/vector-icons/Ionicons";

import { Colors } from "../constants/Colors";
import { useTheme } from "../contexts/ThemeContext";

import DelayedActivityIndicator from "./DelayedActivityIndicator";
import { parseTimeline, TimelineV2 } from "../lib/recording/heightline";

// Konfiguracja wizualna
const EVENT_CARD_HEIGHT = 60;

const CARD_MIN_GAP = 70; // Minimalny odstęp między początkami kart (w pikselach)
const SCALE_COLLISION_THRESHOLD = 15; // Próg kolizji ze skalą (w pikselach)

interface ThemedTimelineProps {
    timelineData: unknown;
}

type TimelineCardEvent = TimelineV2["events"][number] | { type: "anchor" };

interface TimelineItem {
    timestamp: number; // s od startu sesji
    height: number; // m
    event: TimelineCardEvent;
}

const EVENT_NAMES: Record<string, string> = {
    clip: "Wpinka",
    fall: "Odpadnięcie",
    block: "Blok",
    shortRope: "Krótka lina",
    anchor: "Stanowisko",
};

const formatClock = (seconds: number) => {
    const s = Math.max(0, Math.floor(seconds));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
};
const formatKn = (newtons: number | null | undefined) =>
    typeof newtons === "number" ? `${(newtons / 1000).toFixed(2)} kN` : "—";
const formatSeconds = (value: number) => `${value.toFixed(1)} s`;

const ThemedTimeline = ({ timelineData: propTimelineData }: ThemedTimelineProps) => {
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];

    const [timelineData, setTimelineData] = useState<{ timeline: TimelineItem[] } | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [scaleFactor, setScaleFactor] = useState<number>(45);
    const [initialZoomDistance, setInitialZoomDistance] = useState<number>(0);
    const [prevZoomDistance, setPrevZoomDistance] = useState<number>(0);
    const [maxTimelineHeight, setMaxTimelineHeight] = useState<number>(0);
    const contentHeightRatioRef = useRef<number>(0);
    const indicatorRef = useRef<View>(null); // Referencja do ikony na minimapie
    const [layoutHeight, setLayoutHeight] = useState<number>(0);

    const isDuringZoomRef = useRef<boolean>(false);

    const scrollViewRef = useRef<ScrollView>(null);
    const contentHeightRef = useRef<number>(0);
    const layoutHeightRef = useRef<number>(0);

    useEffect(() => {
        const processTimeline = async () => {
            if (!propTimelineData) {
                setError("Brak danych timeline.");
                setLoading(false);
                return;
            }

            try {
                setLoading(true);
                setError(null);

                // Format v2 (urządzenie RopeSync); każde zdarzenie i stanowisko to punkt na osi wysokości
                const timeline: TimelineV2 | null = parseTimeline(propTimelineData);
                if (!timeline) {
                    setError("Nieobsługiwany format danych przejścia.");
                    setLoading(false);
                    return;
                }
                const items: TimelineItem[] = timeline.events
                    .filter((e) => typeof e.heightM === "number")
                    .map((e) => ({ timestamp: e.tStartS, height: e.heightM as number, event: e }));
                if (timeline.anchor) {
                    items.push({
                        timestamp: timeline.anchor.tS,
                        height: timeline.anchor.heightM,
                        event: { type: "anchor" },
                    });
                }
                if (items.length === 0) {
                    setError("Brak danych o wysokości w tym przejściu.");
                    setLoading(false);
                    return;
                }
                setTimelineData({ timeline: items });

                // Dynamiczne obliczanie max wysokości
                const highestPoint = Math.max(...items.map((item) => item.height), timeline.routeLengthM ?? 0, 0);
                setMaxTimelineHeight(Math.ceil(highestPoint));
            } catch (err: any) {
                console.error("Błąd przetwarzania timeline:", err);
                setError(`Błąd: ${err.message}`);
            } finally {
                setLoading(false);
            }
        };

        processTimeline();
    }, [propTimelineData]);

    // Logika obliczania pozycji zdarzeń (unikanie kolizji)
    const processedEvents = useMemo(() => {
        if (!timelineData?.timeline) return [];

        // Sortujemy po wysokości (od dołu do góry)
        const sorted = [...timelineData.timeline].sort(
            (a, b) => a.height - b.height,
        );

        let lastDisplayY = -Infinity;

        return sorted.map((item) => {
            const idealY = item.height * scaleFactor;
            // Karta musi być przynajmniej CARD_MIN_GAP powyżej poprzedniej
            const displayY = Math.max(idealY, lastDisplayY + CARD_MIN_GAP);
            lastDisplayY = displayY;

            return {
                ...item,
                idealY,
                displayY,
                hasStalk: displayY > idealY + 5, // Czy rysować linię łączącą
            };
        });
    }, [timelineData, scaleFactor]);

    // Synchroniczne obliczanie wysokości (bez czekania na render)
    const totalTimelineHeight = useMemo(() => {
        if (!processedEvents || processedEvents.length === 0) return 1; // Zabezpieczenie przed dzieleniem przez zero

        return Math.max(
            maxTimelineHeight * scaleFactor,
            (processedEvents[processedEvents.length - 1]?.displayY || 0) + 100,
        );
    }, [maxTimelineHeight, scaleFactor, processedEvents]);

    // Logika sprawdzania kolizji ze skalą
    const shouldShowScaleMark = (height: number) => {
        const scaleY = height * scaleFactor;
        // Ukryj jeśli dowolne zdarzenie jest zbyt blisko (idealY to miejsce etykiety metrażu zdarzenia)
        return !processedEvents.some(
            (event) =>
                Math.abs(event.idealY - scaleY) < SCALE_COLLISION_THRESHOLD,
        );
    };

    const getEventColor = (type: string) => {
        switch (type) {
            case "fall":
                return Colors.error;
            case "clip":
                return "#44AAFF";
			case "block":
                return "#bb00b1";
            case "shortRope":
                return Colors.warn;
            case "anchor":
                return "#44FF44";
            default:
                return theme.iconColour;
        }
    };

    const getDistance = (touches: any[]) => {
        const dx = Math.abs(touches[0].locationX - touches[1].locationX);
        const dy = Math.abs(touches[0].locationY - touches[1].locationY);
        return Math.sqrt(dx * dx + dy * dy);
    };

    const panResponder = PanResponder.create({
        onStartShouldSetPanResponder: () => false,
        onMoveShouldSetPanResponder: (evt) =>
            evt.nativeEvent.touches.length >= 2, // aktywacja tylko gdy są 2 pukty dotyku

        onPanResponderGrant: (event, gestureState) => {
            const touches = event.nativeEvent.touches;
            if (touches.length >= 2) {
                isDuringZoomRef.current = true;
                const distance = getDistance(touches);
                setInitialZoomDistance(distance);
            }
        },

        onPanResponderMove: (event, gestureState) => {
            const touches = event.nativeEvent.touches;

            if (touches.length >= 2) {
                const distance =
                    getDistance(touches) - // róznica dystansu między palcami
                    initialZoomDistance - // odejmujemy początkowy dystans aby liczyła się tylko róznica
                    prevZoomDistance; // odejmujmey poprzednią róznicę dystansu aby zapobiec kumulowaniu się przyblizena

                const isNegative = distance < 0;
                const zoom =
                    (Math.sqrt(Math.abs(distance)) * (isNegative ? -1 : 1)) / 2; // pierwastek i dzielenie aby spowolnić i wygładzić przyblianie
                const finalScaleFactor = zoom + scaleFactor;
                if (finalScaleFactor > 40 && finalScaleFactor < 200) {
                    setScaleFactor(zoom + scaleFactor);
                }
                // handeFixLauoutWhenZoom();
                setPrevZoomDistance(distance);
            }
        },
        onPanResponderRelease: () => {
            isDuringZoomRef.current = false;
        },
        onPanResponderTerminate: () => {
            isDuringZoomRef.current = false;
        },
    });

    const handeFixLauoutWhenZoom = () => {
        // Scrollable area to różnica między całym kontentem a widocznym oknem
        const maxScroll = contentHeightRef.current - layoutHeightRef.current;

        if (maxScroll > 0) {
            scrollViewRef.current?.scrollTo({
                x: 0,
                y: contentHeightRatioRef.current * maxScroll,
                animated: false,
            });
        }
    };

    if (loading) {
        return (
            <View style={{ padding: 20, alignItems: "center" }}>
                <DelayedActivityIndicator 
                    isLoading={loading} 
                    size="large" 
                    style={{ marginTop: 20 }} 
                />
                <ThemedText style={{ marginTop: 10 }}>
                    Ładowanie danych...
                </ThemedText>
            </View>
        );
    }

    if (error || !timelineData) {
        return (
            <View style={{ padding: 20, alignItems: "center" }}>
                <Ionicons
                    name="alert-circle-outline"
                    size={40}
                    color={Colors.error}
                />
                <ThemedText
                    style={{
                        color: Colors.error,
                        textAlign: "center",
                        marginTop: 10,
                    }}
                >
                    {error || "Błąd danych."}
                </ThemedText>
            </View>
        );
    }

    return (
        <>
            <View style={{ display: "flex", flexDirection: "row", flex: 1 }}>
                <ScrollView
                    ref={scrollViewRef}
                    contentContainerStyle={styles.scrollContainer}
                    showsVerticalScrollIndicator={false}
                    scrollEventThrottle={24}
                    style={{ transform: [{ scaleY: -1 }] }}
                    onLayout={(e) => {
                        const h = e.nativeEvent.layout.height;
                        layoutHeightRef.current = h;
                        setLayoutHeight(h);
                    }}
                    onContentSizeChange={(contentWidth, contentHeight) => {
                        contentHeightRef.current = contentHeight;

                        // MAGIA: Zmieniamy pozycję scrolla dopiero, gdy nowa wysokość jest gotowa
                        if (isDuringZoomRef.current) {
                            const maxScroll =
                                contentHeight - layoutHeightRef.current;
                            if (maxScroll > 0) {
                                scrollViewRef.current?.scrollTo({
                                    x: 0,
                                    y:
                                        contentHeightRatioRef.current *
                                        maxScroll,
                                    animated: false,
                                });
                            }
                        }
                    }}
                    onScroll={(e) => {
                        const currentY = e.nativeEvent.contentOffset.y;
                        const maxScroll =
                            contentHeightRef.current -
                            e.nativeEvent.layoutMeasurement.height;

                        if (maxScroll > 0) {
                            // Zabezpieczenie: Wykonujemy to TYLKO gdy nie zoomujemy
                            if (!isDuringZoomRef.current) {
                                const ratio = Math.max(
                                    0,
                                    Math.min(1, currentY / maxScroll),
                                );
                                contentHeightRatioRef.current = ratio; // Przeniesione do środka if'a!

								const newBottomValue = ratio * layoutHeightRef.current;

								if (Platform.OS === 'web') {
									if (indicatorRef.current) {
										(indicatorRef.current as any).style.bottom = `${newBottomValue}px`;
									}
								} else {
									indicatorRef.current?.setNativeProps({
										style: {
											bottom: newBottomValue,
										},
									});
								}
                            }
                        }
                    }}
                >
                    <View
                        style={[
                            styles.container,
                            {
                                height: totalTimelineHeight,
                                transform: [{ scaleY: -1 }],
                            },
                        ]}
                        {...panResponder.panHandlers}
                    >
                        {/* Oś pionowa po lewej*/}
                        <View
                            style={[
                                styles.verticalLine,
                                { backgroundColor: theme.text },
                            ]}
                        />

                        {/* Skala wysokości (tylko te co nie kolidują) */}
                        {Array.from({
                            length: Math.ceil(maxTimelineHeight / 5) + 1,
                        }).map((_, i) => {
                            const h = i * 5;
                            if (!shouldShowScaleMark(h)) return null;
                            return (
                                <View
                                    key={h}
                                    style={[
                                        styles.scaleMark,
                                        { bottom: h * scaleFactor },
                                    ]}
                                >
                                    <ThemedText
                                        style={[
                                            styles.scaleText,
                                            { color: theme.iconColour },
                                        ]}
                                    >
                                        {h} m —
                                    </ThemedText>
                                </View>
                            );
                        })}

                        {/* Eventy */}
                        {processedEvents.map((item, index: number) => {
                            const event = item.event;
                            const eventColor = getEventColor(event.type);

                            return (
                                <React.Fragment key={index}>
                                    {/* 1. Kropka i etykieta wysokości na osi (zawsze w idealnym miejscu) */}
                                    <View
                                        style={[
                                            styles.axisPoint,
                                            { bottom: item.idealY },
                                        ]}
                                    >
                                        <View style={styles.heightLabelWrapper}>
                                            <ThemedText
                                                style={styles.heightLabelText}
                                            >
                                                {item.height.toFixed(1)} m
                                            </ThemedText>
                                        </View>
                                        <View
                                            style={[
                                                styles.dot,
                                                {
                                                    backgroundColor: eventColor,
                                                    borderColor:
                                                        theme.background,
                                                },
                                            ]}
                                        />
                                    </View>

                                    {/* 2. Stałka (łącznik) jeśli jest przesunięcie */}
                                    {item.hasStalk && (
                                        <>
                                            <View
                                                style={[
                                                    styles.stalkVertical,
                                                    {
                                                        bottom:
                                                            item.idealY + 10,
                                                        height:
                                                            item.displayY -
                                                            item.idealY,
                                                        backgroundColor:
                                                            eventColor,
                                                        opacity: 0.6,
                                                    },
                                                ]}
                                            />
                                            <View
                                                style={[
                                                    styles.stalkHorizontal,
                                                    {
                                                        bottom:
                                                            item.displayY + 10,
                                                        backgroundColor:
                                                            eventColor,
                                                        opacity: 0.6,
                                                    },
                                                ]}
                                            />
                                        </>
                                    )}

                                    {/* 3. Karta zdarzenia (może być przesunięta w górę) */}
                                    <View
                                        style={[
                                            styles.cardWrapper,
                                            {
                                                bottom:
                                                    10 +
                                                    item.displayY -
                                                    EVENT_CARD_HEIGHT / 2,
                                            },
                                        ]}
                                    >
                                        <View
                                            style={[
                                                styles.eventCard,
                                                {
                                                    height: EVENT_CARD_HEIGHT,
                                                    borderColor: eventColor,
                                                    backgroundColor:
                                                        theme.uiBackground,
                                                },
                                            ]}
                                        >
                                            <View style={styles.cardHeader}>
                                                <ThemedText
                                                    style={styles.eventType}
                                                >
                                                    {EVENT_NAMES[event.type] ?? event.type}
                                                </ThemedText>
                                                <ThemedText
                                                    style={{ fontSize: 11 }}
                                                >
                                                    <Ionicons
                                                        name="timer-outline"
                                                        size={11}
                                                        color={theme.text}
                                                    />{" "}
                                                    {formatClock(item.timestamp)}
                                                </ThemedText>
                                            </View>

                                            {event.type === "fall" && (
                                                <ThemedText style={styles.detailText}>
                                                    Lot:{" "}
                                                    <ThemedText bold>
                                                        {typeof event.fallDistanceM === "number" ? `${event.fallDistanceM.toFixed(1)} m` : "—"}
                                                    </ThemedText>{" "}
                                                    | Czas: <ThemedText bold>{formatSeconds(event.tEndS - event.tStartS)}</ThemedText>{" "}
                                                    | Siła: <ThemedText bold>{formatKn(event.peakForceN)}</ThemedText>
                                                </ThemedText>
                                            )}
                                            {event.type === "clip" && (
                                                <ThemedText style={styles.detailText}>
                                                    Wpinka: <ThemedText bold>{formatSeconds(event.tEndS - event.tStartS)}</ThemedText>{" "}
                                                    | Siła: <ThemedText bold>{formatKn(event.peakForceN)}</ThemedText>
                                                </ThemedText>
                                            )}
                                            {(event.type === "block" || event.type === "shortRope") && (
                                                <ThemedText style={styles.detailText}>
                                                    Czas: <ThemedText bold>{formatSeconds(event.tEndS - event.tStartS)}</ThemedText>
                                                    {typeof event.peakForceN === "number" && (
                                                        <>
                                                            {" "}| Siła: <ThemedText bold>{formatKn(event.peakForceN)}</ThemedText>
                                                        </>
                                                    )}
                                                </ThemedText>
                                            )}
                                            {event.type === "anchor" && (
                                                <ThemedText style={styles.detailText}>Najwyższy punkt przejścia</ThemedText>
                                            )}
                                        </View>
                                    </View>
                                </React.Fragment>
                            );
                        })}
                    </View>
                </ScrollView>
                {/* Oś pionowa po prawej*/}
                <View
                    style={[
                        {
                            width: 24,
                            height: layoutHeight,
                            display: "flex",
                            justifyContent: "center",
                            alignItems: "center",
                        },
                    ]}
                >
                    <View
                        style={[
                            styles.verticalLineRight,
                            { backgroundColor: theme.text },
                        ]}
                    />

                    <View
                        ref={indicatorRef}
                        style={[
                            styles.axisPointUser,
                            {
                                backgroundColor: theme.background,
                                bottom:
                                    contentHeightRatioRef.current *
                                    layoutHeight,
                            },
                        ]}
                    >
                        <Ionicons
                            size={24}
                            name="person"
                            color={theme.iconColour}
                        />
                    </View>
                    {processedEvents.map((item, index: number) => {
                        const event = item.event;
                        const eventColor = getEventColor(event.type);

                        return (
                            <React.Fragment key={index}>
                                {/* 1. Kropka na prawej osi (mini-mapa) */}
                                <View
                                    style={[
                                        styles.axisPointRight,
                                        {
                                            bottom:
                                                (item.displayY /
                                                    totalTimelineHeight) *
                                                layoutHeight,
                                        },
                                    ]}
                                >
                                    <View
                                        style={[
                                            styles.dotMini,
                                            {
                                                backgroundColor: eventColor,
                                                borderColor: theme.background,
                                            },
                                        ]}
                                    />
                                </View>
                            </React.Fragment>
                        );
                    })}
                </View>
            </View>
        </>
    );
};

const styles = StyleSheet.create({
    scrollContainer: {
        paddingVertical: 40,
        paddingLeft: 10,
        paddingRight: 40,
    },
    container: {
        width: "100%",
        position: "relative",
        marginLeft: 45,
    },
    verticalLine: {
        position: "absolute",
        left: 0,
        top: 0,
        bottom: 0,
        width: 4,
        borderRadius: 2,
    },
    verticalLineRight: {
        height: "100%",

        position: "relative",
        width: 2,
        opacity: 0.6,
        borderRadius: 2,
    },
    axisPointUser: {
        position: "absolute",
        borderRadius: 40,
        zIndex: 10,
    },
    scaleMark: {
        position: "absolute",
        left: -45,
        flexDirection: "row",
        alignItems: "center",
    },
    scaleText: {
        fontSize: 11,
        width: 40,
        textAlign: "right",
        opacity: 0.6,
    },
    axisPoint: {
        position: "absolute",
        left: -8,
        flexDirection: "row",
        alignItems: "center",
        zIndex: 10,
    },
    axisPointRight: {
        position: "absolute",
        flexDirection: "row",
        alignItems: "center",
        zIndex: 9,
    },
    heightLabelWrapper: {
        left: -75,
        position: "absolute",
        width: 70,
    },
    heightLabelText: {
        fontSize: 12,
        textAlign: "right",
        fontWeight: "600",
    },
    dot: {
        width: 20,
        height: 20,
        borderRadius: 10,
        borderWidth: 3,
        elevation: 4,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.3,
    },
    dotMini: {
        width: 15,
        height: 15,
        borderRadius: 10,
        borderWidth: 3,
        elevation: 4,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.3,
    },
    stalkVertical: {
        position: "absolute",
        left: 6, // Po prawej od kropki
        width: 3,
        zIndex: 1,
    },
    stalkHorizontal: {
        position: "absolute",
        left: 6,
        width: 12,
        height: 3,
        zIndex: 1,
    },
    cardWrapper: {
        position: "absolute",
        left: 15,
        width: "90%",
    },
    eventCard: {
        padding: 10,
        borderRadius: 10,
        borderLeftWidth: 5,
        elevation: 2,
        shadowColor: "#000",
        shadowOffset: { width: 0, height: 1 },
        shadowOpacity: 0.2,
    },
    cardHeader: {
        flexDirection: "row",
        justifyContent: "space-between",
        alignItems: "center",
        marginBottom: 4,
    },
    eventType: {
        fontWeight: "bold",
        fontSize: 13,
    },
    detailText: {
        fontSize: 12,
        lineHeight: 18,
    },
});

export default ThemedTimeline;
