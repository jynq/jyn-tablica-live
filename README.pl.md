# Tablica Live

[English](README.md) | **Polski**

Wspólna tablica z karteczkami do retrospektyw i burz mózgów, edytowana na żywo przez kilka osób. Interfejs po polsku i po angielsku.

**Na żywo:** https://tablica-live.jyn.com.pl (hasło do pokoju demo: `tablica-demo`)

## Funkcje

- pokoje na hasło z linkiem zaproszenia i kodem QR
- karteczki ze wspólnym tekstem i kolorami, kursory na żywo i reakcje emoji; cofanie dotyczy tylko własnych zmian
- tryb spotkania: kolumny retro, głosowanie kropkami, wspólny minutnik, eksport do Markdown i PNG
- odtwarzanie historii i grupowanie karteczek przez AI (Cloudflare Workers AI)
- motyw jasny i ciemny

Synchronizacja to Yjs przez WebSockety; każdy pokój to Cloudflare Durable Object z SQLite. Hasła są przechowywane jako skróty PBKDF2, a liczba prób jest ograniczona.

## Instalacja

Wymaga Node.js 22.12 lub nowszego.

```bash
git clone https://github.com/jynq/jyn-tablica-live.git
cd jyn-tablica-live
npm install
echo "TOKEN_SECRET=$(openssl rand -hex 32)" > apps/worker/.dev.vars
npm run dev   # http://localhost:5317
```

## Testy i build

```bash
npm run typecheck
npm run build
npm run test:sync   # while npm run dev is running
```

Do pokoi lokalnych nie trzeba konta Cloudflare; grupowanie AI woła prawdziwy model, chyba że w `.dev.vars` ustawisz `AI_MOCK=1`.

## Wdrożenie (Cloudflare)

```bash
cd apps/worker && npx wrangler login
npx wrangler secret put TOKEN_SECRET
cd ../.. && npm run deploy
```

Hasło demo, limity AI, model i własna domena są w `apps/worker/wrangler.jsonc`.

## Struktura

`apps/web` (klient React), `apps/worker` (Worker i Durable Object), `scripts` (testy synchronizacji).
