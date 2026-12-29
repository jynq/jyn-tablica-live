import { useCallback, useEffect, useMemo, useRef, useState, type CSSProperties, type MouseEvent, type PointerEvent } from "react";
import useYProvider from "y-partyserver/react";
import * as Y from "yjs";
import { DEMO_ROOM } from "./room";
import { checkSession, resetDemo } from "./api";
import { Board } from "./Board";
import { addNote, createUndoManager, NOTE_WIDTH } from "./notes";
import { getParticipantId, loadUser, saveUser, type User } from "./identity";
import { columnAt } from "./meeting";
import { REACTIONS, setPresence, throttle, usePeers, type Point, type Reaction } from "./presence";
import { Cursors } from "./Cursors";
import { FlyingReactions, useFlyingReactions } from "./Reactions";
import { People } from "./People";
import { AiPanel, useAiGrouping } from "./AiGroup";
import { ThemeToggle } from "./ThemeToggle";
import { Timer } from "./Timer";
import { Toolbar } from "./Toolbar";
import { ShareDialog } from "./ShareDialog";
import { Replay } from "./Replay";
import { Brand } from "./Brand";

const CURSOR_INTERVAL_MS = 50;

type Props = {
  room: string;
  token: string;
  /** The server rejected the token; go back to the password screen. */
  onExpired: () => void;
};

export function Room({ room, token, onExpired }: Props) {
  // useState rather than useMemo: Fast Refresh recomputes memos and would swap in an empty document.
  const [doc] = useState(() => new Y.Doc());
  const provider = useYProvider({ party: "tablica", room, doc, options: { params: { token } } });
  const awareness = provider.awareness;
  const [status, setStatus] = useState<string>("connecting");
  const [me, setMe] = useState<User>(loadUser);
  const participant = useMemo(getParticipantId, []);
  const [ownReaction, setOwnReaction] = useState<Reaction | null>(null);
  const [sharing, setSharing] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const ai = useAiGrouping(doc, room, token);
  const [notice, setNotice] = useState<string | null>(null);
  useEffect(() => {
    if (!notice) return;
    const id = setTimeout(() => setNotice(null), 2000);
    return () => clearTimeout(id);
  }, [notice]);
  const exitReplay = useCallback(() => setReplaying(false), []);
  const boardRef = useRef<HTMLDivElement>(null);
  const lastPoint = useRef<Point | null>(null);
  const peers = usePeers(awareness);
  const flying = useFlyingReactions(peers, ownReaction);

  useEffect(() => {
    let checking = false;
    const onStatus = (e: { status: string }) => setStatus(e.status);
    // A socket rejected at startup never reports "disconnected", so check the token on every close.
    const onClose = async () => {
      if (checking) return;
      checking = true;
      if ((await checkSession(room, token)) === false) onExpired();
      checking = false;
    };
    provider.on("status", onStatus);
    provider.on("connection-close", onClose);
    return () => {
      provider.off("status", onStatus);
      provider.off("connection-close", onClose);
    };
  }, [provider, room, token, onExpired]);


  const clearDemo = async () => {
    if (!window.confirm("Przywrócić pokój demo do stanu początkowego? Zniknie wszystko, co dodano, u wszystkich osób.")) return;
    try {
      await resetDemo(token);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    setPresence(awareness, { user: me, cursor: null, reaction: null, drag: null, editing: null, participant });
  }, [awareness, me, participant]);

  // Clear our state on tab close so the cursor disappears for others immediately.
  useEffect(() => {
    const bye = () => awareness.setLocalState(null);
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [awareness]);

  const sendCursor = useMemo(
    () => throttle((cursor: Point | null) => setPresence(awareness, { cursor }), CURSOR_INTERVAL_MS),
    [awareness],
  );

  // Created in an effect: StrictMode runs cleanup between its two mounts and would destroy a memoized instance.
  const [undo, setUndo] = useState<Y.UndoManager | null>(null);
  const [history, setHistory] = useState({ canUndo: false, canRedo: false });
  useEffect(() => {
    const u = createUndoManager(doc);
    const update = () => setHistory({ canUndo: u.canUndo(), canRedo: u.canRedo() });
    u.on("stack-item-added", update);
    u.on("stack-item-popped", update);
    u.on("stack-cleared", update);
    setUndo(u);
    update();
    return () => u.destroy();
  }, [doc]);

  useEffect(() => {
    if (!undo || replaying) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.metaKey || e.ctrlKey) || e.altKey) return;
      const key = e.key.toLowerCase();
      if (key === "z" && !e.shiftKey) undo.undo();
      else if ((key === "z" && e.shiftKey) || key === "y") undo.redo();
      else return;
      e.preventDefault();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [undo, replaying]);

  const [focusId, setFocusId] = useState<string | null>(null);
  const addAtCenter = () => {
    const vp = boardRef.current!.parentElement!;
    const jitter = () => Math.round((Math.random() - 0.5) * 60);
    const x = vp.scrollLeft + vp.clientWidth / 2 - NOTE_WIDTH / 2 + jitter();
    const y = vp.scrollTop + vp.clientHeight / 2 - 80 + jitter();
    const id = addNote(doc, { x, y, author: me.name, column: columnAt(doc, x + NOTE_WIDTH / 2, y + 40) });
    setFocusId(id);
  };

  const toBoard = (e: PointerEvent | MouseEvent): Point => {
    const rect = boardRef.current!.getBoundingClientRect();
    return { x: Math.round(e.clientX - rect.left), y: Math.round(e.clientY - rect.top) };
  };

  const onPointerMove = (e: PointerEvent) => {
    const p = toBoard(e);
    lastPoint.current = p;
    sendCursor(p);
  };
  const onPointerLeave = () => {
    lastPoint.current = null;
    sendCursor(null);
  };

  const react = useCallback(
    (emoji: string) => {
      const board = boardRef.current;
      if (!board) return;
      const at = lastPoint.current ?? {
        x: Math.round(board.parentElement!.scrollLeft + board.parentElement!.clientWidth / 2),
        y: Math.round(board.parentElement!.scrollTop + board.parentElement!.clientHeight / 2),
      };
      const reaction = { id: `${awareness.clientID}-${Date.now()}`, emoji, x: at.x, y: at.y };
      setOwnReaction(reaction);
      setPresence(awareness, { reaction });
    },
    [awareness],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("textarea, input, select, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
      const i = Number(e.key) - 1;
      if (i >= 0 && i < REACTIONS.length) react(REACTIONS[i]);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [react]);

  const rename = () => {
    const name = window.prompt("Jak mają Cię widzieć inni?", me.name)?.trim();
    if (name) {
      const next = { ...me, name: name.slice(0, 24) };
      saveUser(next);
      setMe(next);
    }
  };

  return (
    <main className={`room${replaying ? " room-replay" : ""}`} style={{ "--me": me.color } as CSSProperties}>
      <header className="room-head">
        <Brand />
        <h1><a href="/" title="Strona główna">{room}</a></h1>
        <span className={`status status-${status}`} data-testid="status">
          {status === "connected" ? "połączono" : status === "connecting" ? "łączenie…" : "rozłączono"}
        </span>
        <Timer doc={doc} />
        <ThemeToggle />
      </header>

      {!replaying && (
        <Toolbar
          doc={doc}
          room={room}
          participant={participant}
          history={history}
          ai={ai}
          onAdd={addAtCenter}
          onUndo={() => undo?.undo()}
          onRedo={() => undo?.redo()}
          onReplay={() => setReplaying(true)}
          onClearDemo={room === DEMO_ROOM ? clearDemo : undefined}
          onNotice={setNotice}
        />
      )}

      <section className="stage">
        {replaying ? (
          <Replay room={room} token={token} onExit={exitReplay} />
        ) : (
          <>
            <AiPanel doc={doc} ai={ai} />
            <div className="viewport">
              <Board
                ref={boardRef}
                doc={doc}
                awareness={awareness}
                peers={peers}
                author={me.name}
                participant={participant}
                toBoard={toBoard}
                onPointerMove={onPointerMove}
                onPointerLeave={onPointerLeave}
                focusId={focusId}
                onAdded={setFocusId}
              >
                <FlyingReactions items={flying} />
                <Cursors peers={peers} />
              </Board>
            </div>
          </>
        )}
        <p className="notice" role="status">{notice}</p>
      </section>

      <People me={me} participant={participant} peers={peers} onReact={react} onRename={rename} onShare={() => setSharing(true)} />
      <ShareDialog room={room} open={sharing} onClose={() => setSharing(false)} />
    </main>
  );
}
