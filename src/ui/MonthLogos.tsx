/** The month as a calendar: each day shows the shop most went to. Tapping a day shows that day. */
import type { Txn } from "../api.ts";
import { TxnMark } from "./parts.tsx";

export function MonthLogos({ month, today, days, find, on, onPick }: { month: string; today: string; days: { date: string; spent: number; top: number | null }[]; find: (id: number) => Txn | undefined; on: string | null; onPick: (date: string | null) => void }) {
  const lead = (new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1).getDay() + 6) % 7;
  return (
    <div className="ml" role="group" aria-label="Days of the month">
      {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <small key={d} aria-hidden="true">{d[0]}</small>)}
      {lead > 0 && <i style={{ gridColumn: `span ${lead}` }} />}
      {days.map(({ date, top }) => {
        const t = top != null ? find(top) : undefined, n = Number(date.slice(8));
        const cls = `ml-d ${date === today ? "now" : ""} ${date > today ? "later" : ""}`;
        return t ? <button key={date} type="button" className={cls} aria-pressed={on === date} aria-label={`${n}: ${t.merchant}`} onClick={() => onPick(on === date ? null : date)}><TxnMark t={t} className="ml-i" /></button>
          : <span key={date} className={cls}><span className="ml-n num">{n}</span></span>;
      })}
    </div>
  );
}
