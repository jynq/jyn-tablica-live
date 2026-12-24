import { useEffect, useMemo, useRef, useState } from "react";
import type * as Y from "yjs";
import { fetchHistory } from "./api";
import { buildTimeline, ReplayDoc, stepIndexAt, type Step } from "./history";
import { listNotes } from "./notes";
import { getLayout, listColumns, voteCounts } from "./meeting";

const SPEEDS = [1, 4, 16];

/** Zawartość planszy w danej chwili — tylko do odczytu, z osobnego Y.Doc. */
function ReplayBoard({ doc }: { doc: Y.Doc }) {
  const notes = listNotes(doc);
  const columns = getLayout(doc) === "retro" ? listColumns(doc) : [];
  const counts = voteCounts(doc);
  return (
    <div className="board-area replay-board" data-testid="replay-board">
      {columns.map((c) => (
        <section key={c.id} className="column" style={{ left: c.x, top: c.y, width: c.w, height: c.h, background: c.color }}>
          <header className="column-head"><span className="column-title replay-col-title">{c.title.toString()}</span></header>
        </section>
      ))}
      {notes.map((n) => (
        <div key={n.id} className="note replay-note" style={{ transform: `translate(${n.x}px, ${n.y}px)`, background: n.color, zIndex: n.z }} data-testid="replay-note">
          <div className="note-head" />
          <div className="note-text replay-text">{n.text.toString()}</div>
          {(counts.get(n.id) ?? 0) > 0 && <span className="vote-badge">{"●".repeat(Math.min(counts.get(n.id)!, 5))} {counts.get(n.id)}</span>}
        </div>
      ))}
      {notes.length === 0 && <div className="board-empty">Na tablicy nic jeszcze nie ma.</div>}
    </div>
  );
}

/**
 * Odtwarzacz historii pokoju: suwak czasu, play/pauza i prędkość. Żywa tablica
 * dalej się synchronizuje w tle, a podgląd jest na osobnym dokumencie.
 */
export function Replay({ room, token, onExit }: { room: string; token: string; onExit: () => void }) {
  const [steps, setSteps] = useState<Step[] | null>(null);
  const [duration, setDuration] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [at, setAt] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(4);
  const replay = useRef<ReplayDoc | null>(null);

  useEffect(() => {
    fetchHistory(room, token)
      .then((rows) => {
        const t = buildTimeline(rows);
        replay.current = new ReplayDoc(t.steps);
        setSteps(t.steps);
        setDuration(t.duration);
        setAt(0);
        setPlaying(t.steps.length > 1);
      })
      .catch((e) => setError(e instanceof Error ? e.message : String(e)));
  }, [room, token]);

  // Odtwarzanie: czas płynie speed× szybciej; na końcu pauza.
  useEffect(() => {
    if (!playing) return;
    let raf = 0;
    let prev = performance.now();
    const tick = (now: number) => {
      const dt = (now - prev) * speed;
      prev = now;
      setAt((a) => {
        const next = Math.min(duration, a + dt);
        if (next >= duration) setPlaying(false);
        return next;
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [playing, speed, duration]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onExit();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onExit]);

  const index = steps ? stepIndexAt(steps, at) : -1;
  const doc = useMemo(() => (replay.current && index >= 0 ? replay.current.seek(index) : null), [index, steps]); // eslint-disable-line react-hooks/exhaustive-deps
  const step = steps && index >= 0 ? steps[index] : null;

  return (
    <div className="replay" data-testid="replay">
      <div className="replay-bar">
        <strong>Odtwarzanie</strong>
        {steps && steps.length > 0 ? (
          <>
            <button type="button" onClick={() => { if (at >= duration) setAt(0); setPlaying((p) => !p); }} data-testid="replay-play" aria-label={playing ? "Pauza" : "Odtwórz"}>
              {playing ? "⏸" : "▶"}
            </button>
            <input
              type="range"
              min={0}
              max={Math.max(duration, 1)}
              step={1}
              value={at}
              onChange={(e) => { setPlaying(false); setAt(Number(e.target.value)); }}
              aria-label="Chwila w historii tablicy"
              data-testid="replay-slider"
            />
            <span className="replay-time" data-testid="replay-time">
              {step ? new Date(step.ts).toLocaleString("pl-PL", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", second: "2-digit" }) : "—"}
              <span className="muted"> · krok {index + 1} z {steps.length}</span>
            </span>
            <span className="replay-speeds" role="group" aria-label="Prędkość">
              {SPEEDS.map((s) => (
                <button key={s} type="button" className={s === speed ? "on" : ""} onClick={() => setSpeed(s)} aria-pressed={s === speed}>{s}×</button>
              ))}
            </span>
          </>
        ) : (
          <span className="muted">{error ?? (steps ? "Ten pokój nie ma jeszcze historii." : "Wczytuję historię…")}</span>
        )}
        <button type="button" className="primary replay-exit" onClick={onExit} data-testid="replay-exit">Wróć do tablicy</button>
      </div>
      <p className="muted replay-hint">Podgląd tylko do odczytu, długie przerwy są skrócone. Na żywej tablicy nic się nie zmienia (Esc wraca).</p>
      <div className="viewport">{doc ? <ReplayBoard doc={doc} /> : <div className="board-area replay-board" />}</div>
    </div>
  );
}
