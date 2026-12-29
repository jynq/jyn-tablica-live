# Tablica Live

Wspólna tablica z karteczkami do retrospektyw i burz mózgów, edytowana na żywo
przez kilka osób naraz. Otwierasz ten sam pokój w dwóch kartach (albo na
telefonie) i widzisz kursory, karteczki i głosy innych w czasie rzeczywistym.

**Na żywo: https://tablica-live.jyn.com.pl** (także
https://jyn-tablica-live.f87-lukasz.workers.dev)

**Pokój demo jest otwarty dla każdego: hasło `tablica-demo`.** Strona główna
pokazuje je na kafelku „Wejdź do pokoju demo”.

Co już działa:

- **Pokoje z hasłem.** Na stronie głównej wpisujesz nazwę (albo link) i hasło,
  a potem wybierasz „Dołącz” lub „Załóż nowy”. Obok jest wejście do pokoju
  demo z jawnym hasłem. Kto wejdzie prosto na `/r/<nazwa>`, zobaczy pytanie
  o hasło. W demo przycisk „Wyczyść demo” przywraca przykładowe karteczki.

- **Wygląd dzienny i nocny.** Ikonka słońca albo księżyca w prawym górnym rogu
  przełącza motyw. Domyślny jest ciemny, a wybór zapamiętuje przeglądarka
  (`apps/web/src/theme.ts`). Kolory obu motywów to zmienne na początku
  `styles.css`. Krój pisma Red Hat Display (licencja OFL) leży
  w `apps/web/src/fonts`.
- **Kod QR pokoju.** Kafelek „Zaproś” pokazuje kod QR i link do
  pokoju; w demo także hasło. Telefon nie otworzy adresu `localhost`, więc
  kod przyda się po wdrożeniu.
- **Tryb spotkania** (narzędzia po lewej, na telefonie nad osobami):
  - **Układ:** wolna tablica albo „Kolumny”: Dobrze / Źle /
    Do zrobienia. Nazwy kolumn każdy może zmienić. Karteczka upuszczona
    w kolumnie przypina się do niej i wyrównuje; „+” w nagłówku kolumny
    dodaje karteczkę na jej końcu.
  - **Głosowanie kropkami:** włącza je dowolna osoba. Każdy ma N głosów
    (domyślnie 3, od 1 do 10), kliknięcie karteczki dodaje albo cofa głos.
    „Ułóż według głosów” (w menu „Więcej”) układa karteczki od najwyżej ocenionych i da się cofnąć.
  - **Minutnik** wspólny dla pokoju: 1–15 min, start, pauza, od nowa. Na końcu
    pojawia się sygnał dźwiękowy i napis „Koniec!”.
  - **Eksport** (menu „Więcej”): Markdown (schowek albo plik .md, kolumny i głosy) oraz PNG
    tablicy.
- **Karteczki** na dużej planszy: dodawanie (dwuklik albo „Karteczka”),
  przeciąganie za pasek u góry, 6 kolorów, usuwanie i wspólna edycja tekstu.
  Gdy ktoś pisze na karteczce, widać obwódkę w jego kolorze i „edytuje: imię”.
- **Cofnij / ponów** (⌘Z / Ctrl+Z, ⇧⌘Z / Ctrl+Y albo przyciski) cofa tylko
  Twoje własne zmiany, cudze zostają.
- **Kursory innych osób** z imieniem, płynnie animowane, oraz kafelki
  obecnych na dole z tym, co kto właśnie robi. Twoja druga karta jest podpisana
  „to Ty, w innej karcie”. Imię i kolor są losowane i zapamiętywane
  w przeglądarce; kliknięcie własnego imienia je zmienia.
- **Reakcje emoji** 👍 ❤️ 😂 🎉 🔥 👀 (na Twoim kafelku albo klawisze 1–6) wylatują przy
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
- Tryb spotkania też żyje w Y.Doc (`apps/web/src/meeting.ts`): `meta`
  (układ, głosowanie), `columns` (`Y.Array` z tytułami w `Y.Text`), `votes`
  (`<karteczka>|<uczestnik>`; id uczestnika jest losowe, w localStorage)
  i `timer`. Minutnik zapisuje czas końca, a nie kolejne sekundy, więc każdy
  klient odlicza sam. Duża różnica zegarów między komputerami przesunie
  odliczanie o tyle samo.
- Zrzut dokumentu (`Y.encodeStateAsUpdate`) trafia do tabeli `ydoc` w SQLite
  Durable Objectu (`onSave`: do 1 s po edycji i przy wyjściu ostatniej osoby)
  i jest wczytywany przy starcie pokoju (`onLoad`).
- W trybie dev Vite przekazuje `/parties/*` (także WebSockety) i `/api/*` do
  `wrangler dev`, więc klient zawsze łączy się z własnym hostem.

### Odtwarzanie

Przycisk **Historia** pokazuje, jak powstawała tablica: suwak czasu, play/pauza i prędkość 1×/4×/16×. Podgląd jest tylko do odczytu i działa na osobnym `Y.Doc`, więc żywa tablica dalej się synchronizuje. Długie przerwy są skrócone do 1,5 s. Historia to połączone aktualizacje Yjs zapisywane w SQLite obiektu pokoju (`GET /api/rooms/:id/history`, tylko z tokenem pokoju). Powyżej 600 wierszy albo 4 MB najstarsza połowa łączy się w jedną migawkę.

### Grupowanie przez AI

Przycisk **Pogrupuj** prosi Cloudflare Workers AI o podział karteczek na tematy i krótkie podsumowanie. Nie trzeba osobnego klucza API: model jest podpięty jako binding `AI` w tym samym Workerze (`wrangler.jsonc`, domyślnie `@cf/zai-org/glm-4.7-flash`, zmiana przez `AI_MODEL`). Wynik to tylko propozycja. **Zastosuj** układa karteczki w kolumny tematów jedną zmianą, którą **Cofnij** odwraca w całości, a **Odrzuć** nic nie zmienia. Podsumowanie trafia do eksportu Markdown.

- Serwer sam czyta karteczki z dokumentu pokoju (`POST /api/rooms/:id/ai/group`, tylko z tokenem pokoju): maks. 100 karteczek, każda przycięta do 300 znaków.
- Limity chronią darmowy przydział Workers AI (10 000 neuronów na dobę, reset o północy UTC): `AI_ROOM_LIMIT` = 5 wywołań na pokój na godzinę i `AI_DAILY_LIMIT` = 100 na całą apkę na dobę UTC, liczone w SQLite obiektów Durable Objects.
- Zużycie: grupowanie ~12 karteczek to ok. 300–360 tokenów wejścia i 110–210 wyjścia, czyli ok. 10 neuronów. Duża tablica (100 długich karteczek) to szacunkowo do ~90 neuronów, więc nawet 100 takich wywołań mieści się w darmowym limicie.
- `wrangler dev` też woła prawdziwy model na koncie. Dlatego `AI_MOCK=1` w `.dev.vars` włącza atrapę dla `test:sync`, a `node scripts/ai-try.mjs <nowy-pokój> retro|burza` (z `AI_MOCK=0`) robi ręczną próbę z prawdziwym modelem.

### Hasła i dostęp

- Durable Object pokoju trzyma w SQLite (tabela `room`) tylko skrót hasła:
  PBKDF2-SHA256, 100 000 iteracji, losowa sól. Samego hasła nie zapisujemy.
- `POST /api/rooms` z `{ name, password }` zakłada pokój, a
  `POST /api/rooms/:id/join` z `{ password }` sprawdza hasło. Obie trasy
  zwracają token podpisany HMAC-SHA256, ważny 24 h. Klient trzyma go
  w `localStorage` osobno dla każdego pokoju.
- **Limit prób:** wejście z hasłem i zakładanie pokoju mają limit 10 prób na
  minutę na IP i pokój (Workers Rate Limiting, `ratelimits` w
  `wrangler.jsonc`, odpowiedź 429). Ten limit jest przybliżony i liczony
  osobno w każdej lokalizacji Cloudflare, więc obiekt pokoju dodatkowo
  blokuje próby po 20 błędnych hasłach w ciągu 10 minut, niezależnie od IP.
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

Otwórz http://localhost:5317, kliknij „Wejdź do pokoju demo” i zrób to samo
w drugiej karcie. Własny pokój założysz przyciskiem „Załóż nowy”.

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
   z tokenem (połączony klient od razu widzi przykładowe karteczki),
6. tryb spotkania (ten sam `meeting.ts` co w aplikacji): Retro z kolumnami,
   przypinanie karteczek, zmiana nazwy kolumny, limit głosów, zliczanie
   i cofanie głosów, sortowanie, eksport Markdown oraz start, pauza,
   wznowienie i reset minutnika,
7. limit prób: 11. próba z jednego IP dostaje 429, inny IP wchodzi dalej,
   a po 20 błędnych hasłach z różnych IP pokój chwilowo blokuje próby.

Sprawdzenie samego stanu pokoju, na przykład po restarcie `npm run dev`:

```bash
ROOM=moj-pokoj PASSWORD=haslo CHECK="oczekiwany tekst" npm run test:sync
```

Test na publicznym adresie (https/wss wybierają się same):

```bash
HOST=jyn-tablica-live.f87-lukasz.workers.dev npm run test:sync
```

Tam IP ustawia sieć Cloudflare, więc test limitu sprawdza tylko, że 429
w ogóle się pojawia; testy z udawanymi IP działają lokalnie. Każdy przebieg
zakłada pokoje `test-…` i resetuje demo.

## Wdrożenie na Cloudflare

Całość działa jako jeden Worker: klient z `apps/web/dist` przez Workers Static
Assets, a `/api/*`, `/parties/*` i `/health` obsługuje kod Workera.

```bash
cd apps/worker && npx wrangler login     # raz, logowanie w przeglądarce
npx wrangler secret put TOKEN_SECRET      # raz, losowy sekret (np. openssl rand -hex 32)
cd ../.. && npm run deploy                # build klienta + wrangler deploy
```

`DEMO_PASSWORD`, limity i model AI są w `apps/worker/wrangler.jsonc`.

Własna domena: `routes` w `wrangler.jsonc` podpina Workera pod
`tablica-live.jyn.com.pl` jako Custom Domain. Strefa `jyn.com.pl` jest na tym
samym koncie Cloudflare, więc `wrangler deploy` sam zakłada wpis DNS i
certyfikat. Adres `*.workers.dev` działa dalej (`workers_dev: true`).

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
