# Tablica Live

Wspólna tablica edytowana na żywo przez kilka osób naraz. Otwierasz tę samą
stronę w dwóch kartach (albo na dwóch komputerach) i widzisz, jak tekst
synchronizuje się w czasie rzeczywistym.

**Etap 1:** jedno wspólne pole tekstowe w pokoju, synchronizacja przez Yjs
(CRDT) i WebSockety na Cloudflare Durable Objects, stan zapisywany w SQLite
obiektu. Hasła do pokoi i kursory innych osób przyjdą w kolejnych etapach.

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

Skrypt łączy dwóch niezależnych klientów Yjs z nowym pokojem (przez proxy Vite
i WebSocket, bez BroadcastChannel) i sprawdza, że:

1. tekst wpisany w A pojawia się w B i odwrotnie,
2. równoległe edycje z obu stron zbiegają się do tego samego wyniku,
3. po rozłączeniu obu i połączeniu nowego klienta stan jest zachowany.

Sprawdzenie samego stanu pokoju, na przykład po restarcie `npm run dev`:

```bash
ROOM=moj-pokoj CHECK="oczekiwany tekst" npm run test:sync
```

## Wdrożenie

Strona stoi na GitHub Pages (https://jynq.github.io/jyn-tablica-live/), a Worker
z Durable Objects na Cloudflare, bo Pages serwuje tylko pliki statyczne.

1. Worker: `npx wrangler login`, potem `npm run deploy:worker`. Wrangler wypisze
   adres w rodzaju `jyn-tablica-live.<konto>.workers.dev`.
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
