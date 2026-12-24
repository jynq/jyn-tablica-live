import type { User } from "./identity";
import { REACTIONS, type Peer } from "./presence";

function Avatar({ user, me }: { user: User; me?: boolean }) {
  const initials = user.name.split(" ").map((w) => w[0]).join("").slice(0, 2);
  return (
    <span className={`avatar${me ? " avatar-me" : ""}`} style={{ background: user.color }} title={me ? `${user.name} (Ty)` : user.name}>
      {initials}
    </span>
  );
}

export function PresenceBar({ me, peers, onReact, onRename }: { me: User; peers: Peer[]; onReact: (emoji: string) => void; onRename: () => void }) {
  return (
    <div className="presence-bar">
      <div className="reaction-bar" role="toolbar" aria-label="Reakcje">
        {REACTIONS.map((e, i) => (
          <button key={e} type="button" onClick={() => onReact(e)} title={`Reakcja (klawisz ${i + 1})`}>
            {e}
          </button>
        ))}
      </div>
      <div className="avatars" data-testid="avatars">
        {peers.map((p) => (
          <Avatar key={p.clientId} user={p.user} />
        ))}
        <button type="button" className="avatar-button" onClick={onRename} title="Zmień swoje imię">
          <Avatar user={me} me />
        </button>
      </div>
    </div>
  );
}
