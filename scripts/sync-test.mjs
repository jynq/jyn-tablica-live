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

main().then(() => process.exit(0), (e) => { console.error(`\n✗ ${e.message}`); process.exit(1); });
