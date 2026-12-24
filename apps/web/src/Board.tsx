import { forwardRef, useEffect, useMemo, useState, type MouseEvent, type PointerEvent, type ReactNode } from "react";
import type * as Y from "yjs";
import { StickyNote } from "./StickyNote";
import { addNote, deleteNote, getNotes, listNotes, moveNote, NOTE_MIN_HEIGHT, NOTE_WIDTH, setNoteColor } from "./notes";
import { throttle, type Awareness, type Peer, type Point, setPresence } from "./presence";

type Props = {
  doc: Y.Doc;
  awareness: Awareness;
  peers: Peer[];
  author: string;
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
  { doc, awareness, peers, author, toBoard, onPointerMove, onPointerLeave, focusId, onAdded, children },
  ref,
) {
  const [notes, setNotes] = useState(() => listNotes(doc));
  const [localDrag, setLocalDrag] = useState<{ id: string; pos: Point } | null>(null);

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
    moveNote(doc, id, pos.x, pos.y); // do Y.Doc dopiero po puszczeniu
    setLocalDrag(null);
    sendDrag(null);
  };

  const onDoubleClick = (e: MouseEvent<HTMLDivElement>) => {
    if (e.target !== e.currentTarget) return;
    const p = toBoard(e);
    onAdded(addNote(doc, { x: p.x - NOTE_WIDTH / 2, y: p.y - 20, author }));
  };

  const remoteDrags = new Map<string, Point>();
  const editorsByNote = new Map<string, Peer[]>();
  for (const peer of peers) {
    if (peer.drag) remoteDrags.set(peer.drag.id, { x: peer.drag.x, y: peer.drag.y });
    if (peer.editing) editorsByNote.set(peer.editing, [...(editorsByNote.get(peer.editing) ?? []), peer]);
  }

  return (
    <div className="board-area" ref={ref} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave} onDoubleClick={onDoubleClick} data-testid="board">
      {notes.length === 0 && (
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
          />
        );
      })}
      {children}
    </div>
  );
});
