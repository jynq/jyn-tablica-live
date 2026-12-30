import YProvider from "y-partyserver/provider";
import * as Y from "yjs";
import { addNote, createUndoManager, deleteNote, listNotes, moveNote, setNoteColor, LOCAL_ORIGIN } from "../apps/web/src/notes.ts";
import * as M from "../apps/web/src/meeting.ts";
import { en } from "../apps/web/src/i18n/locales/en.ts";
import { buildTimeline, ReplayDoc, stepIndexAt, stepIndexAtTime } from "../apps/web/src/history.ts";

const HOST = process.env.HOST ?? "localhost:5317";
const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:|$)/.test(HOST);
const HTTP = LOCAL ? "http" : "https";
const WS = LOCAL ? "ws" : "wss";
const ROOM = process.env.ROOM ?? `test-${Date.now()}`;
const PASSWORD = process.env.PASSWORD ?? "test-password-123";
const DEMO_PASSWORD = "tablica-demo";
const TIMEOUT = 10_000;
const COLUMNS = en.board.retroColumns;
let TOKEN = null;

async function api(path, { method = "GET", body, token, ip } = {}) {
  const res = await fetch(`${HTTP}://${HOST}${path}`, {
    method,
    headers: {
      "content-type": "application/json",
      ...(token ? { authorization: `Bearer ${token}` } : {}),
      // Local only: Cloudflare rejects a forged header.
      ...(ip && LOCAL ? { "cf-connecting-ip": ip } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json().catch(() => ({})) };
}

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
    disableBc: true,
    params: { token },
  });
  return { name, doc, text: doc.getText("note"), provider };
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
  console.log(`Room: ${ROOM} @ ${HOST}`);

  if (process.env.CHECK !== undefined) {
    const join = await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: PASSWORD } });
    if (join.status !== 200) throw new Error(`joining the room: ${join.status} ${JSON.stringify(join.data)}`);
    TOKEN = join.data.token;
    const c = client("C");
    await synced(c);
    const got = c.text.toString();
    close(c);
    if (got !== process.env.CHECK) throw new Error(`expected ${JSON.stringify(process.env.CHECK)}, got ${JSON.stringify(got)}`);
    ok(`room state matches: ${JSON.stringify(got)}`);
    return;
  }

  await testAccess();

  console.log("\nText (Y.Text):");
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);
  ok("A and B connected and in sync");

  a.text.insert(0, "Hi from A");
  await waitFor(() => b.text.toString() === "Hi from A", "B sees A's text");
  ok("change from A visible in B");

  b.text.insert(b.text.length, " and from B");
  await waitFor(() => a.text.toString() === "Hi from A and from B", "A sees B's text");
  ok("change from B visible in A");

  a.text.insert(0, "[A] ");
  b.text.insert(b.text.length, " [B]");
  await waitFor(() => a.text.toString() === b.text.toString() && a.text.toString().includes("[A]") && a.text.toString().includes("[B]"), "convergence");
  const expected = a.text.toString();
  ok(`concurrent edits converged: ${JSON.stringify(expected)}`);

  close(a);
  close(b);
  ok("A and B disconnected");
  await new Promise((r) => setTimeout(r, 2500));

  const c = client("C");
  await synced(c);
  await waitFor(() => c.text.toString() === expected, "C sees the saved state");
  ok("a new client C sees the saved state after reconnecting");
  close(c);

  await testAwareness();
  await testNotes();
  await testMeeting();
  await testHistory();
  if (LOCAL) await testAi();
  await testHardening();
  await testDemo();
  await testRateLimit();

  console.log(`\nALL OK (room ${ROOM}, text ${JSON.stringify(expected)})`);
}

function expect(cond, msg) {
  if (!cond) throw new Error(msg);
  ok(msg);
}

async function testAccess() {
  console.log("Password access:");
  const created = await api("/api/rooms", { method: "POST", body: { name: ROOM, password: PASSWORD } });
  expect(created.status === 201 && typeof created.data.token === "string", "a new room with a password returns a token");
  const again = await api("/api/rooms", { method: "POST", body: { name: ROOM, password: "other-password" } });
  expect(again.status === 409, "a second room with the same name is rejected (409)");

  const wrong = await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: "wrong-password" } });
  expect(wrong.status === 401 && !wrong.data.token, "wrong password: 401 and no token");
  const missing = await api(`/api/rooms/no-such-room-${Date.now()}/join`, { method: "POST", body: { password: "x" } });
  expect(missing.status === 404, "missing room: 404");
  const good = await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: PASSWORD } });
  expect(good.status === 200 && good.data.expiresAt - Date.now() > 23 * 3600_000, "correct password: token valid for 24 h");
  TOKEN = good.data.token;

  expect((await rawConnect(ROOM, null)) === "rejected", "WebSocket without a token rejected");
  expect((await rawConnect(ROOM, "abc.def")) === "rejected", "WebSocket with a forged token rejected");
  const [payload, sig] = TOKEN.split(".");
  const tampered = Buffer.from(JSON.stringify({ r: ROOM, exp: Date.now() + 365 * 86400_000 })).toString("base64url");
  expect((await rawConnect(ROOM, `${tampered}.${sig}`)) === "rejected", "WebSocket with a changed expiry time rejected");
  const other = await api("/api/rooms/demo/join", { method: "POST", body: { password: DEMO_PASSWORD } });
  expect((await rawConnect(ROOM, other.data.token)) === "rejected", "token for another room (demo) rejected");
  expect((await rawConnect(ROOM, `${payload}.${sig}`)) === "open", "WebSocket with a valid token accepted");

  const session = await api(`/api/rooms/${ROOM}/session`, { token: TOKEN });
  expect(session.status === 200, "session check with a token: 200");
  expect((await api(`/api/rooms/${ROOM}/session`)).status === 401, "session check without a token: 401");
}

async function testMeeting() {
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);

  console.log("\nRetro layout (columns):");
  const early = addNote(a.doc, { x: 40 + 30, y: 120, author: "A", text: "Was here before Retro" });
  M.setLayout(a.doc, "retro", COLUMNS);
  await waitFor(() => M.getLayout(b.doc) === "retro" && M.listColumns(b.doc).length === 3, "B sees Retro");
  const cols = M.listColumns(b.doc);
  expect(cols.map((c) => c.title.toString()).join(" / ") === COLUMNS.join(" / "), "B sees the Retro layout with its three columns");
  await waitFor(() => listNotes(b.doc).find((n) => n.id === early)?.column === cols[0].id, "attaching an existing note");
  ok("a note lying in the first column was attached to it when Retro was turned on");

  const ta = M.listColumns(a.doc)[1].title;
  a.doc.transact(() => { ta.delete(0, ta.length); ta.insert(0, "To improve"); });
  await waitFor(() => M.listColumns(b.doc)[1].title.toString() === "To improve", "B sees the new column name");
  ok("column renamed in A visible in B");

  const third = M.listColumns(a.doc)[2];
  const nx = third.x + 30, ny = 300;
  const n2 = addNote(a.doc, { x: 900, y: 1800, author: "A", text: "To be moved" });
  moveNote(a.doc, n2, nx, ny, M.columnAt(a.doc, nx + 100, ny + 40));
  await waitFor(() => listNotes(b.doc).find((n) => n.id === n2)?.column === third.id, "attaching after a drop");
  ok("a note dropped in the third column is attached to it in B");
  expect(M.columnAt(a.doc, 5, 5) === null, "dropping outside the columns does not attach a note");

  console.log("\nDot voting:");
  const n3 = addNote(b.doc, { x: cols[0].x + 30, y: 400, author: "B", text: "Third", column: cols[0].id });
  await waitFor(() => listNotes(a.doc).some((n) => n.id === n3), "A sees the third note");
  expect(!M.toggleVote(a.doc, early, "pA"), "voting is impossible while it is turned off");
  M.setVoting(a.doc, true, 2);
  await waitFor(() => M.isVoting(b.doc) && M.votesPerPerson(b.doc) === 2, "B sees the voting");
  ok("voting turned on in A (2 votes per person) is visible in B");
  expect(M.toggleVote(a.doc, n2, "pA") && M.toggleVote(a.doc, n3, "pA"), "A casts 2 votes");
  expect(!M.toggleVote(a.doc, early, "pA") && M.votesLeft(a.doc, "pA") === 0, "A's third vote rejected (limit 2)");
  M.toggleVote(b.doc, n3, "pB");
  await waitFor(() => M.voteCounts(a.doc).get(n3) === 2 && M.voteCounts(b.doc).get(n2) === 1, "counting votes");
  ok("votes of both people are counted on both sides: Third 2, To be moved 1");
  M.toggleVote(a.doc, n2, "pA");
  await waitFor(() => !M.voteCounts(b.doc).has(n2), "taking a vote back");
  expect(M.votesLeft(a.doc, "pA") === 1, "clicking again takes A's vote back and returns it to the pool");

  M.sortByVotes(b.doc);
  await waitFor(() => {
    const ns = listNotes(a.doc).filter((n) => n.column === cols[0].id).sort((x, y) => x.y - y.y);
    return ns[0]?.id === n3;
  }, "sorting by votes");
  ok("“Sort by votes” puts the note with 2 votes at the top of the column in A");
  const md = M.toMarkdown(a.doc, "test", en.exported);
  expect(md.includes(`## ${COLUMNS[0]}`) && md.includes("## To improve") && md.includes("- Third — ●● 2"), "Markdown export: columns and notes with votes");
  M.clearVotes(a.doc);
  await waitFor(() => M.voteCounts(b.doc).size === 0, "clearing votes");
  ok("“Clear votes” resets the votes for everyone");

  console.log("\nTimer:");
  M.setTimerMinutes(a.doc, 3);
  await waitFor(() => M.getTimer(b.doc).durationMs === 180_000, "B sees 3 min");
  const t0 = Date.now();
  M.startTimer(a.doc, t0);
  await waitFor(() => M.getTimer(b.doc).endsAt === t0 + 180_000, "B sees the start");
  expect(Math.abs(M.timeLeft(M.getTimer(b.doc), t0 + 60_000) - 120_000) < 1, "start in A: B counts to the same end time (2:00 left after a minute)");
  M.pauseTimer(b.doc, t0 + 90_000);
  await waitFor(() => M.getTimer(a.doc).endsAt === null && M.getTimer(a.doc).remainingMs === 90_000, "pause");
  ok("pausing in B stops the timer in A at 1:30");
  M.startTimer(a.doc, t0 + 200_000);
  await waitFor(() => M.getTimer(b.doc).endsAt === t0 + 290_000, "resume");
  ok("resuming continues from 1:30");
  M.resetTimer(b.doc);
  await waitFor(() => M.getTimer(a.doc).endsAt === null && M.timeLeft(M.getTimer(a.doc), Date.now()) === 180_000, "reset");
  ok("reset returns to 3:00 on both sides");

  close(a);
  close(b);
}

async function testHistory() {
  console.log("\nReplay (history):");
  const room = `${ROOM}-hist`;
  const created = await api("/api/rooms", { method: "POST", body: { name: room, password: PASSWORD } });
  const token = created.data.token;
  const h = (t) => api(`/api/rooms/${room}/history`, { token: t });
  const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

  expect((await h(null)).status === 401, "history without a token: 401");
  expect((await h(TOKEN)).status === 401, "history with another room's token: 401");

  const a = client("A", room, token);
  await synced(a);
  const id = addNote(a.doc, { x: 100, y: 100, author: "A", text: "version 1" });
  await sleep(600);
  const first = await h(token);
  expect(first.status === 200 && first.data.rows.length >= 1, `history after the first change: ${first.data.rows.length} row(s)`);
  const t1 = Math.max(...first.data.rows.map((r) => r.ts));
  await sleep(1100);

  const text = listNotes(a.doc).find((n) => n.id === id).text;
  a.doc.transact(() => { text.delete(0, text.length); text.insert(0, "version 2"); });
  moveNote(a.doc, id, 500, 300);
  await sleep(600);
  const second = await h(token);
  expect(second.data.rows.length > first.data.rows.length, `history grows: ${first.data.rows.length} → ${second.data.rows.length}`);

  const { steps, duration } = buildTimeline(second.data.rows);
  const replay = new ReplayDoc(steps);
  const atT1 = listNotes(replay.seek(stepIndexAtTime(steps, t1))).find((n) => n.id === id);
  expect(atT1?.text.toString() === "version 1" && atT1.x === 100, "replay up to T1: “version 1” in the old place");
  const atEnd = listNotes(replay.seek(stepIndexAt(steps, duration))).find((n) => n.id === id);
  expect(atEnd?.text.toString() === "version 2" && atEnd.x === 500, "replay to the end: “version 2” after the move");
  const back = listNotes(replay.seek(stepIndexAtTime(steps, t1))).find((n) => n.id === id);
  expect(back?.text.toString() === "version 1", "moving the slider back rebuilds the earlier state");
  expect(listNotes(a.doc).find((n) => n.id === id).text.toString() === "version 2", "replay does not change the live board");

  if (LOCAL) {
    for (let i = 0; i < 620; i++) {
      text.insert(text.length, i % 10 === 0 ? "\n" : ".");
      await sleep(8);
      await h(token);
    }
    await sleep(300);
    const big = await h(token);
    const rows = big.data.rows;
    expect(rows.length <= 600 && rows[0].kind === "snapshot", `compaction: ${rows.length} rows, the first is a snapshot`);
    const t = buildTimeline(rows);
    const end = listNotes(new ReplayDoc(t.steps).seek(t.steps.length - 1)).find((n) => n.id === id);
    expect(end?.text.toString() === text.toString(), "after compaction a replay to the end gives exactly the live state");
  }
  close(a);
}

async function testAi() {
  console.log("\nAI grouping (mock):");
  const room = `${ROOM}-ai`;
  const token = (await api("/api/rooms", { method: "POST", body: { name: room, password: PASSWORD } })).data.token;
  const group = (t) => api(`/api/rooms/${room}/ai/group`, { method: "POST", token: t });

  expect((await group(null)).status === 401, "without a token: 401");
  const a = client("A", room, token);
  const b = client("B", room, token);
  await Promise.all([synced(a), synced(b)]);
  addNote(a.doc, { x: 40, y: 40, author: "A", text: "the only one" });
  await waitFor(() => listNotes(b.doc).length === 1, "B sees the first note");
  const few = await group(token);
  expect(few.status === 400, `too few notes: 400 (${few.data.error})`);

  const ids = ["Fast deployments", "Good atmosphere", "Too many meetings", "No tests", "   "].map((text, i) =>
    addNote(a.doc, { x: 40 + i * 220, y: 300, author: "A", text }),
  );
  await waitFor(() => listNotes(b.doc).length === 6, "B sees 6 notes");
  await new Promise((r) => setTimeout(r, 200));
  const res = await group(token);
  const all = res.data.groups?.flatMap((g) => g.noteIds) ?? [];
  expect(res.status === 200 && res.data.model === "mock" && res.data.groups.length === 2, "suggestion: 2 topics from the mock");
  expect(all.length === 5 && new Set(all).size === 5 && !all.includes(ids[4]), "every note with text exactly once, the empty one skipped");
  expect(listNotes(b.doc).every((n) => n.column === null) && b.doc.getArray("columns").length === 0, "the suggestion alone changes nothing on the board");

  const undo = createUndoManager(a.doc);
  M.applyGrouping(a.doc, res.data.groups, res.data.summary);
  await waitFor(() => b.doc.getArray("columns").length === 2, "B sees the topic columns");
  const cols = M.listColumns(b.doc);
  expect(cols.map((c) => c.title.toString()).join("|") === "Topic A|Topic B", "columns named after the topics");
  const inA = listNotes(b.doc).filter((n) => n.column === cols[0].id).length;
  expect(inA === res.data.groups[0].noteIds.length && M.getLayout(b.doc) === "retro", `notes in columns (${inA} in “Topic A”), Retro layout`);
  expect(M.toMarkdown(b.doc, room, en.exported).includes("## Summary (AI)"), "the summary is included in the Markdown export");

  undo.undo();
  await waitFor(() => b.doc.getArray("columns").length === 0, "B sees the undo");
  expect(M.getLayout(b.doc) === "free" && !M.getAiSummary(b.doc) && listNotes(b.doc).every((n) => n.column === null), "“Undo” fully restores the previous layout");
  undo.destroy();

  const statuses = [];
  for (let i = 0; i < 5; i++) statuses.push((await group(token)).status);
  expect(statuses.join(",") === "200,200,200,200,429", `room limit: ${statuses.join(",")}`);
  const limited = await group(token);
  expect(/per hour/.test(limited.data.error ?? ""), `clear message: “${limited.data.error}”`);
  close(a);
  close(b);
}

async function testHardening() {
  console.log("\nHardening (from code review):");
  const name = `${ROOM}-race`;
  const both = await Promise.all([1, 2].map((i) => api("/api/rooms", { method: "POST", body: { name, password: PASSWORD }, ip: `10.9.0.${i}` })));
  const statuses = both.map((r) => r.status).sort().join(",");
  expect(statuses === "201,409", `two concurrent creations of the same room: ${statuses} (no 500)`);

  const long = "x".repeat(201);
  expect((await api("/api/rooms", { method: "POST", body: { name: `${ROOM}-long`, password: long } })).status === 400, "password longer than 200 characters: 400");
  expect((await api(`/api/rooms/${ROOM}/join`, { method: "POST", body: { password: long } })).status === 401, "joining with a password > 200 characters: 401 without computing PBKDF2");

  const doc = new Y.Doc();
  const id = addNote(doc, { x: 0, y: 0, author: "test", text: "color" });
  doc.getMap("notes").get(id).set("color", "url(https://example.invalid/track.png)");
  expect(listNotes(doc)[0].color === "#fff3a3", "a non-#hex color from the document does not reach the styles");
  M.setLayout(doc, "retro", COLUMNS);
  doc.getArray("columns").get(0).set("color", "red; background-image: url(x)");
  expect(M.listColumns(doc)[0].color === "#f2f2ee", "the same for the column color");
}

async function testRateLimit() {
  console.log("\nPassword attempt limit:");
  const room = `${ROOM}-limit`;
  const created = await api("/api/rooms", { method: "POST", body: { name: room, password: PASSWORD } });
  if (created.status !== 201) throw new Error(`could not create the room for the limit test: ${created.status}`);

  if (!LOCAL) {
    const statuses = [];
    for (let i = 0; i < 15; i++) statuses.push((await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: "wrong" } })).status);
    expect(statuses.slice(0, 5).every((s) => s === 401), "first attempts with a wrong password: 401");
    expect(statuses.includes(429), `limit worked: 429 on attempt ${statuses.indexOf(429) + 1} (Cloudflare counts approximately)`);
    ok("tests with fake IPs skipped on a public address");
    return;
  }

  const ip = `203.0.113.${Date.now() % 250}`;
  const statuses = [];
  for (let i = 0; i < 10; i++) statuses.push((await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: "wrong" }, ip })).status);
  expect(statuses.every((s) => s === 401), "10 wrong attempts from one IP: each 401");
  const blocked = await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: PASSWORD }, ip });
  expect(blocked.status === 429 && /Too many attempts/.test(blocked.data.error), "11th attempt from that IP: 429 (even with the correct password)");
  const otherIp = await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: PASSWORD }, ip: `${ip}9` });
  expect(otherIp.status === 200, "another IP can still enter with the correct password");

  for (let i = 0; i < 10; i++) await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: "wrong" }, ip: `198.51.100.${i}` });
  const locked = await api(`/api/rooms/${room}/join`, { method: "POST", body: { password: PASSWORD }, ip: "192.0.2.77" });
  expect(locked.status === 429 && /wrong passwords/.test(locked.data.error), "after 20 wrong passwords from different IPs the room blocks attempts for a while (429)");
}

async function testDemo() {
  console.log("\nDemo room:");
  const join = await api("/api/rooms/demo/join", { method: "POST", body: { password: DEMO_PASSWORD } });
  expect(join.status === 200, "entering the demo with the password tablica-demo");
  const bad = await api("/api/rooms/demo/join", { method: "POST", body: { password: "wrong" } });
  expect(bad.status === 401, "demo with a wrong password: 401");
  const taken = await api("/api/rooms", { method: "POST", body: { name: "demo", password: "takeover" } });
  expect(taken.status === 409, "creating your own “demo” room is impossible");

  const d = client("D", "demo", join.data.token);
  await synced(d);
  addNote(d.doc, { x: 900, y: 900, author: "Test", text: "Temporary" });
  await waitFor(() => listNotes(d.doc).some((n) => n.text.toString() === "Temporary"), "note added in the demo");
  expect((await api("/api/rooms/demo/reset", { method: "POST" })).status === 401, "“Reset demo” without a token: 401");
  const reset = await api("/api/rooms/demo/reset", { method: "POST", token: join.data.token });
  expect(reset.status === 200, "“Reset demo” with a token: 200");
  M.setLayout(d.doc, "retro", COLUMNS);
  M.setVoting(d.doc, true);
  await new Promise((r) => setTimeout(r, 300));
  const reset2 = await api("/api/rooms/demo/reset", { method: "POST", token: join.data.token });
  if (reset2.status !== 200) throw new Error("the second demo reset failed");
  await waitFor(() => listNotes(d.doc).length === 6 && !listNotes(d.doc).some((n) => n.text.toString() === "Temporary"), "demo after the reset");
  await waitFor(() => M.getLayout(d.doc) === "free" && !M.isVoting(d.doc) && M.listColumns(d.doc).length === 0, "demo without the meeting mode after the reset");
  ok("the demo reset also turns off Retro and voting");
  ok("after the reset a connected client sees the 6 sample notes at once");
  close(d);
}

async function testAwareness() {
  console.log("\nPresence (Awareness):");
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);
  const peerOf = (c, other) => c.provider.awareness.getStates().get(other.doc.clientID);

  a.provider.awareness.setLocalState({ user: { name: "Test A", color: "#e5484d" }, cursor: { x: 120, y: 80 }, reaction: null });
  await waitFor(() => peerOf(b, a)?.cursor?.x === 120, "B sees A's cursor");
  ok("B sees A's name and cursor");

  a.provider.awareness.setLocalStateField("cursor", { x: 300, y: 200 });
  await waitFor(() => peerOf(b, a)?.cursor?.x === 300, "B sees A's cursor move");
  ok("A's cursor movement reaches B");

  a.provider.awareness.setLocalStateField("reaction", { id: "r1", emoji: "🎉", x: 300, y: 200 });
  await waitFor(() => peerOf(b, a)?.reaction?.emoji === "🎉", "B sees A's reaction");
  ok("reaction 🎉 from A reaches B");

  const beforeText = b.text.toString();
  if (a.text.toString() !== beforeText) throw new Error("awareness changed the document");
  ok("presence does not change the document (Y.Doc unchanged)");

  close(a);
  await waitFor(() => peerOf(b, a) === undefined, "A disappears from B after disconnecting");
  ok("after A closes, its cursor disappears from B");
  close(b);
}

async function testNotes() {
  console.log("\nNotes (Y.Map):");
  const a = client("A");
  const b = client("B");
  await Promise.all([synced(a), synced(b)]);
  const note = (c, id) => listNotes(c.doc).find((n) => n.id === id);
  const undoA = createUndoManager(a.doc);
  undoA.captureTimeout = 0;

  const id = addNote(a.doc, { x: 100, y: 120, author: "Test A", text: "Idea" });
  await waitFor(() => note(b, id)?.text.toString() === "Idea", "B sees the new note");
  ok("a note added in A appears in B (with text and position)");

  const tb = note(b, id).text;
  b.doc.transact(() => tb.insert(tb.length, " from B"), LOCAL_ORIGIN);
  await waitFor(() => note(a, id)?.text.toString() === "Idea from B", "A sees B's text");
  ok("note text edited together (B → A)");

  moveNote(a.doc, id, 400, 300);
  await waitFor(() => note(b, id)?.x === 400 && note(b, id)?.y === 300, "B sees the move");
  ok("move from A visible in B");

  setNoteColor(b.doc, id, "#c7e3ff");
  await waitFor(() => note(a, id)?.color === "#c7e3ff", "A sees the color from B");
  ok("color change from B visible in A");

  undoA.undo();
  await waitFor(() => note(b, id)?.x === 100, "B sees A's undo");
  const nb = note(b, id);
  if (nb.color !== "#c7e3ff" || nb.text.toString() !== "Idea from B") throw new Error("A's undo touched B's changes");
  ok("undo in A reverts only its own move (B's color and text stay)");

  undoA.redo();
  await waitFor(() => note(b, id)?.x === 400, "B sees A's redo");
  ok("redo in A restores the move");

  const id2 = addNote(a.doc, { x: 600, y: 120, author: "Test A", text: "To be deleted" });
  await waitFor(() => !!note(b, id2), "B sees the second note");
  deleteNote(a.doc, id2);
  await waitFor(() => !note(b, id2), "B sees the deletion");
  ok("a note deleted in A disappears in B");
  undoA.undo();
  await waitFor(() => note(b, id2)?.text.toString() === "To be deleted", "B sees it restored");
  ok("undoing the deletion restores the note with its text in B");

  undoA.destroy();
  close(a);
  close(b);
  await new Promise((r) => setTimeout(r, 2500));
  const c = client("C");
  await synced(c);
  await waitFor(() => listNotes(c.doc).length === 2, "C sees the saved notes");
  ok("notes stay after reconnecting (saved in SQLite)");
  close(c);
}

main().then(() => process.exit(0), (e) => { console.error(`\n✗ ${e.message}`); process.exit(1); });
