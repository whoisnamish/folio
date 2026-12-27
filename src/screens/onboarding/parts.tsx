/** The words and buttons every onboarding page shares. */
import type { ReactNode } from "react";
import { IconBtn } from "../../ui/controls.tsx";
import { Icon } from "../../ui/Icon.tsx";

export const Cap = ({ title, line }: { title: ReactNode; line?: ReactNode }) => <div className="wl-cap"><h1>{title}</h1>{line && <p>{line}</p>}</div>;
export const Foot = ({ children }: { children: ReactNode }) => <div className="wl-foot">{children}</div>;
export function Top({ of, at, onBack, onSkip }: { of: number; at: number; onBack?: () => void; onSkip?: () => void }) {
  return <div className="wl-top">
    {onBack ? <IconBtn icon="back" label="Back" onClick={onBack} /> : <span className="wl-no" />}
    <div className="wl-segs" role={of ? "img" : undefined} aria-label={of ? `Step ${at} of ${of}` : undefined}>{Array.from({ length: of }, (_, i) => <i key={i} className={i < at ? "on" : ""} />)}</div>
    {onSkip ? <button type="button" className="wl-skip" onClick={onSkip}>Not now</button> : <span className="wl-no" />}
  </div>;
}
/** A short list to pick one from. */
export function Pick<T extends string>({ label, options, value, onPick }: { label: string; options: { id: T; icon: string; label: string }[]; value: T; onPick: (v: T) => void }) {
  return <div className="wl-pick" role="radiogroup" aria-label={label}>{options.map((o, i) => <button key={o.id} type="button" role="radio" aria-checked={value === o.id} style={{ ["--n" as string]: i }} onClick={() => onPick(o.id)}><Icon name={o.icon} />{o.label}</button>)}</div>;
}
