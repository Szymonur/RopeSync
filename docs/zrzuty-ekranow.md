# Zrzuty ekranu do pracy i dokumentacji

Lista ekranów do sfotografowania z podpisami (do rozdziału o aplikacji i do załącznika z instrukcją). Pliki zapisuj w `docs/screenshots/` pod podanymi nazwami – wtedy podpisy i odwołania w LaTeX-u zgadzają się z plikami.

## Przygotowanie

1. Backend na Dockerze po `npm run db:init`, `npm run db:seed` i `npm run db:add-gym -- "Karma Dębiec" "Polska" 52.38 16.92`.
2. Żeby feed i profil innej osoby nie były puste: zaloguj się jako `kasia_alpinistka` i `michal_crag` (hasło `Password1!`), dodaj każdemu 2–3 przejścia ręcznie; potem zaloguj się jako `szymon_climber` (obserwuje oba konta z seeda) i polub jedno przejście.
3. Przejścia z urządzenia: firmware `belayer-demo`, w Serial Monitorze `s 2` (odpadnięcia) albo `s 6` (mieszane), start z aplikacji, po końcu scenariusza „Pobierz”.
4. Jeden motyw dla wszystkich zrzutów (aplikacja ma ciemny), pasek stanu bez powiadomień, ta sama godzina na zrzutach jednej serii nie jest potrzebna.
5. Android: przycisk zasilania + ściszanie; wersja webowa: okno ok. 1280×800.

## Lista

| # | plik | ekran i stan | podpis |
|---|---|---|---|
| 1 | `01-logowanie.png` | ekran logowania | Ekran logowania |
| 2 | `02-rejestracja.png` | rejestracja z wypełnionymi polami | Rejestracja nowego konta |
| 3 | `03-feed.png` | Start: feed obserwowanych z polubieniem | Feed przejść obserwowanych wspinaczy |
| 4 | `04-profil.png` | Ty: liczba przejść, życiówki, wykresy | Profil użytkownika ze statystykami |
| 5 | `05-profil-innej-osoby.png` | profil `michal_crag` otwarty z feedu (nagłówek z przyciskiem Obserwujesz) | Profil innego wspinacza |
| 6 | `06-wyszukiwanie-osob.png` | lupka: wyniki dla „ka” | Wyszukiwanie wspinaczy |
| 7 | `07-katalog.png` | Drogi: lista rejonów / wyszukiwanie dróg | Katalog dróg wspinaczkowych |
| 8 | `08-droga.png` | szczegóły drogi z Sokolików | Szczegóły drogi |
| 9 | `09-przejscia.png` | Przejścia: lista z filtrami | Dziennik przejść |
| 10 | `10-przejscie-heightline.png` | szczegóły przejścia z urządzenia (Heightline, karty zdarzeń) | Przebieg przejścia (Heightline) ze zdarzeniami |
| 11 | `11-formularz-przejscia.png` | ręczne dodawanie przejścia (wybrana droga, styl, data) | Ręczny zapis przejścia |
| 12 | `12-nowa-droga.png` | formularz nowej drogi (ścianka albo skała, wycena) | Dodawanie nowej drogi |
| 13 | `13-urzadzenie-polaczenie.png` | Urządzenie (konto zwykłe): połączono, przejście w toku z licznikiem czasu | Połączenie z urządzeniem i rejestracja przejścia |
| 14 | `14-urzadzenie-lista.png` | lista przejść w urządzeniu z ikonami zdarzeń | Przejścia zapisane w urządzeniu |
| 15 | `15-podglad-sesji.png` | podgląd sesji (wykres wysokości, maks. siła) | Podgląd przejścia przed zapisem |
| 16 | `16-zapis-z-urzadzenia.png` | formularz zapisu z urządzenia – dostępne tylko style AF i TR po odpadnięciu | Zapis przejścia z urządzenia z ograniczeniem stylów |
| 17 | `17-widok-deweloperski.png` | Urządzenie (konto `developer`): dane na żywo, nagrywanie | Widok deweloperski – dane z czujników na żywo |
| 18 | `18-offline.png` | wyłączony backend: pomarańczowy pasek „Brak połączenia z serwerem…” | Praca bez połączenia z serwerem |
| 19 | `19-web.png` | wersja webowa (`npm run web`): feed albo profil | Wersja webowa aplikacji |
| 20 | `20-swagger.png` | backend: `http://localhost:8443/api-docs` | Dokumentacja API (Swagger) |

Do instrukcji użytkownika (załącznik) wystarczą zwykle zrzuty 1, 3, 4, 9, 11, 13–16.
