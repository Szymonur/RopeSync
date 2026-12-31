# Nagrywanie danych z urządzeń RopeSync (BLE)

Telefon łączy się tylko z **urządzeniem asekurującego** (`belayer_platformio`). Dane **urządzenia wspinacza** (`IOT-climber`) dochodzą do niego przez ESP-NOW (bez kolejki i ponawiania, więc w sesji mogą być luki po utracie łączności). Asekurujący uruchamia model, sygnalizuje zdarzenia, zapisuje sesję w swojej pamięci i przekazuje próbki do telefonu bez zmian.

Ekran **Urządzenie** nagrywa strumień do lokalnej bazy SQLite (migracja 9: `Sesje_pomiarowe`, `Probki_sesji`, `Zdarzenia_sesji`; migracja 10: status czujników, surowy tensometr, żyroskop, `Kalibracje_sesji`; migracja 11: `id_urzadzenia`, `Detekcje_sesji`, `Predykcje_sesji`) i eksportuje każdą sesję do plików.

## Dwa tryby pracy (firmware 2.1)

Po połączeniu aplikacja ustawia tryb urządzenia według konta: `MODE:USER` (zwykłe konto) albo `MODE:DEV` (konto deweloperskie). Urządzenie pamięta tryb po wyłączeniu i potwierdza go `ACK:MODE:<USER|DEV>`; firmware starszy niż 2.1 nie odpowiada – aplikacja zostaje wtedy przy pobieraniu surowych próbek.

| | tryb zwykły (`USER`) | tryb deweloperski (`DEV`) |
|---|---|---|
| zapis w urządzeniu | podsumowanie sesji, zdarzenia z parametrami, profil wysokości 1 Hz (kilka KB) | to samo + surowe próbki 20 Hz i wyniki modelu |
| dane na żywo w aplikacji | nie (tylko zdarzenia i stan) | tak |
| pobranie przejścia | `GETSUM:<uid>` → `SUM`, `EV`, `PRF`, `END:<uid>:<liczba EV>` | `GET:<uid>:<od_seq>` (opis niżej) |
| widok w aplikacji | lista przejść z liczbą zdarzeń, podgląd Heightline, zapis jako przejście | nagrywanie, etykiety, eksport CSV |

Parametry przejścia (wysokość przed zdarzeniem, siła szczytowa, spadek przy odpadnięciu, stanowisko, profil) liczy urządzenie według tych samych reguł co `lib/recording/heightline.ts`; aplikacja tylko zamienia jednostki (`heightlineFromDevice`). Po zapisaniu przejścia aplikacja wysyła `DONE:<uid>` (urządzenie może usunąć sesję, gdy zabraknie miejsca), po odrzuceniu – `DEL:<uid>` (urządzenie usuwa ją od razu, `ACK:DEL:<uid>`). Lista sesji (`SES`) zawiera już liczbę wpinek, odpadnięć, bloków i krótkich lin oraz maksymalną wysokość, więc aplikacja pokazuje je bez pobierania.

Opisy komunikatów: `Protocol.h` (identyczny w obu projektach firmware), parser: `lib/ble/protocol.ts` (testy: `lib/ble/__tests__/protocol.test.ts`). Dalsza część dokumentu dotyczy trybu deweloperskiego.

## Przebieg sesji

1. Start: przycisk na urządzeniu wspinacza albo „Rozpocznij sesję” w aplikacji. W obu przypadkach urządzenie przysyła `SESSION:…:NEW` i aplikacja otwiera sesję. Po przycisku tara jest liczona po 1,5 s.
2. W trakcie: próbki na żywo, zdarzenia modelu (`EVT`) i jego surowe wyniki. Zerwanie BLE nie kończy sesji: po ponownym połączeniu przychodzi `SESSION:…:RUN` i aplikacja dopisuje dane do tej samej sesji.
3. Stop: przycisk albo aplikacja, potem `ACK:STOP`.
4. Uzupełnienie: aplikacja wysyła `GET:<uid>:<pierwsza brakująca próbka>` i dostaje brakujące próbki oraz komplet zdarzeń i wyników modelu. Gdy ma wszystko, wysyła `DONE:<uid>`.

Sesje nagrane bez telefonu są na liście „W pamięci urządzenia”. Urządzenie mieści ok. 40 minut próbek; gdy brakuje miejsca, usuwa najstarsze **pobrane** sesje, a potem zapisuje już tylko zdarzenia i wyniki modelu.

## Protokół BLE v2

Jedna charakterystyka (`constants/bluetooth.ts`): ESP wysyła NOTIFY, telefon pisze komendy.
Źródło prawdy: `Protocol.h` (identyczny w obu projektach firmware) ↔ parser `lib/ble/protocol.ts`. Zmiana układu próbki wymaga zmiany we wszystkich trzech miejscach i podbicia wersji protokołu.

Ramka binarna (pierwszy bajt < 0x20), little-endian:

| bajty | pole |
|---|---|
| 0 | typ: `0x01` na żywo, `0x02` z pamięci urządzenia, `0x03` wyniki modelu |
| 1 | wersja protokołu (`2`) |
| 2 | liczba próbek (1–6; firmware wysyła 2 na żywo i 4 w SYNC) |
| 3 | znacznik sesji (zmienia się przy START/STOP) |
| 4… | próbki po 37 B albo wyniki modelu po 10 B: `uint32 t_ms`, 5 × `uint8` prawdopodobieństwo (block, climbing, clip, fall, shortRope), `uint8` flagi (1 = dane spóźnione) |

Próbka (20 Hz):

| bajty | typ | pole | jednostka |
|---|---|---|---|
| 0 | uint32 | `seq` | numer od startu sesji |
| 4 | uint32 | `t_ms` | ms od startu sesji (zegar ESP) |
| 8 | uint8 | `status` | bity niżej |
| 9 | int32 | `load_raw` | surowy HX711, bez tary |
| 13 | 3 × int16 | `ax, ay, az` | 0,01 m/s², z grawitacją |
| 19 | 3 × int16 | `gx, gy, gz` | 1/16 °/s |
| 25 | 4 × int16 | `qw, qx, qy, qz` | 1/16384, orientacja względem startu sesji |
| 33 | float32 | `pressure_pa` | Pa |

Bity statusu: `1` LOAD_OK, `2` IMU_OK, `4` BARO_OK, `8` LOAD_FRESH, `16` IMU_FRESH, `32` BARO_FRESH, `64` REF_OK, `128` SIMULATED. Czujnik bez bitu `*_OK` ma w aplikacji wartości `null`.

ESP składa próbkę z okna 50 ms: IMU (100 Hz) i barometr (~26 Hz) są uśredniane, kwaternion to ostatni odczyt, a HX711 przy 10 SPS w co drugiej próbce powtarza poprzednią wartość (`LOAD_FRESH = 0`).

Największa ramka ma 152 B, więc potrzebne jest MTU ≥ 155.

Komendy: `START`, `STOP`, `TARE`, `INFO`, `TIME:<unix_ms>`, `LIST`, `GET:<uid>:<od_seq>`, `DONE:<uid>`, `RATE:<Hz>` (zawsze 20 – wymaga tego model), `SYNC` (najnowsza sesja, dla starszej aplikacji).
Odpowiedzi tekstowe: `ACK:START:<znacznik>:<Hz>:<firmware>`, `ACK:STOP:<znacznik>:<wysłane>:<przepełnienia>`, `ACK:RATE:<Hz>`, `ACK:TARE`, `INFO:<protokół>:<Hz>:<firmware>`, a nowe komunikaty (`SESSION`, `LINK`, `EVT`, `SES`, `META`, `END`, `ERR`) opisuje `Protocol.h`. Do tego:

`CAL:<znacznik>:<t_ms>:<load_tare_raw>:<load_counts_per_n>:<p0_pa>:<ref_qw>:<ref_qx>:<ref_qy>:<ref_qz>:<temp_c>`

– punkt odniesienia obowiązujący od `t_ms` (puste pole = nieznane). ESP wysyła go po `ACK:START` (tara, p0 i orientacja zerowa ze średniej z ostatniej sekundy), po `ACK:TARE` (nowe p0), po `INFO` i w danych z `GET`. Aplikacja zapisuje go w `Kalibracje_sesji` i z niego liczy siłę i wysokość.

## Sesja pomiarowa i zdarzenia

Jeden panel „Sesja pomiarowa”: „Rozpocznij sesję” wysyła `START` do ESP i zaczyna zapis, a przyciski zdarzeń działają tylko w trakcie sesji. Przy starcie urządzenie powinno wisieć bez obciążenia liny i nieruchomo (tara i orientacja zerowa). „Zakończ sesję” wysyła `STOP` i domyka otwarte przedziały (np. trwający `rest`) w chwili zakończenia.

Zdarzenia: punktowe `start`, `end`, `fall`, `anchor`, `shortRope`, `excessSlack`; przedziałowe `clip` (trwa, dopóki trzymasz przycisk), `block`, `rest` (start/koniec).

## Eksport sesji

Folder `ropesync_<RRRRMMDD-GGMMSS>_<id>`. Oba pliki CSV mają **jedną oś czasu: milisekundy od startu sesji (zegar ESP)**. Pusta komórka = brak wartości.

**samples.csv** – jeden wiersz na próbkę, posortowane po `seq`:

| kolumna | znaczenie |
|---|---|
| `seq` | numer próbki; luka w numerach = próbka zgubiona w transmisji |
| `t_ms` | ms od startu sesji |
| `status` | maska bitów statusu (opis w meta.json) |
| `load_raw` | surowy odczyt HX711 |
| `load_fresh` | 1 = nowy odczyt HX711, 0 = powtórzona wartość |
| `force_n` | (load_raw − tara) / skala [N]; puste bez kalibracji tensometru |
| `ax_ms2`, `ay_ms2`, `az_ms2` | przyspieszenie w układzie czujnika, z grawitacją [m/s²] |
| `gx_dps`, `gy_dps`, `gz_dps` | prędkość kątowa w układzie czujnika [°/s] |
| `qw`, `qx`, `qy`, `qz` | orientacja względem startu sesji (kwaternion jednostkowy) |
| `pressure_pa` | ciśnienie [Pa] |
| `alt_rel_m` | wysokość względem startu / ostatniego TARE [m] |

`force_n` i `alt_rel_m` są liczone przy eksporcie z odniesienia obowiązującego w chwili próbki, więc po zmianie kalibracji wystarczy wyeksportować sesję ponownie.

**events.csv**:

| kolumna | znaczenie |
|---|---|
| `label` | rodzaj zdarzenia |
| `t_start_ms` | początek, ms od startu sesji |
| `t_end_ms` | koniec; dla zdarzeń punktowych równy `t_start_ms`; pusty tylko dla przedziału, którego nie dało się domknąć |

Żeby znaleźć dane z czasu zdarzenia, bierzesz wiersze samples.csv z `t_ms` od `t_start_ms` do `t_end_ms`.

**detections.csv** (gdy działał model) – `label`, `t_start_ms`, `t_end_ms`, `confidence`, `sound` (1 = urządzenie zagrało sygnał). To nie są etykiety do uczenia, dlatego nie ma ich w events.csv.

**predictions.csv** – surowe wyniki modelu co 250 ms: `t_ms` (koniec okna modelu), pięć prawdopodobieństw, `late`. Służą do dobierania progów (`EventRules.h`).

**meta.json** – źródło danych (`synthetic` / `sensor`, rozpoznawane po firmware `sim-*`), tryb (`live` / `sync`), wersja protokołu, godzina startu, częstotliwość, MTU, liczniki zgubionych próbek i duplikatów, lista odniesień (`calibrations`: tara, skala, p0, orientacja odniesienia, temperatura), opis bitów statusu, jednostki oraz porównanie wykryć modelu ze zdarzeniami ręcznymi (`detections.vs_manual`).

W bazie telefonu zostają też dane diagnostyczne, których nie ma w CSV: czas odbioru każdej ramki BLE i czas telefonu dla zdarzeń.

Sesje nagrane protokołem v1 eksportują się dalej; kolumny, których v1 nie miał, są w nich puste.

## Wyrównanie czasu

Zdarzenia są zapisywane w czasie telefonu, a próbki w czasie ESP. Przy eksporcie zdarzenia są przeliczane na oś ESP: przesunięcie między zegarami to najmniejsze (czas odbioru ramki − czas ESP) w sesji, czyli ramka, która doszła najszybciej (kilkadziesiąt ms, mniej niż czas reakcji na przycisk). Sesja pobrana z pamięci urządzenia ma datę, jeśli od jego włączenia telefon choć raz się połączył; inaczej liczy się od chwili pobrania.
