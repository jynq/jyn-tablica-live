import { getServerByName, routePartykitRequest } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";
import { equalBytes, hashPassword, signToken, verifyToken } from "./auth";
import { seedDemo } from "./demo";

export interface Env {
  Tablica: DurableObjectNamespace<Tablica>;
  /** Sekret do podpisu tokenów: .dev.vars lokalnie, `wrangler secret put TOKEN_SECRET` po wdrożeniu. */
  TOKEN_SECRET?: string;
  /** Jawne hasło pokoju demo (vars w wrangler.jsonc). */
  DEMO_PASSWORD: string;
}

const DEMO_ROOM = "demo";
/** Nazwa pokoju: małe litery, cyfry i myślniki, 1–40 znaków. */
const ROOM_ID = /^[a-z0-9][a-z0-9-]{0,39}$/;
const MIN_PASSWORD = 4;

type JoinResult = "ok" | "wrong-password" | "no-room";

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

  async onSave() {
    this.ensureTables();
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

  /** RPC: sprawdza hasło. Pokój demo zakłada się sam przy pierwszym wejściu. */
  async join(password: string): Promise<JoinResult> {
    let row = this.roomRow();
    if (!row && this.name === DEMO_ROOM) {
      await this.storePassword(this.env.DEMO_PASSWORD);
      if (this.document.getMap("notes").size === 0) seedDemo(this.document);
      row = this.roomRow();
    }
    if (!row) return "no-room";
    const hash = await hashPassword(password, new Uint8Array(row.salt));
    return equalBytes(hash, new Uint8Array(row.password_hash)) ? "ok" : "wrong-password";
  }

  /** RPC: przywraca pokój demo do stanu początkowego (zmiana trafia do wszystkich na żywo). */
  async resetDemo(): Promise<boolean> {
    if (this.name !== DEMO_ROOM) return false;
    seedDemo(this.document);
    return true;
  }
}

const json = (data: unknown, status = 200) =>
  new Response(JSON.stringify(data), { status, headers: { "content-type": "application/json; charset=utf-8", ...CORS } });

async function readJson(request: Request): Promise<Record<string, unknown>> {
  try {
    const body = await request.json();
    return body && typeof body === "object" ? (body as Record<string, unknown>) : {};
  } catch {
    return {};
  }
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
    const stub = await getServerByName(env.Tablica, name);
    if (!(await stub.createRoom(password))) return json({ error: "Pokój o tej nazwie już istnieje. Dołącz do niego albo wybierz inną nazwę." }, 409);
    return json({ room: name, ...(await signToken(secret, name)) }, 201);
  }

  if (!room || !ROOM_ID.test(room)) return json({ error: "Nieprawidłowa nazwa pokoju." }, 400);

  // POST /api/rooms/:id/join { password } — token na 24 h
  if (action === "join" && request.method === "POST") {
    const password = String((await readJson(request)).password ?? "");
    const stub = await getServerByName(env.Tablica, room);
    const result = await stub.join(password);
    if (result === "no-room") return json({ error: "Nie ma takiego pokoju." }, 404);
    if (result === "wrong-password") return json({ error: "Złe hasło." }, 401);
    return json({ room, ...(await signToken(secret, room)) });
  }

  // GET /api/rooms/:id/session — czy token nadal ważny (klient sprawdza po zerwaniu połączenia)
  if (action === "session" && request.method === "GET") {
    return (await verifyToken(secret, bearer(request), room)) ? json({ ok: true }) : json({ error: "Sesja wygasła." }, 401);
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

/** Strona stoi na innym adresie (GitHub Pages). "*" wystarcza: dostęp daje token w nagłówku, nie ciasteczka. */
const CORS = {
  "access-control-allow-origin": "*",
  "access-control-allow-methods": "GET, POST, OPTIONS",
  "access-control-allow-headers": "authorization, content-type",
  "access-control-max-age": "86400",
};

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") return new Response("ok");

    const isApi = url.pathname.startsWith("/api/");
    if (isApi && request.method === "OPTIONS") return new Response(null, { status: 204, headers: CORS });

    const secret = env.TOKEN_SECRET;
    if (!secret) {
      return json({ error: "Brak TOKEN_SECRET: dodaj go do apps/worker/.dev.vars albo przez `wrangler secret put TOKEN_SECRET`." }, 500);
    }

    if (isApi) return handleApi(request, env, url, secret);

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
