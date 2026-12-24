import * as Y from "yjs";

/**
 * Odtwarzanie historii pokoju. Serwer zwraca wiersze { ts, kind, data(base64) }:
 * na początku migawka (stan sprzed historii albo po kompaktowaniu), potem
 * połączone aktualizacje Yjs z kilku sekund pracy. Stan w chwili kroku i to
 * suma aktualizacji 0..i nałożona na pusty Y.Doc, osobny od żywej tablicy.
 *
 * Oś odtwarzania pomija długie przerwy: odstęp między krokami liczymy najwyżej
 * jako MAX_GAP_MS, żeby godzina ciszy nie znaczyła godziny czekania.
 */
export type HistoryRow = { ts: number; kind: "snapshot" | "update"; data: string };
export type Step = { ts: number; at: number; update: Uint8Array };

export const MAX_GAP_MS = 1500;

export function fromBase64(b64: string): Uint8Array {
  const s = atob(b64);
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out;
}

export function buildTimeline(rows: HistoryRow[]): { steps: Step[]; duration: number } {
  const steps: Step[] = [];
  let at = 0;
  rows.forEach((r, i) => {
    if (i > 0) at += Math.min(MAX_GAP_MS, Math.max(0, r.ts - rows[i - 1].ts));
    steps.push({ ts: r.ts, at, update: fromBase64(r.data) });
  });
  return { steps, duration: at };
}

/** Ostatni krok, który już się „wydarzył” w chwili odtwarzania `at` (-1 przed pierwszym). */
export function stepIndexAt(steps: Step[], at: number): number {
  let lo = 0;
  let hi = steps.length - 1;
  let found = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (steps[mid].at <= at) {
      found = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return found;
}

/** Ostatni krok o czasie rzeczywistym <= ts (do pytań „jak wyglądała tablica o 15:20”). */
export function stepIndexAtTime(steps: Step[], ts: number): number {
  let found = -1;
  steps.forEach((s, i) => {
    if (s.ts <= ts) found = i;
  });
  return found;
}

/**
 * Podgląd do odtwarzania: idzie do przodu przyrostowo, a przy cofnięciu
 * suwaka buduje dokument od nowa (setki kroków to ułamek sekundy).
 */
export class ReplayDoc {
  doc = new Y.Doc();
  applied = -1;
  private steps: Step[];
  // Bez „constructor(private steps)”: Node uruchamia ten plik w teście z samym usuwaniem typów.
  constructor(steps: Step[]) {
    this.steps = steps;
  }

  seek(index: number): Y.Doc {
    if (index < this.applied) {
      this.doc.destroy();
      this.doc = new Y.Doc();
      this.applied = -1;
    }
    if (index > this.applied) {
      const updates = this.steps.slice(this.applied + 1, index + 1).map((s) => s.update);
      if (updates.length) Y.applyUpdate(this.doc, Y.mergeUpdates(updates));
      this.applied = index;
    }
    return this.doc;
  }
}
