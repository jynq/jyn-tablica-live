import { routePartykitRequest } from "partyserver";
import { YServer } from "y-partyserver";
import * as Y from "yjs";

export interface Env {
  Tablica: DurableObjectNamespace<Tablica>;
}

/**
 * Jeden Durable Object = jeden pokój. YServer obsługuje protokół Yjs
 * (sync + awareness) po WebSocketach, a my dokładamy trwały zapis
 * zrzutu Y.Doc do wbudowanej bazy SQLite obiektu.
 */
export class Tablica extends YServer<Env> {
  static callbackOptions = {
    debounceWait: 1000,
    debounceMaxWait: 5000,
    timeout: 5000,
  };

  private ensureTable() {
    this.ctx.storage.sql.exec(
      "CREATE TABLE IF NOT EXISTS ydoc (id INTEGER PRIMARY KEY CHECK (id = 1), state BLOB NOT NULL, updated_at INTEGER NOT NULL)",
    );
  }

  async onLoad() {
    this.ensureTable();
    const rows = this.ctx.storage.sql
      .exec<{ state: ArrayBuffer }>("SELECT state FROM ydoc WHERE id = 1")
      .toArray();
    if (rows.length > 0) {
      Y.applyUpdate(this.document, new Uint8Array(rows[0].state));
    }
  }

  async onSave() {
    this.ensureTable();
    const state = Y.encodeStateAsUpdate(this.document);
    this.ctx.storage.sql.exec(
      "INSERT INTO ydoc (id, state, updated_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET state = excluded.state, updated_at = excluded.updated_at",
      state,
      Date.now(),
    );
  }
}

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    if (url.pathname === "/health") {
      return new Response("ok");
    }
    // /parties/tablica/:room → Durable Object o nazwie :room
    return (
      (await routePartykitRequest(request, env)) ??
      new Response("Not Found", { status: 404 })
    );
  },
} satisfies ExportedHandler<Env>;
