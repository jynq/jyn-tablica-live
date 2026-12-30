import * as Y from "yjs";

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

export function stepIndexAtTime(steps: Step[], ts: number): number {
  let found = -1;
  steps.forEach((s, i) => {
    if (s.ts <= ts) found = i;
  });
  return found;
}

export class ReplayDoc {
  doc = new Y.Doc();
  applied = -1;
  private steps: Step[];
  // No parameter property: the test runs this file with Node type stripping.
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
