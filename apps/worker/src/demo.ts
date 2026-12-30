import * as Y from "yjs";
import { messagesIn, type Language } from "./messages";

const DEMO_NOTES = [
  { x: 80, y: 80, color: "#cdeccf" },
  { x: 320, y: 80, color: "#fff3a3" },
  { x: 560, y: 80, color: "#ffc2d1" },
  { x: 80, y: 290, color: "#c7e3ff" },
  { x: 320, y: 290, color: "#ffd6a5" },
  { x: 560, y: 290, color: "#e2d4ff" },
];

export function seedDemo(doc: Y.Doc, language: Language) {
  const texts = messagesIn(language).demoNotes;
  const notes = doc.getMap<Y.Map<unknown>>("notes");
  doc.transact(() => {
    for (const key of [...notes.keys()]) notes.delete(key);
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
      m.set("text", new Y.Text(texts[i]));
      notes.set(crypto.randomUUID(), m);
    });
  });
}
