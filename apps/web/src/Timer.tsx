import { useEffect, useRef, useState } from "react";
import type * as Y from "yjs";
import { getTimer, isRunning, pauseTimer, resetTimer, setTimerMinutes, startTimer, timeLeft } from "./meeting";
import { useYValue } from "./useY";

const fmt = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;
};

/** Krótki sygnał z Web Audio (bez plików); cichy, gdy przeglądarka blokuje dźwięk. */
function beep() {
  try {
    const ctx = new AudioContext();
    [0, 0.25, 0.5].forEach((at) => {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime + at);
      gain.gain.exponentialRampToValueAtTime(0.25, ctx.currentTime + at + 0.02);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + at + 0.2);
      osc.connect(gain).connect(ctx.destination);
      osc.start(ctx.currentTime + at);
      osc.stop(ctx.currentTime + at + 0.22);
    });
    setTimeout(() => ctx.close(), 1200);
  } catch {
    /* brak dźwięku — zostaje sygnał wizualny */
  }
}

/**
 * Wspólny minutnik. W dokumencie jest tylko czas końca (albo pozostały czas
 * na pauzie); każdy klient sam odlicza do niego, więc nic nie „tyka” w sieci.
 */
export function Timer({ doc }: { doc: Y.Doc }) {
  const timer = useYValue([doc.getMap("timer")], () => getTimer(doc));
  const [now, setNow] = useState(Date.now());
  const [ended, setEnded] = useState(false);
  const signaled = useRef<number | null>(null);
  const running = isRunning(timer, now);
  const left = timeLeft(timer, now);

  useEffect(() => {
    if (timer.endsAt === null) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [timer.endsAt]);

  // Sygnał raz na dany koniec — tylko u tych, którzy byli w pokoju, gdy czas minął.
  useEffect(() => {
    if (timer.endsAt === null) {
      setEnded(false);
      return;
    }
    const finishedNow = timer.endsAt <= now;
    if (finishedNow && signaled.current !== timer.endsAt && now - timer.endsAt < 5000) {
      signaled.current = timer.endsAt;
      beep();
    }
    setEnded(finishedNow);
  }, [timer.endsAt, now]);

  return (
    <div className={`timer${running ? " timer-running" : ""}${ended ? " timer-ended" : ""}`} data-testid="timer">
      <span className="timer-clock" aria-live="polite">{ended ? "Koniec!" : fmt(left)}</span>
      {running ? (
        <button type="button" onClick={() => pauseTimer(doc)} title="Pauza dla wszystkich">⏸</button>
      ) : (
        <button type="button" onClick={() => startTimer(doc)} title="Start dla wszystkich" data-testid="timer-start">▶</button>
      )}
      <button type="button" onClick={() => resetTimer(doc)} title="Od nowa">↺</button>
      <select
        value={Math.round(timer.durationMs / 60_000)}
        onChange={(e) => setTimerMinutes(doc, Number(e.target.value))}
        disabled={running}
        aria-label="Długość minutnika"
        title="Długość (minuty)"
      >
        {Array.from({ length: 15 }, (_, i) => i + 1).map((m) => (
          <option key={m} value={m}>{m} min</option>
        ))}
      </select>
    </div>
  );
}
