/**
 * The one look for a window that takes a few details: New plan, New holding, Monthly budget, a goal, a category, income.
 * Close and a tick at the top, one big number and a name in the middle, then pills and chips. Never a stack of labelled boxes.
 */
import type { ReactNode } from "react";
import { fmtDate } from "../format.ts";
import { IconBtn } from "./controls.tsx";
import { haptic } from "./haptics.ts";
import { Icon } from "./Icon.tsx";
import { Odometer } from "./parts.tsx";
import { Pill } from "./Pills.tsx";

/** Digits and one dot. */
export const digits = (s: string) => { const [a, ...b] = s.replace(/[^\d.]/g, "").split("."); return b.length ? `${a}.${b.join("")}` : a; };

/** Close, what it is (or a pill to choose), and the tick, which lights up once it can be saved. */
export function FormTop({ onClose, onSave, ok, busy = false, save, children }: { onClose: () => void; onSave: () => void; ok: boolean; busy?: boolean; save: string; children: ReactNode }) {
  return (
    <div className="cs-top xp-top">
      <IconBtn icon="x" label="Close" onClick={onClose} />
      {typeof children === "string" ? <span className="xp-title">{children}</span> : children}
      <button className={`circle xp-done ${ok && !busy ? "on" : ""}`} aria-label={save} disabled={!ok || busy} onClick={onSave}><Icon name="check" /></button>
    </div>
  );
}

/** The big number; its digits roll as it changes, the way they do in the + window. `before` is its currency, `after` a word such as "shares". */
export function BigNumber({ before, after, label, value, onChange, autoFocus, signed }: { before?: string; after?: string; label: string; value: string; onChange: (v: string) => void; autoFocus?: boolean; signed?: boolean }) {
  return (
    <label className="xp-amount num">
      {before && <span aria-hidden="true">{before}</span>}
      <b className="xp-grow roll" data-text={value || "0"}><span className={`xp-roll ${value ? "" : "none"}`} aria-hidden="true"><Odometer text={value || "0"} /></span><input inputMode="decimal" value={value} aria-label={label} autoFocus={autoFocus} maxLength={14}
        onChange={(e) => onChange((signed && e.target.value.startsWith("-") ? "-" : "") + digits(e.target.value))} /></b>
      {after && <small aria-hidden="true">{after}</small>}
    </label>
  );
}

/** A pill you type in: "Paid ¥1,400", "12 payments". It grows with what's typed. */
export function PillInput({ icon, before, after, label, value, onChange, placeholder = "0", number = false, max = 60 }: {
  icon: string; before?: string; after?: string; label: string; value: string; onChange: (v: string) => void; placeholder?: string; number?: boolean; max?: number;
}) {
  return (
    <label className="xp-pill xp-in">
      <Icon name={icon} />
      {before && <span className="xp-label">{before}</span>}
      <span className="xp-grow" data-text={value || placeholder}>
        <input value={value} placeholder={placeholder} aria-label={label} maxLength={max} inputMode={number ? "decimal" : undefined} autoComplete="off"
          onChange={(e) => onChange(number ? digits(e.target.value) : e.target.value)} />
      </span>
      {after && <span className="xp-label">{after}</span>}
    </label>
  );
}

/** A pill with a date; the phone's own picker opens on a tap. */
export function DatePill({ label, before, empty, value, onChange }: { label: string; before: string; empty: string; value: string; onChange: (v: string) => void }) {
  return (
    <Pill icon="calendar" chevron={null} label={value ? `${before} ${fmtDate(value, { day: "numeric", month: "short", year: "numeric" })}` : empty}>
      <input type="date" className="xp-date" value={value} aria-label={label} onChange={(e) => onChange(e.target.value)}
        onClick={(e) => { try { e.currentTarget.showPicker?.(); } catch { /* it opens by itself */ } }} />
    </Pill>
  );
}

/** One of a few choices, as chips. */
export function Choices<V extends string | number>({ label, options, value, onChange }: { label: string; options: { value: V; label: string }[]; value: V; onChange: (v: V) => void }) {
  return (
    <div className="xp-chips" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" className="xp-chip plain" aria-pressed={o.value === value} onClick={() => { haptic("selection"); onChange(o.value); }}>{o.label}</button>)}
    </div>
  );
}

/** Red, last, and quiet. */
export function FormDelete({ onClick, children }: { onClick: () => void; children: ReactNode }) {
  return <div className="xp-center"><button type="button" className="xp-delete" onClick={onClick}><Icon name="trash" />{children}</button></div>;
}
