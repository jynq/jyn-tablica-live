import { useEffect, useRef, type ReactNode } from "react";
import type * as Y from "yjs";
import type { AiGrouping } from "./AiGroup";
import { copyMarkdown, downloadMarkdown, downloadPng } from "./exportBoard";
import { Icon, type IconName } from "./Icon";
import { LANGUAGES, type Language } from "./i18n";
import { setLanguage, useLanguage, useText } from "./language";
import { clearVotes, getLayout, isVoting, myVotes, setLayout, setVoting, sortByVotes, voteCounts, votesPerPerson } from "./meeting";
import { useYValue } from "./useY";

type ToolProps = { icon: IconName; label: string; title?: string; onClick: () => void; disabled?: boolean; pressed?: boolean; primary?: boolean; testId?: string };

function Tool({ icon, label, title, onClick, disabled, pressed, primary, testId }: ToolProps) {
  return (
    <button type="button" className={`tool${primary ? " tool-primary" : ""}`} onClick={onClick} disabled={disabled} aria-pressed={pressed} title={title} data-testid={testId}>
      <Icon name={icon} />
      {label}
    </button>
  );
}

function Menu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Not onBlur: Safari does not focus clicked buttons.
    const onDown = (e: PointerEvent) => {
      if (ref.current?.open && !ref.current.contains(e.target as Node)) ref.current.open = false;
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && ref.current?.open) ref.current.open = false;
    };
    document.addEventListener("pointerdown", onDown);
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("pointerdown", onDown);
      document.removeEventListener("keydown", onKey);
    };
  }, []);
  return (
    <details className="menu" ref={ref}>
      <summary className="tool" data-testid="more"><Icon name="more" />{label}</summary>
      <div className="menu-body" onClick={(e) => { if ((e.target as HTMLElement).closest("button")) ref.current!.open = false; }}>
        {children}
      </div>
    </details>
  );
}

type Props = {
  doc: Y.Doc;
  room: string;
  participant: string;
  history: { canUndo: boolean; canRedo: boolean };
  ai: AiGrouping;
  onAdd: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onReplay: () => void;
  onClearDemo?: () => void;
  onNotice: (message: string) => void;
};

export function Toolbar({ doc, room, participant, history, ai, onAdd, onUndo, onRedo, onReplay, onClearDemo, onNotice }: Props) {
  const language = useLanguage();
  const { language: languageLabel, tools: text, board } = useText();
  const s = useYValue([doc.getMap("meta"), doc.getMap("votes"), doc.getMap("notes")], () => ({
    retro: getLayout(doc) === "retro",
    voting: isVoting(doc),
    perPerson: votesPerPerson(doc),
    used: myVotes(doc, participant).size,
    total: [...voteCounts(doc).values()].reduce((a, b) => a + b, 0),
  }));

  return (
    <nav className="tools" aria-label={text.label}>
      <Tool icon="plus" label={text.note} title={text.noteHint} onClick={onAdd} primary testId="add-note" />
      <Tool icon="undo" label={text.undo} title={text.undoHint} onClick={onUndo} disabled={!history.canUndo} />
      <Tool icon="redo" label={text.redo} title={text.redoHint} onClick={onRedo} disabled={!history.canRedo} />
      <Tool icon="columns" label={text.columns} title={s.retro ? text.toFree : text.toColumns} onClick={() => setLayout(doc, s.retro ? "free" : "retro", board.retroColumns)} pressed={s.retro} testId="layout" />
      <Tool
        icon="vote"
        label={s.voting ? text.votes(s.perPerson - s.used, s.perPerson) : text.vote}
        title={s.voting ? text.endVoting : text.startVoting}
        onClick={() => setVoting(doc, !s.voting)}
        pressed={s.voting}
        testId="voting-toggle"
      />
      <Tool icon="group" label={ai.busy ? text.grouping : text.group} title={text.groupHint} onClick={ai.ask} disabled={ai.busy} testId="ai-group" />
      <Tool icon="history" label={text.history} title={text.historyHint} onClick={onReplay} testId="replay-open" />
      <Menu label={text.more}>
        <label className="menu-field">
          {text.votesPerPerson}
          <select value={s.perPerson} onChange={(e) => setVoting(doc, s.voting, Number(e.target.value))}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        <label className="menu-field">
          {languageLabel}
          <select value={language} onChange={(e) => setLanguage(e.target.value as Language)} data-testid="language">
            {LANGUAGES.map((code) => <option key={code} value={code}>{code.toUpperCase()}</option>)}
          </select>
        </label>
        {s.total > 0 && <button type="button" onClick={() => sortByVotes(doc)} title={text.sortHint} data-testid="sort-votes">{text.sortByVotes}</button>}
        {s.total > 0 && <button type="button" onClick={() => window.confirm(text.confirmClearVotes) && clearVotes(doc)}>{text.clearVotes}</button>}
        <button type="button" onClick={async () => onNotice((await copyMarkdown(doc, room)) ? text.copied : text.copyFailed)} data-testid="export-md-copy">{text.copyMarkdown}</button>
        <button type="button" onClick={() => downloadMarkdown(doc, room)}>{text.downloadMarkdown}</button>
        <button type="button" onClick={() => downloadPng(doc, room)} data-testid="export-png">{text.downloadPng}</button>
        {onClearDemo && <button type="button" onClick={onClearDemo} data-testid="reset-demo">{text.resetDemo}</button>}
      </Menu>
    </nav>
  );
}
