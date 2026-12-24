import { useCallback, useState } from "react";
import { clearSession, getSession } from "./api";
import { Home, JoinRoom } from "./Home";
import { Room } from "./RoomView";
import { roomFromPath } from "./room";

/** Strona główna pod "/", pokój pod /r/:id — do pokoju tylko z ważnym tokenem. */
export function App() {
  const room = roomFromPath(window.location.pathname);
  const [session, setSession] = useState(() => (room ? getSession(room) : null));
  const [notice, setNotice] = useState<string | undefined>();

  const onExpired = useCallback(() => {
    if (!room) return;
    clearSession(room);
    setNotice("Sesja wygasła albo hasło się zmieniło. Wpisz hasło ponownie.");
    setSession(null);
  }, [room]);

  if (!room) return <Home />;
  if (!session) return <JoinRoom room={room} notice={notice} onJoined={() => setSession(getSession(room))} />;
  return <Room key={session.token} room={room} token={session.token} onExpired={onExpired} />;
}
