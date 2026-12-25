/**
 * Folio's controls, all from Liquid Glass UI (rule 3 in CLAUDE.md). In the page they are tinted glass,
 * which takes its own colour; what floats over the page (bar, menus, pop-ups) is the library's own glass.
 */
import { Children, isValidElement, Suspense, type ComponentProps, type ReactElement, type ReactNode } from "react";
import { lazyGlass, useStill } from "./calm.ts";
import { Icon } from "./Icon.tsx";
import { useDark } from "./prefs.ts";

const GlassButton = lazyGlass<any>(() => import("@/components/liquid-glass/glass-button").then((m) => m.GlassButton));
const GlassInput = lazyGlass<any>(() => import("@/components/liquid-glass/glass-input").then((m) => m.GlassInput));
const GlassSelect = lazyGlass<any>(() => import("@/components/liquid-glass/glass-select").then((m) => m.GlassSelect));
const GlassSwitch = lazyGlass<any>(() => import("@/components/liquid-glass/controls/Switch").then((m) => m.Switch));

const KIND = {
  primary: "bg-[var(--accent)] text-[color:var(--on-accent)]",
  soft: "bg-[var(--ctl)] text-[color:var(--ink)]",
  danger: "bg-[#e5484d] text-white",
};
const GlassSlider = lazyGlass<any>(() => import("@/components/liquid-glass/controls/RangeSlider").then((m) => m.RangeSlider));
type Kind = keyof typeof KIND;
type ButtonProps = Omit<ComponentProps<"button">, "ref">;
function Glass({ kind, size, cls, children, type, ...rest }: ButtonProps & { kind: Kind; size: "md" | "lg"; cls: string }) {
  const t = type ?? (rest.onClick ? "button" : "submit");
  const { still, wait } = useStill();
  const plain = <button type={t} data-wait={wait} className={`gb plain-glass ${KIND[kind]} ${cls}`} {...rest}>{children}</button>;
  if (!still) return plain;
  return (
    <Suspense fallback={plain}>
      <GlassButton material="tinted" pull={false} size={size} type={t} className={`gb ${KIND[kind]} ${cls}`} {...rest}>{children}</GlassButton>
    </Suspense>
  );
}
/** Takes the app's `btn primary block small` words, so every button is the same glass. */
export function Btn({ className = "", children, ...rest }: ButtonProps) {
  const c = new Set(className.split(/\s+/).filter(Boolean));
  if (c.has("plain") || c.has("tour-cta")) return <button type="button" className={className} {...rest}>{children}</button>;
  const kind: Kind = c.has("primary") ? "primary" : c.has("danger") || c.has("destructive") ? "danger" : "soft";
  const extra = [...c].filter((x) => !/^(btn|primary|gray|tinted|danger|destructive|small|block)$/.test(x)).join(" ");
  return <Glass kind={kind} size={c.has("small") ? "md" : "lg"} cls={`${c.has("small") ? "gb-sm" : ""} ${c.has("block") ? "w-full" : ""} ${extra}`} {...rest}><span className="gb-in">{children}</span></Glass>;
}
/** Round icon button for page headers and sheets. */
export function IconBtn({ icon, label, className = "", kind = "soft", ...rest }: { icon: string; label: string; kind?: Kind } & Omit<ButtonProps, "children">) {
  return <Glass kind={kind} size="lg" cls={`gb-icon ${className}`} aria-label={label} {...rest}><Icon name={icon} /></Glass>;
}
/** A labelled button for page headers. */
export function HeadBtn({ icon, children, kind = "soft", ...rest }: { icon: string; kind?: Kind } & ButtonProps) {
  return <Glass kind={kind} size="lg" cls="gb-head" {...rest}><span className="gb-in"><Icon name={icon} />{children}</span></Glass>;
}

/** A text field. `search` puts the magnifier in and a clear button at its end. */
export function TextInput({ className = "", type, ...rest }: Omit<ComponentProps<"input">, "ref" | "size">) {
  const search = type === "search", extra = className.split(/\s+/).filter((x) => x && x !== "input").join(" ");
  const { still, wait } = useStill();
  const plain = <span className={`gi plain-gi bg-[var(--ctl)] text-[color:var(--ink)] ${extra}`}>{search && <Icon name="search" />}<input data-wait={wait} type={type} {...rest} /></span>;
  if (!still) return plain;
  return (
    <Suspense fallback={plain}>
      <GlassInput material="tinted" size="lg" type={type} clearable={search} start={search ? <Icon name="search" /> : undefined} className={`gi w-full bg-[var(--ctl)] text-[color:var(--ink)] ${extra}`} {...rest} autoFocus={false} />
    </Suspense>
  );
}

const NONE = "__none"; // the library reads "" as nothing chosen
/** A select. Written like the native one (`<option>` children, `onChange` with `target.value`); opens as a glass list. */
export function Select({ label, value, onChange, children, className = "", search }: { label: ReactNode; value: string | number; onChange: (e: any) => void; children: ReactNode; className?: string; search?: string }) {
  const options = Children.toArray(children).flatMap(function read(o): { value: string; label: string }[] {
    if (!isValidElement(o)) return [];
    const p = (o as ReactElement<any>).props;
    if ((o as ReactElement<any>).type !== "option") return Children.toArray(p.children).flatMap(read);
    const text = Children.toArray(p.children).join(""); return [{ value: String(p.value ?? text) || NONE, label: text }];
  });
  const v = String(value) || NONE;
  return (
    <Suspense fallback={<span className={`sel sel-load ${className}`}><label>{label}</label><span className="sel-wait">{options.find((o) => o.value === v)?.label}</span></span>}>
      <GlassSelect label={label} value={v} options={options} search={search ?? (options.length > 12 ? "Search" : undefined)} tempo="quick" className={`sel ${className}`} onValueChange={(x: string | null) => onChange({ target: { value: !x || x === NONE ? "" : x } })} />
    </Suspense>
  );
}
const DateBox = lazyGlass<any>(() => import("./DateBox.tsx").then((m) => m.default));
export interface DateProps { label: string; value: string; onChange: (v: string) => void; clear?: boolean }
/** A date with its label above it. `clear` lets it be left open. */
export function DateField(p: DateProps) {
  return <div className="field"><span>{p.label}</span><Suspense fallback={<span className="date-box bg-[var(--ctl)]" />}><DateBox {...p} /></Suspense></div>;
}
/** An on/off row: the words, then the library's switch. */
export function SwitchRow({ children, sub, checked, onChange }: { children: string; sub?: string; checked: boolean; onChange: (on: boolean) => void }) {
  const dark = useDark();
  return <div className="lg-switch sw-row"><Suspense fallback={<span>{children}</span>}><GlassSwitch label={children} description={sub} labelSide="left" color={dark ? "#2a9a6c" : "#0f3b34"} theme={dark ? "dark" : "light"} checked={checked} onChange={onChange} /></Suspense></div>;
}
/** One value along a line. The caller shows the number itself. */
export function Slider({ label, value, min, max, step, onChange, color = "#3ddc97", theme = "dark" }: { label: string; value: number; min: number; max: number; step: number; onChange: (v: number) => void; color?: string; theme?: "dark" | "light" }) {
  return (
    <Suspense fallback={<input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} aria-label={label} />}>
      <div className="lg-slider"><GlassSlider label={label} showValue={false} value={value} min={min} max={max} step={step} onChange={onChange} color={color} theme={theme} /></div>
    </Suspense>
  );
}
/** The person's photo, else their initial. */
export function Avatar({ name, src, className = "" }: { name: string; src?: string | null; className?: string }) {
  return <span className={`avatar ${className}`} aria-hidden="true">{src ? <img src={src} alt="" draggable={false} /> : [...name.trim()][0]?.toUpperCase() ?? ""}</span>;
}
