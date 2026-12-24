import * as Y from "yjs";

/** Przykładowe karteczki w pokoju demo (ten sam kształt co apps/web/src/notes.ts). */
const DEMO_NOTES = [
  { x: 80, y: 80, color: "#cdeccf", text: "👋 Cześć! To jest wspólna tablica.\nOtwórz ją w drugiej karcie albo na telefonie." },
  { x: 320, y: 80, color: "#fff3a3", text: "Dwuklik w puste miejsce dodaje karteczkę." },
  { x: 560, y: 80, color: "#ffc2d1", text: "Przeciągnij mnie za pasek u góry 👆" },
  { x: 80, y: 290, color: "#c7e3ff", text: "Piszcie razem w jednej karteczce: żadna litera nie zginie." },
  { x: 320, y: 290, color: "#ffd6a5", text: "Klawisze 1–6 wysyłają reakcje emoji 🎉" },
  { x: 560, y: 290, color: "#e2d4ff", text: "⌘Z / Ctrl+Z cofa tylko Twoje zmiany." },
];

export function seedDemo(doc: Y.Doc) {
  const notes = doc.getMap<Y.Map<unknown>>("notes");
  doc.transact(() => {
    for (const key of [...notes.keys()]) notes.delete(key);
    // tryb spotkania (apps/web/src/meeting.ts): układ, kolumny, głosy i minutnik wracają do zera
    doc.getMap("meta").clear();
    doc.getMap("votes").clear();
    doc.getMap("timer").clear();
    const columns = doc.getArray("columns");
    if (columns.length) columns.delete(0, columns.length);
    DEMO_NOTES.forEach((n, i) => {
      const m = new Y.Map<unknown>();
      m.set("x", n.x);
      m.set("y", n.y);
      m.set("z", i + 1);
      m.set("color", n.color);
      m.set("author", "Tablica Live");
      m.set("text", new Y.Text(n.text));
      notes.set(crypto.randomUUID(), m);
    });
  });
}
