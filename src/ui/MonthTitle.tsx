/** The month as the page's title. Tapping it lists the months, and what else belongs to the page. */
import { todayIso } from "../format.ts";
import { Icon } from "./Icon.tsx";
import { PillSelect, type PillExtra } from "./Pills.tsx";

const name = (m: string, year: boolean) => new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1).toLocaleDateString("en-GB", { month: "long", year: year ? "numeric" : undefined });
export function MonthTitle({ month, onChange, extra, back = 24 }: { month: string; onChange: (m: string) => void; extra?: PillExtra[]; back?: number }) {
  const now = todayIso().slice(0, 7), y = Number(now.slice(0, 4)), n = Number(now.slice(5)) - 1;
  const months = Array.from({ length: back }, (_, i) => { const d = new Date(y, n - i, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; });
  const old = month.slice(0, 4) !== now.slice(0, 4);
  return (
    <h1 className="page-title mt">
      <PillSelect className="mt-b" label="Month" value={month} onChange={onChange} extra={extra} options={months.map((m) => ({ value: m, label: name(m, true) }))}
        face={<><span>{name(month, false).replace("September", "Sept")}{old && <small> {month.slice(0, 4)}</small>}</span><Icon name="chevDown" /></>} />
    </h1>
  );
}
