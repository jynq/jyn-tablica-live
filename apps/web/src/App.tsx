import { useCallback, useEffect, useMemo, useRef, useState, type PointerEvent } from "react";
import useYProvider from "y-partyserver/react";
import * as Y from "yjs";
import { roomFromPath } from "./room";
import { SharedTextarea } from "./SharedTextarea";
import { loadUser, saveUser, type User } from "./identity";
import { REACTIONS, setPresence, throttle, usePeers, type Point, type Reaction } from "./presence";
import { Cursors } from "./Cursors";
import { FlyingReactions, useFlyingReactions } from "./Reactions";
import { PresenceBar } from "./PresenceBar";

const CURSOR_INTERVAL_MS = 50;

export function App() {
  const room = useMemo(() => roomFromPath(window.location.pathname), []);
  const doc = useMemo(() => new Y.Doc(), []);
  const provider = useYProvider({ party: "tablica", room, doc });
  const awareness = provider.awareness;
  const [status, setStatus] = useState<string>("connecting");
  const [me, setMe] = useState<User>(loadUser);
  const [ownReaction, setOwnReaction] = useState<Reaction | null>(null);
  const boardRef = useRef<HTMLDivElement>(null);
  const lastPoint = useRef<Point | null>(null);
  const peers = usePeers(awareness);
  const flying = useFlyingReactions(peers, ownReaction);

  useEffect(() => {
    const onStatus = (e: { status: string }) => setStatus(e.status);
    provider.on("status", onStatus);
    return () => provider.off("status", onStatus);
  }, [provider]);

  useEffect(() => {
    setPresence(awareness, { user: me, cursor: null, reaction: null });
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

  const toBoard = (e: PointerEvent): Point => {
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
        <h1>Tablica Live</h1>
        <span className="room">pokój: <code>{room}</code></span>
        <span className={`status status-${status}`} data-testid="status">
          {status === "connected" ? "połączono" : status === "connecting" ? "łączenie…" : "rozłączono"}
        </span>
        <PresenceBar me={me} peers={peers} onReact={react} onRename={rename} />
      </header>
      <p className="hint">
        Otwórz tę stronę w drugiej karcie: zobaczysz kursory innych osób. Klawisze 1–6 wysyłają reakcję.
      </p>
      <div className="viewport">
        <div className="board-area" ref={boardRef} onPointerMove={onPointerMove} onPointerLeave={onPointerLeave}>
          <SharedTextarea text={doc.getText("notatka")} />
          <FlyingReactions items={flying} />
          <Cursors peers={peers} />
        </div>
      </div>
    </main>
  );
}
