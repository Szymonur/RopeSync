# Zrzuty ekranu do pracy

W pracy zrzuty są tylko tam, gdzie pokazują coś, czego nie widać w diagramie i nie da się krótko opisać słowami. Reszta systemu jest pokazana diagramami (architektura, ERD, synchronizacja offline, tokeny), które powstają razem z tekstem rozdziałów. Zwykłe ekrany (logowanie, rejestracja, katalog, ustawienia) opisuje tekst, bez rycin.

Każda rycina składa się z 2–3 ekranów obok siebie (`subfigure`, ok. 0,3 `\textwidth` na ekran). Pliki zapisuj w `docs/screenshots/` pod podanymi nazwami.

## Przygotowanie

1. Backend na Dockerze po `npm run db:init` i `npm run db:seed`.
2. Feed i profil innej osoby: zaloguj się jako `kasia_alpinistka` i `michal_crag` (hasło `Password1!`), dodaj każdemu 2–3 przejścia; potem jako `szymon_climber` (obserwuje oba konta) polub jedno przejście.
3. Czytelny Heightline (rycina 2): w RopeSyncBackend `npm run db:demo-ascent -- szymon_climber` (opcjonalnie fragment nazwy drogi jako drugi argument), potem w aplikacji odśwież listę przejść. Przejście ma 3 wpinki, krótką linę, odpadnięcie i blok; odpadnięcie jest 0,6 m nad wpinką, żeby pokazać przesuwanie kart.
4. Przejście z urządzenia (rycina 1): firmware `belayer-demo`, w Serial Monitorze `s 2`, start z aplikacji, po końcu scenariusza otwórz listę w urządzeniu.
5. Ten sam motyw i ten sam rozmiar wyświetlania na wszystkich zrzutach, pasek stanu bez powiadomień, klawiatura schowana.

## Ryciny w treści

| rycina | pliki | ekrany | podpis i co czytelnik ma zauważyć |
|---|---|---|---|
| 1 | `urzadzenie-a-lista.png`, `urzadzenie-b-podglad.png`, `urzadzenie-c-zapis.png` | (a) lista przejść w urządzeniu z ikonami zdarzeń, (b) podgląd sesji przed zapisem, (c) formularz zapisu z dostępnymi tylko stylami AF i TR | Zapis przejścia z urządzenia: podsumowanie liczone na urządzeniu i ograniczenie stylów po odpadnięciu |
| 2 | `heightline.png` | szczegóły przejścia pokazowego: oś wysokości z kartami zdarzeń i stanowiskiem | Heightline: zdarzenia rozmieszczone według wysokości na drodze |
| 3 | `spolecznosc-a-feed.png`, `spolecznosc-b-profil.png`, `spolecznosc-c-inna-osoba.png` | (a) feed z polubieniem, (b) własny profil ze statystykami, (c) profil `michal_crag` z przyciskiem Obserwujesz | Część społecznościowa: feed, statystyki i obserwowanie |
| 4 (opcjonalnie) | `offline.png` | wyłączony backend: pasek „Brak połączenia z serwerem…”, lista przejść nadal działa | Praca bez połączenia z serwerem (offline-first) |

## Załącznik (tylko jeśli promotor chce instrukcji użytkownika)

Logowanie, katalog dróg z wyszukiwaniem, ręczny zapis przejścia i połączenie z urządzeniem, po jednej rycinie z 2–3 ekranami. Swagger (`http://localhost:8443/api-docs`) najwyżej jeden zrzut w załączniku o API.
