/**
 * Folio's pop-ups: windows, menus and selects that grow out of what was tapped, over a darkened page that holds
 * still. They stand on the same parts as Liquid Glass UI's (@ui-sdk/react), so keyboards and screen readers get
 * the same, but the pane is a plain one that moves by scale and opacity alone. The library's own turned the
 * button into the window and photographed the page behind it on every frame: that was the stutter, and the photo
 * was the piece of background left standing. Used on phones and computers alike (rule 3 in CLAUDE.md).
 */
import { useEffect, useState, type ComponentProps, type ReactNode } from "react";
import { Menu, MenuContent, MenuItem, MenuItemIndicator, MenuRadioGroup, MenuRadioItem, MenuSeparator, MenuTrigger } from "@ui-sdk/react/menu";
import { Popover, PopoverClose, PopoverContent, PopoverTitle, PopoverTrigger } from "@ui-sdk/react/popover";
import { Select, SelectContent, SelectEmpty, SelectInput, SelectItem, SelectItemIndicator, SelectLabel, SelectList, SelectTrigger, SelectValue } from "@ui-sdk/react/select";
import { Icon } from "./Icon.tsx";

// ---- the page behind: darker, and still
let veil: HTMLElement | null = null, holds: boolean[] = [];
/** Only a list inside a pop-up may scroll. */
const still = (e: Event) => {
  for (let el = e.target as HTMLElement | null; el && el !== document.body; el = el.parentElement) if (el.closest("[data-glass-popup]") && el.scrollHeight > el.clientHeight + 1 && /auto|scroll/.test(getComputedStyle(el).overflowY)) return;
  if (e.cancelable) e.preventDefault();
};
function paint() {
  if (!veil) { veil = document.body.appendChild(document.createElement("div")); veil.className = "pp-veil"; veil.setAttribute("aria-hidden", "true"); veil.setAttribute("data-glass-skip", ""); void veil.offsetWidth; }
  veil.classList.toggle("on", holds.length > 0); veil.classList.toggle("deep", holds.includes(true));
}
function hold(deep: boolean) {
  if (!holds.length) for (const k of ["wheel", "touchmove"]) document.addEventListener(k, still, { passive: false, capture: true });
  holds.push(deep); paint();
  return () => { holds.splice(holds.indexOf(deep), 1); paint(); if (!holds.length) for (const k of ["wheel", "touchmove"]) document.removeEventListener(k, still, true); };
}
/** Knows whether it's open, whoever opened it. `veil`: "deep" for a window to read, "light" for a list, "none" when the caller darkens the page itself. */
type Veil = "deep" | "light" | "none";
function useVeil(given: boolean | undefined, start: boolean, kind: Veil) {
  const [own, setOwn] = useState(start), open = given ?? own;
  useEffect(() => (open && kind !== "none" ? hold(kind === "deep") : undefined), [open, kind]);
  return setOwn;
}
interface Root { open?: boolean; defaultOpen?: boolean; onOpenChange?: (open: boolean) => void; veil?: Veil; children: ReactNode }

// ---- a small window
export function Pop({ open, defaultOpen, onOpenChange, veil: v = "deep", children }: Root) {
  const seen = useVeil(open, !!defaultOpen, v);
  return <Popover open={open} defaultOpen={defaultOpen} onOpenChange={(o: boolean) => { seen(o); onOpenChange?.(o); }}>{children}</Popover>;
}
export const PopTrigger = ({ className = "", ...rest }: { className?: string } & Omit<ComponentProps<typeof PopoverTrigger>, "className">) => <PopoverTrigger className={`pt ${className}`} {...rest} />;
export const PopContent = ({ className = "", align = "center", children, ...rest }: { className?: string; align?: "start" | "center" | "end"; children: ReactNode } & Omit<ComponentProps<typeof PopoverContent>, "className" | "align" | "children">) =>
  <PopoverContent data-glass-popup="" data-glass-skip="" side="bottom" align={align} sideOffset={8} collisionPadding={10} className={`pp pp-win ${className}`} {...rest}>{children}</PopoverContent>;
export const PopTitle = ({ className = "", ...rest }: { className?: string } & Omit<ComponentProps<typeof PopoverTitle>, "className">) => <PopoverTitle className={className} {...rest} />;
export const PopClose = ({ solid = false, className = "", ...rest }: { solid?: boolean; className?: string } & Omit<ComponentProps<typeof PopoverClose>, "className">) => <PopoverClose className={`pp-btn ${solid ? "solid" : ""} ${className}`} {...rest} />;

// ---- a menu
export function PopMenu({ open, defaultOpen, onOpenChange, veil: v = "light", children }: Root) {
  const seen = useVeil(open, !!defaultOpen, v);
  return <Menu open={open} defaultOpen={defaultOpen} onOpenChange={(o: boolean) => { seen(o); onOpenChange?.(o); }}>{children}</Menu>;
}
export const PopMenuTrigger = ({ className = "", children, ...rest }: { className?: string; children?: ReactNode } & Omit<ComponentProps<typeof MenuTrigger>, "className" | "children">) => <MenuTrigger className={`pt ${className}`} {...rest}><span>{children}</span></MenuTrigger>;
export const PopMenuContent = ({ className = "", align = "start", side = "bottom", children, ...rest }: { className?: string; align?: "start" | "center" | "end"; side?: "top" | "bottom"; children: ReactNode } & Omit<ComponentProps<typeof MenuContent>, "className" | "align" | "side" | "children">) =>
  <MenuContent data-glass-popup="" data-glass-skip="" side={side} align={align} sideOffset={8} collisionPadding={10} className={`pp pp-list ${className}`} {...rest}>{children}</MenuContent>;
export const PopMenuItem = ({ className = "", ...rest }: { className?: string } & Omit<ComponentProps<typeof MenuItem>, "className">) => <MenuItem className={`pp-row ${className}`} {...rest} />;
export const PopMenuLine = () => <MenuSeparator className="pp-line" />;
/** One choice out of a list. */
export function PopChoices({ value, onChange, options }: { value: string; onChange: (v: string) => void; options: { value: string; label: string; disabled?: boolean }[] }) {
  return (
    <MenuRadioGroup className="pp-scroll" value={`v${value}`} onValueChange={(v: unknown) => onChange(String(v).slice(1))}>
      {options.map((o) => <MenuRadioItem key={o.value} className="pp-row" value={`v${o.value}`} disabled={o.disabled} closeOnSelect><span className="truncate">{o.label}</span><MenuItemIndicator className="pp-on"><Icon name="check" /></MenuItemIndicator></MenuRadioItem>)}
    </MenuRadioGroup>
  );
}

// ---- a select in a form
export function PopSelect({ label, options, value, onValueChange, search, className = "" }: { label: ReactNode; options: { value: string; label: string }[]; value: string; onValueChange: (v: string | null) => void; search?: string; className?: string }) {
  const seen = useVeil(undefined, false, "light");
  return (
    <Select value={value} onValueChange={(v: unknown) => onValueChange((v as string | null) ?? null)} onOpenChange={(o: boolean) => seen(o)}>
      <div className={className}>
        <SelectLabel>{label}</SelectLabel>
        <SelectTrigger className="sel-t"><SelectValue /><Icon name="chevDown" /></SelectTrigger>
      </div>
      <SelectContent data-glass-popup="" data-glass-skip="" sideOffset={8} collisionPadding={10} className="pp pp-list pp-sel">
        {search && <div className="pp-find"><Icon name="search" /><SelectInput aria-label={search} placeholder={search} autoComplete="off" autoCorrect="off" spellCheck={false} /></div>}
        <SelectList className="pp-scroll">
          {options.map((o) => <SelectItem key={o.value} value={o.value} label={o.label} className="pp-row"><span className="truncate">{o.label}</span><SelectItemIndicator className="pp-on"><Icon name="check" /></SelectItemIndicator></SelectItem>)}
        </SelectList>
        {search && <SelectEmpty className="pp-none">No results</SelectEmpty>}
      </SelectContent>
    </Select>
  );
}
