/** A date in a form: a field that unfolds into the library's date reels. Loaded only when a form with a date opens. */
import { useState } from "react";
import { GlassDateReel } from "@/components/liquid-glass/glass-date-reel";
import { fmtDate, todayIso } from "../format.ts";
import type { DateProps } from "./controls.tsx";
import { Pop, PopClose, PopContent, PopTitle, PopTrigger } from "./Pop.tsx";

export default function DateBox({ label, value, onChange, clear = false }: DateProps) {
  const [draft, setDraft] = useState(value || todayIso());
  return (
    <Pop veil="light" onOpenChange={(open: boolean) => { if (open) setDraft(value || todayIso()); }}>
      <PopTrigger className="date-box bg-[var(--ctl)]" aria-label={`${label}: ${value ? fmtDate(value) : "any day"}`}>{value ? fmtDate(value, { day: "numeric", month: "short", year: "numeric" }) : <span className="muted">Any day</span>}</PopTrigger>
      <PopContent align="center" className="date-pop">
        <PopTitle className="sr">{label}</PopTitle>
        <div className="stack" style={{ gap: 12, alignItems: "center" }}>
          <GlassDateReel mode="date" locale="en-GB" aria-label={label} value={draft} intro={false} onValueChange={(v: string | null) => { if (v) setDraft(v.slice(0, 10)); }} />
          <div className="row" style={{ gap: 8, width: "100%" }}>
            {clear && value && <PopClose onClick={() => onChange("")}>Clear</PopClose>}
            <PopClose solid className="grow" onClick={() => onChange(draft)}>Done</PopClose>
          </div>
        </div>
      </PopContent>
    </Pop>
  );
}
