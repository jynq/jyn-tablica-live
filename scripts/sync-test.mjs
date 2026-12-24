// Test synchronizacji: dwóch niezależnych klientów Yjs łączy się z tym samym
// pokojem przez WebSocket (przez proxy Vite → wrangler dev), sprawdzamy, że
// zmiana z A dociera do B i odwrotnie, a po rozłączeniu wszystkich i ponownym
// połączeniu świeżego klienta stan jest zachowany (zapis do SQLite w DO).
//
// Użycie: npm run dev (w innym terminalu), potem npm run test:sync
//   HOST=localhost:5317 ROOM=moj-pokoj npm run test:sync
//   CHECK="oczekiwany tekst" — tylko sprawdza stan pokoju (np. po restarcie dev)
import YProvider from "y-partyserver/provider";
import * as Y from "yjs";
// Ten sam moduł, którego używa aplikacja (Node uruchamia .ts bez kompilacji).
import { addNote, createUndoManager, deleteNote, listNotes, moveNote, setNoteColor, LOCAL_ORIGIN } from "../apps/web/src/notes.ts";

const HOST = process.env.HOST ?? "localhost:5317";
const ROOM = process.env.ROOM ?? `test-${Date.now()}`;
const TIMEOUT = 10_000;

function client(name) {
  const doc = new Y.Doc();
  const provider = new YProvider(HOST, ROOM, doc, {
    party: "tablica",
    disableBc: true, // bez BroadcastChannel — tylko przez serwer
  });
  return { name, doc, text: doc.getText("notatka"), provider };
}

function waitFor(cond, label) {
  return new Promise((resolve, reject) => {
    const start = Date.now();
    const tick = () => {
      if (cond()) return resolve();
      if (Date.now() - start > TIMEOUT) return reject(new Error(`timeout: ${label}`));
      setTimeout(tick, 25);
    };
    tick();
  });
}

const synced = (c) => waitFor(() => c.provider.synced, `${c.name} synced`);
const close = (c) => { c.provider.destroy(); c.doc.destroy(); };
const ok = (msg) => console.log(`  ✓ ${msg}`);

async function main() {
  console.log(`Pokój: ${ROOM} @ ${HOST}`);

  if (process.env.CHECK !== undefined) {
    const c = client("C");
    await synced(c);
    const got = c.text.toString();
    close(c);
    if (got !== process.env.CHECK) throw new Error(`oczekiwano ${JSON.stringify(process.env.CHECK)}, jest ${JSON.stringify(got)}`);
    ok(`stan pokoju zgodny: ${JSON.stringify(got)}`);
    return;
  }

  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);
  ok("A i B połączone i zsynchronizowane");

  a.text.insert(0, "Cześć z A");
  await waitFor(() => b.text.toString() === "Cześć z A", "B widzi tekst A");
  ok("zmiana z A widoczna w B");

  b.text.insert(b.text.length, " i z B");
  await waitFor(() => a.text.toString() === "Cześć z A i z B", "A widzi tekst B");
  ok("zmiana z B widoczna w A");

  // równoległe edycje — CRDT musi je połączyć identycznie u obu
  a.text.insert(0, "[A] ");
  b.text.insert(b.text.length, " [B]");
  await waitFor(() => a.text.toString() === b.text.toString() && a.text.toString().includes("[A]") && a.text.toString().includes("[B]"), "zbieżność");
  const expected = a.text.toString();
  ok(`równoległe edycje zbiegły się: ${JSON.stringify(expected)}`);

  close(a);
  close(b);
  ok("A i B rozłączone");
  await new Promise((r) => setTimeout(r, 2500)); // onSave przy opróżnieniu pokoju + debounce

  const c = client("C");
  await synced(c);
  await waitFor(() => c.text.toString() === expected, "C widzi zapisany stan");
  ok("nowy klient C po ponownym połączeniu widzi zachowany stan");
  close(c);

  await testAwareness();
  await testNotes();

  console.log(`\nWSZYSTKO OK (pokój ${ROOM}, tekst ${JSON.stringify(expected)})`);
}

// Obecność: kursor, reakcja i zniknięcie po rozłączeniu (Yjs Awareness).
async function testAwareness() {
  console.log("\nObecność (Awareness):");
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);
  const peerOf = (c, other) => c.provider.awareness.getStates().get(other.doc.clientID);

  a.provider.awareness.setLocalState({ user: { name: "Test A", color: "#e5484d" }, cursor: { x: 120, y: 80 }, reaction: null });
  await waitFor(() => peerOf(b, a)?.cursor?.x === 120, "B widzi kursor A");
  ok("B widzi imię i kursor A");

  a.provider.awareness.setLocalStateField("cursor", { x: 300, y: 200 });
  await waitFor(() => peerOf(b, a)?.cursor?.x === 300, "B widzi ruch kursora A");
  ok("ruch kursora A dociera do B");

  a.provider.awareness.setLocalStateField("reaction", { id: "r1", emoji: "🎉", x: 300, y: 200 });
  await waitFor(() => peerOf(b, a)?.reaction?.emoji === "🎉", "B widzi reakcję A");
  ok("reakcja 🎉 z A dociera do B");

  const beforeText = b.text.toString();
  if (a.text.toString() !== beforeText) throw new Error("awareness zmieniło dokument");
  ok("obecność nie zmienia dokumentu (Y.Doc bez zmian)");

  close(a);
  await waitFor(() => peerOf(b, a) === undefined, "A znika u B po rozłączeniu");
  ok("po zamknięciu A jego kursor znika u B");
  close(b);
}

// Karteczki: dodanie, wspólny tekst, przesunięcie, kolor, usunięcie i cofanie tylko własnych zmian.
async function testNotes() {
  console.log("\nKarteczki (Y.Map):");
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);
  const note = (c, id) => listNotes(c.doc).find((n) => n.id === id);
  const undoA = createUndoManager(a.doc);
  undoA.captureTimeout = 0; // każda zmiana osobnym krokiem cofania

  const id = addNote(a.doc, { x: 100, y: 120, author: "Test A", text: "Pomysł" });
  await waitFor(() => note(b, id)?.text.toString() === "Pomysł", "B widzi nową karteczkę");
  ok("karteczka dodana w A pojawia się w B (z tekstem i pozycją)");

  const tb = note(b, id).text;
  b.doc.transact(() => tb.insert(tb.length, " z B"), LOCAL_ORIGIN);
  await waitFor(() => note(a, id)?.text.toString() === "Pomysł z B", "A widzi tekst B");
  ok("tekst karteczki edytowany wspólnie (B → A)");

  moveNote(a.doc, id, 400, 300);
  await waitFor(() => note(b, id)?.x === 400 && note(b, id)?.y === 300, "B widzi przesunięcie");
  ok("przesunięcie z A widoczne w B");

  setNoteColor(b.doc, id, "#c7e3ff");
  await waitFor(() => note(a, id)?.color === "#c7e3ff", "A widzi kolor z B");
  ok("zmiana koloru z B widoczna w A");

  undoA.undo(); // cofa przesunięcie A, ale nie kolor ani tekst B
  await waitFor(() => note(b, id)?.x === 100, "B widzi cofnięcie A");
  const nb = note(b, id);
  if (nb.color !== "#c7e3ff" || nb.text.toString() !== "Pomysł z B") throw new Error("cofnięcie A ruszyło zmiany B");
  ok("cofnij w A cofa tylko własne przesunięcie (kolor i tekst B zostają)");

  undoA.redo();
  await waitFor(() => note(b, id)?.x === 400, "B widzi ponowienie A");
  ok("ponów w A przywraca przesunięcie");

  const id2 = addNote(a.doc, { x: 600, y: 120, author: "Test A", text: "Do usunięcia" });
  await waitFor(() => !!note(b, id2), "B widzi drugą karteczkę");
  deleteNote(a.doc, id2);
  await waitFor(() => !note(b, id2), "B widzi usunięcie");
  ok("usunięcie karteczki z A znika w B");
  undoA.undo();
  await waitFor(() => note(b, id2)?.text.toString() === "Do usunięcia", "B widzi przywrócenie");
  ok("cofnięcie usunięcia przywraca karteczkę z tekstem u B");

  undoA.destroy();
  close(a);
  close(b);
  await new Promise((r) => setTimeout(r, 2500));
  const c = client("C");
  await synced(c);
  await waitFor(() => listNotes(c.doc).length === 2, "C widzi zapisane karteczki");
  ok("karteczki zostają po ponownym połączeniu (zapis w SQLite)");
  close(c);
}

main().then(() => process.exit(0), (e) => { console.error(`\n✗ ${e.message}`); process.exit(1); });
