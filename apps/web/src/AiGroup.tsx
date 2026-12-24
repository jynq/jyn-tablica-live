import { useState } from "react";
import type * as Y from "yjs";
import { aiGroup, type AiProposal } from "./api";
import { applyGrouping, clearAiSummary, getAiSummary } from "./meeting";
import { listNotes } from "./notes";
import { useYValue } from "./useY";

/**
 * „✨ Pogrupuj”: AI proponuje tematy i podsumowanie, a tablica zmienia się
 * dopiero po „Zastosuj” (jedna zmiana, którą „Cofnij” odwraca w całości).
 */
export function AiGroup({ doc, room, token }: { doc: Y.Doc; room: string; token: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<AiProposal | null>(null);
  const summary = useYValue([doc.getMap("meta")], () => getAiSummary(doc));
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

  const texts = new Map(listNotes(doc).map((n) => [n.id, n.text.toString()]));

  return (
    <>
      <button type="button" onClick={ask} disabled={busy} data-testid="ai-group" title="AI proponuje tematy i podsumowanie; nic się nie zmienia, dopóki nie klikniesz „Zastosuj”">
        {busy ? "Grupuję…" : "✨ Pogrupuj"}
      </button>
      {error && <span className="ai-error" role="alert" data-testid="ai-error">{error}</span>}

      {summary && showSummary && !proposal && (
        <div className="ai-summary" data-testid="ai-summary">
          <strong>Podsumowanie (AI)</strong> {summary}
          <button type="button" className="ai-x" onClick={() => setShowSummary(false)} title="Schowaj" aria-label="Schowaj podsumowanie">–</button>
          <button type="button" className="ai-x" onClick={() => clearAiSummary(doc)} title="Usuń podsumowanie u wszystkich" aria-label="Usuń podsumowanie">✕</button>
        </div>
      )}

      {proposal && (
        <div className="ai-proposal" role="dialog" aria-label="Propozycja grupowania" data-testid="ai-proposal">
          <div className="ai-proposal-head">
            <strong>Propozycja AI</strong>
            <span className="muted">
              {proposal.groups.length} tematy · {proposal.model}
              {proposal.roomLeft !== undefined && ` · zostało ${proposal.roomLeft} w tej godzinie`}
            </span>
          </div>
          {proposal.summary && <p className="ai-proposal-summary">{proposal.summary}</p>}
          <div className="ai-groups">
            {proposal.groups.map((g, i) => (
              <section key={i} className="ai-group-card">
                <h4>{g.title} <span className="muted">{g.noteIds.length}</span></h4>
                <ul>
                  {g.noteIds.map((id) => (
                    <li key={id}>{(texts.get(id) ?? "(usunięta)").slice(0, 90)}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="ai-actions">
            <span className="muted">Zastosuj ułoży karteczki w kolumny tematów — „Cofnij” przywróci poprzedni układ.</span>
            <button type="button" onClick={() => setProposal(null)} data-testid="ai-reject">Odrzuć</button>
            <button
              type="button"
              className="primary"
              data-testid="ai-apply"
              onClick={() => {
                applyGrouping(doc, proposal.groups, proposal.summary);
                setShowSummary(true);
                setProposal(null);
              }}
            >
              Zastosuj
            </button>
          </div>
        </div>
      )}
    </>
  );
}
