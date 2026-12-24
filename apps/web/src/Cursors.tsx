import { useEffect, useRef } from "react";
import type { Peer } from "./presence";

/**
 * Kursor drugiej osoby. Pozycje przychodzą co ~50 ms, więc między nimi
 * płynnie dociągamy kursor do celu (wygładzanie wykładnicze w rAF).
 */
function Cursor({ peer }: { peer: Peer }) {
  const el = useRef<HTMLDivElement>(null);
  const pos = useRef<{ x: number; y: number } | null>(null);
  const target = peer.cursor;

  useEffect(() => {
    if (!target) return;
    if (!pos.current) pos.current = { ...target };
    let raf = 0;
    let prev = performance.now();
    const step = (now: number) => {
      const p = pos.current!;
      const k = 1 - Math.exp(-(now - prev) / 45);
      prev = now;
      p.x += (target.x - p.x) * k;
      p.y += (target.y - p.y) * k;
      if (el.current) el.current.style.transform = `translate(${p.x}px, ${p.y}px)`;
      if (Math.abs(target.x - p.x) > 0.3 || Math.abs(target.y - p.y) > 0.3) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [target?.x, target?.y]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!target) return null;
  const start = pos.current ?? target;
  return (
    <div className="cursor" ref={el} style={{ transform: `translate(${start.x}px, ${start.y}px)` }} data-testid="peer-cursor">
      <svg width="18" height="22" viewBox="0 0 18 22" aria-hidden>
        <path d="M1 1 L1 17 L5.5 13 L8.5 20.5 L11.5 19.2 L8.6 12 L15 12 Z" fill={peer.user.color} stroke="#fff" strokeWidth="1.5" strokeLinejoin="round" />
      </svg>
      <span className="cursor-label" style={{ background: peer.user.color }}>{peer.user.name}</span>
    </div>
  );
}

export function Cursors({ peers }: { peers: Peer[] }) {
  return (
    <>
      {peers.map((p) => (
        <Cursor key={p.clientId} peer={p} />
      ))}
    </>
  );
}
