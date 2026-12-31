# RopeSync – aplikacja mobilna i webowa

Dziennik wspinaczkowy z funkcjami społecznościowymi i integracją z urządzeniem pomiarowym RopeSync. Aplikacja pozwala przeglądać katalog dróg, zapisywać przejścia (ręcznie albo z urządzenia), śledzić statystyki i obserwować innych wspinaczy. Przejście nagrane urządzeniem jest pokazywane jako **Heightline** – przebieg wysokości w czasie ze zdarzeniami: wpinkami, odpadnięciami, blokami liny i krótką liną.

Część systemu „System do monitorowania i analizy aktywności wspinaczkowych” (praca inżynierska, Politechnika Poznańska). Pozostałe repozytoria: backend (`RopeSyncBackend`), firmware asekurującego (`belayer_platformio`) i wspinacza (`IOT-climber`).

## Funkcje

**Konto i społeczność**
- rejestracja, logowanie, reset hasła e-mailem; sesja na tokenach JWT z automatycznym odświeżaniem i rotacją refresh tokenów, przechowywanych w Expo Secure Store (w wersji webowej refresh token jest w ciasteczku HttpOnly ustawianym przez serwer, a access token tylko w pamięci karty),
- feed przejść obserwowanych osób z reakcjami („lubię to”) i powiadomieniami,
- wyszukiwanie wspinaczy, obserwowanie, profil innej osoby z jej statystykami,
- własny profil: liczba przejść według typu, życiówki, rozkład wycen, aktywność tygodniowa.

**Dziennik i katalog dróg**
- katalog rejonów, sektorów, skał i dróg (m.in. Sokoliki) oraz sztucznych ścianek, wyszukiwanie dróg,
- wyceny w skali francuskiej z odpowiednikiem w skali Kurtyki,
- ręczny zapis przejścia (droga, data, styl, notatka), dodawanie nowej drogi z poziomu formularza – także offline.

**Tryb offline**
- lokalna baza SQLite: przejścia, katalog i nowe drogi zapisują się w telefonie i wysyłają, gdy pojawi się połączenie,
- synchronizacja w tle: po odzyskaniu sieci, po zalogowaniu i po powrocie aplikacji na pierwszy plan.

**Urządzenie RopeSync (Bluetooth Low Energy)**
- **widok zwykłego użytkownika:** połączenie z urządzeniem asekurującego, start i stop przejścia, lista przejść zapisanych w urządzeniu z liczbą zdarzeń, podgląd Heightline i zapis jako przejście (z podpowiedzią dozwolonych stylów: po odpadnięciu albo bloku tylko AF i TR),
- **widok deweloperski** (konto z flagą deweloperską): podgląd danych z czujników na żywo, nagrywanie surowych sesji, ręczne etykiety zdarzeń, wyniki modelu, eksport do CSV – do zbierania danych uczących.

## Architektura

```mermaid
flowchart LR
    subgraph Telefon["Aplikacja (React Native / Expo)"]
        UI["Ekrany\n(Expo Router)"] --> Q["TanStack Query"]
        Q --> R["Repozytoria"]
        R --> L[("SQLite\n(offline)")]
        R --> A["Axios\n(REST + JWT)"]
        S["Menedżer\nsynchronizacji"] --> L
        S --> A
        B["useBLE"] --> L
    end
    A <-->|HTTPS / JSON| API["Backend\nNode.js + Express"]
    API --> PG[("PostgreSQL")]
    B <-->|BLE| AS["Urządzenie\nasekurującego (ESP32)"]
    AS <-->|radio| WS["Urządzenie\nwspinacza (ESP32)"]
```

- **Repozytoria.** Dostęp do danych przez interfejsy (`database/repositories/interfaces`). Implementacja `Api*` rozmawia z serwerem, `Mobile*` dziedziczy po niej i dokłada lokalną bazę SQLite (zapis offline, odczyt bez sieci), `Web*` (wersja przeglądarkowa) korzysta wyłącznie z API. Ekrany nie wiedzą, skąd pochodzą dane.
- **Synchronizacja** (`lib/hooks/useSyncManager.ts`): najpierw katalog – pełny przy pierwszym uruchomieniu, potem tylko różnica od kursora (`GET /sync/catalog?since=`) wraz z informacją o usuniętych wierszach; dalej wysyłka nowych dróg, usunięć i przejść; na końcu pobranie zmian przejść z serwera (`GET /ascents/changes`). Identyfikatory przejść i dróg są nadawane w telefonie (droga: SHA-256 z nazw skały i drogi – ten sam algorytm co na serwerze), więc ponowne wysłanie po zerwanym połączeniu niczego nie dubluje. Po resecie bazy na serwerze (inny identyfikator instancji) aplikacja porzuca kursory i pobiera wszystko od nowa.
- **Urządzenie** (`lib/hooks/useBLE.ts`, protokół `lib/ble/protocol.ts`): po połączeniu aplikacja ustawia tryb urządzenia według konta. W trybie zwykłym urządzenie samo liczy parametry przejścia, a telefon pobiera gotowe podsumowanie (`GETSUM`), po zapisie potwierdza je (`DONE`), a odrzucone usuwa (`DEL`). W trybie deweloperskim urządzenie przesyła surowe próbki 20 Hz. Szczegóły protokołu: [`docs/sensor-recording.md`](docs/sensor-recording.md).
- **Heightline** (`lib/recording/heightline.ts`): format `timeline_data` v2 – zdarzenia z wysokością, siłą szczytową i spadkiem przy odpadnięciu, stanowisko, długość drogi i profil wysokości co 1 s. Te same reguły obliczeń są w firmware urządzenia. Opis formatu: `docs/timeline-format.md` w repozytorium backendu.
- **Błędy** (`lib/api/errors.ts`): brak sieci i niedostępny serwer to w aplikacji offline-first normalny stan, a nie błąd – użytkownik dostaje jeden komunikat na pasku u góry ekranu, a dane czekają w telefonie. Odrzucone przez serwer dane i wygasła sesja mają własne komunikaty; czerwony komunikat w konsoli zostaje tylko dla błędów w kodzie.

## Technologie

| obszar | biblioteka |
|---|---|
| platforma | React Native 0.81, Expo SDK 54, TypeScript |
| nawigacja | Expo Router 6 (routing oparty na plikach, wersja mobilna i webowa) |
| dane z serwera | TanStack Query 5, Axios (interceptor odświeżający tokeny) |
| dane lokalne | expo-sqlite (migracje wersjonowane w `database/db.ts`), expo-secure-store |
| sieć | @react-native-community/netinfo |
| urządzenie | react-native-ble-plx |
| wykresy | react-native-svg |
| testy | Vitest |

## Uruchomienie

### Wymagania

- Node.js 20+,
- telefon z Androidem z włączonym debugowaniem USB (Bluetooth nie działa w emulatorze ani w Expo Go – potrzebna jest wersja deweloperska aplikacji),
- Android Studio / Android SDK do zbudowania wersji deweloperskiej,
- działający backend (`RopeSyncBackend`, instrukcja w jego README).

### Instalacja

```bash
git clone https://github.com/Szymonur/RopeSync.git
cd RopeSync
npm install --legacy-peer-deps
```

Plik `.env` w katalogu projektu:

```bash
# Adres backendu (domyślnie http://localhost:8443)
EXPO_PUBLIC_API_URL=http://localhost:8443

# Opcjonalnie: konto testowe działające bez backendu (np. dla testera urządzenia).
# Zmienne EXPO_PUBLIC_* są wkompilowane w aplikację - nie używać w wersji produkcyjnej.
# EXPO_PUBLIC_OFFLINE_LOGIN=
# EXPO_PUBLIC_OFFLINE_PASSWORD=
```

### Telefon (Android)

```bash
npx expo run:android            # pierwszy raz i po zmianie bibliotek natywnych: buduje i instaluje wersję deweloperską
npx expo start --dev-client     # kolejne uruchomienia: serwer Metro

# Telefon podłączony kablem widzi komputer jako localhost:
adb reverse tcp:8443 tcp:8443   # backend
adb reverse tcp:8081 tcp:8081   # Metro
```

### Wersja webowa

```bash
npm run web
```

Wersja webowa ma te same ekrany (bez obsługi urządzenia) i korzysta wyłącznie z API. Przy wdrożeniu jej adres trzeba dopisać do `CORS_ORIGINS` w backendzie.

### Konta

| konto | hasło | uwagi |
|---|---|---|
| `szymon_climber`, `kasia_alpinistka`, `michal_crag` | `Password1!` | z seeda backendu (`npm run db:seed`), z przykładowymi obserwacjami |
| `developer` | `DEV_ACCOUNT_PASSWORD` z `.env` backendu | konto deweloperskie: narzędzia urządzenia |
| konto offline | z `.env` aplikacji | bez backendu, zawsze deweloperskie, bez synchronizacji |

Do testów urządzenia bez wspinacza służy wersja demo firmware asekurującego (`pio run -e belayer-demo`) ze scenariuszami przejść – opis w README `belayer_platformio`.

## Testy

```bash
npm test          # testy jednostkowe (Vitest)
npm run check     # sprawdzenie typów (tsc) + testy
```

| plik | zakres |
|---|---|
| `lib/recording/__tests__/heightline.test.ts` | Heightline z surowych próbek i z podsumowania urządzenia, reguły stylów, pomiar |
| `lib/ble/__tests__/protocol.test.ts` | parser komunikatów BLE (w tym podsumowania sesji z firmware 2.1) |
| `lib/recording/__tests__/derive.test.ts` | wysokość z ciśnienia i siła z tensometru (zgodne z firmware) |
| `lib/utils/__tests__/routeId.test.ts`, `gradeRank.test.ts` | ID drogi zgodne z serwerem, kolejność wycen |
| `database/catalog/__tests__/applyCatalog.test.ts` | pełna i różnicowa synchronizacja katalogu na SQLite, drogi dodane offline |
| `lib/api/__tests__/errors.test.ts` | klasyfikacja błędów i komunikaty dla użytkownika |
| `lib/utils/__tests__/authStorage.web.test.ts` | wersja webowa: tokeny poza localStorage, znacznik sesji z ciasteczka, usunięcie starej sesji |

## Struktura

```
app/                  ekrany (Expo Router)
  (auth)/             logowanie, rejestracja, reset hasła
  (dashboard)/(tabs)/ zakładki: Start (feed), Ty (profil), Urządzenie, Drogi, Przejścia
  (dashboard)/        szczegóły przejścia, rejonu, sektora, drogi, profil innej osoby, wyszukiwanie osób
components/           komponenty UI (Themed*, formularze, Heightline, widoki urządzenia w device/)
contexts/             uwierzytelnianie, sieć, motyw, komunikaty (Snackbar), repozytoria
database/             SQLite: schemat i migracje (db.ts), repozytoria, synchronizacja katalogu
lib/api/              klient HTTP, adres API, obsługa błędów
lib/ble/              protokół BLE
lib/hooks/            hooki danych, synchronizacja, Bluetooth
lib/recording/        sesje z urządzenia, Heightline, eksport CSV
docs/                 dokumentacja nagrywania i protokołu
```
