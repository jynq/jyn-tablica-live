import { getServerByName, routePartykitRequest } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";
import { equalBytes, hashPassword, signToken, verifyToken } from "./auth";
import { seedDemo } from "./demo";
import { groupWithAi, MAX_NOTES, mockGrouping, prepareNotes, type AiBinding, type AiNote } from "./ai";

export interface Env {
  Tablica: DurableObjectNamespace<Tablica>;
  TOKEN_SECRET?: string;
  /** Intentionally public. */
  DEMO_PASSWORD: string;
  AUTH_LIMITER: RateLimit;
  AI?: AiBinding;
  AI_MODEL: string;
  AI_MOCK?: string;
  AI_ROOM_LIMIT: string;
  AI_DAILY_LIMIT: string;
}

const DEMO_ROOM = "demo";
const ROOM_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MIN_PASSWORD = 4;
const MAX_PASSWORD = 200;
const MAX_FAILED = 20;
const FAILED_WINDOW_MS = 10 * 60 * 1000;
const HISTORY_MAX_ROWS = 600;
const HISTORY_MAX_BYTES = 4 * 1024 * 1024;
const AI_QUOTA_OBJECT = "~ai-quota";
const HOUR_MS = 60 * 60 * 1000;
const EMPTY_UPDATE_BYTES = 2;

type HistoryRow = { ts: number; kind: "snapshot" | "update"; data: string };
type SlotResult = { ok: true; left: number } | { ok: false; retryAfterMs: number };
type JoinResult = "ok" | "wrong-password" | "no-room" | "locked";

function toBase64(bytes: Uint8Array): string {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

export class Tablica extends YServer<Env> {
  static callbackOptions = {
    debounceWait: 1000,
    debounceMaxWait: 5000,
    timeout: 5000,
  };

  private tablesReady = false;
  private pending: Uint8Array[] = [];
  private pendingTs = 0;
  private failed: number[] = [];

  private ensureTables() {
    if (this.tablesReady) return;
    const sql = this.ctx.storage.sql;
    sql.exec("CREATE TABLE IF NOT EXISTS ydoc (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB NOT NULL, updated_at INTEGER NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS history (seq INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, kind TEXT NOT NULL, data BLOB NOT NULL)");
    sql.exec("CREATE TABLE IF NOT EXISTS ai_calls (ts INTEGER NOT NULL)");
    sql.exec(
      "CREATE TABLE IF NOT EXISTS room (id INTEGER PRIMARY KEY CHECK (id = 1), name TEXT NOT NULL, password_hash BLOB NOT NULL, salt BLOB NOT NULL, created_at INTEGER NOT NULL)",
    );
    this.tablesReady = true;
  }

  async onLoad() {
    this.ensureTables();
    const rows = this.ctx.storage.sql.exec<{ state: ArrayBuffer }>("SELECT state FROM ydoc WHERE id = 1").toArray();
    if (rows.length > 0) Y.applyUpdate(this.document, new Uint8Array(rows[0].state));
  }

  async onStart() {
    await super.onStart();
    this.ensureTables();
    const hasHistory = this.ctx.storage.sql.exec<{ n: number }>("SELECT COUNT(*) AS n FROM history").one().n > 0;
    const state = Y.encodeStateAsUpdate(this.document);
    if (!hasHistory && state.length > EMPTY_UPDATE_BYTES) {
      this.ctx.storage.sql.exec("INSERT INTO history (ts, kind, data) VALUES (?, 'snapshot', ?)", Date.now(), state);
    }
    this.document.on("update", (update: Uint8Array) => {
      this.pending.push(update);
      this.pendingTs = Date.now();
    });
  }

  async onSave() {
    this.ensureTables();
    this.flushHistory();
    this.ctx.storage.sql.exec(
      "INSERT INTO ydoc (id, state, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at",
      Y.encodeStateAsUpdate(this.document),
      Date.now(),
    );
  }

  private flushHistory() {
    if (this.pending.length === 0) return;
    this.ensureTables();
    this.ctx.storage.sql.exec("INSERT INTO history (ts, kind, data) VALUES (?, 'update', ?)", this.pendingTs, Y.mergeUpdates(this.pending));
    this.pending = [];
    this.compactHistory();
  }

  private compactHistory() {
    const sql = this.ctx.storage.sql;
    const { n, bytes } = sql
      .exec<{ n: number; bytes: number }>("SELECT COUNT(*) AS n, COALESCE(SUM(LENGTH(data)), 0) AS bytes FROM history")
      .one();
    if (n <= HISTORY_MAX_ROWS && bytes <= HISTORY_MAX_BYTES) return;
    const oldest = sql
      .exec<{ seq: number; ts: number; data: ArrayBuffer }>("SELECT seq, ts, data FROM history ORDER BY seq LIMIT ?", Math.ceil(n / 2))
      .toArray();
    const last = oldest[oldest.length - 1];
    const snapshot = Y.mergeUpdates(oldest.map((r) => new Uint8Array(r.data)));
    this.ctx.storage.transactionSync(() => {
      sql.exec("DELETE FROM history WHERE seq <= ?", last.seq);
      sql.exec("INSERT INTO history (seq, ts, kind, data) VALUES (?, ?, 'snapshot', ?)", oldest[0].seq, last.ts, snapshot);
    });
  }

  async history(): Promise<HistoryRow[]> {
    this.flushHistory();
    return this.ctx.storage.sql
      .exec<{ ts: number; kind: string; data: ArrayBuffer }>("SELECT ts, kind, data FROM history ORDER BY seq")
      .toArray()
      .map((r) => ({ ts: r.ts, kind: r.kind === "snapshot" ? "snapshot" : "update", data: toBase64(new Uint8Array(r.data)) }));
  }

  private roomRow() {
    this.ensureTables();
    return this.ctx.storage.sql
      .exec<{ password_hash: ArrayBuffer; salt: ArrayBuffer }>("SELECT password_hash, salt FROM room WHERE id = 1")
      .toArray()[0];
  }

  /** Hashing awaits, so the conflict clause lets only the first concurrent request win. */
  private async storePassword(password: string): Promise<boolean> {
    const salt = crypto.getRandomValues(new Uint8Array(16));
    const hash = await hashPassword(password, salt);
    const cursor = this.ctx.storage.sql.exec(
      "INSERT INTO room (id, name, password_hash, salt, created_at) VALUES (1, ?, ?, ?, ?) ON CONFLICT(id) DO NOTHING",
      this.name,
      hash,
      salt,
      Date.now(),
    );
    return cursor.rowsWritten > 0;
  }

  async createRoom(password: string): Promise<boolean> {
    if (this.roomRow()) return false;
    return this.storePassword(password);
  }

  async join(password: string): Promise<JoinResult> {
    const now = Date.now();
    this.failed = this.failed.filter((t) => now - t < FAILED_WINDOW_MS);
    if (this.failed.length >= MAX_FAILED) return "locked";
    let row = this.roomRow();
    if (!row && this.name === DEMO_ROOM) {
      if ((await this.storePassword(this.env.DEMO_PASSWORD)) && this.document.getMap("notes").size === 0) seedDemo(this.document);
      row = this.roomRow();
    }
    if (!row) return "no-room";
    const hash = await hashPassword(password, new Uint8Array(row.salt));
    if (equalBytes(hash, new Uint8Array(row.password_hash))) return "ok";
    this.failed.push(now);
    return "wrong-password";
  }

  async noteTexts(): Promise<AiNote[]> {
    return [...this.document.getMap<Y.Map<unknown>>("notes").entries()]
      .map(([id, m]) => {
        const text = m.get("text");
        return { id, text: text instanceof Y.Text ? text.toString() : "" };
      })
      .filter((n) => n.text.trim().length > 0);
  }

  async takeAiSlot(limit: number, windowStart: number, windowEnd: number): Promise<SlotResult> {
    this.ensureTables();
    const now = Date.now();
    const sql = this.ctx.storage.sql;
    sql.exec("DELETE FROM ai_calls WHERE ts < ?", now - 2 * 24 * HOUR_MS);
    const rows = sql.exec<{ ts: number }>("SELECT ts FROM ai_calls WHERE ts >= ? ORDER BY ts", windowStart).toArray();
    if (rows.length >= limit) {
      const retry = windowEnd > 0 ? windowEnd - now : rows[rows.length - limit].ts + HOUR_MS - now;
      return { ok: false, retryAfterMs: Math.max(1000, retry) };
    }
    sql.exec("INSERT INTO ai_calls (ts) VALUES (?)", now);
    return { ok: true, left: limit - rows.length - 1 };
  }

  async releaseAiSlot(): Promise<void> {
    this.ensureTables();
    this.ctx.storage.sql.exec("DELETE FROM ai_calls WHERE rowid = (SELECT MAX(rowid) FROM ai_calls)");
  }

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

async function rateLimited(env: Env, request: Request, scope: string): Promise<boolean> {
  const ip = request.headers.get("cf-connecting-ip") ?? "local";
  const { success } = await env.AUTH_LIMITER.limit({ key: `${scope}:${ip}` });
  return !success;
}

const bearer = (request: Request) => request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? null;

async function groupNotes(request: Request, env: Env, room: string, secret: string): Promise<Response> {
  if (!(await verifyToken(secret, bearer(request), room))) return json({ error: "Najpierw wejdź do pokoju." }, 401);
  const mock = env.AI_MOCK === "1";
  if (!mock && !env.AI) return json({ error: "Grupowanie AI nie jest tu włączone." }, 503);
  const stub = await getServerByName(env.Tablica, room);
  const all = await stub.noteTexts();
  if (all.length > MAX_NOTES) return json({ error: `Za dużo karteczek do grupowania (${all.length}, limit ${MAX_NOTES}).` }, 400);
  const notes = prepareNotes(all);
  if (notes.length < 2) return json({ error: "Do grupowania potrzeba co najmniej 2 karteczek z tekstem." }, 400);

  const roomLimit = Number(env.AI_ROOM_LIMIT) || 5;
  const roomSlot = await stub.takeAiSlot(roomLimit, Date.now() - HOUR_MS, 0);
  if (!roomSlot.ok) {
    const minutes = Math.max(1, Math.ceil(roomSlot.retryAfterMs / 60_000));
    return json({ error: `Limit grupowania w tym pokoju: ${roomLimit} na godzinę. Spróbuj za ${minutes} min.` }, 429);
  }
  if (mock) return json({ ...mockGrouping(notes), roomLeft: roomSlot.left });

  const day = new Date();
  day.setUTCHours(0, 0, 0, 0);
  const quota = await getServerByName(env.Tablica, AI_QUOTA_OBJECT);
  const daySlot = await quota.takeAiSlot(Number(env.AI_DAILY_LIMIT) || 100, day.getTime(), day.getTime() + 24 * HOUR_MS);
  if (!daySlot.ok) {
    await stub.releaseAiSlot();
    return json({ error: `Dzienny limit AI dla całej tablicy się wyczerpał. Wróci za ${Math.ceil(daySlot.retryAfterMs / HOUR_MS)} h (o północy UTC).` }, 429);
  }
  try {
    const result = await groupWithAi(env.AI!, env.AI_MODEL, notes);
    if (!result) return json({ error: "Model zwrócił niepoprawną odpowiedź. Spróbuj jeszcze raz." }, 502);
    return json({ ...result, roomLeft: roomSlot.left });
  } catch (e) {
    console.error("Workers AI:", e instanceof Error ? e.message : e);
    await Promise.all([stub.releaseAiSlot(), quota.releaseAiSlot()]);
    return json({ error: "AI jest teraz niedostępne albo darmowy limit konta na dziś się skończył. Spróbuj później." }, 503);
  }
}

async function handleApi(request: Request, env: Env, url: URL, secret: string): Promise<Response> {
  const parts = url.pathname.split("/").filter(Boolean);
  if (parts[1] !== "rooms") return json({ error: "Nie ma takiego adresu." }, 404);
  const room = parts[2];
  const action = parts[3];

  if (!room && request.method === "POST") {
    const body = await readJson(request);
    const name = String(body.name ?? "").trim().toLowerCase();
    const password = String(body.password ?? "");
    if (!ROOM_ID.test(name)) return json({ error: "Nazwa: małe litery, cyfry i myślniki (do 40 znaków)." }, 400);
    if (name === DEMO_ROOM) return json({ error: "Ta nazwa jest zarezerwowana dla pokoju demo." }, 409);
    if (password.length < MIN_PASSWORD) return json({ error: `Hasło musi mieć co najmniej ${MIN_PASSWORD} znaki.` }, 400);
    if (password.length > MAX_PASSWORD) return json({ error: `Hasło może mieć najwyżej ${MAX_PASSWORD} znaków.` }, 400);
    if (await rateLimited(env, request, "create")) return json({ error: TOO_MANY }, 429);
    const stub = await getServerByName(env.Tablica, name);
    if (!(await stub.createRoom(password))) return json({ error: "Pokój o tej nazwie już istnieje. Dołącz do niego albo wybierz inną nazwę." }, 409);
    return json({ room: name, ...(await signToken(secret, name)) }, 201);
  }

  if (!room || !ROOM_ID.test(room)) return json({ error: "Nieprawidłowa nazwa pokoju." }, 400);

  if (action === "join" && request.method === "POST") {
    const password = String((await readJson(request)).password ?? "");
    if (password.length > MAX_PASSWORD) return json({ error: "Złe hasło." }, 401);
    if (await rateLimited(env, request, `join:${room}`)) return json({ error: TOO_MANY }, 429);
    const stub = await getServerByName(env.Tablica, room);
    const result = await stub.join(password);
    if (result === "locked") return json({ error: "Za dużo błędnych haseł do tego pokoju. Spróbuj za kilka minut." }, 429);
    if (result === "no-room") return json({ error: "Nie ma takiego pokoju." }, 404);
    if (result === "wrong-password") return json({ error: "Złe hasło." }, 401);
    return json({ room, ...(await signToken(secret, room)) });
  }

  if (action === "session" && request.method === "GET") {
    return (await verifyToken(secret, bearer(request), room)) ? json({ ok: true }) : json({ error: "Sesja wygasła." }, 401);
  }

  if (action === "history" && request.method === "GET") {
    if (!(await verifyToken(secret, bearer(request), room))) return json({ error: "Najpierw wejdź do pokoju." }, 401);
    const stub = await getServerByName(env.Tablica, room);
    return json({ room, rows: await stub.history() });
  }

  if (action === "ai" && parts[4] === "group" && request.method === "POST") return groupNotes(request, env, room, secret);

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
};
