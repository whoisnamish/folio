/**
 * Days ahead: the day money runs out (or the least there will be), the coming weeks as a calendar with the bills on
 * their days, and what is coming. Opens from Safe to spend on Home; worked out in server/services/safe.ts.
 */
import { Suspense, useState } from "react";
import { api } from "../api.ts";
import { SafeHow } from "../App.tsx";
import { useApp } from "../ctx.ts";
import { fit, fmtDate } from "../format.ts";
import { PageArt } from "../ui/CardArt.tsx";
import { Btn, IconBtn } from "../ui/controls.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Skeleton, useLoad } from "../ui/kit.tsx";
import { MASK } from "../ui/parts.tsx";
import { useHideAmounts } from "../ui/prefs.ts";
import { about, ComingMark, longDay, type Coming, type Safe } from "./Safe.tsx";

const DAY = 864e5, ms = (d: string) => Date.parse(`${d}T00:00:00Z`), iso = (t: number) => new Date(t).toISOString().slice(0, 10);
const between = (a: string, b: string) => Math.round((ms(b) - ms(a)) / DAY);
const weekday = (d: string) => fmtDate(d, { weekday: "long", day: "numeric", month: "long" });

export function Ahead() {
  const { version, go, openAccount } = useApp();
  const { data, error } = useLoad(() => api("/home"), [version], { saved: "/home" });
  const [hide] = useHideAmounts();
  const safe = data?.safe as Safe | null | undefined;
  return (
    <div className="screen">
      <PageArt of="ahead" />
      <header className="top-bar">
        <div className="row" style={{ gap: 10 }}><IconBtn icon="back" label="Back to Home" onClick={() => go("home")} /><h1 className="page-title">Days ahead</h1></div>
        {safe && <Suspense fallback={null}><SafeHow safe={safe} hide={hide} /></Suspense>}
      </header>
      {error ? <p className="error">{error}</p> : !data ? <><Skeleton h={200} /><Skeleton h={300} /></>
        : safe?.ahead ? <Days safe={safe} hide={hide} />
        : <div className="plane"><Empty icon="wallet" title="No balance yet"><p className="footnote muted">Folio needs to know what you have to see how long it lasts.</p><Btn className="btn primary" onClick={() => openAccount("new")}><Icon name="plus" />Add an account</Btn></Empty></div>}
    </div>
  );
}

function Days({ safe: s, hide }: { safe: Safe; hide: boolean }) {
  const a = s.ahead, today = a.days[0].date, m = (n: number) => about(n, s.currency, hide);
  const [on, setOn] = useState<string | null>(null);
  // Whole weeks from this one: four, or as many as it takes to reach the next pay.
  const lead = (new Date(ms(today)).getUTCDay() + 6) % 7, reach = Math.max(27, Math.min(34, s.payday ? lead + s.days : 0));
  const last = Math.min(a.days.length, Math.ceil((reach + 1) / 7) * 7 - lead), days = a.days.slice(0, last), end = days[days.length - 1].date;
  const events = a.events.filter((e) => e.date <= end), of = new Map<string, Coming[]>();
  for (const e of events) of.set(e.date, [...(of.get(e.date) ?? []), e]);
  const state = (left: number) => (left < 0 ? "no" : a.usualMinor && left < a.usualMinor * 7 ? "low" : "ok");
  const day = on ? days.find((d) => d.date === on) : undefined, then = day && of.get(day.date);
  const names = (l: Coming[]) => l.map((e) => e.name).join(" and ");

  let big: string, say: string, line: string;
  if (day) {
    big = m(Math.abs(day.leftMinor)); say = day.leftMinor < 0 ? `short on ${longDay(day.date)}` : `left on ${longDay(day.date)}`;
    line = then ? `${then.some((e) => e.kind === "income") ? "With" : "After"} ${names(then)}` : a.usualMinor ? "After a usual day" : "Nothing is due";
  } else if (a.out) {
    big = a.out === today ? "Today" : longDay(a.out); say = "is when money runs out";
    const early = s.payday && a.out < s.until ? between(a.out, s.until) : 0;
    const before = early ? `${early} day${early === 1 ? "" : "s"} before ${s.payday!.name} is due.` : "";
    line = [before, s.leftMinor < 0 ? `You need ${m(-s.leftMinor)} more for your cards and bills.`
      : a.usualMinor && s.perDayMinor && s.perDayMinor < a.usualMinor && (early || !s.payday) ? `Spend ${m(s.perDayMinor)} a day, not your usual ${m(a.usualMinor)}, and it lasts.`
      : a.usualMinor ? `At your usual ${m(a.usualMinor)} a day.` : ""].filter(Boolean).join(" ");
  } else {
    big = m(a.lowest.minor); say = "is the least you'll have";
    line = `On ${longDay(a.lowest.date)}${s.payday && between(a.lowest.date, s.until) === 1 ? `, the day before ${s.payday.name}` : ""}${a.usualMinor ? `, at your usual ${m(a.usualMinor)} a day` : ""}.`;
  }
  return (
    <>
      <section className="art-top ah-top" aria-label={day ? "This day" : "How long it lasts"} aria-live="polite">
        <div className="big-num num" style={{ ["--fit" as string]: fit(big, 11) }}>{big}</div>
        <b className="art-say">{say}</b>
        <small className="num">{line}</small>
      </section>
      <section className="plane ah-plane" aria-label="The coming weeks">
        <div className="ah" role="group" aria-label="Days">
          {["Mon", "Tue", "Wed", "Thu", "Fri", "Sat", "Sun"].map((d) => <small key={d} aria-hidden="true">{d[0]}</small>)}
          {Array.from({ length: lead }, (_, i) => <span key={i} className="ah-d since num" aria-hidden="true"><i>{Number(iso(ms(today) - (lead - i) * DAY).slice(8))}</i></span>)}
          {days.map(({ date, leftMinor }) => {
            const l = of.get(date), top = l && [...l].sort((x, y) => Number(y.kind === "income") - Number(x.kind === "income") || y.minor - x.minor)[0], k = state(leftMinor);
            return (
              <button key={date} type="button" className={`ah-d num ${k} ${date === today ? "now" : ""}`} aria-pressed={on === date} onClick={() => setOn(on === date ? null : date)}
                aria-label={`${weekday(date)}: ${l ? `${names(l)}, ` : ""}${hide ? MASK : leftMinor < 0 ? `${m(-leftMinor)} short` : `${m(leftMinor)} left`}`}>
                {top ? <ComingMark e={top} className="ah-m" /> : <i>{Number(date.slice(8))}</i>}
              </button>
            );
          })}
        </div>
        <div className="ah-key"><span><i className="ok" />Covered</span>{days.some((d) => state(d.leftMinor) === "low") && <span><i className="low" />Tight</span>}{days.some((d) => d.leftMinor < 0) && <span><i className="no" />Not covered</span>}</div>
      </section>
      <section>
        <div className="sec-head"><h2>Coming up</h2></div>
        <div className="plane">
          {events.map((e, i) => (
            <div className="tx ah-row" key={i}>
              <ComingMark e={e} />
              <span className="t"><b>{e.name}</b><small>{e.date === today ? "Today" : weekday(e.date)}</small></span>
              <span className="a"><b className={`num ${e.kind === "income" ? "in" : ""}`}>{e.kind === "income" && !hide ? "+" : ""}{m(e.minor)}</b><small className={`num ${e.leftMinor < 0 ? "neg" : ""}`}>{m(Math.abs(e.leftMinor))} {e.leftMinor < 0 ? "short" : "left"}</small></span>
            </div>
          ))}
          {!events.some((e) => e.kind === "bill") && <p className="plane-note">No bills seen yet. Rent and subscriptions show here once Folio has seen them three months running, or add one with +, dated the day it's due.</p>}
        </div>
      </section>
      <p className="footnote sky-note">{a.usualMinor == null ? "Only bills are counted for now. After two weeks of payments, a usual day's spending is too." : "An estimate, from your balances, your regular bills and what a usual day costs you."}</p>
    </>
  );
}
