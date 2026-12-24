import { useEffect, useState } from "react";
import type YProvider from "y-partyserver/provider";
import type { User } from "./identity";

/** Efemeryczny stan klienta w Yjs Awareness — nic z tego nie trafia do Y.Doc. */
export type Point = { x: number; y: number };
export type Reaction = { id: string; emoji: string; x: number; y: number };
export type Presence = {
  user: User;
  cursor: Point | null;
  reaction: Reaction | null;
  drag?: { id: string; x: number; y: number } | null;
  editing?: string | null;
};
export type Peer = Presence & { clientId: number };

export type Awareness = YProvider["awareness"];

export const REACTIONS = ["👍", "❤️", "😂", "🎉", "🔥", "👀"];

export function setPresence(awareness: Awareness, patch: Partial<Presence>) {
  const current = (awareness.getLocalState() ?? {}) as Partial<Presence>;
  awareness.setLocalState({ ...current, ...patch });
}

/** Inni użytkownicy w pokoju (bez nas samych), odświeżani przy każdej zmianie. */
export function usePeers(awareness: Awareness): Peer[] {
  const read = () =>
    [...awareness.getStates()]
      .filter(([id, s]) => id !== awareness.clientID && s && (s as Presence).user)
      .map(([clientId, s]) => ({ ...(s as Presence), clientId }));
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

/** Wywołuje fn najwyżej raz na `ms`, zawsze z najnowszymi argumentami. */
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
