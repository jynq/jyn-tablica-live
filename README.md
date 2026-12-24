# Tablica Live

Wspólna tablica edytowana na żywo przez kilka osób naraz. Otwierasz tę samą
stronę w dwóch kartach (albo na dwóch komputerach) i widzisz, jak tekst
synchronizuje się w czasie rzeczywistym.

Co już działa:

- **Karteczki** na dużej planszy: dodawanie (dwuklik albo „+ Karteczka”),
  przeciąganie za pasek u góry, 6 kolorów, usuwanie i wspólna edycja tekstu.
  Gdy ktoś pisze na karteczce, widać obwódkę w jego kolorze i „edytuje: imię”.
- **Cofnij / ponów** (⌘Z / Ctrl+Z, ⇧⌘Z / Ctrl+Y albo przyciski) cofa tylko
  Twoje własne zmiany, cudze zostają.
- **Kursory innych osób** z imieniem, płynnie animowane, oraz awatary
  obecnych w prawym górnym rogu. Imię i kolor są losowane i zapamiętywane
  w przeglądarce; kliknięcie własnego awatara zmienia imię.
- **Reakcje emoji** 👍 ❤️ 😂 🎉 🔥 👀 (pasek albo klawisze 1–6) wylatują przy
  Twoim kursorze u wszystkich.

Wszystko synchronizuje się przez Yjs (CRDT) i WebSockety na Cloudflare
Durable Objects, a stan tablicy zapisuje się w SQLite obiektu. Hasła do
pokoi, wdrożenie i kod QR to następny etap.

## Jak to działa

```
apps/web     React + Vite + TypeScript — klient (YProvider z y-partyserver)
apps/worker  Cloudflare Worker + Durable Object "Tablica" (YServer z y-partyserver)
scripts/     test synchronizacji dwóch klientów
```

- Każdy pokój to osobny Durable Object. Adres `/r/<nazwa>` w przeglądarce
  wybiera pokój, a sama strona główna `/` prowadzi do pokoju `demo`.
- Klient łączy się WebSocketem z `/parties/tablica/<pokój>`. Serwer
  (`YServer`) rozsyła zmiany Yjs do wszystkich połączonych klientów.
- Karteczki leżą w `Y.Map` „notes” (id → `Y.Map` z `x`, `y`, `z`, `color`,
  `author` i `text: Y.Text`); operacje są w `apps/web/src/notes.ts`.
- Kursory, reakcje, „kto edytuje” i pozycja karteczki w trakcie
  przeciągania idą przez **Yjs Awareness**: są ulotne i nie trafiają do
  dokumentu. Kursor wysyłamy najwyżej co 50 ms. Pozycja karteczki zapisuje
  się w dokumencie dopiero po puszczeniu.
- Zrzut dokumentu (`Y.encodeStateAsUpdate`) trafia do tabeli `ydoc` w SQLite
  Durable Objectu (`onSave`: do 1 s po edycji i przy wyjściu ostatniej osoby)
  i jest wczytywany przy starcie pokoju (`onLoad`).
- W trybie dev Vite przekazuje `/parties/*` (także WebSockety) do
  `wrangler dev`, więc klient zawsze łączy się z własnym hostem.

## Uruchomienie lokalnie

Wymagania: Node.js 22.12+ (sprawdzone na Node 26) i npm. Konto Cloudflare nie
jest potrzebne — `wrangler dev` uruchamia lokalnie środowisko Workers
(workerd) razem z Durable Objects i SQLite.

```bash
npm install
npm run dev
```

Polecenie startuje dwa procesy:

- `wrangler dev` — serwer na http://localhost:8787
- `vite` — aplikacja na **http://localhost:5317**

Otwórz http://localhost:5317 w dwóch kartach i zacznij pisać. Własny pokój:
http://localhost:5317/r/moj-pokoj.

Lokalny stan pokoi trzymany jest w `apps/worker/.wrangler/state`. Usunięcie
tego katalogu czyści wszystkie pokoje.

## Test synchronizacji

Przy działającym `npm run dev`, w drugim terminalu:

```bash
npm run test:sync
```

Skrypt łączy niezależnych klientów Yjs z nowym pokojem (przez proxy Vite
i WebSocket, bez BroadcastChannel) i sprawdza:

1. synchronizację tekstu w obie strony, zbieżność równoległych edycji
   i zachowanie stanu po ponownym połączeniu,
2. obecność: kursor i reakcja z A docierają do B, nic nie zmienia się
   w dokumencie, a po rozłączeniu A znika u B,
3. karteczki (ten sam `notes.ts`, którego używa aplikacja): dodanie, wspólny
   tekst, przesunięcie, kolor, usunięcie, cofnij/ponów tylko własnych zmian
   i trwałość po ponownym połączeniu.

Sprawdzenie samego stanu pokoju, na przykład po restarcie `npm run dev`:

```bash
ROOM=moj-pokoj CHECK="oczekiwany tekst" npm run test:sync
```

## Inne polecenia

```bash
npm run typecheck   # TypeScript w obu aplikacjach
npm run build       # produkcyjny build klienta (apps/web/dist)
```

## Wersje (przypięte)

| Pakiet | Wersja |
| --- | --- |
| partyserver | 0.5.10 |
| y-partyserver | 2.2.0 |
| yjs | 13.6.33 |
| wrangler | 4.176.0 |
| @cloudflare/workers-types | 4.20260702.1 (y-partyserver wymaga linii 4.x) |
| react / react-dom | 19.3.1 |
| vite | 8.4.4 |
| @vitejs/plugin-react | 6.3.1 |
| typescript | 5.9.3 |
| concurrently | 10.1.0 |
