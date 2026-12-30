export interface Route {
    id_drogi: string;
    typ_drogi: string;
    nazwa_drogi: string;
    nazwa_skaly: string;
    skala: string;}

export interface RouteListItem extends Route{
	nazwa_rejonu: string;
	wycena: string;
	id_rejonu?: number;
	id_sektoru?: number;
}

export interface RouteDetails extends Route {
    opis?: string;
    dlugosc_drogi?: number;
    liczba_ringow?: number;
    stanowisko?: string;
    czy_stanowiska?: boolean;
    wysokosc?: number;
    liczba_potrzebnych_crashpadow?: number;
    potrzebny_sprzet?: string;
    nazwa_sektoru: string;
    nazwa_rejonu: string;
}

export interface RouteFilters {
    nazwa_drogi?: string;
    skala?: string;
    typ_drogi?: string;
	id_sektoru?: number;
}
// Nowa droga dodawana przez użytkownika (POST /routes). Dokładnie jedno z: id_skaly, id_rejonu (ścianka).
export interface NewRouteInput {
    nazwa_drogi: string;
    typ_drogi: "Sport" | "Trad" | "Mixed trad";
    id_skaly?: number;
    id_rejonu?: number;
    wycena: string; // klucz Skale_linowe.francuska
    dlugosc_drogi?: number | null;
    opis?: string | null;
    // ID wyliczone przez telefon (serwer sprawdza, czy się zgadza)
    id_drogi?: string;
}

export interface CreatedRoute {
    id_drogi: string;
    nazwa_drogi: string;
    typ_drogi: string;
    nazwa_skaly: string;
    wycena: string; // etykieta do wyświetlenia (Kurtyka)
}

export interface GradeOption {
    francuska: string;
    kurtyki: string;
    yds: string;
}
