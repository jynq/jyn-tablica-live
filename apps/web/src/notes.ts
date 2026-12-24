import * as Y from "yjs";

/**
 * Model karteczek w Y.Doc: mapa "notes" → id → Y.Map z polami
 * x, y, color, z (kolejność nakładania), text (Y.Text), author.
 * Wszystkie lokalne zmiany idą z originem LOCAL_ORIGIN, żeby
 * Y.UndoManager cofał tylko nasze własne edycje, a nie cudze.
 */
export const LOCAL_ORIGIN = "tablica:local";

export const NOTE_COLORS = ["#fff3a3", "#ffd6a5", "#ffc2d1", "#cdeccf", "#c7e3ff", "#e2d4ff"];
export const NOTE_WIDTH = 200;
export const NOTE_MIN_HEIGHT = 150;

export type Note = { id: string; x: number; y: number; z: number; color: string; author: string; text: Y.Text; column: string | null };

export const getNotes = (doc: Y.Doc) => doc.getMap<Y.Map<unknown>>("notes");

export function readNote(id: string, m: Y.Map<unknown>): Note {
  return {
    id,
    x: (m.get("x") as number) ?? 0,
    y: (m.get("y") as number) ?? 0,
    z: (m.get("z") as number) ?? 0,
    color: (m.get("color") as string) ?? NOTE_COLORS[0],
    author: (m.get("author") as string) ?? "",
    text: m.get("text") as Y.Text,
    column: (m.get("column") as string | null) ?? null,
  };
}

export function listNotes(doc: Y.Doc): Note[] {
  return [...getNotes(doc).entries()]
    .filter(([, m]) => m.get("text") instanceof Y.Text)
    .map(([id, m]) => readNote(id, m))
    .sort((a, b) => a.z - b.z);
}

const nextZ = (doc: Y.Doc) => Math.max(0, ...listNotes(doc).map((n) => n.z)) + 1;

export function addNote(doc: Y.Doc, opts: { x: number; y: number; color?: string; author: string; text?: string; column?: string | null }): string {
  const id = crypto.randomUUID();
  doc.transact(() => {
    const m = new Y.Map<unknown>();
    const text = new Y.Text(opts.text ?? "");
    m.set("x", Math.round(opts.x));
    m.set("y", Math.round(opts.y));
    m.set("z", nextZ(doc));
    m.set("color", opts.color ?? NOTE_COLORS[0]);
    m.set("author", opts.author);
    m.set("text", text);
    m.set("column", opts.column ?? null);
    getNotes(doc).set(id, m);
  }, LOCAL_ORIGIN);
  return id;
}

/** Przesuwa karteczkę; `column` (Retro) przypina ją do kolumny, w której ją upuszczono. */
export function moveNote(doc: Y.Doc, id: string, x: number, y: number, column?: string | null) {
  const m = getNotes(doc).get(id);
  if (!m) return;
  doc.transact(() => {
    m.set("x", Math.round(x));
    m.set("y", Math.round(y));
    if (column !== undefined) m.set("column", column);
    m.set("z", nextZ(doc));
  }, LOCAL_ORIGIN);
}

export function setNoteColor(doc: Y.Doc, id: string, color: string) {
  const m = getNotes(doc).get(id);
  if (m) doc.transact(() => m.set("color", color), LOCAL_ORIGIN);
}

export function deleteNote(doc: Y.Doc, id: string) {
  doc.transact(() => getNotes(doc).delete(id), LOCAL_ORIGIN);
}

/**
 * Cofnij/ponów obejmuje tylko zmiany z LOCAL_ORIGIN, czyli nasze własne:
 * karteczki, kolumny i ustawienia tablicy (np. zastosowane grupowanie AI).
 */
export function createUndoManager(doc: Y.Doc) {
  return new Y.UndoManager([getNotes(doc), doc.getArray("columns"), doc.getMap("meta")], {
    trackedOrigins: new Set([LOCAL_ORIGIN]),
    captureTimeout: 500,
  });
}
