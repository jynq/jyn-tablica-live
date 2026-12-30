# Tablica Live

**English** | [Polski](README.pl.md)

A shared sticky-note board for retrospectives and brainstorming, edited live by several people. Polish and English interface.

**Live:** https://tablica-live.jyn.com.pl (demo room password: `tablica-demo`)

## Features

- Password-protected rooms with invite link and QR code
- Notes with collaborative text, colors, live cursors and emoji reactions; undo affects only your own changes
- Meeting mode: retro columns, dot voting, shared timer, Markdown and PNG export
- History replay and AI grouping of notes (Cloudflare Workers AI)
- Light and dark theme

Sync uses Yjs over WebSockets; each room is a Cloudflare Durable Object with SQLite. Passwords are stored as PBKDF2 hashes and attempts are rate limited.

## Installation

Requires Node.js 22.12 or newer.

```bash
git clone https://github.com/jynq/jyn-tablica-live.git
cd jyn-tablica-live
npm install
echo "TOKEN_SECRET=$(openssl rand -hex 32)" > apps/worker/.dev.vars
npm run dev   # http://localhost:5317
```

## Checks and build

```bash
npm run typecheck
npm run build
npm run test:sync   # while npm run dev is running
```

No Cloudflare account is needed for local rooms; AI grouping calls the real model unless `AI_MOCK=1` is set in `.dev.vars`.

## Deployment (Cloudflare)

```bash
cd apps/worker && npx wrangler login
npx wrangler secret put TOKEN_SECRET
cd ../.. && npm run deploy
```

The demo password, AI limits, model and custom domain are in `apps/worker/wrangler.jsonc`.

## Structure

`apps/web` (React client), `apps/worker` (Worker and Durable Object), `scripts` (sync tests).
