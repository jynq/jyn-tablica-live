import { useState } from "react";
import type * as Y from "yjs";
import { aiGroup, type AiProposal } from "./api";
import { applyGrouping, clearAiSummary, getAiSummary } from "./meeting";
import { listNotes } from "./notes";
import { useYValue } from "./useY";

export type AiGrouping = ReturnType<typeof useAiGrouping>;

/** AI proposes topics and a summary; the board changes only on "Zastosuj", as one undoable step. */
export function useAiGrouping(doc: Y.Doc, room: string, token: string) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AiProposal | null>(null);
  const [showSummary, setShowSummary] = useState(true);

  const ask = async () => {
    setBusy(true);
    setError(null);
    try {
      setProposal(await aiGroup(room, token));
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    } finally {
      setBusy(false);
    }
  };
  const apply = () => {
    if (!proposal) return;
    applyGrouping(doc, proposal.groups, proposal.summary);
    setShowSummary(true);
    setProposal(null);
  };
  return {
    busy, error, proposal, showSummary, ask, apply,
    reject: () => setProposal(null),
    hideSummary: () => setShowSummary(false),
    dismissError: () => setError(null),
  };
}

/** Sits above the board in the layout, so it never covers column headings. */
export function AiPanel({ doc, ai }: { doc: Y.Doc; ai: AiGrouping }) {
  const summary = useYValue([doc.getMap("meta")], () => getAiSummary(doc));
  const { error, proposal } = ai;

  if (proposal) {
    const texts = new Map(listNotes(doc).map((n) => [n.id, n.text.toString()]));
    return (
      <section className="panel ai-proposal" aria-label="Propozycja grupowania" data-testid="ai-proposal">
        <div className="ai-head">
          <strong>Propozycja AI</strong>
          <span className="muted">
            Tematy: {proposal.groups.length} · {proposal.model}
            {proposal.roomLeft !== undefined && ` · zostało ${proposal.roomLeft} w tej godzinie`}
          </span>
        </div>
        {proposal.summary && <p>{proposal.summary}</p>}
        <div className="ai-groups">
          {proposal.groups.map((g, i) => (
            <section key={i} className="ai-group-card">
              <h4>{g.title} <span className="muted">{g.noteIds.length}</span></h4>
              <ul>{g.noteIds.map((id) => <li key={id}>{(texts.get(id) ?? "(usunięta)").slice(0, 90)}</li>)}</ul>
            </section>
          ))}
        </div>
        <div className="ai-actions">
          <span className="muted">Karteczki trafią do kolumn tematów. „Cofnij” przywróci poprzedni układ.</span>
          <button type="button" className="btn" onClick={ai.reject} data-testid="ai-reject">Odrzuć</button>
          <button type="button" className="btn btn-primary" onClick={ai.apply} data-testid="ai-apply">Zastosuj</button>
        </div>
      </section>
    );
  }

  return (
    <>
      {error && (
        <div className="panel panel-error" role="alert" data-testid="ai-error">
          <p>{error}</p>
          <button type="button" className="btn btn-small" onClick={ai.dismissError}>Zamknij</button>
        </div>
      )}
      {summary && ai.showSummary && (
        <div className="panel" data-testid="ai-summary">
          <p><strong>Podsumowanie (AI)</strong> {summary}</p>
          <button type="button" className="btn btn-small" onClick={ai.hideSummary}>Schowaj</button>
          <button type="button" className="btn btn-small" onClick={() => clearAiSummary(doc)} title="Usuń podsumowanie u wszystkich">Usuń</button>
        </div>
      )}
    </>
  );
}
