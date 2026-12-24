import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent, type PointerEvent } from "react";
import useYProvider from "y-partyserver/react";
import * as Y from "yjs";
import { DEMO_ROOM } from "./room";
import { checkSession, resetDemo } from "./api";
import { Board } from "./Board";
import { addNote, createUndoManager, NOTE_WIDTH } from "./notes";
import { getParticipantId, loadUser, saveUser, type User } from "./identity";
import { MeetingBar } from "./MeetingBar";
import { columnAt } from "./meeting";
import { REACTIONS, setPresence, throttle, usePeers, type Point, type Reaction } from "./presence";
import { Cursors } from "./Cursors";
import { FlyingReactions, useFlyingReactions } from "./Reactions";
import { PresenceBar } from "./PresenceBar";
import { ShareDialog } from "./ShareDialog";
import { Replay } from "./Replay";

const CURSOR_INTERVAL_MS = 50;

type Props = {
  room: string;
  token: string;
  /** Serwer odrzucił token (wygasł albo zmienił się sekret) — wracamy do ekranu hasła. */
  onExpired: () => void;
};

export function Room({ room, token, onExpired }: Props) {
  // useState, nie useMemo: Fast Refresh przelicza useMemo przy edycji pliku i dawałby nowy, pusty dokument,
  // podczas gdy provider (też w useState) trzymałby stary.
  const [doc] = useState(() => new Y.Doc());
  const provider = useYProvider({ party: "tablica", room, doc, options: { params: { token } } });
  const awareness = provider.awareness;
  const [status, setStatus] = useState<string>("connecting");
  const [me, setMe] = useState<User>(loadUser);
  const participant = useMemo(getParticipantId, []);
  const [ownReaction, setOwnReaction] = useState<Reaction | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const lastPoint = useRef<Point | null>(null);
  const peers = usePeers(awareness);
  const flying = useFlyingReactions(peers, ownReaction);

  useEffect(() => {
    let checking = false;
    const onStatus = (e: { status: string }) => setStatus(e.status);
    // Po każdym zamknięciu połączenia (także odrzuconym na starcie, gdy status zostaje
    // „connecting”) sprawdzamy, czy serwer nie odrzuca tokenu — wtedy ponawianie nic nie da.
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

  const [sharing, setSharing] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const exitReplay = useCallback(() => setReplaying(false), []);

  const clearDemo = async () => {
    if (!window.confirm("Przywrócić pokój demo do stanu początkowego? Zniknie wszystko, co dodano, u wszystkich osób.")) return;
    try {
      await resetDemo(token);
    } catch (err) {
      window.alert(err instanceof Error ? err.message : String(err));
    }
  };

  useEffect(() => {
    setPresence(awareness, { user: me, cursor: null, reaction: null, drag: null, editing: null });
  }, [awareness, me]);

  // Przy zamknięciu karty od razu kasujemy swój stan, żeby kursor znikł u innych.
  useEffect(() => {
    const bye = () => awareness.setLocalState(null);
    window.addEventListener("pagehide", bye);
    return () => window.removeEventListener("pagehide", bye);
  }, [awareness]);

  const sendCursor = useMemo(
    () => throttle((cursor: Point | null) => setPresence(awareness, { cursor }), CURSOR_INTERVAL_MS),
    [awareness],
  );

  // UndoManager tworzymy w efekcie (a nie w useMemo), bo StrictMode
  // odpala cleanup między dwoma montowaniami i zniszczyłby współdzieloną instancję.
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

  // Cmd/Ctrl+Z i Cmd/Ctrl+Shift+Z (oraz Ctrl+Y) cofają tylko nasze zmiany — także w polu karteczki.
  useEffect(() => {
    if (!undo) return;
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
  }, [undo]);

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
      const board = boardRef.current!;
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

  // Klawisze 1–6 wysyłają reakcję, o ile nie piszemy w polu tekstowym.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement;
      if (t.closest("textarea, input, [contenteditable]") || e.metaKey || e.ctrlKey || e.altKey) return;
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
    <main className="app">
      <header>
        <h1><a href="/" className="home-link">Tablica Live</a></h1>
        <span className="room">pokój: <code>{room}</code></span>
        <span className={`status status-${status}`} data-testid="status">
          {status === "connected" ? "połączono" : status === "connecting" ? "łączenie…" : "rozłączono"}
        </span>
        <PresenceBar me={me} peers={peers} onReact={react} onRename={rename} />
      </header>
      {replaying ? (
        <Replay room={room} token={token} onExit={exitReplay} />
      ) : (
      <>
      <div className="toolbar">
        <button type="button" className="primary" onClick={addAtCenter} data-testid="add-note">+ Karteczka</button>
        <button type="button" onClick={() => undo?.undo()} disabled={!history.canUndo} title="Cofnij swoją zmianę (⌘Z / Ctrl+Z)">↶ Cofnij</button>
        <button type="button" onClick={() => undo?.redo()} disabled={!history.canRedo} title="Ponów (⇧⌘Z / Ctrl+Y)">↷ Ponów</button>
        <button type="button" onClick={() => setReplaying(true)} data-testid="replay-open" title="Zobacz, jak powstawała tablica">⏪ Odtwórz</button>
        <button type="button" onClick={() => setSharing(true)} data-testid="share" title="Kod QR i link do pokoju">Udostępnij</button>
        {room === DEMO_ROOM && (
          <button type="button" onClick={clearDemo} data-testid="reset-demo" title="Przywróć przykładowe karteczki">Wyczyść demo</button>
        )}
        <span className="hint" title="Dwuklik dodaje karteczkę, przeciągasz za pasek u góry. Klawisze 1–6 wysyłają reakcję.">
          Dwuklik dodaje karteczkę · klawisze 1–6 to reakcje
        </span>
      </div>
      <MeetingBar doc={doc} room={room} participant={participant} token={token} />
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
      <ShareDialog room={room} open={sharing} onClose={() => setSharing(false)} />
    </main>
  );
}
