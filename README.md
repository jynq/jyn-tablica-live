# Tablica Live

Wspólna tablica edytowana na żywo przez kilka osób naraz. Otwierasz tę samą
stronę w dwóch kartach (albo na dwóch komputerach) i widzisz, jak tekst
synchronizuje się w czasie rzeczywistym.

**Pokój demo jest otwarty dla każdego: hasło `tablica-demo`.** Strona główna
pokazuje je obok przycisku „Wejdź”.

Co już działa:

- **Pokoje z hasłem.** Na stronie głównej są trzy karty: pokój demo
  z jawnym hasłem, „Nowy pokój” (nazwa i hasło) i „Dołącz do pokoju” (link
  albo nazwa i hasło). Kto wejdzie prosto na `/r/<nazwa>`, zobaczy pytanie
  o hasło. W demo przycisk „Wyczyść demo” przywraca przykładowe karteczki.

- **Kod QR pokoju.** Przycisk „Udostępnij” pokazuje kod QR i link do
  pokoju; w demo także hasło. Telefon nie otworzy adresu `localhost`, więc
  kod przyda się po wdrożeniu.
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
Durable Objects, a stan tablicy zapisuje się w SQLite obiektu.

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
- W trybie dev Vite przekazuje `/parties/*` (także WebSockety) i `/api/*` do
  `wrangler dev`, więc klient zawsze łączy się z własnym hostem.

### Hasła i dostęp

- Durable Object pokoju trzyma w SQLite (tabela `room`) tylko skrót hasła:
  PBKDF2-SHA256, 100 000 iteracji, losowa sól. Samego hasła nie zapisujemy.
- `POST /api/rooms` z `{ name, password }` zakłada pokój, a
  `POST /api/rooms/:id/join` z `{ password }` sprawdza hasło. Obie trasy
  zwracają token podpisany HMAC-SHA256, ważny 24 h. Klient trzyma go
  w `localStorage` osobno dla każdego pokoju.
- WebSocket `/parties/tablica/:id?token=…` bez ważnego tokenu dla tego
  pokoju Worker odrzuca (401), zanim połączenie dotrze do Durable Objectu.
- Pokój `demo` zakłada się sam przy pierwszym wejściu: dostaje hasło
  z `DEMO_PASSWORD` (`vars` w `apps/worker/wrangler.jsonc`) i 6 przykładowych
  karteczek. `POST /api/rooms/demo/reset` (z tokenem demo) przywraca je.
- Pokoje z etapu 1 nie mają hasła, więc są traktowane jak nieistniejące.
  Ich zawartość zostaje w bazie; założenie pokoju o tej samej nazwie nadaje
  mu hasło i przywraca dostęp do treści.

### Sekret do tokenów

Tokeny podpisuje sekret `TOKEN_SECRET`. Nie ma go w repozytorium.

- **Lokalnie:** plik `apps/worker/.dev.vars` (ignorowany przez git). Wzór
  jest w `apps/worker/.dev.vars.example`:

  ```bash
  echo "TOKEN_SECRET=$(openssl rand -hex 32)" > apps/worker/.dev.vars
  ```

- **Po wdrożeniu na Cloudflare:**

  ```bash
  cd apps/worker && npx wrangler secret put TOKEN_SECRET
  ```

Zmiana sekretu unieważnia wszystkie wydane tokeny; aplikacja wtedy po prostu
znów pyta o hasło.

## Uruchomienie lokalnie

Wymagania: Node.js 22.12+ (sprawdzone na Node 26) i npm. Konto Cloudflare nie
jest potrzebne — `wrangler dev` uruchamia lokalnie środowisko Workers
(workerd) razem z Durable Objects i SQLite.

```bash
npm install
echo "TOKEN_SECRET=$(openssl rand -hex 32)" > apps/worker/.dev.vars   # tylko za pierwszym razem
npm run dev
```

Polecenie startuje dwa procesy:

- `wrangler dev` — serwer na http://localhost:8787
- `vite` — aplikacja na **http://localhost:5317**

Otwórz http://localhost:5317, kliknij „Wejdź” przy pokoju demo i zrób to samo
w drugiej karcie. Własny pokój załóż w karcie „Nowy pokój”.

Lokalny stan pokoi trzymany jest w `apps/worker/.wrangler/state`. Usunięcie
tego katalogu czyści wszystkie pokoje.

## Test synchronizacji

Przy działającym `npm run dev`, w drugim terminalu:

```bash
npm run test:sync
```

Skrypt zakłada nowy pokój z hasłem i łączy niezależnych klientów Yjs (przez
proxy Vite i WebSocket, bez BroadcastChannel). Sprawdza:

1. dostęp: złe hasło (401), nieistniejący pokój (404), odrzucenie WebSocketa
   bez tokenu, ze sfałszowanym tokenem, z podmienionym czasem ważności i
   z tokenem do innego pokoju oraz wpuszczenie z poprawnym tokenem,
2. synchronizację tekstu w obie strony, zbieżność równoległych edycji
   i zachowanie stanu po ponownym połączeniu,
3. obecność: kursor i reakcja z A docierają do B, nic nie zmienia się
   w dokumencie, a po rozłączeniu A znika u B,
4. karteczki (ten sam `notes.ts`, którego używa aplikacja): dodanie, wspólny
   tekst, przesunięcie, kolor, usunięcie, cofnij/ponów tylko własnych zmian
   i trwałość po ponownym połączeniu,
5. pokój demo: jawne hasło, zajęta nazwa „demo” i „Wyczyść demo” tylko
   z tokenem (połączony klient od razu widzi przykładowe karteczki).

Sprawdzenie samego stanu pokoju, na przykład po restarcie `npm run dev`:

```bash
ROOM=moj-pokoj PASSWORD=haslo CHECK="oczekiwany tekst" npm run test:sync
```

## Wdrożenie

Strona stoi na GitHub Pages (https://jynq.github.io/jyn-tablica-live/), a Worker
z Durable Objects na Cloudflare, bo Pages serwuje tylko pliki statyczne.

1. Worker: `npx wrangler login`, potem `npm run deploy:worker`. Wrangler wypisze
   adres w rodzaju `jyn-tablica-live.<konto>.workers.dev`. Potem ustaw sekret
   do tokenów (`wrangler secret put`, patrz wyżej), bo bez niego serwer odrzuca
   każde wejście do pokoju.
2. GitHub → Settings → Secrets and variables → Actions → Variables: dodaj
   `SYNC_HOST` z tym adresem, bez `https://`.
3. GitHub → Settings → Pages → Source: **GitHub Actions**.

Każdy push na `main` publikuje stronę (`.github/workflows/deploy.yml`). Można ją
też wdrożyć ręcznie z zakładki Actions. Zmiany w Workerze wymagają ponownego
`npm run deploy:worker`.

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
| uqr (kod QR, bez zależności) | 0.1.3 |
