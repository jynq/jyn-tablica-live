import { getServerByName, routePartykitRequest } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";
import { equalBytes, hashPassword, signToken, verifyToken } from "./auth";
import { seedDemo } from "./demo";
import { groupWithAi, MAX_NOTES, mockGrouping, prepareNotes, type AiBinding, type AiNote } from "./ai";

export interface Env {
  Tablica: DurableObjectNamespace<Tablica>;
  /** Sekret do podpisu tokenów: .dev.vars lokalnie, `wrangler secret put TOKEN_SECRET` po wdrożeniu. */
  TOKEN_SECRET?: string;
  /** Jawne hasło pokoju demo (vars w wrangler.jsonc). */
  DEMO_PASSWORD: string;
  /** Workers Rate Limiting: 10 prób na minutę na klucz IP+pokój. */
  AUTH_LIMITER: RateLimit;
  /** Workers AI (grupowanie karteczek). Brak bindingu = funkcja wyłączona. */
  AI?: AiBinding;
  /** Model tekstowy Workers AI. */
  AI_MODEL: string;
  /** "1" = atrapa zamiast prawdziwego modelu (testy; nie zużywa limitu konta). */
  AI_MOCK?: string;
  /** Wywołania na pokój na godzinę. */
  AI_ROOM_LIMIT: string;
  /** Wywołania na dzień (UTC) dla całej apki — pilnuje darmowego przydziału 10 000 neuronów. */
  AI_DAILY_LIMIT: string;
}

const DEMO_ROOM = "demo";
/** Nazwa pokoju: małe litery, cyfry i myślniki, 1–40 znaków. */
const ROOM_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MIN_PASSWORD = 4;
/** Ścisły limit w obiekcie pokoju: po tylu błędnych hasłach w oknie pokój chwilowo nie przyjmuje prób. */
const MAX_FAILED = 20;
/** Historia do odtwarzania: po przekroczeniu limitu najstarsza połowa wierszy łączy się w jedną migawkę. */
const HISTORY_MAX_ROWS = 600;
const HISTORY_MAX_BYTES = 4 * 1024 * 1024;

type HistoryRow = { ts: number; kind: "snapshot" | "update"; data: string };

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}
const FAILED_WINDOW_MS = 10 * 60 * 1000;
/** Obiekt, w którym liczymy dzienne wywołania AI całej apki (nazwa poza wzorcem pokoi, więc się nie zderzy). */
const AI_QUOTA_OBJECT = "~ai-quota";
const HOUR_MS = 60 * 60 * 1000;

type SlotResult = { ok: true; left: number } | { ok: false; retryAfterMs: number };

type JoinResult = "ok" | "wrong-password" | "no-room" | "locked";

/**
 * Jeden Durable Object = jeden pokój. YServer obsługuje protokół Yjs
 * (sync + awareness) po WebSocketach. W SQLite obiektu trzymamy zrzut
 * Y.Doc oraz skrót hasła pokoju (nigdy samo hasło).
 */
export class Tablica extends YServer<Env> {
  static callbackOptions = {
    debounceWait: 1000,
    debounceMaxWait: 5000,
    timeout: 5000,
  };

  private ensureTables() {
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS ydoc (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB NOT NULL, updated_at INTEGER NOT NULL)",
    );
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS history (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, data BLOB NOT NULL)",
    );
    this.ctx.storage.sql.exec("CREATE TABLE IF NOT EXISTS ai_calls (ts INTEGER NOT NULL)");
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL, password_hash BLOB NOT NULL, salt BLOB NOT NULL, created_at INTEGER NOT NULL)",
    );
  }

  async onLoad() {
    this.ensureTables();
    const rows = this.ctx.storage.sql
      .exec<{ state: ArrayBuffer }>("SELECT state FROM ydoc WHERE id = 1")
      .toArray();
    if (rows.length > 0) {
      Y.applyUpdate(this.document, new Uint8Array(rows[0].state));
    }
  }

  /** Aktualizacje Yjs od ostatniego zapisu historii (łączone w jeden wiersz). */
  private pending: Uint8Array[] = [];
  private pendingTs = 0;

  async onStart() {
    await super.onStart();
    this.ensureTables();
    // Pokój sprzed odtwarzania (albo bez historii): stan startowy jako pierwsza migawka.
    const hasHistory = this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM history").one().n > 0;
    if (!hasHistory && Y.encodeStateAsUpdate(this.document).length > 2) { // pusty dokument koduje się jako 2 bajty
      this.ctx.storage.sql.exec(
        "INSERT INTO history (ts, kind, data) VALUES (?, 'snapshot', ?)",
        Date.now(),
        Y.encodeStateAsUpdate(this.document),
      );
    }
    this.document.on("update", (update: Uint8Array) => {
      this.pending.push(update);
      this.pendingTs = Date.now();
    });
  }

  /** Dopisuje zebrane aktualizacje jako jeden wiersz historii i w razie potrzeby kompaktuje. */
  private flushHistory() {
    if (this.pending.length === 0) return;
    this.ensureTables();
    const merged = Y.mergeUpdates(this.pending);
    this.ctx.storage.sql.exec("INSERT INTO history (ts, kind, data) VALUES (?, 'update', ?)", this.pendingTs, merged);
    this.pending = [];
    this.compactHistory();
  }

  private compactHistory() {
    const { n, bytes } = this.ctx.storage.sql
      .exec<{ n: number; bytes: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM history")
      .one();
    if (n <= HISTORY_MAX_ROWS && bytes <= HISTORY_MAX_BYTES) return;
    const oldest = this.ctx.storage.sql
      .exec<{ seq: number; ts: number; data: ArrayBuffer }>("SELECT seq, ts, data FROM history ORDER BY seq LIMIT ?", Math.ceil(n / 2))
      .toArray();
    const last = oldest[oldest.length - 1];
    const snapshot = Y.mergeUpdates(oldest.map((r) => new Uint8Array(r.data)));
    this.ctx.storage.transactionSync(() => {
      this.ctx.storage.sql.exec("DELETE FROM history WHERE seq <= ?", last.seq);
      // migawka dostaje seq najstarszego usuniętego wiersza, żeby zostać na początku
      this.ctx.storage.sql.exec("INSERT INTO history (seq, ts, kind, data) VALUES (?, ?, 'snapshot', ?)", oldest[0].seq, last.ts, snapshot);
    });
  }

  /** RPC: historia do odtwarzania (najpierw dopisuje to, co jeszcze czeka w pamięci). */
  async history(): Promise<HistoryRow[]> {
    this.flushHistory();
    return this.ctx.storage.sql
      .exec<{ ts: number; kind: string; data: ArrayBuffer }>("SELECT ts, kind, data FROM history ORDER BY seq")
      .toArray()
      .map((r) => ({ ts: r.ts, kind: r.kind === "snapshot" ? "snapshot" : "update", data: toBase64(new Uint8Array(r.data)) }));
  }

  async onSave() {
    this.ensureTables();
    this.flushHistory();
    const state = Y.encodeStateAsUpdate(this.document);
    this.ctx.storage.sql.exec(
      "INSERT INTO ydoc (id, state, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at",
      state,
      Date.now(),
    );
  }

  private roomRow() {
    this.ensureTables();
    return this.ctx.storage.sql
      .exec<{ password_hash: ArrayBuffer; salt: ArrayBuffer }>("SELECT password_hash, salt FROM room WHERE id = 1")
      .toArray()[0];
  }

  private async storePassword(password: string) {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await hashPassword(password, salt);
    this.ctx.storage.sql.exec(
      "INSERT INTO room (id, name, password_hash, salt, created_at) VALUES (1, ?, ?, ?, ?)",
      this.name,
      hash,
      salt,
      Date.now(),
    );
  }

  /** RPC: zakłada pokój z hasłem. false, gdy pokój już ma hasło. */
  async createRoom(password: string): Promise<boolean> {
    if (this.roomRow()) return false;
    await this.storePassword(password);
    return true;
  }

  /** Błędne próby z ostatnich 10 minut (w pamięci obiektu; reset po jego uśpieniu jest akceptowalny). */
  private failed: number[] = [];

  /** RPC: sprawdza hasło. Pokój demo zakłada się sam przy pierwszym wejściu. */
  async join(password: string): Promise<JoinResult> {
    const now = Date.now();
    this.failed = this.failed.filter((t) => now - t < FAILED_WINDOW_MS);
    if (this.failed.length >= MAX_FAILED) return "locked";
    let row = this.roomRow();
    if (!row && this.name === DEMO_ROOM) {
      await this.storePassword(this.env.DEMO_PASSWORD);
      if (this.document.getMap("notes").size === 0) seedDemo(this.document);
      row = this.roomRow();
    }
    if (!row) return "no-room";
    const hash = await hashPassword(password, new Uint8Array(row.salt));
    if (equalBytes(hash, new Uint8Array(row.password_hash))) return "ok";
    this.failed.push(now);
    return "wrong-password";
  }

  /** RPC: teksty karteczek do grupowania (czytane z dokumentu pokoju, nie od klienta). */
  async noteTexts(): Promise<AiNote[]> {
    const notes = this.document.getMap<Y.Map<unknown>>("notes");
    return [...notes.entries()]
      .map(([id, m]) => ({ id, text: m.get("text") instanceof Y.Text ? (m.get("text") as Y.Text).toString() : "" }))
      .filter((n) => n.text.trim().length > 0);
  }

  /**
   * RPC: zajmuje miejsce w limicie wywołań AI. `windowStart` to początek okna
   * (godzina wstecz dla pokoju, północ UTC dla limitu dziennego).
   */
  async takeAiSlot(limit: number, windowStart: number, windowEnd: number): Promise<SlotResult> {
    this.ensureTables();
    const now = Date.now();
    this.ctx.storage.sql.exec("DELETE FROM ai_calls WHERE ts < ?", now - 2 * 24 * HOUR_MS);
    const rows = this.ctx.storage.sql.exec<{ ts: number }>("SELECT ts FROM ai_calls WHERE ts >= ? ORDER BY ts", windowStart).toArray();
    if (rows.length >= limit) {
      // Dla okna przesuwnego miejsce zwalnia się, gdy najstarsze wywołanie z niego wypadnie.
      const retry = windowEnd > 0 ? windowEnd - now : rows[rows.length - limit].ts + HOUR_MS - now;
      return { ok: false, retryAfterMs: Math.max(1000, retry) };
    }
    this.ctx.storage.sql.exec("INSERT INTO ai_calls (ts) VALUES (?)", now);
    return { ok: true, left: limit - rows.length - 1 };
  }

  /** RPC: przywraca pokój demo do stanu początkowego (zmiana trafia do wszystkich na żywo). */
  async resetDemo(): Promise<boolean> {
    if (this.name !== DEMO_ROOM) return false;
    seedDemo(this.document);
    return true;
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8" } });

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
}

const TOO_MANY = "Za dużo prób. Odczekaj minutę i spróbuj ponownie.";

/** Klucz limitu: IP klienta (CF-Connecting-IP; lokalnie brak, więc „local”) + pokój. */
async function rateLimited(env: Env, request: Request, scope: string): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const { success } = await env.AUTH_LIMITER.limit({ key: `${scope}:${ip}` });
  return !success;
}

const bearer = (request: Request) => request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;

async function handleApi(request: Request, env: Env, url: URL, secret: string): Promise<Response> {
  const parts = url.pathname.split("/").filter(Boolean); // ["api", "rooms", id?, action?]
  if (parts[1] !== "rooms") return json({ error: "Nie ma takiego adresu." }, 404);
  const room = parts[2];
  const action = parts[3];

  // POST /api/rooms { name, password } — nowy pokój
  if (!room && request.method === "POST") {
    const body = await readJson(request);
    const name = String(body.name ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    if (!ROOM_ID.test(name)) return json({ error: "Nazwa: małe litery, cyfry i myślniki (do 40 znaków)." }, 400);
    if (name === DEMO_ROOM) return json({ error: "Ta nazwa jest zarezerwowana dla pokoju demo." }, 409);
    if (password.length < MIN_PASSWORD) return json({ error: `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaki.` }, 400);
    if (await rateLimited(env, request, "create")) return json({ error: TOO_MANY }, 429);
    const stub = await getServerByName(env.Tablica, name);
    if (!(await stub.createRoom(password))) return json({ error: "Pokój o tej nazwie już istnieje. Dołącz do niego albo wybierz inną nazwę." }, 409);
    return json({ room: name, ...(await signToken(secret, name)) }, 201);
  }

  if (!room || !ROOM_ID.test(room)) return json({ error: "Nieprawidłowa nazwa pokoju." }, 400);

  // POST /api/rooms/:id/join { password } — token na 24 h
  if (action === "join" && request.method === "POST") {
    const password = String((await readJson(request)).password ?? "");
    if (await rateLimited(env, request, `join:${room}`)) return json({ error: TOO_MANY }, 429);
    const stub = await getServerByName(env.Tablica, room);
    const result = await stub.join(password);
    if (result === "locked") return json({ error: "Za dużo błędnych haseł do tego pokoju. Spróbuj za kilka minut." }, 429);
    if (result === "no-room") return json({ error: "Nie ma takiego pokoju." }, 404);
    if (result === "wrong-password") return json({ error: "Złe hasło." }, 401);
    return json({ room, ...(await signToken(secret, room)) });
  }

  // GET /api/rooms/:id/session — czy token nadal ważny (klient sprawdza po zerwaniu połączenia)
  if (action === "session" && request.method === "GET") {
    return (await verifyToken(secret, bearer(request), room)) ? json({ ok: true }) : json({ error: "Sesja wygasła." }, 401);
  }

  // GET /api/rooms/:id/history — historia zmian do odtwarzania, tylko z tokenem tego pokoju
  if (action === "history" && request.method === "GET") {
    if (!(await verifyToken(secret, bearer(request), room))) return json({ error: "Najpierw wejdź do pokoju." }, 401);
    const stub = await getServerByName(env.Tablica, room);
    return json({ room, rows: await stub.history() });
  }

  // POST /api/rooms/:id/ai/group — propozycja grupowania karteczek przez AI (nic nie zmienia na tablicy)
  if (action === "ai" && parts[4] === "group" && request.method === "POST") {
    if (!(await verifyToken(secret, bearer(request), room))) return json({ error: "Najpierw wejdź do pokoju." }, 401);
    const mock = env.AI_MOCK === "1";
    if (!mock && !env.AI) return json({ error: "Grupowanie AI nie jest tu włączone." }, 503);
    const stub = await getServerByName(env.Tablica, room);
    const all = await stub.noteTexts();
    if (all.length > MAX_NOTES) return json({ error: `Za dużo karteczek do grupowania (${all.length}, limit ${MAX_NOTES}).` }, 400);
    const notes = prepareNotes(all);
    if (notes.length < 2) return json({ error: "Do grupowania potrzeba co najmniej 2 karteczek z tekstem." }, 400);

    const minutes = (ms: number) => Math.max(1, Math.ceil(ms / 60000));
    const roomSlot = await stub.takeAiSlot(Number(env.AI_ROOM_LIMIT) || 5, Date.now() - HOUR_MS, 0);
    if (!roomSlot.ok) {
      return json({ error: `Limit grupowania w tym pokoju: ${env.AI_ROOM_LIMIT} na godzinę. Spróbuj za ${minutes(roomSlot.retryAfterMs)} min.` }, 429);
    }
    if (mock) return json({ ...mockGrouping(notes), roomLeft: roomSlot.left });

    const day = new Date();
    day.setUTCHours(0, 0, 0, 0);
    const quota = await getServerByName(env.Tablica, AI_QUOTA_OBJECT);
    const daySlot = await quota.takeAiSlot(Number(env.AI_DAILY_LIMIT) || 60, day.getTime(), day.getTime() + 24 * HOUR_MS);
    if (!daySlot.ok) {
      return json({ error: `Dzienny limit AI dla całej tablicy się wyczerpał. Wróci za ${Math.ceil(daySlot.retryAfterMs / HOUR_MS)} h (o północy UTC).` }, 429);
    }
    try {
      const result = await groupWithAi(env.AI!, env.AI_MODEL, notes);
      if (!result) return json({ error: "Model zwrócił niepoprawną odpowiedź. Spróbuj jeszcze raz." }, 502);
      return json({ ...result, roomLeft: roomSlot.left });
    } catch (e) {
      console.error("Workers AI:", e instanceof Error ? e.message : e);
      return json({ error: "AI jest teraz niedostępne albo darmowy limit konta na dziś się skończył. Spróbuj później." }, 503);
    }
  }

  // POST /api/rooms/demo/reset — „Wyczyść demo”, tylko z ważnym tokenem do demo
  if (action === "reset" && request.method === "POST") {
    if (room !== DEMO_ROOM) return json({ error: "Wyczyścić można tylko pokój demo." }, 400);
    if (!(await verifyToken(secret, bearer(request), room))) return json({ error: "Najpierw wejdź do pokoju." }, 401);
    const stub = await getServerByName(env.Tablica, room);
    await stub.resetDemo();
    return json({ ok: true });
  }

  return json({ error: "Nie ma takiego adresu." }, 404);
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("ok");

    const secret = env.TOKEN_SECRET;
    if (!secret) {
      return json({ error: "Brak TOKEN_SECRET: dodaj go do apps/worker/.dev.vars albo przez `wrangler secret put TOKEN_SECRET`." }, 500);
    }

    if (url.pathname.startsWith("/api/")) return handleApi(request, env, url, secret);

    // /parties/tablica/:room — tylko z ważnym tokenem; bez niego odrzucamy, zanim dotrze do Durable Object.
    const guard = async (req: Request, lobby: { name: string }) => {
      const token = new URL(req.url).searchParams.get("token");
      if (!ROOM_ID.test(lobby.name) || !(await verifyToken(secret, token, lobby.name))) {
        return new Response("Brak dostępu: najpierw wejdź do pokoju z hasłem.", { status: 401 });
      }
      return req;
    };
    return (
      (await routePartykitRequest(request, env, { onBeforeConnect: guard, onBeforeRequest: guard })) ??
      new Response("Not Found", { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
