import type { ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import type { PillExtra } from "./Pills.tsx";
import { PopChoices, PopMenu, PopMenuContent, PopMenuItem, PopMenuLine, PopMenuTrigger } from "./Pop.tsx";

/** One choice out of a list, as a small menu. Long lists scroll inside it. */
export default function PillMenu({ label, shown, value, onChange, options, className, align, startOpen, extra, children }: { extra?: PillExtra[]; startOpen?: boolean; label: string; shown?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; disabled?: boolean }[]; className: string; align: "start" | "end"; children: ReactNode }) {
  return (
    <PopMenu defaultOpen={startOpen}>
      <PopMenuTrigger className={`pm plain ${className}`} aria-label={`${label}: ${shown ?? ""}`}>{children}</PopMenuTrigger>
      <PopMenuContent align={align} className="gm" aria-label={label}>
        <PopChoices value={value} onChange={onChange} options={options} />
        {extra && <><PopMenuLine />{extra.map((x) => <PopMenuItem key={x.label} onSelect={x.run}><Icon name={x.icon} />{x.label}</PopMenuItem>)}</>}
      </PopMenuContent>
    </PopMenu>
  );
}
