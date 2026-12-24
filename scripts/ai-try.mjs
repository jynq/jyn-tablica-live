// Ręczna próba PRAWDZIWEGO grupowania przez Workers AI na lokalnym workerze (8787).
// Zużywa darmowy limit konta, więc nie jest częścią test:sync. Wymaga AI_MOCK=0 w apps/worker/.dev.vars.
//   node scripts/ai-try.mjs <nowy-pokój> retro|burza
import YProvider from "y-partyserver/provider";
import * as Y from "yjs";
import { addNote, listNotes } from "../apps/web/src/notes.ts";

const SETS = {
  retro: ["Szybkie code review w tym sprincie", "Za dużo spotkań w środy", "Świetna współpraca z zespołem QA", "Brak testów e2e dla płatności",
    "Deploy na produkcję trwa 40 minut", "Nowy onboarding był bardzo pomocny", "Niejasne priorytety od product ownera", "Flaky testy w CI blokują merge",
    "Fajna atmosfera na daily", "Dokumentacja API jest nieaktualna", "Wprowadzić feature flagi", "Ograniczyć spotkania do 30 minut"],
  burza: ["Aplikacja do wspólnych zakupów", "Tryb offline", "Integracja z kalendarzem Google", "Powiadomienia push o zmianach",
    "Ciemny motyw", "Eksport listy do PDF", "Dzielenie kosztów między osoby", "Sugestie produktów na podstawie historii", "Widżet na ekran główny"],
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
console.log(`status ${res.status} w ${Date.now() - t0} ms, model ${res.data.model}`);
if (res.status !== 200) console.log(res.data);
else {
  for (const g of res.data.groups) console.log(`\n## ${g.title}\n` + g.noteIds.map((id) => "  - " + byId.get(id)).join("\n"));
  console.log("\nPodsumowanie:", res.data.summary, "\nusage:", JSON.stringify(res.data.usage));
}
provider.destroy();
process.exit(0);
