import { useMemo, useState } from "react";
import { StyleSheet, View } from "react-native";
import Svg, { Circle, Line, Polyline, Text as SvgText } from "react-native-svg";

import { Colors } from "../constants/Colors";
import { useTheme } from "../contexts/ThemeContext";
import type { TimelineV2 } from "../lib/recording/heightline";

// Mały wykres przejścia: wysokość w czasie (profil 1 Hz) i zdarzenia na wysokości, na której wystąpiły.
// Do podglądu sesji przed zapisem; pełny, przewijany wykres to ThemedTimeline.

const EVENT_COLORS: Record<string, string> = {
    clip: "#44AAFF",
    fall: Colors.error,
    block: "#bb00b1",
    shortRope: Colors.warn,
    anchor: "#44FF44",
};

const PADDING = { left: 34, right: 10, top: 10, bottom: 22 };

interface Props {
    timeline: TimelineV2;
    height?: number;
}

const HeightlineChart = ({ timeline, height = 180 }: Props) => {
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];
    const [width, setWidth] = useState(0);

    const chart = useMemo(() => {
        const plotW = Math.max(0, width - PADDING.left - PADDING.right);
        const plotH = height - PADDING.top - PADDING.bottom;
        const duration = Math.max(1, timeline.durationS);
        const heights = [
            ...(timeline.profile ?? []).map((p) => p[1]),
            ...timeline.events.map((e) => e.heightM ?? 0),
            timeline.routeLengthM ?? 0,
            1,
        ];
        const maxH = Math.ceil(Math.max(...heights));
        const minH = Math.min(0, Math.floor(Math.min(...heights)));
        const x = (t: number) => PADDING.left + (Math.min(Math.max(t, 0), duration) / duration) * plotW;
        const y = (h: number) => PADDING.top + plotH - ((h - minH) / (maxH - minH || 1)) * plotH;
        const line = (timeline.profile ?? []).map(([t, h]) => `${x(t).toFixed(1)},${y(h).toFixed(1)}`).join(" ");
        return { x, y, maxH, minH, line, plotH, duration };
    }, [timeline, width, height]);

    const minutes = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, "0")}`;

    return (
        <View style={styles.wrapper} onLayout={(e) => setWidth(e.nativeEvent.layout.width)}>
            {width > 0 && (
                <Svg width={width} height={height}>
                    {/* Osie */}
                    <Line x1={PADDING.left} y1={PADDING.top} x2={PADDING.left} y2={height - PADDING.bottom} stroke={theme.border} strokeWidth={1} />
                    <Line
                        x1={PADDING.left}
                        y1={height - PADDING.bottom}
                        x2={width - PADDING.right}
                        y2={height - PADDING.bottom}
                        stroke={theme.border}
                        strokeWidth={1}
                    />
                    <SvgText x={PADDING.left - 4} y={chart.y(chart.maxH) + 4} fontSize={10} fill={theme.text} textAnchor="end">
                        {`${chart.maxH} m`}
                    </SvgText>
                    <SvgText x={PADDING.left - 4} y={chart.y(chart.minH)} fontSize={10} fill={theme.text} textAnchor="end">
                        {`${chart.minH} m`}
                    </SvgText>
                    <SvgText x={PADDING.left} y={height - 6} fontSize={10} fill={theme.text}>
                        0:00
                    </SvgText>
                    <SvgText x={width - PADDING.right} y={height - 6} fontSize={10} fill={theme.text} textAnchor="end">
                        {minutes(chart.duration)}
                    </SvgText>

                    {/* Profil wysokości */}
                    {chart.line.length > 0 && <Polyline points={chart.line} fill="none" stroke={theme.text} strokeWidth={2} strokeOpacity={0.8} />}

                    {/* Zdarzenia */}
                    {timeline.events
                        .filter((e) => typeof e.heightM === "number")
                        .map((e, i) => (
                            <Circle
                                key={i}
                                cx={chart.x(e.tStartS)}
                                cy={chart.y(e.heightM as number)}
                                r={e.type === "fall" ? 6 : 5}
                                fill={EVENT_COLORS[e.type] ?? theme.iconColour}
                                stroke={theme.uiBackground}
                                strokeWidth={1.5}
                            />
                        ))}
                    {timeline.anchor && (
                        <Circle
                            cx={chart.x(timeline.anchor.tS)}
                            cy={chart.y(timeline.anchor.heightM)}
                            r={6}
                            fill={EVENT_COLORS.anchor}
                            stroke={theme.uiBackground}
                            strokeWidth={1.5}
                        />
                    )}
                </Svg>
            )}
        </View>
    );
};

export default HeightlineChart;

const styles = StyleSheet.create({
    wrapper: { width: "100%" },
});
