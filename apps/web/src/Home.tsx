import { useState, type FormEvent } from "react";
import { createRoom, joinRoom } from "./api";
import { Brand } from "./Brand";
import { loadUser } from "./identity";
import { initials, personColor } from "./People";
import { DEMO_PASSWORD, DEMO_ROOM, roomFromInput } from "./room";
import { ThemeToggle } from "./ThemeToggle";

const go = (room: string) => window.location.assign(`/r/${room}`);

function useSubmit() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = async (fn: () => Promise<void>) => {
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

const SAMPLE_PEOPLE = [
  { name: "Bystry Lis", color: "#e5484d", activity: "pisze na karteczce" },
  { name: "Cicha Sowa", color: "#12a594", activity: "ogląda tablicę" },
];

export function Home() {
  const demo = useSubmit();
  const form = useSubmit();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [me] = useState(loadUser);
  const busy = demo.busy || form.busy;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    // Enter submits with the first button, so joining is the default action.
    const create = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "new";
    void form.run(async () => {
      const room = roomFromInput(name.trim().replace(/\s+/g, "-"));
      if (!room) throw new Error("Nazwa pokoju może mieć małe litery bez polskich znaków, cyfry i myślniki (do 40 znaków).");
      await (create ? createRoom(room, password) : joinRoom(room, password));
      go(room);
    });
  };

  return (
    <main className="home">
      <header className="home-head"><Brand /><ThemeToggle /></header>
      <form className="home-form" onSubmit={onSubmit}>
        <p className="home-product"><strong>Tablica Live</strong> Wspólne karteczki do retrospektyw i burz mózgów. Kursory na żywo, bez zakładania kont.</p>
        <h1>Kto dziś przy tablicy?</h1>
        <div className="home-fields">
          <label>Nazwa pokoju albo link<input value={name} onChange={(e) => setName(e.target.value)} placeholder="np. retro-zespolu" required autoComplete="off" /></label>
          <label>Hasło<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={4} required autoComplete="current-password" /></label>
          <button type="submit" value="join" className="btn btn-primary" disabled={busy}>Dołącz</button>
          <button type="submit" value="new" className="btn" disabled={busy}>Załóż nowy</button>
        </div>
        {form.error ? <p className="error" role="alert">{form.error}</p> : <p className="muted">Zakładasz pokój? Wymyśl hasło i przekaż je osobom, które mają dołączyć.</p>}
      </form>
      <div className="home-people">
        <button type="button" className="home-demo" disabled={busy} onClick={() => demo.run(async () => { await joinRoom(DEMO_ROOM, DEMO_PASSWORD); go(DEMO_ROOM); })}>
          <strong>{demo.busy ? "Wchodzę…" : "Wejdź do pokoju demo"}</strong>
          <span>Otwarty dla każdego. Hasło: <code data-testid="demo-password">{DEMO_PASSWORD}</code></span>
          {demo.error && <span role="alert">{demo.error}</span>}
        </button>
        {SAMPLE_PEOPLE.map((p) => <div key={p.name} className="home-person" style={personColor(p.color)} aria-hidden><i>{initials(p.name)}</i><b>{p.name}</b><span>{p.activity}</span></div>)}
        <div className="home-person" style={personColor(me.color)}><i aria-hidden>{initials(me.name)}</i><b>{me.name}</b><span>to Ty</span></div>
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
      <header className="home-head"><Brand /><ThemeToggle /></header>
      <form className="home-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await joinRoom(room, password); onJoined(); }); }}>
        <p className="home-product">Wchodzisz do pokoju</p>
        <h1>{room}</h1>
        <div className="home-fields home-fields-join">
          <label>Hasło<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="current-password" /></label>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? "Sprawdzam…" : "Wejdź"}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && !error && <p className="muted">{notice}</p>}
        {isDemo && <p>To pokój demo, hasło jest jawne: <code>{DEMO_PASSWORD}</code></p>}
        <p><a href="/">Strona główna</a></p>
      </form>
    </main>
  );
}
