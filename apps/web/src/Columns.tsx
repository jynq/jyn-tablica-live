import type { CSSProperties } from "react";
import { useText } from "./language";
import { type Column } from "./meeting";
import { SharedTextarea } from "./SharedTextarea";
import { LOCAL_ORIGIN } from "./notes";

export function Columns({ columns, counts, onAdd }: { columns: Column[]; counts: Map<string, number>; onAdd: (col: Column) => void }) {
  const { board: text } = useText();
  return (
    <>
      {columns.map((c) => (
        <section key={c.id} className="column" style={{ left: c.x, top: c.y, width: c.w, height: c.h, "--c": c.color } as CSSProperties} data-testid="column">
          <header className="column-head">
            <SharedTextarea text={c.title} origin={LOCAL_ORIGIN} className="column-title" placeholder={text.columnName} singleLine />
            <span className="column-count" title={text.notesInColumn}>{counts.get(c.id) ?? 0}</span>
            <button type="button" className="column-add" onClick={() => onAdd(c)} title={text.addToColumn} aria-label={text.addToColumn}>+</button>
          </header>
        </section>
      ))}
    </>
  );
}
