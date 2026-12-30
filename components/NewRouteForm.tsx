import { useEffect, useMemo, useRef, useState } from "react";
import { ActivityIndicator, ScrollView, StyleSheet, TouchableOpacity, View } from "react-native";

import ThemedText from "./ThemedText";
import ThemedTextInput from "./ThemedTextInput";
import ThemedButton from "./ThemedButton";
import Spacer from "./Spacer";
import { Colors } from "../constants/Colors";
import { useTheme } from "../contexts/ThemeContext";
import { useRegions, useRocksBySector, useSectorsByRegion } from "../lib/hooks/useLocations";
import { useCreateRoute, useGrades } from "../lib/hooks/useRoutes";
import type { CreatedRoute, NewRouteInput } from "../types/route";

// Dodanie nowej drogi z formularza przejścia. Droga należy do skały (rejon -> sektor -> skała)
// albo do sztucznej ścianki (wtedy tylko typ Sport). Ścianek użytkownik nie dodaje.

type Place = "rock" | "gym";
const ROCK_TYPES: NewRouteInput["typ_drogi"][] = ["Sport", "Trad", "Mixed trad"];

interface Props {
    initialName?: string;
    defaultPlace?: Place;
    onCreated: (route: CreatedRoute) => void;
    onCancel: () => void;
}

const Chip = ({ label, sub, selected, onPress }: { label: string; sub?: string; selected: boolean; onPress: () => void }) => {
    const { colorScheme } = useTheme();
    const theme = Colors[colorScheme];
    return (
        <TouchableOpacity
            onPress={onPress}
            style={[
                styles.chip,
                { backgroundColor: selected ? theme.iconColourFocused : theme.uiBackground, borderColor: theme.iconColourFocused },
            ]}
        >
            <ThemedText style={{ color: selected ? theme.background : theme.text, fontWeight: "700" }}>{label}</ThemedText>
            {sub ? <ThemedText style={{ color: selected ? theme.background : theme.text, fontSize: 11, opacity: 0.8 }}>{sub}</ThemedText> : null}
        </TouchableOpacity>
    );
};

const ChipRow = ({ children, centered = false }: { children: React.ReactNode; centered?: boolean }) => {
    // centered: lista startuje przewinięta do połowy (np. wyceny 1-9c - środek ok. 6c/7a)
    const ref = useRef<ScrollView>(null);
    const widthRef = useRef(0);
    const centeredRef = useRef(false);
    const center = (contentWidth: number) => {
        if (!centered || centeredRef.current || widthRef.current === 0 || contentWidth <= widthRef.current) return;
        centeredRef.current = true;
        ref.current?.scrollTo({ x: (contentWidth - widthRef.current) / 2, animated: false });
    };
    return (
        <ScrollView
            ref={ref}
            horizontal
            showsHorizontalScrollIndicator={false}
            keyboardShouldPersistTaps="handled"
            style={styles.chipRow}
            onLayout={(e) => {
                widthRef.current = e.nativeEvent.layout.width;
            }}
            onContentSizeChange={(w) => center(w)}
        >
            {children}
        </ScrollView>
    );
};

const Loading = () => <ActivityIndicator size="small" style={{ alignSelf: "flex-start", marginVertical: 6 }} />;

const NewRouteForm = ({ initialName = "", defaultPlace = "gym", onCreated, onCancel }: Props) => {
    const [place, setPlace] = useState<Place>(defaultPlace);
    const [name, setName] = useState(initialName);
    const [regionId, setRegionId] = useState<number | null>(null);
    const [sectorId, setSectorId] = useState<number | null>(null);
    const [rockId, setRockId] = useState<number | null>(null);
    const [type, setType] = useState<NewRouteInput["typ_drogi"]>("Sport");
    const [grade, setGrade] = useState<string | null>(null);
    const [length, setLength] = useState("");
    const [error, setError] = useState("");

    const { data: regions = [], isLoading: regionsLoading } = useRegions();
    const gyms = useMemo(() => regions.filter((r) => Boolean(r.czy_sztuczny)), [regions]);
    const crags = useMemo(() => regions.filter((r) => !r.czy_sztuczny), [regions]);
    const { data: sectors = [], isFetching: sectorsLoading } = useSectorsByRegion(regionId, {
        enabled: place === "rock" && regionId !== null,
    });
    const { data: rocks = [], isFetching: rocksLoading } = useRocksBySector(sectorId ?? -1, {
        enabled: place === "rock" && sectorId !== null,
    });
    const { data: grades = [], isLoading: gradesLoading } = useGrades();
    const createRoute = useCreateRoute();

    // Zmiana miejsca czyści wybory poniżej
    useEffect(() => {
        setRegionId(null);
        setSectorId(null);
        setRockId(null);
        if (place === "gym") setType("Sport");
    }, [place]);
    useEffect(() => {
        setSectorId(null);
        setRockId(null);
    }, [regionId]);
    useEffect(() => setRockId(null), [sectorId]);

    const lengthValue = length.trim() === "" ? null : Number(length.replace(",", "."));
    const lengthValid = lengthValue === null || (Number.isFinite(lengthValue) && lengthValue > 0 && lengthValue <= 2000);
    const canSubmit =
        name.trim().length > 0 &&
        name.trim().length <= 100 &&
        grade !== null &&
        lengthValid &&
        (place === "gym" ? regionId !== null : rockId !== null);

    const submit = async () => {
        if (!canSubmit || grade === null) return;
        setError("");
        try {
            const route = await createRoute.mutateAsync({
                nazwa_drogi: name,
                typ_drogi: place === "gym" ? "Sport" : type,
                ...(place === "gym" ? { id_rejonu: regionId as number } : { id_skaly: rockId as number }),
                wycena: grade,
                dlugosc_drogi: lengthValue === null ? null : Math.round(lengthValue),
            });
            onCreated(route);
        } catch (e: any) {
            setError(e?.message ?? "Nie udało się dodać drogi.");
        }
    };

    return (
        <View style={styles.box}>
            <ThemedText style={styles.title}>Nowa droga</ThemedText>

            <ThemedText style={styles.label}>Gdzie</ThemedText>
            <ChipRow>
                <Chip label="Ścianka" selected={place === "gym"} onPress={() => setPlace("gym")} />
                <Chip label="Skały" selected={place === "rock"} onPress={() => setPlace("rock")} />
            </ChipRow>

            {place === "gym" ? (
                <>
                    <ThemedText style={styles.label}>Ścianka</ThemedText>
                    {regionsLoading ? (
                        <Loading />
                    ) : gyms.length === 0 ? (
                        <ThemedText style={styles.muted}>Brak ścianek w katalogu.</ThemedText>
                    ) : (
                        <ChipRow>
                            {gyms.map((g) => (
                                <Chip key={g.id_rejonu} label={g.nazwa_rejonu} selected={regionId === g.id_rejonu} onPress={() => setRegionId(g.id_rejonu)} />
                            ))}
                        </ChipRow>
                    )}
                </>
            ) : (
                <>
                    <ThemedText style={styles.label}>Rejon</ThemedText>
                    {regionsLoading && <Loading />}
                    <ChipRow>
                        {crags.map((r) => (
                            <Chip key={r.id_rejonu} label={r.nazwa_rejonu} selected={regionId === r.id_rejonu} onPress={() => setRegionId(r.id_rejonu)} />
                        ))}
                    </ChipRow>
                    {regionId !== null && (
                        <>
                            <ThemedText style={styles.label}>Sektor</ThemedText>
                            {sectorsLoading && sectors.length === 0 && <Loading />}
                            <ChipRow>
                                {sectors.map((s) => (
                                    <Chip key={s.id_sektoru} label={s.nazwa_sektoru} selected={sectorId === s.id_sektoru} onPress={() => setSectorId(s.id_sektoru)} />
                                ))}
                            </ChipRow>
                        </>
                    )}
                    {sectorId !== null && (
                        <>
                            <ThemedText style={styles.label}>Skała</ThemedText>
                            {rocksLoading && rocks.length === 0 && <Loading />}
                            <ChipRow>
                                {rocks.map((r) => (
                                    <Chip key={r.id_skaly} label={r.nazwa_skaly} selected={rockId === r.id_skaly} onPress={() => setRockId(r.id_skaly)} />
                                ))}
                            </ChipRow>
                        </>
                    )}
                    <ThemedText style={styles.label}>Typ drogi</ThemedText>
                    <ChipRow>
                        {ROCK_TYPES.map((t) => (
                            <Chip key={t} label={t} selected={type === t} onPress={() => setType(t)} />
                        ))}
                    </ChipRow>
                </>
            )}

            <ThemedText style={styles.label}>Nazwa drogi</ThemedText>
            <ThemedTextInput value={name} onChangeText={setName} placeholder="np. Żółta przewieszka" maxLength={100} />

            <Spacer height={10} />
            <ThemedText style={styles.label}>Wycena</ThemedText>
            {gradesLoading ? (
                <Loading />
            ) : grades.length === 0 ? (
                <ThemedText style={styles.muted}>Słownik wycen pobierze się przy najbliższej synchronizacji.</ThemedText>
            ) : (
                <ChipRow centered>
                    {grades.map((g) => (
                        <Chip key={g.francuska} label={g.francuska} sub={g.kurtyki} selected={grade === g.francuska} onPress={() => setGrade(g.francuska)} />
                    ))}
                </ChipRow>
            )}

            <ThemedText style={styles.label}>Długość [m] (opcjonalnie)</ThemedText>
            <ThemedTextInput
                value={length}
                onChangeText={setLength}
                keyboardType="numeric"
                placeholder="np. 15"
                error={lengthValid ? "" : "Podaj długość w metrach"}
            />

            {error ? <ThemedText style={styles.error}>{error}</ThemedText> : null}

            <Spacer height={12} />
            <View style={styles.actions}>
                <ThemedButton onPress={onCancel} style={[styles.action, styles.cancel]}>
                    <ThemedText style={styles.actionText}>Anuluj</ThemedText>
                </ThemedButton>
                <ThemedButton
                    onPress={submit}
                    disabled={!canSubmit || createRoute.isPending}
                    style={[styles.action, { opacity: !canSubmit || createRoute.isPending ? 0.4 : 1 }]}
                >
                    {createRoute.isPending ? (
                        <ActivityIndicator size="small" color="white" />
                    ) : (
                        <ThemedText style={styles.actionText}>Dodaj drogę</ThemedText>
                    )}
                </ThemedButton>
            </View>
        </View>
    );
};

export default NewRouteForm;

const styles = StyleSheet.create({
    box: { borderWidth: 1, borderColor: "rgba(128,128,128,0.35)", borderRadius: 14, padding: 14, marginBottom: 6 },
    title: { fontSize: 17, fontWeight: "800", marginBottom: 6 },
    label: { marginTop: 8, marginBottom: 6, fontWeight: "700" },
    muted: { opacity: 0.7, fontSize: 13 },
    error: { color: Colors.error, marginTop: 8 },
    chipRow: { flexDirection: "row" },
    chip: { borderWidth: 1, borderRadius: 20, paddingHorizontal: 14, paddingVertical: 7, marginRight: 8, alignItems: "center" },
    actions: { flexDirection: "row", gap: 10 },
    action: { flex: 1 },
    cancel: { backgroundColor: "#555" },
    actionText: { color: "white", textAlign: "center", fontWeight: "700" },
});
