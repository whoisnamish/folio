/** How to connect Apple Pay or bank texts, acted out on a small phone by a finger. The steps are the real ones. */
import { useEffect, useLayoutEffect, useRef, type CSSProperties, type ReactNode } from "react";
import { Icon } from "../../ui/Icon.tsx";
import { reducedMotion } from "../../ui/spring.ts";
import { NAME } from "../Automation.tsx";
import { at, Scene, TickDot } from "./pieces.tsx";

const T = 4600;
const Row = ({ icon, children, end, hit }: { icon?: string; children: ReactNode; end?: ReactNode; hit?: number }) => <div className={`dm-row ${hit != null ? "hit" : ""}`} style={hit != null ? at(hit) : undefined}>{icon && <Icon name={icon} />}<span>{children}</span>{end}</div>;
const Ck = ({ d }: { d: number }) => <i className="dm-ck" style={at(d)}><Icon name="check" /></i>;
const Typed = ({ d, children }: { d: number; children: ReactNode }) => <span className="dm-ty" style={at(d)}>{children}</span>;
type P = [number, number, number?];
interface Step { title: string; line: string; page: ReactNode; /** Where the finger starts, then its two taps, each with its second. */ finger: [P, P, P] }

export function howTo(kind: "wallet" | "sms"): Step[] {
  const a = kind === "wallet", name = NAME[kind];
  return [
    { title: "Add the shortcut", line: "Folio copies your private link. Paste it when asked.", finger: [[190, 390], [110, 238, 1.2], [124, 300, 2.7]],
      page: <div className="dm-pg"><h4>Add Shortcut</h4><div className="dm-tile"><Icon name="layers" />{name}</div><div className="dm-gr"><Row>Your Folio link</Row><Row icon="link"><Typed d={1.35}>folio/your-link</Typed></Row></div><div className="dm-bt" style={at(2.75)}>Add Shortcut</div></div> },
    { title: "Start an automation", line: `In Shortcuts, tap Automation, then +, then ${a ? "Transaction" : "Message"}.`, finger: [[120, 380], [218, 58, 1.15], [120, a ? 213 : 167, 2.75]],
      page: <><div className="dm-pg"><h4>Automation<i className="dm-pl" style={at(1.2)}><Icon name="plus" /></i></h4><p>No automations yet</p></div>
        <div className="dm-pg next" style={at(1.5)}><h4>New Automation</h4><div className="dm-gr"><Row icon="clock">Time of Day</Row><Row icon="chat" hit={a ? undefined : 2.8}>Message</Row><Row icon="wallet" hit={a ? 2.8 : undefined}>Transaction</Row></div></div></> },
    { title: a ? "Choose your card" : "Choose your bank", line: a ? "Then pick Run Immediately, so it never asks." : "Type a word its texts always have, then pick Run Immediately.", finger: [[190, 390], [150, 110, 1.2], [150, 260, 2.7]],
      page: <div className="dm-pg"><h4>{a ? "Transaction" : "Message"}</h4><div className="dm-gr">{a ? <><Row icon="card" end={<Ck d={1.25} />}>Main card</Row><Row icon="card">Travel card</Row></> : <><Row icon="chat" end={<Typed d={1.25}>Your bank</Typed>}>Contains</Row><Row icon="bank">Any sender</Row></>}</div>
        <div className="dm-gr"><Row icon="clock">Run After Confirmation</Row><Row icon="bolt" end={<Ck d={2.75} />}>Run Immediately</Row></div></div> },
    { title: "Pick Folio, and that's it", line: `From now on every ${a ? "tap" : "bank text"} is written down for you.`, finger: [[190, 390], [110, 108, 1.15], [124, 190, 2.45]],
      page: <><div className="dm-pg"><h4>My Shortcuts</h4><div className="dm-gr"><Row icon="layers" hit={1.2} end={<Ck d={1.3} />}>{name}</Row></div><div className="dm-bt" style={at(2.5, { marginTop: 18 })}>Done</div></div>
        <div className="dm-pg next" style={at(2.8)}><h4>Automation</h4><div className="dm-gr"><Row icon={a ? "wallet" : "chat"} end={<Ck d={3.2} />}>{a ? "When I tap Main card" : "When my bank texts"}</Row></div><div className="dm-on"><TickDot size={62} className="a-pop" style={at(3.35)} />It's on</div></div></> },
  ];
}

export function HowToScene({ kind, step, onNext }: { kind: "wallet" | "sms"; step: number; onNext: () => void }) {
  const finger = useRef<HTMLElement>(null), s = howTo(kind)[step], go = useRef(onNext); go.current = onNext;
  useLayoutEffect(() => {
    const f = finger.current; if (!f || reducedMotion()) return;
    const [a, b, c] = s.finger, m = (p: P, k: number) => `translate3d(${p[0]}px, ${p[1]}px, 0) scale(${k})`, off = (sec: number) => Math.min(1, (sec * 1000) / T);
    const tap = (p: P): Keyframe[] => [{ offset: off(p[2]! - 0.15), opacity: 1, transform: m(p, 1) }, { offset: off(p[2]!), opacity: 1, transform: m(p, 0.78) }, { offset: off(p[2]! + 0.2), opacity: 1, transform: m(p, 1) }];
    f.animate([{ offset: 0, opacity: 0, transform: m(a, 1) }, { offset: off(0.4), opacity: 1, transform: m(a, 1) }, ...tap(b), ...tap(c), { offset: off(c[2]! + 0.6), opacity: 0, transform: m(c, 1) }, { offset: 1, opacity: 0, transform: m(c, 1) }], { duration: T, easing: "ease-in-out", fill: "both" });
  }, [kind, step]);
  useEffect(() => { if (reducedMotion()) return; const t = setTimeout(() => go.current(), T + 200); return () => clearTimeout(t); }, [kind, step]);
  return <Scene height={572}><div className="dm"><i className="dm-isl" /><div key={`${kind}${step}`}>{s.page}</div>{(step === 1 || step === 3) && <div className="dm-tabs"><span className={step === 3 ? "on" : ""}><Icon name="layers" />Shortcuts</span><span className={step === 1 ? "on" : ""}><Icon name="clock" />Automation</span><span><Icon name="grid" />Gallery</span></div>}<i className="dm-home" /><i ref={finger} className="dm-finger" /></div></Scene>;
}
/** The four steps as bars that fill, and can be tapped. */
export const Steps = ({ at: n, onPick }: { at: number; onPick: (i: number) => void }) => <div className="wl-steps">{[0, 1, 2, 3].map((i) => <button key={i} type="button" aria-label={`Step ${i + 1} of 4`} aria-current={i === n ? "step" : undefined} className={i < n ? "done" : i === n ? "now" : ""} onClick={() => onPick(i)}><i><b key={i === n ? "n" : "o"} style={{ "--t": `${T}ms` } as CSSProperties} /></i></button>)}</div>;
