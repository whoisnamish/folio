/** A line for each day of the month, as tall as what was spent. A finger slides along it and the day is read out; letting go goes there. */
import { useRef, useState } from "react";
import { fmtDate, todayIso } from "../format.ts";
import { haptic } from "./haptics.ts";

export function DayStrip({ days, format, onPick }: { days: { date: string; spent: number }[]; format: (n: number) => string; onPick: (date: string) => void }) {
  const box = useRef<HTMLDivElement>(null), [at, setAt] = useState<number | null>(null), last = useRef<number | null>(null);
  const today = todayIso(), max = Math.max(1, ...days.map((d) => d.spent));
  const move = (x: number) => {
    const r = box.current!.getBoundingClientRect(), i = Math.max(0, Math.min(days.length - 1, Math.floor(((x - r.left) / r.width) * days.length)));
    if (i !== last.current) { last.current = i; setAt(i); haptic("selection"); }
  };
  const end = () => { last.current = null; setAt(null); };
  const d = at == null ? null : days[at], now = days.findIndex((x) => x.date === today), place = (i: number) => ({ left: `${Math.max(10, Math.min(90, ((i + 0.5) / days.length) * 100))}%` });
  return (
    <div className="ds" ref={box} role="slider" tabIndex={0} aria-label="Spending by day" aria-valuemin={1} aria-valuemax={days.length} aria-valuenow={(at ?? Math.max(0, now)) + 1}
      aria-valuetext={`${fmtDate(days[at ?? Math.max(0, now)].date, { day: "numeric", month: "long" })}, ${format(days[at ?? Math.max(0, now)].spent)}`}
      onPointerDown={(e) => { try { e.currentTarget.setPointerCapture(e.pointerId); } catch { /* gone already */ } move(e.clientX); }}
      onPointerMove={(e) => { if (last.current != null) move(e.clientX); }}
      onPointerUp={() => { if (last.current != null) onPick(days[last.current].date); end(); }} onPointerCancel={end}
      onKeyDown={(e) => { const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0, i = at ?? Math.max(0, now); if (by) { e.preventDefault(); setAt(Math.max(0, Math.min(days.length - 1, i + by))); } else if (e.key === "Enter") onPick(days[i].date); }} onBlur={end}>
      <div className="ds-tip num" aria-hidden="true" style={d ? place(at!) : undefined} data-on={d ? "" : undefined}>{d ? `${fmtDate(d.date, { day: "numeric", month: "short" })} · ${format(d.spent)}` : ""}</div>
      <div className="ds-bars" aria-hidden="true">{days.map((x, i) => <i key={x.date} className={`${x.date === today ? "now" : x.date > today ? "later" : ""} ${at === i ? "on" : ""}`}><b style={{ transform: `scaleY(${x.spent > 0 ? Math.max(0.12, (x.spent / max) ** 0.45) : 0.05})` }} /></i>)}</div>
      <div className="ds-foot" aria-hidden="true"><span>1</span>{now > 2 && now < days.length - 3 && <span className="now" style={place(now)}>Today</span>}<span>{days.length}</span></div>
    </div>
  );
}
