import type { ReactNode } from "react";
import { GlassMenu, GlassMenuContent, GlassMenuRadioGroup, GlassMenuRadioItem, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";

/** One choice out of a list, from Liquid Glass UI's menu. Long lists scroll inside it. */
export default function PillMenu({ label, shown, value, onChange, options, className, align, startOpen, children }: { startOpen?: boolean; label: string; shown?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; disabled?: boolean }[]; className: string; align: "start" | "end"; children: ReactNode }) {
  return (
    <GlassMenu tempo="quick" defaultOpen={startOpen}>
      <GlassMenuTrigger className={`pm bg-[var(--ctl)] ${className}`} aria-label={`${label}: ${shown ?? ""}`}>{children}</GlassMenuTrigger>
      <GlassMenuContent align={align} className="gm" aria-label={label}>
        <GlassMenuRadioGroup className="gm-scroll" value={`v${value}`} onValueChange={(v: unknown) => onChange(String(v).slice(1))}>
          {options.map((o) => <GlassMenuRadioItem key={o.value} value={`v${o.value}`} disabled={o.disabled} closeOnSelect>{o.label}</GlassMenuRadioItem>)}
        </GlassMenuRadioGroup>
      </GlassMenuContent>
    </GlassMenu>
  );
}
