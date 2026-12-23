import { useEffect, useMemo, useState } from "react";
import useYProvider from "y-partyserver/react";
import * as Y from "yjs";
import { roomFromPath } from "./room";
import { SharedTextarea } from "./SharedTextarea";

/** Host Workera, gdy strona stoi gdzie indziej (GitHub Pages); domyślnie własny host. */
const SYNC_HOST = import.meta.env.VITE_SYNC_HOST || window.location.host;

export function App() {
  const room = useMemo(() => roomFromPath(window.location.pathname), []);
  const doc = useMemo(() => new Y.Doc(), []);
  const provider = useYProvider({ host: SYNC_HOST, party: "tablica", room, doc });
  const [status, setStatus] = useState<string>("connecting");

  useEffect(() => {
    const onStatus = (e: { status: string }) => setStatus(e.status);
    provider.on("status", onStatus);
    return () => provider.off("status", onStatus);
  }, [provider]);

  return (
    <main className="app">
      <header>
        <h1>Tablica Live</h1>
        <span className="room">pokój: <code>{room}</code></span>
        <span className={`status status-${status}`} data-testid="status">
          {status === "connected" ? "połączono" : status === "connecting" ? "łączenie…" : "rozłączono"}
        </span>
      </header>
      <p className="hint">
        Otwórz tę stronę w drugiej karcie i pisz — tekst synchronizuje się na żywo.
      </p>
      <SharedTextarea text={doc.getText("notatka")} />
    </main>
  );
}
