// Podsumowanie sesji pomiarowej z urządzenia (Pomiary_wyciagow), zapisywane razem z przejściem
export interface Measurement {
    id_sesji: string;
    id_urzadzenia: string | null;
    start_pomiaru: string;
    koniec_pomiaru: string;
    max_wysokosc: number | null;
    min_wysokosc: number | null;
    max_sila: number | null;
    liczba_zdarzen: number;
    utracone_proc: number | null;
    oprogramowanie: string | null;
}

export interface Ascent {
    id_przejscia: string;
    data: string;
    notatka: string;
    timeline_data?: object;
    id_uzytkownika: number;
    nazwa_stylu: string;
    id_drogi: string;
    synced?: number; 
    deleted?: number;
    sync_attempts?: number;
    sync_error?: string | null;
    nazwa_drogi?: string;
    typ_drogi?: string;
    wycena?: string;
	imie?: string;
	nazwisko?: string;
	username?: string;
    // Tylko przejścia z urządzenia RopeSync
    pomiar?: Measurement | null;
}

export interface AscenFeedItem extends Ascent {
	isLiked: boolean;
}

export interface AscentStyle{
	nazwa_stylu: string;
}

export interface UserStats {
    totalCount: number;
    sportCount: number;
    tradCount: number;
    mixedTradCount: number;
    boulderCount: number;
    bestSport?: Ascent;
    bestTrad?: Ascent;
    bestMixedTrad?: Ascent;
    bestBoulder?: Ascent;
    gradeChart: { label: string; count: number }[];
    weeklyChart: { label: string; count: number }[];
}

export interface AscentFilters {
    styles: string[];
	types: string[];
	dateFrom: string;
	dateTo: string;
	regionId?: number;
    sectorId?: number;
    routeId?: string;
 }