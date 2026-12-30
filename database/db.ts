import { SQLiteDatabase } from "expo-sqlite";
import { DATABASE_SCHEMA, DATABASE_INDEXES } from "./schema";
import { seedMobileDatabase } from '../lib/utils/seedMobile';

const tableExists = async (db: SQLiteDatabase, table: string) =>
    (await db.getFirstAsync<{ ok: number }>(
        "SELECT 1 AS ok FROM sqlite_master WHERE type = 'table' AND name = ? COLLATE NOCASE",
        [table],
    )) !== null;

const columnExists = async (db: SQLiteDatabase, table: string, column: string) =>
    (await db.getAllAsync<{ name: string }>(`PRAGMA table_info(${table})`)).some(
        (c) => c.name.toLowerCase() === column.toLowerCase(),
    );

// Migracje krokowe ponad schematem bazowym (wersja 6).
// ZASADY: nigdy nie edytuj już wydanej migracji - dopisz kolejną z wyższym numerem;
// migracje nie mogą usuwać danych użytkownika (Przejscia, Pomiary_wyciagow).
// Nowe kolumny dodawaj TUTAJ, a nie w DATABASE_SCHEMA (to jest zamrożony stan wersji 6).
// isApplied sprawdza faktyczny schemat: migracja wykona się także wtedy, gdy user_version
// jest wyższy niż powinien (np. baza z wcześniejszych wersji deweloperskich).
const MIGRATIONS: {
    version: number;
    isApplied: (db: SQLiteDatabase) => Promise<boolean>;
    up: (db: SQLiteDatabase) => Promise<void>;
}[] = [
    {
        // Status synchronizacji przejścia: liczba prób i ostatni trwały błąd
        version: 7,
        isApplied: async (db) =>
            (await columnExists(db, "Przejscia", "sync_attempts")) &&
            (await columnExists(db, "Przejscia", "sync_error")),
        up: async (db) => {
            if (!(await columnExists(db, "Przejscia", "sync_attempts"))) {
                await db.execAsync("ALTER TABLE Przejscia ADD COLUMN sync_attempts INTEGER NOT NULL DEFAULT 0;");
            }
            if (!(await columnExists(db, "Przejscia", "sync_error"))) {
                await db.execAsync("ALTER TABLE Przejscia ADD COLUMN sync_error TEXT;");
            }
        },
    },
    {
        // Stan synchronizacji (np. kursor ostatnio pobranych zmian per użytkownik)
        version: 8,
        isApplied: (db) => tableExists(db, "sync_state"),
        up: async (db) => {
            await db.execAsync(`
                CREATE TABLE IF NOT EXISTS sync_state (
                    key TEXT PRIMARY KEY,
                    value TEXT
                );
            `);
        },
    },
    {
        // Sesje pomiarowe z urządzenia RopeSync (BLE): surowe próbki i zdarzenia oznaczane ręcznie.
        // Dane do eksportu CSV (np. do uczenia modelu). Nie są synchronizowane z serwerem.
        version: 9,
        isApplied: async (db) =>
            (await tableExists(db, "Sesje_pomiarowe")) &&
            (await tableExists(db, "Probki_sesji")) &&
            (await tableExists(db, "Zdarzenia_sesji")),
        up: async (db) => {
            await db.execAsync(`
                CREATE TABLE IF NOT EXISTS Sesje_pomiarowe (
                    id_sesji TEXT PRIMARY KEY,
                    id_uzytkownika INTEGER,
                    tryb TEXT NOT NULL CHECK (tryb IN ('live', 'sync')),
                    zrodlo TEXT NOT NULL DEFAULT 'synthetic' CHECK (zrodlo IN ('synthetic', 'sensor')),
                    status TEXT NOT NULL DEFAULT 'recording' CHECK (status IN ('recording', 'finished', 'aborted')),
                    rozpoczeto_ms INTEGER NOT NULL,
                    zakonczono_ms INTEGER,
                    firmware TEXT,
                    czestotliwosc_hz INTEGER,
                    mtu INTEGER,
                    liczba_probek INTEGER NOT NULL DEFAULT 0,
                    utracone_probki INTEGER NOT NULL DEFAULT 0,
                    zduplikowane_probki INTEGER NOT NULL DEFAULT 0,
                    bledne_ramki INTEGER NOT NULL DEFAULT 0,
                    wyslane_przez_urzadzenie INTEGER,
                    przepelnienia_urzadzenia INTEGER,
                    notatka TEXT,
                    wyeksportowano_ms INTEGER
                );

                CREATE TABLE IF NOT EXISTS Probki_sesji (
                    id_sesji TEXT NOT NULL,
                    seq INTEGER NOT NULL,
                    t_device_ms INTEGER NOT NULL,
                    t_rx_ms INTEGER NOT NULL,
                    alt_rel_m REAL,
                    pressure_hpa REAL,
                    ax REAL,
                    ay REAL,
                    az REAL,
                    qw REAL,
                    qx REAL,
                    qy REAL,
                    qz REAL,
                    force_n REAL,
                    PRIMARY KEY (id_sesji, seq),
                    FOREIGN KEY (id_sesji) REFERENCES Sesje_pomiarowe(id_sesji) ON DELETE CASCADE
                ) WITHOUT ROWID;

                CREATE TABLE IF NOT EXISTS Zdarzenia_sesji (
                    id_zdarzenia TEXT PRIMARY KEY,
                    id_sesji TEXT NOT NULL,
                    etykieta TEXT NOT NULL,
                    rodzaj TEXT NOT NULL CHECK (rodzaj IN ('point', 'interval')),
                    t_start_ms INTEGER NOT NULL,
                    t_end_ms INTEGER,
                    zrodlo TEXT NOT NULL DEFAULT 'manual',
                    notatka TEXT,
                    FOREIGN KEY (id_sesji) REFERENCES Sesje_pomiarowe(id_sesji) ON DELETE CASCADE
                );

                CREATE INDEX IF NOT EXISTS idx_zdarzenia_sesji ON Zdarzenia_sesji(id_sesji, t_start_ms);
                CREATE INDEX IF NOT EXISTS idx_sesje_pomiarowe_start ON Sesje_pomiarowe(rozpoczeto_ms);
            `);
        },
    },
    {
        // Protokół BLE v2: bajt statusu czujników, surowy odczyt tensometru, żyroskop,
        // wersja protokołu sesji i punkty odniesienia z ESP (tara, p0, orientacja zerowa).
        version: 10,
        isApplied: async (db) =>
            (await columnExists(db, "Probki_sesji", "status")) &&
            (await columnExists(db, "Probki_sesji", "load_raw")) &&
            (await columnExists(db, "Probki_sesji", "gz")) &&
            (await columnExists(db, "Sesje_pomiarowe", "protokol")) &&
            (await tableExists(db, "Kalibracje_sesji")),
        up: async (db) => {
            const newColumns: [string, string, string][] = [
                ["Probki_sesji", "status", "INTEGER"],
                ["Probki_sesji", "load_raw", "INTEGER"],
                ["Probki_sesji", "gx", "REAL"],
                ["Probki_sesji", "gy", "REAL"],
                ["Probki_sesji", "gz", "REAL"],
                ["Sesje_pomiarowe", "protokol", "INTEGER"],
            ];
            for (const [table, column, type] of newColumns) {
                if (!(await columnExists(db, table, column))) {
                    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
                }
            }
            await db.execAsync(`
                CREATE TABLE IF NOT EXISTS Kalibracje_sesji (
                    id_sesji TEXT NOT NULL,
                    t_device_ms INTEGER NOT NULL,
                    t_rx_ms INTEGER NOT NULL,
                    load_tare_raw INTEGER,
                    load_counts_per_n REAL,
                    p0_pa REAL,
                    ref_qw REAL,
                    ref_qx REAL,
                    ref_qy REAL,
                    ref_qz REAL,
                    temp_c REAL,
                    PRIMARY KEY (id_sesji, t_device_ms),
                    FOREIGN KEY (id_sesji) REFERENCES Sesje_pomiarowe(id_sesji) ON DELETE CASCADE
                ) WITHOUT ROWID;
            `);
        },
    },
    {
        // Urządzenie asekurującego: numer sesji w jego pamięci (do uzupełniania braków)
        // oraz zdarzenia i wyniki modelu. Osobno od Zdarzenia_sesji, które są etykietami do uczenia.
        version: 11,
        isApplied: async (db) =>
            (await columnExists(db, "Sesje_pomiarowe", "id_urzadzenia")) &&
            (await tableExists(db, "Detekcje_sesji")) &&
            (await tableExists(db, "Predykcje_sesji")),
        up: async (db) => {
            if (!(await columnExists(db, "Sesje_pomiarowe", "id_urzadzenia"))) {
                await db.execAsync("ALTER TABLE Sesje_pomiarowe ADD COLUMN id_urzadzenia TEXT;");
            }
            await db.execAsync(`
                CREATE UNIQUE INDEX IF NOT EXISTS idx_sesje_pomiarowe_urzadzenie
                    ON Sesje_pomiarowe(id_urzadzenia) WHERE id_urzadzenia IS NOT NULL;

                CREATE TABLE IF NOT EXISTS Detekcje_sesji (
                    id_sesji TEXT NOT NULL,
                    nr INTEGER NOT NULL,
                    etykieta TEXT NOT NULL,
                    t_start_ms INTEGER NOT NULL,
                    t_end_ms INTEGER,
                    pewnosc REAL NOT NULL,
                    dzwiek INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (id_sesji, nr),
                    FOREIGN KEY (id_sesji) REFERENCES Sesje_pomiarowe(id_sesji) ON DELETE CASCADE
                ) WITHOUT ROWID;

                CREATE TABLE IF NOT EXISTS Predykcje_sesji (
                    id_sesji TEXT NOT NULL,
                    t_device_ms INTEGER NOT NULL,
                    p_block REAL NOT NULL,
                    p_climbing REAL NOT NULL,
                    p_clip REAL NOT NULL,
                    p_fall REAL NOT NULL,
                    p_short_rope REAL NOT NULL,
                    spoznione INTEGER NOT NULL DEFAULT 0,
                    PRIMARY KEY (id_sesji, t_device_ms),
                    FOREIGN KEY (id_sesji) REFERENCES Sesje_pomiarowe(id_sesji) ON DELETE CASCADE
                ) WITHOUT ROWID;
            `);
        },
    },
    {
        // Drogi dodawane przez użytkownika (także offline), sztuczne ścianki, podsumowania pomiarów
        // z urządzenia i stan sesji z urządzenia (zapisana jako przejście / odrzucona).
        version: 12,
        isApplied: async (db) =>
            (await columnExists(db, "Rejony", "czy_sztuczny")) &&
            (await columnExists(db, "Drogi", "synced")) &&
            (await columnExists(db, "Pomiary_wyciagow", "liczba_zdarzen")) &&
            (await tableExists(db, "Sesje_urzadzenia_stan")),
        up: async (db) => {
            const newColumns: [string, string, string][] = [
                ["Rejony", "czy_sztuczny", "INTEGER NOT NULL DEFAULT 0"],
                ["Drogi", "id_autora", "INTEGER"],
                // 0 = droga dodana na telefonie, czeka na wysłanie na serwer (POST /routes)
                ["Drogi", "synced", "INTEGER NOT NULL DEFAULT 1"],
                ["Drogi", "sync_error", "TEXT"],
            ];
            for (const [table, column, type] of newColumns) {
                if (!(await columnExists(db, table, column))) {
                    await db.execAsync(`ALTER TABLE ${table} ADD COLUMN ${column} ${type}`);
                }
            }
            // Tabela pomiarów nie była dotąd używana, a jej kolumny NOT NULL nie pozwalały zapisać sesji
            // bez barometru lub tensometru - tworzymy ją od nowa w układzie zgodnym z serwerem (migracja 004)
            await db.execAsync(`
                DROP TABLE IF EXISTS Pomiary_wyciagow;
                CREATE TABLE Pomiary_wyciagow (
                    id_sesji TEXT PRIMARY KEY,
                    id_urzadzenia TEXT,
                    start_pomiaru TEXT NOT NULL,
                    koniec_pomiaru TEXT NOT NULL,
                    max_wysokosc REAL,
                    min_wysokosc REAL,
                    max_sila REAL,
                    liczba_zdarzen INTEGER NOT NULL DEFAULT 0,
                    utracone_proc REAL,
                    oprogramowanie TEXT,
                    id_przejscia TEXT NOT NULL UNIQUE,
                    FOREIGN KEY (id_przejscia) REFERENCES Przejscia(id_przejscia) ON DELETE CASCADE
                );

                CREATE TABLE IF NOT EXISTS Sesje_urzadzenia_stan (
                    id_urzadzenia TEXT PRIMARY KEY,
                    stan TEXT NOT NULL CHECK (stan IN ('zapisana', 'odrzucona')),
                    id_przejscia TEXT,
                    zmieniono_ms INTEGER NOT NULL
                );

                CREATE INDEX IF NOT EXISTS idx_drogi_niewyslane ON Drogi(synced) WHERE synced = 0;
            `);
        },
    },
    {
        // Heightline v2 bez zgodności wstecz: stare timeline'y usuwamy także z telefonu (na serwerze
        // usunięte w seedzie). Niewysłane przejścia ze starym formatem serwer odrzucał (400).
        version: 13,
        isApplied: async (db) =>
            (await db.getFirstAsync<{ value: string }>(
                "SELECT value FROM sync_state WHERE key = 'timeline_v2_cleanup'",
            )) != null,
        up: async (db) => {
            await db.execAsync(`
                UPDATE Przejscia SET timeline_data = NULL
                WHERE timeline_data IS NOT NULL
                  AND (json_valid(timeline_data) = 0
                       OR json_extract(timeline_data, '$.version') IS NOT 2
                       OR json_type(timeline_data, '$.events') IS NOT 'array');
                UPDATE Przejscia SET sync_error = NULL WHERE sync_error IS NOT NULL;
                INSERT OR REPLACE INTO sync_state (key, value) VALUES ('timeline_v2_cleanup', '1');
            `);
        },
    },
];

async function runMigrations(db: SQLiteDatabase, fromVersion: number) {
    const latestVersion = MIGRATIONS[MIGRATIONS.length - 1].version;
    let failed = false;

    for (const migration of MIGRATIONS) {
        try {
            if (await migration.isApplied(db)) continue;
            // Każda migracja w osobnej transakcji: albo cała, albo wcale
            await db.withTransactionAsync(async () => {
                await migration.up(db);
            });
            console.log(`Migracja bazy ${migration.version} wykonana (user_version przed: ${fromVersion}).`);
        } catch (error) {
            failed = true;
            // Pozostałe migracje próbujemy dalej - są od siebie niezależne
            console.error(`Błąd migracji bazy ${migration.version}:`, error);
        }
    }

    if (!failed && fromVersion < latestVersion) {
        await db.execAsync(`PRAGMA user_version = ${latestVersion}`);
    }
}

export async function initializeDatabase(db: SQLiteDatabase) {
    // Ustawienia silnika SQLite - obowiązują per połączenie, więc muszą być
    // wykonywane przy KAŻDYM starcie (foreign_keys domyślnie jest wyłączone).
    await db.execAsync(`
        PRAGMA journal_mode = WAL;
        PRAGMA synchronous = NORMAL;
        PRAGMA foreign_keys = ON;
    `);

    // System migracji
    const result = await db.getFirstAsync<{ user_version: number }>(
        "PRAGMA user_version",
    );

    let currentDbVersion = result?.user_version ?? 0;

    if (currentDbVersion < 6) {
        console.log(
            `Inicjalizacja bazy danych: Wymuszam czyszczenie i nowy schemat`,
        );

        try {
            await db.execAsync(`PRAGMA foreign_keys = OFF;`);
            await db.execAsync(`
                DROP TABLE IF EXISTS Pomiary_wyciagow;
                DROP TABLE IF EXISTS Przejscia;
                DROP TABLE IF EXISTS Bouldery_szczegoly;
                DROP TABLE IF EXISTS Trady_szczegoly;
                DROP TABLE IF EXISTS Drogi_sportowe_szczegoly;
                DROP TABLE IF EXISTS Drogi;
                DROP TABLE IF EXISTS Skaly;
                DROP TABLE IF EXISTS Sektory;
                DROP TABLE IF EXISTS Rejony;
                DROP TABLE IF EXISTS Uzytkownicy;
                DROP TABLE IF EXISTS Skale_boulderowe;
                DROP TABLE IF EXISTS Skale_linowe;
                DROP TABLE IF EXISTS Style_przejscia;
                DROP TABLE IF EXISTS Typy_skaly;
                DROP TABLE IF EXISTS Reakcje;
            `);
            await db.execAsync(`PRAGMA foreign_keys = ON;`);
            await db.execAsync(DATABASE_SCHEMA);
			
            await seedMobileDatabase(db);

            currentDbVersion = 6;
            await db.execAsync(`PRAGMA user_version = ${currentDbVersion}`);
        } catch (error) {
            console.error("Błąd podczas inicjalizacji bazy danych:", error);
        }
    }

    // Migracje krokowe (tylko gdy schemat bazowy jest na miejscu)
    if (currentDbVersion >= 6) {
        try {
            await runMigrations(db, currentDbVersion);
        } catch (error) {
            console.error("Błąd podczas migracji bazy danych:", error);
        }
    }

    // Indeksy są idempotentne (IF NOT EXISTS) - nie wymagają podbijania wersji schematu
    try {
        await db.execAsync(DATABASE_INDEXES);
    } catch (error) {
        console.error("Błąd podczas tworzenia indeksów:", error);
    }
}
