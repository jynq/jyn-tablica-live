import { forwardRef, useEffect, useMemo, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type * as Y from "yjs";
import { StickyNote } from "./StickyNote";
import { addNote, deleteNote, getNotes, listNotes, moveNote, NOTE_MIN_HEIGHT, NOTE_WIDTH, setNoteColor } from "./notes";
import { throttle, type Awareness, type Peer, type Point, setPresence } from "./presence";
import { COL_HEADER, columnAt, columnNoteX, getLayout, isVoting, listColumns, myVotes, toggleVote, voteCounts, type Column } from "./meeting";
import { Columns } from "./Columns";
import { useYValue } from "./useY";

type Props = {
  doc: Y.Doc;
  awareness: Awareness;
  peers: Peer[];
  author: string;
  /** Stały id uczestnika do głosów. */
  participant: string;
  toBoard: (e: PointerEvent | MouseEvent) => Point;
  onPointerMove: (e: PointerEvent) => void;
  onPointerLeave: () => void;
  /** Karteczka, którą właśnie dodaliśmy — dostaje fokus, żeby od razu pisać. */
  focusId: string | null;
  onAdded: (id: string) => void;
  children?: ReactNode;
};

/** Plansza z karteczkami. Re-render tylko przy zmianach struktury/pozycji, nie przy pisaniu. */
export const Board = forwardRef<HTMLDivElement, Props>(function Board(
  { doc, awareness, peers, author, participant, toBoard, onPointerMove, onPointerLeave, focusId, onAdded, children },
  ref,
) {
  const [notes, setNotes] = useState(() => listNotes(doc));
  const [localDrag, setLocalDrag] = useState<{ id: string; pos: Point } | null>(null);
  const metaTypes = [doc.getMap("meta"), doc.getArray("columns"), doc.getMap("votes"), doc.getMap("notes")];
  const board = useYValue(metaTypes, () => ({
    layout: getLayout(doc),
    columns: listColumns(doc),
    voting: isVoting(doc),
    counts: voteCounts(doc),
    mine: myVotes(doc, participant),
  }));

  useEffect(() => {
    const map = getNotes(doc);
    const update = (events: Y.YEvent<any>[]) => {
      // Zmiany samego tekstu obsługuje SharedTextarea — pomijamy je tutaj.
      if (events.some((ev) => ev.target === map || ev.target.parent === map)) setNotes(listNotes(doc));
    };
    setNotes(listNotes(doc));
    map.observeDeep(update);
    return () => map.unobserveDeep(update);
  }, [doc]);

  // Pozycja w trakcie przeciągania idzie tylko przez Awareness (najwyżej co 50 ms).
  const sendDrag = useMemo(
    () => throttle((drag: { id: string; x: number; y: number } | null) => setPresence(awareness, { drag }), 50),
    [awareness],
  );

  const onDrag = (id: string, pos: Point | null) => {
    setLocalDrag(pos ? { id, pos } : null);
    sendDrag(pos ? { id, ...pos } : null);
  };
  const onDrop = (id: string, pos: Point) => {
    // do Y.Doc dopiero po puszczeniu; w Retro karteczka przypina się do kolumny pod jej środkiem
    const column = board.layout === "retro" ? columnAt(doc, pos.x + NOTE_WIDTH / 2, pos.y + 40) : undefined;
    const col = column ? board.columns.find((c) => c.id === column) : undefined;
    moveNote(doc, id, col ? columnNoteX(col) : pos.x, pos.y, column); // w kolumnie: wyrównanie do jej środka
    setLocalDrag(null);
    sendDrag(null);
  };

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const p = toBoard(e);
    const x = p.x - NOTE_WIDTH / 2;
    const y = p.y - 20;
    onAdded(addNote(doc, { x, y, author, column: columnAt(doc, x + NOTE_WIDTH / 2, y + 40) }));
  };

  // „+” w nagłówku kolumny: nowa karteczka pod ostatnią w tej kolumnie.
  const addToColumn = (col: Column) => {
    const inCol = notes.filter((n) => n.column === col.id);
    const y = inCol.length ? Math.max(...inCol.map((n) => n.y)) + 180 : col.y + COL_HEADER + 8;
    onAdded(addNote(doc, { x: columnNoteX(col), y, author, column: col.id }));
  };

  const perColumn = new Map<string, number>();
  for (const n of notes) if (n.column) perColumn.set(n.column, (perColumn.get(n.column) ?? 0) + 1);

  const remoteDrags = new Map<string, Point>();
  const editorsByNote = new Map<string, Peer[]>();
  for (const peer of peers) {
    if (peer.drag) remoteDrags.set(peer.drag.id, { x: peer.drag.x, y: peer.drag.y });
    if (peer.editing) editorsByNote.set(peer.editing, [...(editorsByNote.get(peer.editing) ?? []), peer]);
  }

  return (
    <div className="board-area" ref={ref} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} onDoubleClick={onDoubleClick} data-testid="board" data-layout={board.layout}>
      {board.layout === "retro" && <Columns columns={board.columns} counts={perColumn} onAdd={addToColumn} />}
      {notes.length === 0 && board.layout === "free" && (
        <div className="board-empty" style={{ minHeight: NOTE_MIN_HEIGHT }}>
          Kliknij dwukrotnie w dowolnym miejscu albo użyj „+ Karteczka”, żeby dodać pierwszą karteczkę.
        </div>
      )}
      {notes.map((n) => {
        const own = localDrag?.id === n.id ? localDrag.pos : null;
        const remote = remoteDrags.get(n.id) ?? null;
        return (
          <StickyNote
            key={n.id}
            note={n}
            autoFocus={n.id === focusId}
            dragPos={own ?? remote}
            remoteDrag={!own && !!remote}
            editors={editorsByNote.get(n.id) ?? []}
            toBoard={toBoard}
            onDrag={onDrag}
            onDrop={onDrop}
            onColor={(id, c) => setNoteColor(doc, id, c)}
            onDelete={(id) => deleteNote(doc, id)}
            onEditing={(editing) => setPresence(awareness, { editing })}
            votes={board.counts.get(n.id) ?? 0}
            myVote={board.mine.has(n.id)}
            voting={board.voting}
            onVote={(id) => toggleVote(doc, id, participant)}
          />
        );
      })}
      {children}
    </div>
  );
});
