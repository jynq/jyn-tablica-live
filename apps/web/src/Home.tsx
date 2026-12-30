import { useState, type FormEvent, type ReactNode } from "react";
import { version } from "../../../package.json";
import { createRoom, joinRoom } from "./api";
import { Brand } from "./Brand";
import { loadUser } from "./identity";
import { getText, useText } from "./language";
import { LanguageSwitch } from "./LanguageSwitch";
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

const YEAR = new Date().getFullYear();
const SAMPLE_PEOPLE = [
  { color: "#e5484d", activity: "writing" },
  { color: "#12a594", activity: "watching" },
] as const;

function Page({ children }: { children: ReactNode }) {
  const text = useText();
  return (
    <main className="home">
      <header className="home-head"><Brand /><div className="home-options"><LanguageSwitch /><ThemeToggle /></div></header>
      {children}
      <footer className="home-foot">© {YEAR} Łukasz Filip Jyn. {text.rights} v{version}</footer>
    </main>
  );
}

export function Home() {
  const text = useText();
  const demo = useSubmit();
  const form = useSubmit();
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [me] = useState(loadUser);
  const busy = demo.busy || form.busy;

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    const create = (e.nativeEvent as SubmitEvent).submitter?.getAttribute("value") === "new";
    void form.run(async () => {
      const room = roomFromInput(name.trim().replace(/\s+/g, "-"));
      if (!room) throw new Error(getText().home.badName);
      await (create ? createRoom(room, password) : joinRoom(room, password));
      go(room);
    });
  };

  return (
    <Page>
      <form className="home-form" onSubmit={onSubmit}>
        <p className="home-product"><strong>Tablica Live</strong> {text.home.product}</p>
        <h1>{text.home.question}</h1>
        <div className="home-fields">
          <label>{text.home.room}<input value={name} onChange={(e) => setName(e.target.value)} placeholder={text.home.roomExample} required autoComplete="off" /></label>
          <label>{text.home.password}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} minLength={4} required autoComplete="current-password" /></label>
          <button type="submit" value="join" className="btn btn-primary" disabled={busy}>{text.home.join}</button>
          <button type="submit" value="new" className="btn" disabled={busy}>{text.home.create}</button>
        </div>
        {form.error ? <p className="error" role="alert">{form.error}</p> : <p className="muted">{text.home.passwordHint}</p>}
      </form>
      <div className="home-people">
        <button type="button" className="home-demo" disabled={busy} onClick={() => demo.run(async () => { await joinRoom(DEMO_ROOM, DEMO_PASSWORD); go(DEMO_ROOM); })}>
          <strong>{demo.busy ? text.home.enteringDemo : text.home.enterDemo}</strong>
          <span>{text.home.openToAll} <code data-testid="demo-password">{DEMO_PASSWORD}</code></span>
          {demo.error && <span role="alert">{demo.error}</span>}
        </button>
        {SAMPLE_PEOPLE.map((p, i) => {
          const name = text.home.samplePeople[i];
          return <div key={p.color} className="home-person" style={personColor(p.color)} aria-hidden><i>{initials(name)}</i><b>{name}</b><span>{text.people[p.activity]}</span></div>;
        })}
        <div className="home-person" style={personColor(me.color)}><i aria-hidden>{initials(me.name)}</i><b>{me.name}</b><span>{text.home.you}</span></div>
      </div>
    </Page>
  );
}

export function JoinRoom({ room, onJoined, notice }: { room: string; onJoined: () => void; notice?: string }) {
  const text = useText();
  const { busy, error, run } = useSubmit();
  const isDemo = room === DEMO_ROOM;
  const [password, setPassword] = useState(isDemo ? DEMO_PASSWORD : "");
  return (
    <Page>
      <form className="home-form" onSubmit={(e) => { e.preventDefault(); void run(async () => { await joinRoom(room, password); onJoined(); }); }}>
        <p className="home-product">{text.home.entering}</p>
        <h1>{room}</h1>
        <div className="home-fields home-fields-join">
          <label>{text.home.password}<input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required autoFocus autoComplete="current-password" /></label>
          <button type="submit" className="btn btn-primary" disabled={busy}>{busy ? text.home.checking : text.home.enter}</button>
        </div>
        {error && <p className="error" role="alert">{error}</p>}
        {notice && !error && <p className="muted">{notice}</p>}
        {isDemo && <p>{text.home.demoPassword} <code>{DEMO_PASSWORD}</code></p>}
        <p><a href="/">{text.home.homePage}</a></p>
      </form>
    </Page>
  );
}
