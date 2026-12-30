import YProvider from "y-partyserver/provider";
import * as Y from "yjs";
import { addNote, listNotes } from "../apps/web/src/notes.ts";

const SETS = {
  retro: ["Fast code reviews this sprint", "Too many meetings on Wednesdays", "Great cooperation with the QA team", "No e2e tests for payments",
    "Deploying to production takes 40 minutes", "The new onboarding was very helpful", "Unclear priorities from the product owner", "Flaky CI tests block merging",
    "Nice atmosphere at the daily", "The API documentation is outdated", "Introduce feature flags", "Limit meetings to 30 minutes"],
  ideas: ["App for shared shopping", "Offline mode", "Google Calendar integration", "Push notifications about changes",
    "Dark theme", "Export the list to PDF", "Splitting costs between people", "Product suggestions based on history", "Home screen widget"],
};
const [, , room, setName] = process.argv;
const B = "http://localhost:8787";
const post = (p, body, token) => fetch(B + p, { method: "POST", headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined }).then(async (r) => ({ status: r.status, data: await r.json() }));
const token = (await post("/api/rooms", { name: room, password: "ai-test-1234" })).data.token;
const doc = new Y.Doc();
const provider = new YProvider("localhost:8787", room, doc, { party: "tablica", disableBc: true, params: { token } });
await new Promise((r) => provider.on("sync", (s) => s && r()));
const texts = SETS[setName];
texts.forEach((text, i) => addNote(doc, { x: 40 + (i % 4) * 220, y: 40 + Math.floor(i / 4) * 200, author: "test", text }));
await new Promise((r) => setTimeout(r, 1500));
const t0 = Date.now();
const res = await post(`/api/rooms/${room}/ai/group`, null, token);
const byId = new Map(listNotes(doc).map((n) => [n.id, n.text.toString()]));
console.log(`status ${res.status} in ${Date.now() - t0} ms, model ${res.data.model}`);
if (res.status !== 200) console.log(res.data);
else {
  for (const g of res.data.groups) console.log(`\n## ${g.title}\n` + g.noteIds.map((id) => "  - " + byId.get(id)).join("\n"));
  console.log("\nSummary:", res.data.summary, "\nusage:", JSON.stringify(res.data.usage));
}
provider.destroy();
process.exit(0);
