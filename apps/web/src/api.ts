type Session = { token: string; expiresAt: number };

const key = (room: string) => `tablica-live:session:${room}`;

export function getSession(room: string): Session | null {
  try {
    const s = JSON.parse(localStorage.getItem(key(room)) ?? "null") as Session | null;
    // A minute of margin so we never connect with a token about to expire.
    if (s && typeof s.token === "string" && s.expiresAt > Date.now() + 60_000) return s;
  } catch {
    /* corrupted entry */
  }
  localStorage.removeItem(key(room));
  return null;
}

export const clearSession = (room: string) => localStorage.removeItem(key(room));

async function call(path: string, init: RequestInit): Promise<Record<string, unknown>> {
  let res: Response;
  try {
    res = await fetch(path, { ...init, headers: { "content-type": "application/json", ...init.headers } });
  } catch {
    throw new Error("Brak połączenia z serwerem.");
  }
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (!res.ok) throw new Error(typeof data.error === "string" ? data.error : `Błąd serwera (${res.status}).`);
  return data;
}

function store(room: string, data: Record<string, unknown>): Session {
  const s = { token: String(data.token), expiresAt: Number(data.expiresAt) };
  localStorage.setItem(key(room), JSON.stringify(s));
  return s;
}

export async function joinRoom(room: string, password: string): Promise<Session> {
  return store(room, await call(`/api/rooms/${room}/join`, { method: "POST", body: JSON.stringify({ password }) }));
}

export async function createRoom(room: string, password: string): Promise<Session> {
  return store(room, await call("/api/rooms", { method: "POST", body: JSON.stringify({ name: room, password }) }));
}

/** False when the server rejects the token, null when the network failed. */
export async function checkSession(room: string, token: string): Promise<boolean | null> {
  try {
    const res = await fetch(`/api/rooms/${room}/session`, { headers: { authorization: `Bearer ${token}` } });
    if (res.status === 401) return false;
    return res.ok ? true : null;
  } catch {
    return null;
  }
}

export async function resetDemo(token: string): Promise<void> {
  await call("/api/rooms/demo/reset", { method: "POST", headers: { authorization: `Bearer ${token}` } });
}

export async function fetchHistory(room: string, token: string): Promise<import("./history").HistoryRow[]> {
  const data = await call(`/api/rooms/${room}/history`, { method: "GET", headers: { authorization: `Bearer ${token}` } });
  return (data.rows as import("./history").HistoryRow[]) ?? [];
}

export type AiProposal = { groups: { title: string; noteIds: string[] }[]; summary: string; model: string; roomLeft?: number };

export async function aiGroup(room: string, token: string): Promise<AiProposal> {
  return (await call(`/api/rooms/${room}/ai/group`, { method: "POST", headers: { authorization: `Bearer ${token}` } })) as unknown as AiProposal;
}
