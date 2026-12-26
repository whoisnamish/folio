import { Suspense } from "react";
import { fmtDate, fmtMonth, formatMoney, todayIso } from "../format.ts";
import { MASK } from "../ui/parts.tsx";
import { SafeHow } from "../App.tsx";

export interface Safe {
  currency: string; perDayMinor: number; leftMinor: number; until: string; days: number; payday: { name: string; date: string } | null;
  heldMinor: number; owedMinor: number; billsMinor: number; asideMinor: number; bills: { name: string; date: string; minor: number }[];
  budgetHolds: boolean; moved: boolean; unknown: { id: number; name: string; credit: boolean }[]; oldest: { id: number; name: string; date: string } | null;
}
export const onDay = (d: string) => fmtDate(d, { day: "numeric", month: "short" });
/** An estimate: whole rupees say it, paise would pretend to know more. */
export const about = (minor: number, ccy: string, hide: boolean) => (hide ? MASK : formatMoney(minor, ccy).replace(/[.,]00(?=\D*$)/, ""));

/** One number: what can be spent each day until money next comes in, with everything already spoken for taken off. */
export function SafeCard({ safe: s, hide, className = "" }: { safe: Safe; hide: boolean; className?: string }) {
  const m = (n: number) => about(n, s.currency, hide), month = fmtMonth(todayIso().slice(0, 7)).split(" ")[0];
  const when = s.payday ? `${s.days === 1 ? "tomorrow" : onDay(s.until)}, when ${s.payday.name} is due` : `the next ${s.days} days`;
  const short = s.leftMinor < 0, card = s.unknown.find((a) => a.credit);
  return (
    <section className={`safe-card rise d2 ${className}`} aria-label="Safe to spend">
      <div className="safe-top"><h2>Safe to spend</h2><Suspense fallback={<span className="safe-how">See how</span>}><SafeHow safe={s} hide={hide} /></Suspense></div>
      <b className="num">{short ? "Nothing to spare" : <>{m(s.perDayMinor)} <i>{s.days === 1 && !s.budgetHolds ? "today" : "a day"}</i></>}</b>
      <small>{short ? `${m(-s.leftMinor)} short of your cards and bills ${s.payday ? `before ${onDay(s.until)}` : `over ${when}`}.`
        : s.budgetHolds ? (s.perDayMinor ? `What ${month}'s budget leaves for each day.` : `${month}'s budget is used up.`)
        : `${s.payday ? "Until" : "For"} ${when}.`}{card ? ` ${card.name} isn't counted yet.` : ""}</small>
    </section>
  );
}
