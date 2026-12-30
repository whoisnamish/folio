import { useApp } from "../ctx.ts";
import { Icon } from "../ui/Icon.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { slotColor, fmtDate, fmtMonth, formatMoney, todayIso } from "../format.ts";
import { MASK } from "../ui/parts.tsx";

export interface Safe {
  currency: string; perDayMinor: number; leftMinor: number; until: string; days: number; payday: { name: string; date: string } | null;
  heldMinor: number; owedMinor: number; billsMinor: number; asideMinor: number; bills: { name: string; date: string; minor: number }[];
  budgetHolds: boolean; moved: boolean; unknown: { id: number; name: string; credit: boolean }[]; oldest: { id: number; name: string; date: string } | null;
  ahead: Ahead;
}
export interface Coming { kind: "bill" | "card" | "income"; key: string | null; name: string; date: string; minor: number; leftMinor: number }
/** What is coming, and what would be left after each day (server/services/safe.ts). */
export interface Ahead {
  usualMinor: number | null; days: { date: string; leftMinor: number }[]; events: Coming[];
  out: string | null; tight: string | null; lowest: { date: string; minor: number };
}
export const onDay = (d: string) => fmtDate(d, { day: "numeric", month: "short" });
/** An estimate: whole rupees say it, paise would pretend to know more. */
export const about = (minor: number, ccy: string, hide: boolean) => (hide ? MASK : formatMoney(minor, ccy).replace(/[.,]00(?=\D*$)/, ""));

export const longDay = (d: string) => fmtDate(d, { day: "numeric", month: "long" });

/** The picture of something coming: the shop's logo, else its category's icon. */
export function ComingMark({ e, className = "ic" }: { e: Coming; className?: string }) {
  const { categories } = useApp(), c = e.kind === "bill" ? categories.find((k) => k.key === e.key) : undefined;
  const icon = e.kind === "income" ? (e.key === "scholarship" ? "cap" : "in") : e.kind === "card" ? "card" : e.key === "phone" ? "phone" : c && c.key !== "uncategorised" ? c.icon : "calendar";
  const face = <span className={`${className} mark`} style={{ ["--tint" as string]: e.kind === "income" ? "var(--positive)" : e.key === "phone" ? "var(--s7)" : slotColor(c?.slot || 1) }}><Icon name={icon} /></span>;
  return e.kind === "bill" ? <MerchantLogo merchant={e.name} className={className} fallback={face} /> : face;
}

/** One number: what can be spent each day until money next comes in, with everything already spoken for taken off. Tapping it shows the days ahead. */
export function SafeCard({ safe: s, hide, className = "" }: { safe: Safe; hide: boolean; className?: string }) {
  const { go } = useApp();
  const m = (n: number) => about(n, s.currency, hide), month = fmtMonth(todayIso().slice(0, 7)).split(" ")[0], a = s.ahead;
  const when = s.payday ? `${s.days === 1 ? "tomorrow" : onDay(s.until)}, when ${s.payday.name} is due` : `the next ${s.days} days`;
  const short = s.leftMinor < 0, card = s.unknown.find((x) => x.credit), today = a.days[0].date;
  const [say, why] = a.out ? [a.out === today ? "Runs out today" : `Runs out around ${longDay(a.out)}`, a.usualMinor ? `At your usual ${m(a.usualMinor)} a day` : "With the bills you have coming"]
    : a.tight ? [a.tight === today ? "Tight already" : `Gets tight around ${longDay(a.tight)}`, `${m(a.lowest.minor)} left on ${longDay(a.lowest.date)}`]
    : ["See the days ahead", `${m(a.lowest.minor)} left on ${longDay(a.lowest.date)}`];
  return (
    <button className={`safe-card rise d2 ${className}`} aria-label="Safe to spend" aria-describedby="safe-say" onClick={() => go("ahead")}>
      <span className="safe-top"><h2>Safe to spend</h2><Icon name="chevron" /></span>
      <span id="safe-say">
        <b className="num">{short ? "Nothing to spare" : <>{m(s.perDayMinor)} <i>{s.days === 1 && !s.budgetHolds ? "today" : "a day"}</i></>}</b>
        <small>{short ? `${m(-s.leftMinor)} short of your cards and bills ${s.payday ? `before ${onDay(s.until)}` : `over ${when}`}.`
          : s.budgetHolds ? (s.perDayMinor ? `What ${month}'s budget leaves for each day.` : `${month}'s budget is used up.`)
          : `${s.payday ? "Until" : "For"} ${when}.`}{card ? ` ${card.name} isn't counted yet.` : ""}</small>
        <span className="safe-next">
          <span className="safe-marks">{a.events.length ? a.events.slice(0, 3).map((e, i) => <ComingMark key={i} e={e} className="safe-m" />) : <span className="safe-m mark" style={{ ["--tint" as string]: "var(--positive)" }}><Icon name="calendar" /></span>}</span>
          <span className="safe-say"><b>{say}</b><small className="num">{why}</small></span>
        </span>
      </span>
    </button>
  );
}
