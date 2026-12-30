export interface Sector {
    id_sektoru: number;
    nazwa_sektoru: string;
    id_rejonu: number;
    szerokosc_geograficzna: number;
    dlugosc_geograficzna: number;
}

export interface Region {
    id_rejonu: number;
    nazwa_rejonu: string;
    szerokosc_geograficzna: number;
    dlugosc_geograficzna: number;
    kraj?: string;
    // Sztuczna ścianka (1 / true) - drogi tylko typu Sport, dodawane bez wyboru sektora i skały
    czy_sztuczny?: number | boolean;
}

export interface Rock {
    id_skaly: number;
    id_sektoru: number;
    nazwa_skaly: string;
    szerokosc_geograficzna: number;
    dlugosc_geograficzna: number;
    czy_zakaz: boolean;
    materia: string;
}