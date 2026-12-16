/**
 * Centred pill controls for the add and plan sheets: a rounded pill that opens the platform's own
 * picker (a native <select> or date input laid over it, so iOS shows its wheel or menu), and a row
 * of category chips with "All" to show the rest.
 */
import { useState, type ReactNode } from "react";
import type { Category } from "../api.ts";
import { slotColor } from "../format.ts";
import { Icon } from "./Icon.tsx";

/** A pill showing `label`; the native control inside it does the picking. */
export function Pill({ icon, label, children, chevron = "down", className = "" }: { icon?: string; label: ReactNode; children?: ReactNode; chevron?: "down" | "updown" | null; className?: string }) {
  return (
    <label className={`xp-pill ${className}`}>
      {icon && <Icon name={icon} />}
      <span className="xp-label">{label}</span>
      {chevron === "down" && <span className="xp-chev down" aria-hidden="true" />}
      {chevron === "updown" && <svg className="xp-updown" viewBox="0 0 10 16" aria-hidden="true"><path d="M2 6l3-3 3 3M2 10l3 3 3-3" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg>}
      {children}
    </label>
  );
}

/** A pill that opens a native select. */
export function PillSelect<T extends string>({ icon, value, onChange, options, label, chevron = "down" }: {
  icon?: string; value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string; chevron?: "down" | "updown";
}) {
  const shown = options.find((o) => o.value === value)?.label ?? options[0]?.label;
  return (
    <Pill icon={icon} label={shown} chevron={chevron}>
      <select className="xp-native" value={value} onChange={(e) => onChange(e.target.value as T)} aria-label={label}>
        {options.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Pill>
  );
}

const EVERYDAY = ["food", "groceries", "transport", "shopping", "travel", "health", "entertainment"];

/**
 * Category chips. `multi` picks several (plans); otherwise one, and tapping it again clears it.
 * The first `first` categories show; "All" reveals the rest.
 */
export function CategoryChips({ categories, selected, onChange, multi = false, first = 5, label }: {
  categories: Category[]; selected: number[]; onChange: (ids: number[]) => void; multi?: boolean; first?: number; label: string;
}) {
  const [all, setAll] = useState(false);
  // Everyday categories first, then the rest by name.
  const rank = (c: Category) => { const i = EVERYDAY.indexOf(c.key ?? ""); return i < 0 ? EVERYDAY.length : i; };
  categories = [...categories].sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name));
  // Keep a chosen category visible even when it's past the first few.
  const shown = all ? categories : categories.filter((c, i) => i < first || selected.includes(c.id));
  const toggle = (id: number) => onChange(selected.includes(id) ? selected.filter((x) => x !== id) : multi ? [...selected, id] : [id]);
  return (
    <div className="xp-chips" role="group" aria-label={label}>
      {shown.map((c) => (
        <button key={c.id} type="button" className="xp-chip" aria-pressed={selected.includes(c.id)} style={{ ["--tint" as any]: slotColor(c.slot) }} onClick={() => toggle(c.id)}>
          <Icon name={c.icon} />{c.name}
        </button>
      ))}
      {categories.length > shown.length || all ? (
        <button type="button" className="xp-chip xp-all" aria-expanded={all} onClick={() => setAll(!all)}><Icon name={all ? "chevron" : "grid"} />{all ? "Fewer" : "All"}</button>
      ) : null}
    </div>
  );
}
