import { useState, type FormEvent } from "react";
import { createRoom, joinRoom } from "./api";
import { Brand } from "./Brand";
import { DEMO_PASSWORD, DEMO_ROOM, ROOM_ID, roomFromInput } from "./room";

const go = (room: string) => window.location.assign(`/r/${room}`);

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (e: FormEvent, fn: () => Promise<void>) => {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      await fn();
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return { busy, error, run };
}

function DemoCard() {
  const { busy, error, run } = useSubmit();
  return (
    <form className="card card-demo" onSubmit={(e) => run(e, async () => { await joinRoom(DEMO_ROOM, DEMO_PASSWORD); go(DEMO_ROOM); })}>
      <h2>Pokój demo</h2>
      <p>
        Otwarty dla każdego, kto ogląda apkę. Hasło: <code data-testid="demo-password">{DEMO_PASSWORD}</code>
      </p>
      <p className="muted">Otwórz go w dwóch kartach albo na telefonie i patrz, jak wszystko się synchronizuje.</p>
      <button type="submit" className="primary" disabled={busy}>{busy ? "Wchodzę…" : "Wejdź"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function NewRoomCard() {
  const { busy, error, run } = useSubmit();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const slug = name.trim().toLowerCase().replace(/\s+/g, "-");
  return (
    <form className="card" onSubmit={(e) => run(e, async () => { await createRoom(slug, password); go(slug); })}>
      <h2>Nowy pokój</h2>
      <label>
        Nazwa
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="np. retro-zespolu" required maxLength={40} autoComplete="off" />
      </label>
      {name && !ROOM_ID.test(slug) && <p className="muted">Tylko małe litery, cyfry i myślniki.</p>}
      <label>
        Hasło
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={4} required autoComplete="new-password" />
      </label>
      <p className="muted">Hasło przekaż osobom, które mają dołączyć.</p>
      <button type="submit" className="primary" disabled={busy || !ROOM_ID.test(slug)}>{busy ? "Zakładam…" : "Załóż pokój"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

function JoinCard() {
  const { busy, error, run } = useSubmit();
  const [link, setLink] = useState("");
  const [password, setPassword] = useState("");
  const room = roomFromInput(link);
  return (
    <form className="card" onSubmit={(e) => run(e, async () => { if (!room) throw new Error("Podaj link albo nazwę pokoju."); await joinRoom(room, password); go(room); })}>
      <h2>Dołącz do pokoju</h2>
      <label>
        Link albo nazwa pokoju
        <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="https://…/r/retro-zespolu" required autoComplete="off" />
      </label>
      <label>
        Hasło
        <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoComplete="current-password" />
      </label>
      <button type="submit" disabled={busy}>{busy ? "Sprawdzam…" : "Dołącz"}</button>
      {error && <p className="error" role="alert">{error}</p>}
    </form>
  );
}

export function Home() {
  return (
    <main className="home">
      <header className="home-head">
        <Brand />
        <h1>Tablica Live</h1>
        <p>Wspólna tablica z karteczkami do retrospektyw i burz mózgów. Kilka osób naraz, kursory na żywo, bez zakładania kont.</p>
      </header>
      <div className="cards">
        <DemoCard />
        <NewRoomCard />
        <JoinCard />
      </div>
    </main>
  );
}

export function JoinRoom({ room, onJoined, notice }: { room: string; onJoined: () => void; notice?: string }) {
  const { busy, error, run } = useSubmit();
  const isDemo = room === DEMO_ROOM;
  const [password, setPassword] = useState(isDemo ? DEMO_PASSWORD : "");
  return (
    <main className="home">
      <header className="home-head join-head">
        <Brand />
      </header>
      <form className="card card-join" onSubmit={(e) => run(e, async () => { await joinRoom(room, password); onJoined(); })}>
        <h2>Pokój <code>{room}</code></h2>
        {notice && <p className="muted">{notice}</p>}
        {isDemo && <p>To pokój demo, hasło jest jawne: <code>{DEMO_PASSWORD}</code></p>}
        <label>
          Hasło
          <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="current-password" />
        </label>
        <button type="submit" className="primary" disabled={busy}>{busy ? "Sprawdzam…" : "Wejdź"}</button>
        {error && <p className="error" role="alert">{error}</p>}
        <p className="muted"><a href="/">← Strona główna</a></p>
      </form>
    </main>
  );
}
