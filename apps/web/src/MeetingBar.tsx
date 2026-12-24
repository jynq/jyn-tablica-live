import { useState } from "react";
import type * as Y from "yjs";
import { clearVotes, getLayout, isVoting, myVotes, setLayout, setVoting, sortByVotes, voteCounts, votesPerPerson, type Layout } from "./meeting";
import { copyMarkdown, downloadMarkdown, downloadPng } from "./exportBoard";
import { Timer } from "./Timer";
import { AiGroup } from "./AiGroup";
import { useYValue } from "./useY";

/** Pasek trybu spotkania: układ, głosowanie kropkami, minutnik i eksport. */
export function MeetingBar({ doc, room, participant, token }: { doc: Y.Doc; room: string; participant: string; token: string }) {
  const s = useYValue([doc.getMap("meta"), doc.getMap("votes"), doc.getMap("notes")], () => ({
    layout: getLayout(doc),
    voting: isVoting(doc),
    perPerson: votesPerPerson(doc),
    used: myVotes(doc, participant).size,
    total: [...voteCounts(doc).values()].reduce((a, b) => a + b, 0),
  }));
  const [copied, setCopied] = useState<string | null>(null);
  const flash = (msg: string) => {
    setCopied(msg);
    setTimeout(() => setCopied(null), 1800);
  };

  return (
    <div className="meeting-bar">
      <label className="field">
        Układ
        <select value={s.layout} onChange={(e) => setLayout(doc, e.target.value as Layout)} data-testid="layout">
          <option value="free">Wolna tablica</option>
          <option value="retro">Kolumny (Retro)</option>
        </select>
      </label>

      <div className={`voting${s.voting ? " voting-on" : ""}`}>
        <button type="button" onClick={() => setVoting(doc, !s.voting)} data-testid="voting-toggle" aria-pressed={s.voting}>
          {s.voting ? "Zakończ głosowanie" : "🗳 Głosowanie"}
        </button>
        {s.voting && (
          <>
            <span className="votes-left" data-testid="votes-left">
              Twoje głosy: <strong>{s.perPerson - s.used}</strong> z {s.perPerson}
            </span>
            <select value={s.perPerson} onChange={(e) => setVoting(doc, true, Number(e.target.value))} aria-label="Głosów na osobę" title="Głosów na osobę">
              {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
                <option key={n} value={n}>{n} na osobę</option>
              ))}
            </select>
          </>
        )}
        {s.total > 0 && (
          <>
            <button type="button" onClick={() => sortByVotes(doc)} title="Ułóż karteczki od najwięcej głosów (da się cofnąć)" data-testid="sort-votes">↧ Ułóż wg głosów</button>
            <button type="button" onClick={() => window.confirm("Usunąć wszystkie głosy u wszystkich?") && clearVotes(doc)} title="Usuń wszystkie głosy">Wyczyść głosy</button>
          </>
        )}
      </div>

      <Timer doc={doc} />

      <AiGroup doc={doc} room={room} token={token} />

      <div className="export">
        <span>Eksport:</span>
        <button type="button" onClick={async () => flash((await copyMarkdown(doc, room)) ? "Skopiowano Markdown ✓" : "Nie udało się skopiować")} data-testid="export-md-copy">Kopiuj MD</button>
        <button type="button" onClick={() => downloadMarkdown(doc, room)} title="Pobierz plik .md">.md</button>
        <button type="button" onClick={() => downloadPng(doc, room)} title="Pobierz obraz tablicy" data-testid="export-png">PNG</button>
        {copied && <span className="copied">{copied}</span>}
      </div>
    </div>
  );
}
