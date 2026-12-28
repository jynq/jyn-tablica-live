// End-to-end sync test: independent Yjs clients connect to a fresh password room
// and check access control, live sync, persistence and every board feature.
//
// Usage: `npm run dev` in another terminal, then `npm run test:sync`
//   HOST=localhost:5317 npm run test:sync
//   ROOM=my-room PASSWORD=secret CHECK="expected text" npm run test:sync   (only checks an existing room)
import YProvider from "y-partyserver/provider";
import * as Y from "yjs";
// The app's own modules; Node runs the .ts files with type stripping.
import { addNote, createUndoManager, deleteNote, listNotes, moveNote, setNoteColor, LOCAL_ORIGIN } from "../apps/web/src/notes.ts";
import * as M from "../apps/web/src/meeting.ts";
import { buildTimeline, ReplayDoc, stepIndexAt, stepIndexAtTime } from "../apps/web/src/history.ts";

const HOST = process.env.HOST ?? "localhost:5317";
// http/ws locally, https/wss for a public host.
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(HOST);
const HTTP = LOCAL ? "http" : "https";
const WS = LOCAL ? "ws" : "wss";
const ROOM = process.env.ROOM ?? `test-${Date.now()}`;
const PASSWORD = process.env.PASSWORD ?? "test-haslo-123";
const DEMO_PASSWORD = "tablica-demo";
const TIMEOUT = 10_000;
let TOKEN = null;

async function api(path, { method = "GET", body, token, ip } = {}) {
  const res = await fetch(`${HTTP}://${HOST}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      // Local only: Cloudflare sets this header itself and rejects a forged one (403).
      ...(ip && LOCAL ? { "cf-connecting-ip": ip } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

/** Raw WebSocket: resolves "open" when accepted, "rejected" otherwise. */
function rawConnect(room, token) {
  const url = `${WS}://${HOST}/parties/tablica/${room}${token ? `?token=${encodeURIComponent(token)}` : ""}`;
  return new Promise((resolve) => {
    const ws = new WebSocket(url);
    const t = setTimeout(() => { ws.close(); resolve("timeout"); }, 5000);
    ws.onopen = () => { clearTimeout(t); ws.close(); resolve("open"); };
    ws.onerror = () => { clearTimeout(t); resolve("rejected"); };
    ws.onclose = () => { clearTimeout(t); resolve("rejected"); };
  });
}

function client(name, room = ROOM, token = TOKEN) {
  const doc = new Y.Doc();
  const provider = new YProvider(HOST, room, doc, {
    party: "tablica",
    disableBc: true, // sync through the server only
    params: { token },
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
    const join = await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: PASSWORD } });
    if (join.status !== 200) throw new Error(`wejście do pokoju: ${join.status} ${JSON.stringify(join.data)}`);
    TOKEN = join.data.token;
    const c = client("C");
    await synced(c);
    const got = c.text.toString();
    close(c);
    if (got !== process.env.CHECK) throw new Error(`oczekiwano ${JSON.stringify(process.env.CHECK)}, jest ${JSON.stringify(got)}`);
    ok(`stan pokoju zgodny: ${JSON.stringify(got)}`);
    return;
  }

  await testAccess();

  console.log("\nTekst (Y.Text):");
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

  // Concurrent edits must converge to the same text on both clients.
  a.text.insert(0, "[A] ");
  b.text.insert(b.text.length, " [B]");
  await waitFor(() => a.text.toString() === b.text.toString() && a.text.toString().includes("[A]") && a.text.toString().includes("[B]"), "zbieżność");
  const expected = a.text.toString();
  ok(`równoległe edycje zbiegły się: ${JSON.stringify(expected)}`);

  close(a);
  close(b);
  ok("A i B rozłączone");
  await new Promise((r) => setTimeout(r, 2500)); // wait for the debounced save after everyone left

  const c = client("C");
  await synced(c);
  await waitFor(() => c.text.toString() === expected, "C widzi zapisany stan");
  ok("nowy klient C po ponownym połączeniu widzi zachowany stan");
  close(c);

  await testAwareness();
  await testNotes();
  await testMeeting();
  await testHistory();
  if (LOCAL) await testAi();
  await testHardening();
  await testDemo();
  await testRateLimit();

  console.log(`\nWSZYSTKO OK (pokój ${ROOM}, tekst ${JSON.stringify(expected)})`);
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
  ok(msg);
}

async function testAccess() {
  console.log("Dostęp z hasłem:");
  const created = await api("/api/rooms", { method: "POST", body: { name: ROOM, password: PASSWORD } });
  expect(created.status === 201 && typeof created.data.token === "string", "nowy pokój z hasłem zwraca token");
  const again = await api("/api/rooms", { method: "POST", body: { name: ROOM, password: "inne-haslo" } });
  expect(again.status === 409, "drugi pokój o tej samej nazwie jest odrzucany (409)");

  const wrong = await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: "zle-haslo" } });
  expect(wrong.status === 401 && !wrong.data.token, "złe hasło: 401 i brak tokenu");
  const missing = await api(`/api/rooms/nie-ma-takiego-${Date.now()}/join`, { method: "POST", body: { password: "x" } });
  expect(missing.status === 404, "nieistniejący pokój: 404");
  const good = await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: PASSWORD } });
  expect(good.status === 200 && good.data.expiresAt - Date.now() > 23 * 3600_000, "dobre hasło: token ważny 24 h");
  TOKEN = good.data.token;

  expect((await rawConnect(ROOM, null)) === "rejected", "WebSocket bez tokenu odrzucony");
  expect((await rawConnect(ROOM, "abc.def")) === "rejected", "WebSocket ze sfałszowanym tokenem odrzucony");
  const [payload, sig] = TOKEN.split(".");
  const tampered = Buffer.from(JSON.stringify({ r: ROOM, exp: Date.now() + 365 * 86400_000 })).toString("base64url");
  expect((await rawConnect(ROOM, `${tampered}.${sig}`)) === "rejected", "WebSocket z podmienionym czasem ważności odrzucony");
  const other = await api("/api/rooms/demo/join", { method: "POST", body: { password: DEMO_PASSWORD } });
  expect((await rawConnect(ROOM, other.data.token)) === "rejected", "token do innego pokoju (demo) odrzucony");
  expect((await rawConnect(ROOM, `${payload}.${sig}`)) === "open", "WebSocket z poprawnym tokenem wpuszczony");

  const session = await api(`/api/rooms/${ROOM}/session`, { token: TOKEN });
  expect(session.status === 200, "sprawdzenie sesji z tokenem: 200");
  expect((await api(`/api/rooms/${ROOM}/session`)).status === 401, "sprawdzenie sesji bez tokenu: 401");
}

async function testMeeting() {
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);

  console.log("\nUkład Retro (kolumny):");
  const early = addNote(a.doc, { x: 40 + 30, y: 120, author: "A", text: "Leżała tu przed Retro" });
  M.setLayout(a.doc, "retro");
  await waitFor(() => M.getLayout(b.doc) === "retro" && M.listColumns(b.doc).length === 3, "B widzi Retro");
  const cols = M.listColumns(b.doc);
  expect(cols.map((c) => c.title.toString()).join(" / ") === "Dobrze 👍 / Źle 👎 / Do zrobienia ✅", "B widzi układ Retro z kolumnami Dobrze / Źle / Do zrobienia");
  await waitFor(() => listNotes(b.doc).find((n) => n.id === early)?.column === cols[0].id, "przypięcie istniejącej karteczki");
  ok("karteczka leżąca w pierwszej kolumnie przypięła się do niej przy włączeniu Retro");

  const ta = M.listColumns(a.doc)[1].title;
  a.doc.transact(() => { ta.delete(0, ta.length); ta.insert(0, "Do poprawy"); });
  await waitFor(() => M.listColumns(b.doc)[1].title.toString() === "Do poprawy", "B widzi nową nazwę kolumny");
  ok("zmiana nazwy kolumny z A widoczna w B");

  const third = M.listColumns(a.doc)[2];
  const nx = third.x + 30, ny = 300;
  const n2 = addNote(a.doc, { x: 900, y: 1800, author: "A", text: "Do przeniesienia" });
  moveNote(a.doc, n2, nx, ny, M.columnAt(a.doc, nx + 100, ny + 40));
  await waitFor(() => listNotes(b.doc).find((n) => n.id === n2)?.column === third.id, "przypięcie po upuszczeniu");
  ok("karteczka upuszczona w trzeciej kolumnie jest do niej przypięta u B");
  expect(M.columnAt(a.doc, 5, 5) === null, "upuszczenie poza kolumnami nie przypina karteczki");

  console.log("\nGłosowanie kropkami:");
  const n3 = addNote(b.doc, { x: cols[0].x + 30, y: 400, author: "B", text: "Trzecia", column: cols[0].id });
  await waitFor(() => listNotes(a.doc).some((n) => n.id === n3), "A widzi trzecią karteczkę");
  expect(!M.toggleVote(a.doc, early, "pA"), "bez włączonego głosowania nie da się głosować");
  M.setVoting(a.doc, true, 2);
  await waitFor(() => M.isVoting(b.doc) && M.votesPerPerson(b.doc) === 2, "B widzi głosowanie");
  ok("głosowanie włączone w A (2 głosy na osobę) widać w B");
  expect(M.toggleVote(a.doc, n2, "pA") && M.toggleVote(a.doc, n3, "pA"), "A oddaje 2 głosy");
  expect(!M.toggleVote(a.doc, early, "pA") && M.votesLeft(a.doc, "pA") === 0, "trzeci głos A odrzucony (limit 2)");
  M.toggleVote(b.doc, n3, "pB");
  await waitFor(() => M.voteCounts(a.doc).get(n3) === 2 && M.voteCounts(b.doc).get(n2) === 1, "zliczenie głosów");
  ok("głosy obu osób zliczają się u obu: Trzecia 2, Do przeniesienia 1");
  M.toggleVote(a.doc, n2, "pA");
  await waitFor(() => !M.voteCounts(b.doc).has(n2), "cofnięcie głosu");
  expect(M.votesLeft(a.doc, "pA") === 1, "ponowne kliknięcie cofa głos A i oddaje mu go do puli");

  M.sortByVotes(b.doc);
  await waitFor(() => {
    const ns = listNotes(a.doc).filter((n) => n.column === cols[0].id).sort((x, y) => x.y - y.y);
    return ns[0]?.id === n3;
  }, "sortowanie po głosach");
  ok("„Ułóż wg głosów” stawia karteczkę z 2 głosami na górze kolumny u A");
  const md = M.toMarkdown(a.doc, "test");
  expect(md.includes("## Dobrze 👍") && md.includes("## Do poprawy") && md.includes("- Trzecia — ●● 2"), "eksport Markdown: kolumny i karteczki z głosami");
  M.clearVotes(a.doc);
  await waitFor(() => M.voteCounts(b.doc).size === 0, "wyczyszczenie głosów");
  ok("„Wyczyść głosy” zeruje głosy u wszystkich");

  console.log("\nMinutnik:");
  M.setTimerMinutes(a.doc, 3);
  await waitFor(() => M.getTimer(b.doc).durationMs === 180_000, "B widzi 3 min");
  const t0 = Date.now();
  M.startTimer(a.doc, t0);
  await waitFor(() => M.getTimer(b.doc).endsAt === t0 + 180_000, "B widzi start");
  expect(Math.abs(M.timeLeft(M.getTimer(b.doc), t0 + 60_000) - 120_000) < 1, "start w A: B liczy do tego samego czasu końca (po minucie zostają 2:00)");
  M.pauseTimer(b.doc, t0 + 90_000);
  await waitFor(() => M.getTimer(a.doc).endsAt === null && M.getTimer(a.doc).remainingMs === 90_000, "pauza");
  ok("pauza w B zatrzymuje minutnik u A na 1:30");
  M.startTimer(a.doc, t0 + 200_000);
  await waitFor(() => M.getTimer(b.doc).endsAt === t0 + 290_000, "wznowienie");
  ok("wznowienie liczy dalej od 1:30");
  M.resetTimer(b.doc);
  await waitFor(() => M.getTimer(a.doc).endsAt === null && M.timeLeft(M.getTimer(a.doc), Date.now()) === 180_000, "reset");
  ok("reset wraca do 3:00 u obu");

  close(a);
  close(b);
}

async function testHistory() {
  console.log("\nOdtwarzanie (historia):");
  const room = `${ROOM}-hist`;
  const created = await api("/api/rooms", { method: "POST", body: { name: room, password: PASSWORD } });
  const token = created.data.token;
  const h = (t) => api(`/api/rooms/${room}/history`, { token: t });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  expect((await h(null)).status === 401, "historia bez tokenu: 401");
  expect((await h(TOKEN)).status === 401, "historia z tokenem innego pokoju: 401");

  const a = client("A", room, token);
  await synced(a);
  const id = addNote(a.doc, { x: 100, y: 100, author: "A", text: "wersja 1" });
  await sleep(600);
  const first = await h(token);
  expect(first.status === 200 && first.data.rows.length >= 1, `historia po pierwszej zmianie: ${first.data.rows.length} wiersz(e)`);
  const t1 = Math.max(...first.data.rows.map((r) => r.ts));
  await sleep(1100);

  const text = listNotes(a.doc).find((n) => n.id === id).text;
  a.doc.transact(() => { text.delete(0, text.length); text.insert(0, "wersja 2"); });
  moveNote(a.doc, id, 500, 300);
  await sleep(600);
  const second = await h(token);
  expect(second.data.rows.length > first.data.rows.length, `historia rośnie: ${first.data.rows.length} → ${second.data.rows.length}`);

  const { steps, duration } = buildTimeline(second.data.rows);
  const replay = new ReplayDoc(steps);
  const atT1 = listNotes(replay.seek(stepIndexAtTime(steps, t1))).find((n) => n.id === id);
  expect(atT1?.text.toString() === "wersja 1" && atT1.x === 100, "odtworzenie do chwili T1: „wersja 1” na starym miejscu");
  const atEnd = listNotes(replay.seek(stepIndexAt(steps, duration))).find((n) => n.id === id);
  expect(atEnd?.text.toString() === "wersja 2" && atEnd.x === 500, "odtworzenie do końca: „wersja 2” po przesunięciu");
  const back = listNotes(replay.seek(stepIndexAtTime(steps, t1))).find((n) => n.id === id);
  expect(back?.text.toString() === "wersja 1", "cofnięcie suwaka odbudowuje wcześniejszy stan");
  expect(listNotes(a.doc).find((n) => n.id === id).text.toString() === "wersja 2", "odtwarzanie nie zmienia żywej tablicy");

  if (LOCAL) {
    // Over 600 separate rows: every history request flushes pending updates as a new row.
    for (let i = 0; i < 620; i++) {
      text.insert(text.length, i % 10 === 0 ? "\n" : ".");
      await sleep(8);
      await h(token);
    }
    await sleep(300);
    const big = await h(token);
    const rows = big.data.rows;
    expect(rows.length <= 600 && rows[0].kind === "snapshot", `kompaktowanie: ${rows.length} wierszy, pierwszy to migawka`);
    const t = buildTimeline(rows);
    const end = listNotes(new ReplayDoc(t.steps).seek(t.steps.length - 1)).find((n) => n.id === id);
    expect(end?.text.toString() === text.toString(), "po kompaktowaniu odtworzenie do końca daje dokładnie żywy stan");
  }
  close(a);
}

// Runs against the AI mock (AI_MOCK=1 in .dev.vars), so no Workers AI quota is used.
async function testAi() {
  console.log("\nGrupowanie AI (atrapa):");
  const room = `${ROOM}-ai`;
  const token = (await api("/api/rooms", { method: "POST", body: { name: room, password: PASSWORD } })).data.token;
  const group = (t) => api(`/api/rooms/${room}/ai/group`, { method: "POST", token: t });

  expect((await group(null)).status === 401, "bez tokenu: 401");
  const a = client("A", room, token);
  const b = client("B", room, token);
  await Promise.all([synced(a), synced(b)]);
  addNote(a.doc, { x: 40, y: 40, author: "A", text: "jedyna" });
  await waitFor(() => listNotes(b.doc).length === 1, "B widzi pierwszą karteczkę");
  const few = await group(token);
  expect(few.status === 400, `za mało karteczek: 400 (${few.data.error})`);

  const ids = ["Szybkie wdrożenia", "Dobra atmosfera", "Za dużo spotkań", "Brak testów", "   "].map((text, i) =>
    addNote(a.doc, { x: 40 + i * 220, y: 300, author: "A", text }),
  );
  await waitFor(() => listNotes(b.doc).length === 6, "B widzi 6 karteczek");
  await new Promise((r) => setTimeout(r, 200));
  const res = await group(token);
  const all = res.data.groups?.flatMap((g) => g.noteIds) ?? [];
  expect(res.status === 200 && res.data.model === "mock" && res.data.groups.length === 2, "propozycja: 2 tematy z atrapy");
  expect(all.length === 5 && new Set(all).size === 5 && !all.includes(ids[4]), "każda karteczka z tekstem dokładnie raz, pusta pominięta");
  expect(listNotes(b.doc).every((n) => n.column === null) && b.doc.getArray("columns").length === 0, "sama propozycja nic nie zmienia na tablicy");

  const undo = createUndoManager(a.doc);
  M.applyGrouping(a.doc, res.data.groups, res.data.summary);
  await waitFor(() => b.doc.getArray("columns").length === 2, "B widzi kolumny tematów");
  const cols = M.listColumns(b.doc);
  expect(cols.map((c) => c.title.toString()).join("|") === "Temat A|Temat B", "kolumny nazwane jak tematy");
  const inA = listNotes(b.doc).filter((n) => n.column === cols[0].id).length;
  expect(inA === res.data.groups[0].noteIds.length && M.getLayout(b.doc) === "retro", `karteczki w kolumnach (${inA} w „Temat A”), układ Retro`);
  expect(M.toMarkdown(b.doc, room).includes("## Podsumowanie (AI)"), "podsumowanie trafia do eksportu Markdown");

  undo.undo();
  await waitFor(() => b.doc.getArray("columns").length === 0, "B widzi cofnięcie");
  expect(M.getLayout(b.doc) === "free" && !M.getAiSummary(b.doc) && listNotes(b.doc).every((n) => n.column === null), "„Cofnij” przywraca poprzedni układ w całości");
  undo.destroy();

  // One successful call so far; 401 and 400 responses do not count towards the hourly limit of 5.
  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await group(token)).status);
  expect(statuses.join(",") === "200,200,200,200,429", `limit pokoju: ${statuses.join(",")}`);
  const limited = await group(token);
  expect(/na godzinę/.test(limited.data.error ?? ""), `czytelny komunikat: „${limited.data.error}”`);
  close(a);
  close(b);
}

async function testHardening() {
  console.log("\nOdporność (z przeglądu kodu):");
  const name = `${ROOM}-race`;
  const both = await Promise.all([1, 2].map((i) => api("/api/rooms", { method: "POST", body: { name, password: PASSWORD }, ip: `10.9.0.${i}` })));
  const statuses = both.map((r) => r.status).sort().join(",");
  expect(statuses === "201,409", `dwa równoczesne założenia tego samego pokoju: ${statuses} (bez 500)`);

  const long = "x".repeat(201);
  expect((await api("/api/rooms", { method: "POST", body: { name: `${ROOM}-long`, password: long } })).status === 400, "hasło dłuższe niż 200 znaków: 400");
  expect((await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: long } })).status === 401, "wejście z hasłem > 200 znaków: 401 bez liczenia PBKDF2");

  const doc = new Y.Doc();
  const id = addNote(doc, { x: 0, y: 0, author: "test", text: "kolor" });
  doc.getMap("notes").get(id).set("color", "url(https://example.invalid/track.png)");
  expect(listNotes(doc)[0].color === "#fff3a3", "kolor spoza #hex z dokumentu nie trafia do stylu");
  M.setLayout(doc, "retro");
  doc.getArray("columns").get(0).set("color", "red; background-image: url(x)");
  expect(M.listColumns(doc)[0].color === "#f2f2ee", "to samo dla koloru kolumny");
}

// 10/min per IP and room (Rate Limiting binding) and 20 wrong passwords per 10 min per room (Durable Object).
async function testRateLimit() {
  console.log("\nLimit prób hasła:");
  const room = `${ROOM}-limit`;
  const created = await api("/api/rooms", { method: "POST", body: { name: room, password: PASSWORD } });
  if (created.status !== 201) throw new Error(`nie udało się założyć pokoju do testu limitu: ${created.status}`);

  if (!LOCAL) {
    // In production the IP cannot be spoofed and counting is approximate, so only check that a 429 shows up.
    const statuses = [];
    for (let i = 0; i < 15; i++) statuses.push((await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: "zle" } })).status);
    expect(statuses.slice(0, 5).every((s) => s === 401), "pierwsze próby ze złym hasłem: 401");
    expect(statuses.includes(429), `limit zadziałał: 429 po ${statuses.indexOf(429) + 1}. próbie (Cloudflare liczy w przybliżeniu)`);
    ok("testy z udawanymi IP pominięte na publicznym adresie");
    return;
  }

  const ip = `203.0.113.${Date.now() % 250}`;
  const statuses = [];
  for (let i = 0; i < 10; i++) statuses.push((await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: "zle" }, ip })).status);
  expect(statuses.every((s) => s === 401), "10 błędnych prób z jednego IP: każda 401");
  const blocked = await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: PASSWORD }, ip });
  expect(blocked.status === 429 && /Za dużo prób/.test(blocked.data.error), "11. próba z tego IP: 429 (nawet z dobrym hasłem)");
  const otherIp = await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: PASSWORD }, ip: `${ip}9` });
  expect(otherIp.status === 200, "inny IP nadal może wejść z dobrym hasłem");

  // Guessing from many IPs: the room object locks after 20 wrong passwords.
  for (let i = 0; i < 10; i++) await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: "zle" }, ip: `198.51.100.${i}` });
  const locked = await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: PASSWORD }, ip: "192.0.2.77" });
  expect(locked.status === 429 && /błędnych haseł/.test(locked.data.error), "po 20 błędnych hasłach z różnych IP pokój chwilowo blokuje próby (429)");
}

async function testDemo() {
  console.log("\nPokój demo:");
  const join = await api("/api/rooms/demo/join", { method: "POST", body: { password: DEMO_PASSWORD } });
  expect(join.status === 200, "wejście do demo z hasłem tablica-demo");
  const bad = await api("/api/rooms/demo/join", { method: "POST", body: { password: "zle" } });
  expect(bad.status === 401, "demo ze złym hasłem: 401");
  const taken = await api("/api/rooms", { method: "POST", body: { name: "demo", password: "przejmuje" } });
  expect(taken.status === 409, "nie da się założyć własnego pokoju „demo”");

  const d = client("D", "demo", join.data.token);
  await synced(d);
  addNote(d.doc, { x: 900, y: 900, author: "Test", text: "Tymczasowa" });
  await waitFor(() => listNotes(d.doc).some((n) => n.text.toString() === "Tymczasowa"), "dodana karteczka w demo");
  expect((await api("/api/rooms/demo/reset", { method: "POST" })).status === 401, "„Wyczyść demo” bez tokenu: 401");
  const reset = await api("/api/rooms/demo/reset", { method: "POST", token: join.data.token });
  expect(reset.status === 200, "„Wyczyść demo” z tokenem: 200");
  M.setLayout(d.doc, "retro");
  M.setVoting(d.doc, true);
  await new Promise((r) => setTimeout(r, 300));
  const reset2 = await api("/api/rooms/demo/reset", { method: "POST", token: join.data.token });
  if (reset2.status !== 200) throw new Error("drugi reset demo nie przeszedł");
  await waitFor(() => listNotes(d.doc).length === 6 && !listNotes(d.doc).some((n) => n.text.toString() === "Tymczasowa"), "demo po resecie");
  await waitFor(() => M.getLayout(d.doc) === "free" && !M.isVoting(d.doc) && M.listColumns(d.doc).length === 0, "demo bez trybu spotkania po resecie");
  ok("reset demo wyłącza też Retro i głosowanie");
  ok("po resecie połączony klient od razu widzi 6 przykładowych karteczek");
  close(d);
}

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

async function testNotes() {
  console.log("\nKarteczki (Y.Map):");
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);
  const note = (c, id) => listNotes(c.doc).find((n) => n.id === id);
  const undoA = createUndoManager(a.doc);
  undoA.captureTimeout = 0; // every change is its own undo step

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

  undoA.undo(); // reverts A's move but not B's colour or text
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
