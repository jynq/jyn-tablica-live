import { useState } from "react";
import type * as Y from "yjs";
import { aiGroup, type AiProposal } from "./api";
import { useText } from "./language";
import { applyGrouping, clearAiSummary, getAiSummary } from "./meeting";
import { listNotes } from "./notes";
import { useYValue } from "./useY";

export type AiGrouping = ReturnType<typeof useAiGrouping>;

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

export function AiPanel({ doc, ai }: { doc: Y.Doc; ai: AiGrouping }) {
  const { ai: text } = useText();
  const summary = useYValue([doc.getMap("meta")], () => getAiSummary(doc));
  const { error, proposal } = ai;

  if (proposal) {
    const texts = new Map(listNotes(doc).map((n) => [n.id, n.text.toString()]));
    return (
      <section className="panel ai-proposal" aria-label={text.label} data-testid="ai-proposal">
        <div className="ai-head">
          <strong>{text.title}</strong>
          <span className="muted">
            {text.topics(proposal.groups.length)} · {proposal.model}
            {proposal.roomLeft !== undefined && ` · ${text.left(proposal.roomLeft)}`}
          </span>
        </div>
        {proposal.summary && <p>{proposal.summary}</p>}
        <div className="ai-groups">
          {proposal.groups.map((g, i) => (
            <section key={i} className="ai-group-card">
              <h4>{g.title} <span className="muted">{g.noteIds.length}</span></h4>
              <ul>{g.noteIds.map((id) => <li key={id}>{(texts.get(id) ?? text.removed).slice(0, 90)}</li>)}</ul>
            </section>
          ))}
        </div>
        <div className="ai-actions">
          <span className="muted">{text.hint}</span>
          <button type="button" className="btn" onClick={ai.reject} data-testid="ai-reject">{text.reject}</button>
          <button type="button" className="btn btn-primary" onClick={ai.apply} data-testid="ai-apply">{text.apply}</button>
        </div>
      </section>
    );
  }

  return (
    <>
      {error && (
        <div className="panel panel-error" role="alert" data-testid="ai-error">
          <p>{error}</p>
          <button type="button" className="btn btn-small" onClick={ai.dismissError}>{text.close}</button>
        </div>
      )}
      {summary && ai.showSummary && (
        <div className="panel" data-testid="ai-summary">
          <p><strong>{text.summary}</strong> {summary}</p>
          <button type="button" className="btn btn-small" onClick={ai.hideSummary}>{text.hide}</button>
          <button type="button" className="btn btn-small" onClick={() => clearAiSummary(doc)} title={text.removeHint}>{text.remove}</button>
        </div>
      )}
    </>
  );
}
