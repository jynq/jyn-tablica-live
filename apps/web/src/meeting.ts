import * as Y from "yjs";

/**
 * Tryb spotkania w Y.Doc (obok karteczek z notes.ts):
 *
 *   meta:    Y.Map    { layout: "free" | "retro", voting: boolean, votesPerPerson: number }
 *   columns: Y.Array  [Y.Map { id, title: Y.Text, color }]
 *   votes:   Y.Map    "<noteId>|<participantId>" → true   (jeden głos na karteczkę na osobę)
 *   timer:   Y.Map    { durationMs, endsAt: number | null, remainingMs: number | null }
 *
 * Karteczka w układzie Retro ma pole `column` (id kolumny albo null).
 * Moduł importuje tylko yjs, więc test w Node używa dokładnie tego kodu.
 */

/** Ten sam origin co w notes.ts: zmiany z nim cofa UndoManager (np. „Ułóż wg głosów”). */
const LOCAL_ORIGIN = "tablica:local";

export type Layout = "free" | "retro";
export type Column = { id: string; title: Y.Text; color: string; x: number; y: number; w: number; h: number };
export type TimerState = { durationMs: number; endsAt: number | null; remainingMs: number | null };

export const DEFAULT_VOTES = 3;
export const DEFAULT_TIMER_MS = 5 * 60_000;

// Geometria kolumn na planszy (te same liczby rysuje Board i eksport PNG).
export const COL_X0 = 40;
export const COL_Y0 = 40;
export const COL_W = 260;
export const COL_GAP = 24;
export const COL_HEADER = 56;
export const COL_H = 1500;
const NOTE_W = 200;
const NOTE_STEP_Y = 180;

const RETRO_COLUMNS = [
  { title: "Dobrze 👍", color: "#e3f6e6" },
  { title: "Źle 👎", color: "#fde7ea" },
  { title: "Do zrobienia ✅", color: "#e5f0ff" },
];

const meta = (doc: Y.Doc) => doc.getMap<unknown>("meta");
const columnsArr = (doc: Y.Doc) => doc.getArray<Y.Map<unknown>>("columns");
const votesMap = (doc: Y.Doc) => doc.getMap<boolean>("votes");
const timerMap = (doc: Y.Doc) => doc.getMap<number | null>("timer");
const notesMap = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>("notes");

/* ---------- A: układ i kolumny ---------- */

export const getLayout = (doc: Y.Doc): Layout => (meta(doc).get("layout") === "retro" ? "retro" : "free");

export function listColumns(doc: Y.Doc): Column[] {
  return columnsArr(doc)
    .toArray()
    .map((m, i) => ({
      id: m.get("id") as string,
      title: m.get("title") as Y.Text,
      color: (m.get("color") as string) ?? "#f2f2ee",
      x: COL_X0 + i * (COL_W + COL_GAP),
      y: COL_Y0,
      w: COL_W,
      h: COL_H,
    }));
}

/** x karteczki wyśrodkowanej w kolumnie. */
export const columnNoteX = (col: Column) => col.x + (COL_W - NOTE_W) / 2;

/** Kolumna pod punktem (środkiem karteczki) albo null — tylko w układzie Retro. */
export function columnAt(doc: Y.Doc, x: number, y: number): string | null {
  if (getLayout(doc) !== "retro") return null;
  const col = listColumns(doc).find((c) => x >= c.x && x <= c.x + c.w && y >= c.y && y <= c.y + c.h);
  return col?.id ?? null;
}

const noteCenter = (m: Y.Map<unknown>) => ({ x: ((m.get("x") as number) ?? 0) + NOTE_W / 2, y: ((m.get("y") as number) ?? 0) + 40 });

/** Przełącza układ. Pierwsze włączenie Retro tworzy kolumny Dobrze / Źle / Do zrobienia. */
export function setLayout(doc: Y.Doc, layout: Layout) {
  doc.transact(() => {
    meta(doc).set("layout", layout);
    if (layout === "retro" && columnsArr(doc).length === 0) {
      columnsArr(doc).push(
        RETRO_COLUMNS.map((c) => {
          const m = new Y.Map<unknown>();
          m.set("id", crypto.randomUUID());
          m.set("title", new Y.Text(c.title));
          m.set("color", c.color);
          return m;
        }),
      );
    }
    // Karteczki, które już leżą w kolumnach, od razu się do nich przypinają i wyrównują do środka kolumny.
    const cols = listColumns(doc);
    for (const m of notesMap(doc).values()) {
      const c = noteCenter(m);
      const col = layout === "retro" ? columnAt(doc, c.x, c.y) : null;
      if ((m.get("column") ?? null) !== col) m.set("column", col);
      const rect = cols.find((x) => x.id === col);
      if (rect && m.get("x") !== columnNoteX(rect)) m.set("x", columnNoteX(rect));
    }
  });
}

/* ---------- B: głosowanie kropkami ---------- */

const voteKey = (noteId: string, participant: string) => `${noteId}|${participant}`;

export const isVoting = (doc: Y.Doc) => meta(doc).get("voting") === true;
export const votesPerPerson = (doc: Y.Doc) => (meta(doc).get("votesPerPerson") as number) ?? DEFAULT_VOTES;

export function setVoting(doc: Y.Doc, on: boolean, perPerson?: number) {
  doc.transact(() => {
    meta(doc).set("voting", on);
    if (perPerson !== undefined) meta(doc).set("votesPerPerson", Math.max(1, Math.min(10, Math.round(perPerson))));
  });
}

/** Liczba głosów na każdą istniejącą karteczkę. */
export function voteCounts(doc: Y.Doc): Map<string, number> {
  const notes = notesMap(doc);
  const counts = new Map<string, number>();
  for (const key of votesMap(doc).keys()) {
    const noteId = key.slice(0, key.indexOf("|"));
    if (notes.has(noteId)) counts.set(noteId, (counts.get(noteId) ?? 0) + 1);
  }
  return counts;
}

/** Karteczki, na które głosował dany uczestnik (tylko istniejące). */
export function myVotes(doc: Y.Doc, participant: string): Set<string> {
  const notes = notesMap(doc);
  const mine = new Set<string>();
  for (const key of votesMap(doc).keys()) {
    const [noteId, who] = key.split("|");
    if (who === participant && notes.has(noteId)) mine.add(noteId);
  }
  return mine;
}

export const votesLeft = (doc: Y.Doc, participant: string) => votesPerPerson(doc) - myVotes(doc, participant).size;

/** Kliknięcie karteczki w trybie głosowania: dodaje albo zabiera głos. false, gdy nie wolno. */
export function toggleVote(doc: Y.Doc, noteId: string, participant: string): boolean {
  if (!isVoting(doc) || !notesMap(doc).has(noteId)) return false;
  const key = voteKey(noteId, participant);
  if (votesMap(doc).has(key)) {
    votesMap(doc).delete(key);
    return true;
  }
  if (votesLeft(doc, participant) <= 0) return false;
  votesMap(doc).set(key, true);
  return true;
}

export function clearVotes(doc: Y.Doc) {
  doc.transact(() => votesMap(doc).clear());
}

/**
 * Układa karteczki od najwięcej głosów: w Retro w każdej kolumnie od góry,
 * na wolnej tablicy w siatce. Jedna transakcja z LOCAL_ORIGIN, więc da się cofnąć.
 */
export function sortByVotes(doc: Y.Doc) {
  const counts = voteCounts(doc);
  const entries = [...notesMap(doc).entries()];
  const byVotes = (a: [string, Y.Map<unknown>], b: [string, Y.Map<unknown>]) =>
    (counts.get(b[0]) ?? 0) - (counts.get(a[0]) ?? 0) || ((a[1].get("y") as number) ?? 0) - ((b[1].get("y") as number) ?? 0);

  doc.transact(() => {
    if (getLayout(doc) === "retro") {
      for (const col of listColumns(doc)) {
        entries
          .filter(([, m]) => m.get("column") === col.id)
          .sort(byVotes)
          .forEach(([, m], i) => {
            m.set("x", columnNoteX(col));
            m.set("y", col.y + COL_HEADER + 8 + i * NOTE_STEP_Y);
          });
      }
    } else {
      entries.sort(byVotes).forEach(([, m], i) => {
        m.set("x", 40 + (i % 5) * 230);
        m.set("y", 40 + Math.floor(i / 5) * 200);
      });
    }
  }, LOCAL_ORIGIN);
}

/* ---------- C: minutnik ---------- */

/** Minutnik trzyma czas końca, a nie „tyka” w dokumencie: każdy klient liczy sam. */
export function getTimer(doc: Y.Doc): TimerState {
  const t = timerMap(doc);
  return {
    durationMs: (t.get("durationMs") as number) ?? DEFAULT_TIMER_MS,
    endsAt: (t.get("endsAt") as number | null) ?? null,
    remainingMs: (t.get("remainingMs") as number | null) ?? null,
  };
}

export function timeLeft(t: TimerState, now: number): number {
  if (t.endsAt !== null) return Math.max(0, t.endsAt - now);
  return t.remainingMs ?? t.durationMs;
}

export const isRunning = (t: TimerState, now: number) => t.endsAt !== null && t.endsAt > now;

export function setTimerMinutes(doc: Y.Doc, minutes: number) {
  const ms = Math.max(1, Math.min(15, Math.round(minutes))) * 60_000;
  doc.transact(() => {
    timerMap(doc).set("durationMs", ms);
    timerMap(doc).set("endsAt", null);
    timerMap(doc).set("remainingMs", ms);
  });
}

export function startTimer(doc: Y.Doc, now = Date.now()) {
  const t = getTimer(doc);
  const left = timeLeft(t, now) || t.durationMs; // po upływie czasu start liczy od nowa
  doc.transact(() => {
    timerMap(doc).set("endsAt", now + left);
    timerMap(doc).set("remainingMs", null);
  });
}

export function pauseTimer(doc: Y.Doc, now = Date.now()) {
  const left = timeLeft(getTimer(doc), now);
  doc.transact(() => {
    timerMap(doc).set("endsAt", null);
    timerMap(doc).set("remainingMs", left);
  });
}

export function resetTimer(doc: Y.Doc) {
  doc.transact(() => {
    timerMap(doc).set("endsAt", null);
    timerMap(doc).set("remainingMs", null);
  });
}

/* ---------- D: eksport ---------- */

type ExportNote = { id: string; text: string; votes: number; x: number; y: number; color: string; column: string | null };

export function exportNotes(doc: Y.Doc): ExportNote[] {
  const counts = voteCounts(doc);
  return [...notesMap(doc).entries()]
    .filter(([, m]) => m.get("text") instanceof Y.Text)
    .map(([id, m]) => ({
      id,
      text: (m.get("text") as Y.Text).toString().trim(),
      votes: counts.get(id) ?? 0,
      x: (m.get("x") as number) ?? 0,
      y: (m.get("y") as number) ?? 0,
      color: (m.get("color") as string) ?? "#fff3a3",
      column: (m.get("column") as string | null) ?? null,
    }));
}

const mdLine = (n: ExportNote) => {
  const text = n.text ? n.text.replace(/\s*\n\s*/g, " / ") : "(pusta karteczka)";
  return `- ${text}${n.votes ? ` — ${"●".repeat(n.votes)} ${n.votes}` : ""}`;
};

/** Markdown: kolumny jako sekcje, karteczki od najwięcej głosów. */
export function toMarkdown(doc: Y.Doc, room: string, date = new Date()): string {
  const notes = exportNotes(doc).sort((a, b) => b.votes - a.votes || a.y - b.y || a.x - b.x);
  const out = [`# Tablica „${room}” — ${date.toLocaleDateString("pl-PL")}`, ""];
  const summary = getAiSummary(doc);
  if (summary) out.push("## Podsumowanie (AI)", "", summary, "");
  if (getLayout(doc) === "retro") {
    const cols = listColumns(doc);
    for (const col of cols) {
      out.push(`## ${col.title.toString().trim() || "Kolumna"}`, "");
      const inCol = notes.filter((n) => n.column === col.id);
      out.push(...(inCol.length ? inCol.map(mdLine) : ["_brak karteczek_"]), "");
    }
    const rest = notes.filter((n) => !cols.some((c) => c.id === n.column));
    if (rest.length) out.push("## Poza kolumnami", "", ...rest.map(mdLine), "");
  } else {
    out.push(...(notes.length ? notes.map(mdLine) : ["_brak karteczek_"]), "");
  }
  return out.join("\n");
}

// --- Grupowanie przez AI ---

export type AiGroup = { title: string; noteIds: string[] };
const GROUP_COLORS = ["#eef7ee", "#fdeeee", "#eef3fd", "#fdf6e3", "#f3eefd", "#eefaf9", "#fbeef6", "#f2f2ee"];

export const getAiSummary = (doc: Y.Doc) => (meta(doc).get("aiSummary") as string | undefined) ?? "";

export function clearAiSummary(doc: Y.Doc) {
  doc.transact(() => meta(doc).delete("aiSummary"), LOCAL_ORIGIN);
}

/**
 * Stosuje propozycję AI: układ Retro z kolumną na każdy temat, karteczki
 * ułożone w swoich kolumnach, podsumowanie w meta (trafia do eksportu).
 * Jedna transakcja z LOCAL_ORIGIN, więc „Cofnij” przywraca poprzedni stan.
 * Karteczki usunięte w międzyczasie są pomijane, a nowe zostają na swoim miejscu.
 */
export function applyGrouping(doc: Y.Doc, groups: AiGroup[], summary: string) {
  const notes = notesMap(doc);
  doc.transact(() => {
    meta(doc).set("layout", "retro");
    const cols = columnsArr(doc);
    cols.delete(0, cols.length);
    const live = groups
      .map((g) => ({ title: g.title, ids: g.noteIds.filter((id) => notes.has(id)) }))
      .filter((g) => g.ids.length);
    cols.push(
      live.map((g, i) => {
        const m = new Y.Map<unknown>();
        m.set("id", crypto.randomUUID());
        m.set("title", new Y.Text(g.title));
        m.set("color", GROUP_COLORS[i % GROUP_COLORS.length]);
        return m;
      }),
    );
    const rects = listColumns(doc);
    live.forEach((g, i) => {
      const col = rects[i];
      g.ids.forEach((id, j) => {
        const m = notes.get(id)!;
        m.set("column", col.id);
        m.set("x", columnNoteX(col));
        m.set("y", col.y + COL_HEADER + 8 + j * NOTE_STEP_Y);
      });
    });
    // Karteczki spoza propozycji (np. dodane w trakcie) odpinamy od usuniętych kolumn.
    const grouped = new Set(live.flatMap((g) => g.ids));
    for (const [id, m] of notes.entries()) if (!grouped.has(id) && m.get("column")) m.set("column", null);
    if (summary.trim()) meta(doc).set("aiSummary", summary.trim());
    else meta(doc).delete("aiSummary");
  }, LOCAL_ORIGIN);
}
