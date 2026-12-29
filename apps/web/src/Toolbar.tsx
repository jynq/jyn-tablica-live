import { useEffect, useRef, type ReactNode } from "react";
import type * as Y from "yjs";
import type { AiGrouping } from "./AiGroup";
import { copyMarkdown, downloadMarkdown, downloadPng } from "./exportBoard";
import { Icon, type IconName } from "./Icon";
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

/** Closes on an outside press, on Escape and after picking an item. */
function Menu({ label, children }: { label: string; children: ReactNode }) {
  const ref = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    // Not onBlur: Safari does not focus clicked buttons, so blur would close the menu before the click lands.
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
  /** Only in the demo room. */
  onClearDemo?: () => void;
  onNotice: (message: string) => void;
};

export function Toolbar({ doc, room, participant, history, ai, onAdd, onUndo, onRedo, onReplay, onClearDemo, onNotice }: Props) {
  const s = useYValue([doc.getMap("meta"), doc.getMap("votes"), doc.getMap("notes")], () => ({
    retro: getLayout(doc) === "retro",
    voting: isVoting(doc),
    perPerson: votesPerPerson(doc),
    used: myVotes(doc, participant).size,
    total: [...voteCounts(doc).values()].reduce((a, b) => a + b, 0),
  }));

  return (
    <nav className="tools" aria-label="Narzędzia">
      <Tool icon="plus" label="Karteczka" title="Dodaj karteczkę. Dwuklik na tablicy też ją dodaje" onClick={onAdd} primary testId="add-note" />
      <Tool icon="undo" label="Cofnij" title="Cofnij swoją zmianę (⌘Z / Ctrl+Z)" onClick={onUndo} disabled={!history.canUndo} />
      <Tool icon="redo" label="Ponów" title="Ponów (⇧⌘Z / Ctrl+Y)" onClick={onRedo} disabled={!history.canRedo} />
      <Tool icon="columns" label="Kolumny" title={s.retro ? "Wróć do wolnej tablicy" : "Podziel tablicę na kolumny"} onClick={() => setLayout(doc, s.retro ? "free" : "retro")} pressed={s.retro} testId="layout" />
      <Tool
        icon="vote"
        label={s.voting ? `Głosy ${s.perPerson - s.used}/${s.perPerson}` : "Głosuj"}
        title={s.voting ? "Tyle głosów Ci zostało. Kliknij, aby zakończyć głosowanie" : "Zacznij głosowanie"}
        onClick={() => setVoting(doc, !s.voting)}
        pressed={s.voting}
        testId="voting-toggle"
      />
      <Tool icon="group" label={ai.busy ? "Grupuję…" : "Pogrupuj"} title="AI proponuje tematy i podsumowanie. Nic się nie zmienia, dopóki nie klikniesz „Zastosuj”" onClick={ai.ask} disabled={ai.busy} testId="ai-group" />
      <Tool icon="history" label="Historia" title="Zobacz, jak powstawała tablica" onClick={onReplay} testId="replay-open" />
      <Menu label="Więcej">
        <label className="menu-field">
          Głosów na osobę
          <select value={s.perPerson} onChange={(e) => setVoting(doc, s.voting, Number(e.target.value))}>
            {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => <option key={n} value={n}>{n}</option>)}
          </select>
        </label>
        {s.total > 0 && <button type="button" onClick={() => sortByVotes(doc)} title="Da się cofnąć" data-testid="sort-votes">Ułóż według głosów</button>}
        {s.total > 0 && <button type="button" onClick={() => window.confirm("Usunąć wszystkie głosy u wszystkich?") && clearVotes(doc)}>Wyczyść głosy</button>}
        <button type="button" onClick={async () => onNotice((await copyMarkdown(doc, room)) ? "Skopiowano Markdown" : "Nie udało się skopiować")} data-testid="export-md-copy">Kopiuj jako Markdown</button>
        <button type="button" onClick={() => downloadMarkdown(doc, room)}>Pobierz plik .md</button>
        <button type="button" onClick={() => downloadPng(doc, room)} data-testid="export-png">Pobierz obraz PNG</button>
        {onClearDemo && <button type="button" onClick={onClearDemo} data-testid="reset-demo">Wyczyść demo</button>}
      </Menu>
    </nav>
  );
}
