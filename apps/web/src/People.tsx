import type { CSSProperties } from "react";
import { Icon } from "./Icon";
import type { User } from "./identity";
import { REACTIONS, type Peer } from "./presence";

export const initials = (name: string) => name.split(" ").map((w) => w[0]).join("").slice(0, 2);
export const personColor = (color: string) => ({ "--p": color }) as CSSProperties;

const activity = (p: Peer) => (p.editing ? "pisze na karteczce" : p.drag ? "przesuwa karteczkę" : p.cursor ? "ogląda tablicę" : "poza tablicą");

type Props = {
  me: User;
  participant: string;
  peers: Peer[];
  onReact: (emoji: string) => void;
  onRename: () => void;
  onShare: () => void;
};

/** Everyone in the room as a tile with what they are doing right now. */
export function People({ me, participant, peers, onReact, onRename, onShare }: Props) {
  return (
    <section className="people" aria-label="Osoby w pokoju" data-testid="people">
      <div className="person person-me" style={personColor(me.color)}>
        <button type="button" className="person-name" onClick={onRename} title="Zmień swoje imię"><i>{initials(me.name)}</i><b>{me.name}</b></button>
        <div className="reactions" role="toolbar" aria-label="Reakcje">
          {REACTIONS.map((e, i) => <button key={e} type="button" onClick={() => onReact(e)} title={`Reakcja (klawisz ${i + 1})`}>{e}</button>)}
        </div>
      </div>
      {peers.map((p) => (
        <div key={p.clientId} className={`person${p.editing ? " person-busy" : ""}`} style={personColor(p.user.color)}>
          <i>{initials(p.user.name)}</i>
          <b>{p.user.name}</b>
          <span>{p.participant === participant ? "to Ty, w innej karcie" : activity(p)}</span>
        </div>
      ))}
      <button type="button" className="person person-invite" onClick={onShare} data-testid="share"><Icon name="share" /><b>Zaproś</b><span>kod QR albo link</span></button>
    </section>
  );
}
