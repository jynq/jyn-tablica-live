import { useEffect, useRef, useState } from "react";
import type { Peer, Reaction } from "./presence";

type Flying = Reaction & { key: string };

/** Each reaction has a unique id, so it is shown once even when the same awareness state arrives again. */
export function useFlyingReactions(peers: Peer[], own: Reaction | null) {
  const seen = useRef(new Set<string>());
  const [flying, setFlying] = useState<Flying[]>([]);

  useEffect(() => {
    const fresh: Flying[] = [];
    for (const r of [own, ...peers.map((p) => p.reaction)]) {
      if (r && !seen.current.has(r.id)) {
        seen.current.add(r.id);
        fresh.push({ ...r, key: r.id });
      }
    }
    if (fresh.length === 0) return;
    setFlying((f) => [...f, ...fresh]);
    const ids = new Set(fresh.map((f) => f.key));
    // No cleanup here: the effect re-runs on every cursor move and would cancel the timers.
    setTimeout(() => setFlying((f) => f.filter((x) => !ids.has(x.key))), 1600);
  }, [peers, own]);

  return flying;
}

export function FlyingReactions({ items }: { items: Flying[] }) {
  return (
    <>
      {items.map((r) => (
        <span key={r.key} className="flying-emoji" style={{ left: r.x, top: r.y }} data-testid="flying-emoji">
          {r.emoji}
        </span>
      ))}
    </>
  );
}
