/**
 * Pills for the add and plan sheets: each opens a small glass menu (dates open the phone's own wheel),
 * and a row of category chips with "All" to show the rest.
 */
import { Suspense, useState, type ReactNode } from "react";
import type { Category } from "../api.ts";
import { slotColor } from "../format.ts";
import { bringGlass, lazyGlass, useStill } from "./calm.ts";
import { Icon } from "./Icon.tsx";

const PillMenu = lazyGlass(() => import("./PillMenu.tsx").then((m) => m.default));

/** A pill showing `label`; the native control inside it does the picking. */
export function Pill({ icon, label, children, chevron = "down", className = "" }: { icon?: string; label: ReactNode; children?: ReactNode; chevron?: "down" | "updown" | null; className?: string }) {
  return (
    <label className={`xp-pill ${className}`}>
      {icon && <Icon name={icon} />}
      <span className="xp-label">{label}</span>
      {chevron && <Icon name="chevDown" className="pm-chev" />}
      {children}
    </label>
  );
}

/** Something else the menu can do, under its choices. */
export interface PillExtra { icon: string; label: string; run: () => void }
/** Opens as a small glass menu that grows out of what was tapped. `face` replaces the pill's own look. */
export function PillSelect<T extends string>({ icon, value, onChange, options, label, face, className = "xp-pill", align = "start", extra }: {
  icon?: string; value: T; onChange: (v: T) => void; options: { value: T; label: string; disabled?: boolean }[]; label: string; chevron?: "down" | "updown"; face?: ReactNode; className?: string; align?: "start" | "end"; extra?: PillExtra[];
}) {
  const shown = options.find((o) => o.value === value)?.label ?? options[0]?.label;
  const inside = face ?? <>{icon && <Icon name={icon} />}<span className="xp-label">{shown}</span><Icon name="chevDown" className="pm-chev" /></>;
  const [tapped, setTapped] = useState(false), { still, wait } = useStill();
  // Looks the same as the real thing; a tap before it's ready opens it straight away.
  const standIn = <button type="button" data-wait={wait} className={`pm plain ${className}`} aria-haspopup="menu" aria-label={`${label}: ${shown}`} onClick={() => { bringGlass(); setTapped(true); }}><span>{inside}</span></button>;
  if (!still && !tapped) return standIn;
  return (
    <Suspense fallback={standIn}>
      <PillMenu label={label} shown={shown} value={value} onChange={onChange as (v: string) => void} options={options} className={className} align={align} startOpen={tapped} extra={extra}>{inside}</PillMenu>
    </Suspense>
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
