import type { ReactNode } from "react";
import { PopChoices, PopMenu, PopMenuContent, PopMenuTrigger } from "./Pop.tsx";

/** One choice out of a list, as a small menu. Long lists scroll inside it. */
export default function PillMenu({ label, shown, value, onChange, options, className, align, startOpen, children }: { startOpen?: boolean; label: string; shown?: string; value: string; onChange: (v: string) => void; options: { value: string; label: string; disabled?: boolean }[]; className: string; align: "start" | "end"; children: ReactNode }) {
  return (
    <PopMenu defaultOpen={startOpen}>
      <PopMenuTrigger className={`pm plain ${className}`} aria-label={`${label}: ${shown ?? ""}`}>{children}</PopMenuTrigger>
      <PopMenuContent align={align} className="gm" aria-label={label}>
        <PopChoices value={value} onChange={onChange} options={options} />
      </PopMenuContent>
    </PopMenu>
  );
}
