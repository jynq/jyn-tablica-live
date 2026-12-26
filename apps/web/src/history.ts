import * as Y from "yjs";

/**
 * Room history replay. The server returns rows { ts, kind, data (base64) }: a snapshot first,
 * then merged Yjs updates. The state at step i is updates 0..i applied to a fresh Y.Doc,
 * separate from the live board. Gaps between steps count as at most MAX_GAP_MS of playback.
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

/** Last step reached at playback time `at`, or -1 before the first one. */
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

/** Last step with a real timestamp <= ts. */
export function stepIndexAtTime(steps: Step[], ts: number): number {
  let found = -1;
  steps.forEach((s, i) => {
    if (s.ts <= ts) found = i;
  });
  return found;
}

/** Applies steps incrementally going forward and rebuilds from scratch when seeking back. */
export class ReplayDoc {
  doc = new Y.Doc();
  applied = -1;
  private steps: Step[];
  // No parameter property: Node runs this file in the test with type stripping only.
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
