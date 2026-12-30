import { useCallback, useState } from "react";
import { clearSession, getSession } from "./api";
import { Home, JoinRoom } from "./Home";
import { useText } from "./language";
import { Room } from "./RoomView";
import { roomFromPath } from "./room";

export function App() {
  const room = roomFromPath(window.location.pathname);
  const [session, setSession] = useState(() => (room ? getSession(room) : null));
  const text = useText();
  const [expired, setExpired] = useState(false);

  const onExpired = useCallback(() => {
    if (!room) return;
    clearSession(room);
    setExpired(true);
    setSession(null);
  }, [room]);

  if (!room) return <Home />;
  if (!session) return <JoinRoom room={room} notice={expired ? text.sessionExpired : undefined} onJoined={() => setSession(getSession(room))} />;
  return <Room key={session.token} room={room} token={session.token} onExpired={onExpired} />;
}
