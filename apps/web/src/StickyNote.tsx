import { useRef, type PointerEvent } from "react";
import { SharedTextarea } from "./SharedTextarea";
import { LOCAL_ORIGIN, NOTE_COLORS, type Note } from "./notes";
import type { Peer, Point } from "./presence";

type Props = {
  note: Note;
  autoFocus?: boolean;
  /** Pozycja w trakcie przeciągania: nasza lub cudza (z Awareness). */
  dragPos: Point | null;
  remoteDrag: boolean;
  editors: Peer[];
  toBoard: (e: PointerEvent) => Point;
  onDrag: (id: string, pos: Point | null) => void;
  onDrop: (id: string, pos: Point) => void;
  onColor: (id: string, color: string) => void;
  onDelete: (id: string) => void;
  onEditing: (id: string | null) => void;
  /** Głosowanie: liczba głosów, czy mamy tu swój głos, czy tryb głosowania jest włączony. */
  votes: number;
  myVote: boolean;
  voting: boolean;
  onVote: (id: string) => void;
};

export function StickyNote({ note, autoFocus, dragPos, remoteDrag, editors, toBoard, onDrag, onDrop, onColor, onDelete, onEditing, votes, myVote, voting, onVote }: Props) {
  const grab = useRef<{ dx: number; dy: number; pos: Point } | null>(null);
  const pos = dragPos ?? note;
  const editor = editors[0];

  const onPointerDown = (e: PointerEvent<HTMLDivElement>) => {
    if ((e.target as HTMLElement).closest("button")) return;
    const p = toBoard(e);
    grab.current = { dx: p.x - note.x, dy: p.y - note.y, pos: { x: note.x, y: note.y } };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      /* wskaźnik już nieaktywny — przeciąganie zadziała bez przechwycenia */
    }
    e.preventDefault();
  };
  const onPointerMove = (e: PointerEvent<HTMLDivElement>) => {
    if (!grab.current) return;
    const p = toBoard(e);
    const next = { x: Math.max(0, p.x - grab.current.dx), y: Math.max(0, p.y - grab.current.dy) };
    grab.current.pos = next;
    onDrag(note.id, next);
  };
  const onPointerUp = () => {
    if (!grab.current) return;
    const { pos: end } = grab.current;
    grab.current = null;
    if (end.x !== note.x || end.y !== note.y) onDrop(note.id, end);
    else onDrag(note.id, null);
  };

  return (
    <div
      className={`note${dragPos && !remoteDrag ? " note-dragging" : ""}${remoteDrag ? " note-remote-drag" : ""}${voting ? " note-voting" : ""}${myVote ? " note-my-vote" : ""}`}
      data-testid="note"
      style={{
        transform: `translate(${pos.x}px, ${pos.y}px)`,
        background: note.color,
        zIndex: dragPos ? 10_000 : note.z,
        outlineColor: editor?.user.color,
      }}
      data-editing={editor ? "true" : undefined}
    >
      <div className="note-head" onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={onPointerUp} onPointerCancel={onPointerUp} title="Przeciągnij, aby przesunąć">
        <div className="note-colors">
          {NOTE_COLORS.map((c) => (
            <button key={c} type="button" className={`swatch${c === note.color ? " swatch-on" : ""}`} style={{ background: c }} onClick={() => onColor(note.id, c)} aria-label="Zmień kolor" />
          ))}
        </div>
        <button type="button" className="note-delete" onClick={() => onDelete(note.id)} aria-label="Usuń karteczkę" title="Usuń">
          ×
        </button>
      </div>
      <SharedTextarea
        text={note.text}
        origin={LOCAL_ORIGIN}
        className="note-text"
        placeholder="Pomysł…"
        autoFocus={autoFocus}
        onFocus={() => onEditing(note.id)}
        onBlur={() => onEditing(null)}
        readOnly={voting}
      />
      {voting && (
        <button type="button" className="vote-overlay" onClick={() => onVote(note.id)} data-testid="vote" aria-label={myVote ? "Cofnij swój głos" : "Zagłosuj na tę karteczkę"} title={myVote ? "Kliknij, aby cofnąć głos" : "Kliknij, aby zagłosować"} />
      )}
      {votes > 0 && (
        <span className={`vote-badge${myVote ? " vote-badge-mine" : ""}`} data-testid="vote-count" title={`${votes} ${votes === 1 ? "głos" : "głosy"}`}>
          {"●".repeat(Math.min(votes, 5))}{votes > 5 ? "+" : ""} {votes}
        </span>
      )}
      {editor && (
        <span className="note-editor" style={{ background: editor.user.color }}>
          edytuje: {editors.map((p) => p.user.name).join(", ")}
        </span>
      )}
    </div>
  );
}
