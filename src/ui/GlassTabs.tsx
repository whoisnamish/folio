/** The phone's tab bar in liquid glass. The plain bar stands in until this has loaded, so launch never waits for it. */
import { GlassTabBar } from "@/components/liquid-glass/glass-tab-bar";
import { useEffect } from "react";
import type { Tab } from "../ctx.ts";
import { Icon } from "./Icon.tsx";

/** Some phones can't draw live glass and scroll smoothly. Once that's seen, this device keeps the plain bar for a month (App reads this). */
const KEY = "folio-plain-glass";
/** Watches real scrolling: 45 frames averaging under about 36 a second is too slow. */
function watchScroll(slow: () => void) {
  let raf = 0, last = 0, stop = 0; const gaps: number[] = [];
  const frame = (t: number) => { if (last && t - last < 400) gaps.push(t - last); last = t; if (gaps.length >= 45) { const avg = gaps.reduce((a, b) => a + b, 0) / gaps.length; gaps.length = 0; if (avg > 28) { slow(); return; } } raf = t < stop ? requestAnimationFrame(frame) : 0; };
  const on = () => { stop = performance.now() + 120; if (!raf) { last = 0; raf = requestAnimationFrame(frame); } };
  addEventListener("scroll", on, { passive: true });
  return () => { removeEventListener("scroll", on); cancelAnimationFrame(raf); };
}

export default function GlassTabs({ tabs, current, exact, go, onSlow }: { onSlow: () => void;  tabs: { id: Tab; label: string; icon: string }[]; current: Tab; exact: boolean; go: (t: Tab) => void }) {
  useEffect(() => watchScroll(() => { try { localStorage.setItem(KEY, String(Date.now())); } catch { /* storage off */ } onSlow(); }), []);
  return (
    // Pressing the lit tab isn't a change to the bar, but it should still lead back to that tab's
    // own screen (from Statements to Activity) or to the top of it.
    <div className="gt" onClickCapture={(e) => { const t = (e.target as Element).closest("[role=tab]"); if (t?.getAttribute("aria-selected") === "true" && (!exact || scrollY > 0)) go(current); }}>
      <GlassTabBar aria-label="Main" value={current} onValueChange={(v) => go(v as Tab)} items={tabs.map((t) => ({ value: t.id, label: t.label, icon: <Icon name={t.icon} /> }))} className="gt-bar" />
    </div>
  );
}
