// Nazwy zdarzeń modelu pokazywane w aplikacji
const NAMES: Record<string, string> = {
    fall: "Odpadnięcie",
    shortRope: "Krótka lina",
    clip: "Wpinka",
    block: "Blok",
    climbing: "Wspinaczka",
};
export const detectionName = (label: string): string => NAMES[label] ?? label;
