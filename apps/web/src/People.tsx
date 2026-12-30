import type { CSSProperties } from "react";
import { Icon } from "./Icon";
import type { User } from "./identity";
import { useText } from "./language";
import { REACTIONS, type Peer } from "./presence";

export const initials = (name: string) => name.split(" ").map((w) => w[0]).join("").slice(0, 2);
export const personColor = (color: string) => ({ "--p": color }) as CSSProperties;

const activity = (p: Peer) => (p.editing ? "writing" : p.drag ? "moving" : p.cursor ? "watching" : "away");

type Props = {
  me: User;
  participant: string;
  peers: Peer[];
  onReact: (emoji: string) => void;
  onRename: () => void;
  onShare: () => void;
};

export function People({ me, participant, peers, onReact, onRename, onShare }: Props) {
  const { people: text } = useText();
  return (
    <section className="people" aria-label={text.label} data-testid="people">
      <div className="person person-me" style={personColor(me.color)}>
        <button type="button" className="person-name" onClick={onRename} title={text.rename}><i>{initials(me.name)}</i><b>{me.name}</b></button>
        <div className="reactions" role="toolbar" aria-label={text.reactions}>
          {REACTIONS.map((e, i) => <button key={e} type="button" onClick={() => onReact(e)} title={text.reaction(i + 1)}>{e}</button>)}
        </div>
      </div>
      {peers.map((p) => (
        <div key={p.clientId} className={`person${p.editing ? " person-busy" : ""}`} style={personColor(p.user.color)}>
          <i>{initials(p.user.name)}</i>
          <b>{p.user.name}</b>
          <span>{p.participant === participant ? text.otherTab : text[activity(p)]}</span>
        </div>
      ))}
      <button type="button" className="person person-invite" onClick={onShare} data-testid="share"><Icon name="share" /><b>{text.invite}</b><span>{text.inviteHint}</span></button>
    </section>
  );
}
