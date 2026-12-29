import type { CSSProperties } from "react";
import { type Column } from "./meeting";
import { SharedTextarea } from "./SharedTextarea";
import { LOCAL_ORIGIN } from "./notes";

export function Columns({ columns, counts, onAdd }: { columns: Column[]; counts: Map<string, number>; onAdd: (col: Column) => void }) {
  return (
    <>
      {columns.map((c) => (
        <section key={c.id} className="column" style={{ left: c.x, top: c.y, width: c.w, height: c.h, "--c": c.color } as CSSProperties} data-testid="column">
          <header className="column-head">
            <SharedTextarea text={c.title} origin={LOCAL_ORIGIN} className="column-title" placeholder="Nazwa kolumny" singleLine />
            <span className="column-count" title="Karteczek w kolumnie">{counts.get(c.id) ?? 0}</span>
            <button type="button" className="column-add" onClick={() => onAdd(c)} title="Dodaj karteczkę do tej kolumny" aria-label="Dodaj karteczkę do kolumny">+</button>
          </header>
        </section>
      ))}
    </>
  );
}
