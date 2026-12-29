import { useEffect, useState } from "react";
import type YProvider from "y-partyserver/provider";
import { USER_COLORS, type User } from "./identity";

/** Ephemeral per-client state in Yjs awareness; none of it is stored in the Y.Doc. */
export type Point = { x: number; y: number };
export type Reaction = { id: string; emoji: string; x: number; y: number };
export type Presence = {
  user: User;
  cursor: Point | null;
  reaction: Reaction | null;
  drag?: { id: string; x: number; y: number } | null;
  editing?: string | null;
  /** Per-browser id (see getParticipantId), so your other tabs can be told apart from other people. */
  participant?: string;
};
export type Peer = Presence & { clientId: number };

export type Awareness = YProvider["awareness"];

export const REACTIONS = ["👍", "❤️", "😂", "🎉", "🔥", "👀"];

export function setPresence(awareness: Awareness, patch: Partial<Presence>) {
  const current = (awareness.getLocalState() ?? {}) as Partial<Presence>;
  awareness.setLocalState({ ...current, ...patch });
}

export function usePeers(awareness: Awareness): Peer[] {
  const read = () =>
    [...awareness.getStates()]
      .filter(([id, s]) => id !== awareness.clientID && s)
      .map(([clientId, s]) => sanitize(s as Partial<Presence>, clientId))
      .filter((p): p is Peer => p !== null);
  const [peers, setPeers] = useState<Peer[]>(read);
  useEffect(() => {
    const update = () => setPeers(read());
    update();
    awareness.on("change", update);
    return () => awareness.off("change", update);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [awareness]);
  return peers;
}

const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
const point = (p: unknown): Point | null =>
  p && typeof p === "object" ? { x: num((p as Point).x), y: num((p as Point).y) } : null;

/** Awareness comes from other clients unchecked; malformed fields must not crash or style our UI. */
function sanitize(s: Partial<Presence>, clientId: number): Peer | null {
  const u = s.user as Partial<User> | undefined;
  if (!u || typeof u.name !== "string") return null;
  const color = typeof u.color === "string" && /^#[0-9a-f]{3,8}$/i.test(u.color) ? u.color : USER_COLORS[0];
  const r = s.reaction;
  const d = s.drag;
  return {
    clientId,
    user: { name: u.name.slice(0, 24) || "?", color },
    cursor: point(s.cursor),
    reaction: r && typeof r.id === "string" && typeof r.emoji === "string" ? { id: r.id, emoji: r.emoji.slice(0, 8), ...point(r)! } : null,
    drag: d && typeof d.id === "string" ? { id: d.id, ...point(d)! } : null,
    editing: typeof s.editing === "string" ? s.editing : null,
    participant: typeof s.participant === "string" ? s.participant : undefined,
  };
}

/** Calls fn at most once per `ms`, always with the latest arguments. */
export function throttle<A extends unknown[]>(fn: (...args: A) => void, ms: number) {
  let last = 0;
  let timer: ReturnType<typeof setTimeout> | null = null;
  let pending: A | null = null;
  return (...args: A) => {
    pending = args;
    const wait = ms - (Date.now() - last);
    if (wait <= 0) {
      last = Date.now();
      fn(...args);
      pending = null;
    } else if (!timer) {
      timer = setTimeout(() => {
        timer = null;
        last = Date.now();
        if (pending) fn(...pending);
        pending = null;
      }, wait);
    }
  };
}
