/** The phone's tab bar: the library's own GlassTabBar, icons only (the words stay for screen readers). */
import { useEffect, useRef } from "react";
import { GlassTabBar } from "@/components/liquid-glass/glass-tab-bar";
import type { Tab } from "../ctx.ts";
import { Icon } from "./Icon.tsx";

export default function GlassTabs({ tabs, current, exact, go }: { tabs: { id: Tab; label: string; icon: string }[]; current: Tab; exact: boolean; go: (t: Tab) => void }) {
  const box = useRef<HTMLDivElement>(null);
  // Icons only: the words are hidden (glass.css), so the tabs carry them as names.
  useEffect(() => { box.current?.querySelectorAll("[role=tab]").forEach((el, i) => el.setAttribute("aria-label", tabs[i].label)); }, [tabs]);
  return (
    // Pressing the lit tab isn't a change to the bar, but it still leads back to that tab's own screen, or to its top.
    <div className="gt" ref={box} onClickCapture={(e) => { const t = (e.target as Element).closest("[role=tab]"); if (t?.getAttribute("aria-selected") === "true" && (!exact || scrollY > 0)) go(current); }}>
      <GlassTabBar aria-label="Main" value={current} onValueChange={(v) => go(v as Tab)} items={tabs.map((t) => ({ value: t.id, label: t.label, icon: <Icon name={t.icon} /> }))} className="gt-bar" surface="liquid" lens="liquid" tint={0.8} blur={8} optics={{ saturation: 1.1 }} />
    </div>
  );
}
