/**
 * Real-looking pieces of Folio for onboarding: issuers' own card art, an iPhone-style notification,
 * a budget, a list of sorted purchases and a savings chart. Built from the same parts as the app, in
 * the person's own currency, so what they see first is what they'll actually use.
 *
 * Figures here are examples (the screens say so); nothing is read from an account.
 */
import { motion } from "motion/react";
import { useEffect, useState } from "react";
import { formatMoney, toMinor } from "../../shared/money.ts";
import { Icon } from "./Icon.tsx";
import { LogoMark } from "./Logo.tsx";
import { Odometer } from "./parts.tsx";

/** Rough example scale from yen, so example figures read naturally in each currency. */
const SCALE: Record<string, number> = { JPY: 1, INR: 0.57, USD: 0.0067, EUR: 0.0062, GBP: 0.0053, SGD: 0.009, AUD: 0.0103, CAD: 0.0093 };
/** An example amount given in yen, shown in `ccy`, rounded to a natural step. */
export function ex(jpy: number, ccy: string) {
  const v = jpy * (SCALE[ccy] ?? 0.0067);
  const step = v >= 10000 ? 100 : v >= 1000 ? 10 : v >= 100 ? 1 : 0.5;
  return Math.round(v / step) * step;
}
/** Money without trailing .00: ¥61,579, ₹35,100, $412. */
export const money = (major: number, ccy: string) => formatMoney(toMinor(String(major), ccy) ?? 0, ccy).replace(/\.00(?!\d)/, "");

const SPRING = { type: "spring", visualDuration: 0.5, bounce: 0.12 } as const;

/** Issuers' card art (public/cards), fanned with depth. */
export const CARDS = [
  { file: "chase-sapphire-reserve", name: "Chase Sapphire Reserve" },
  { file: "amex-blue-cash", name: "American Express Blue Cash" },
  { file: "amex-platinum", name: "American Express Platinum" },
];
export function CardFan({ compact = false }: { compact?: boolean }) {
  const pose = compact
    ? [{ x: -46, y: 18, r: -10 }, { x: 46, y: 8, r: 8 }, { x: 0, y: -14, r: -2 }]
    : [{ x: -64, y: 26, r: -12 }, { x: 62, y: 12, r: 10 }, { x: 0, y: -22, r: -3 }];
  return (
    <div className={`sc-fan ${compact ? "compact" : ""}`} aria-hidden="true">
      {CARDS.map((c, i) => (
        <motion.img key={c.file} src={`/cards/${c.file}.webp`} alt="" width={480} height={304} draggable={false} decoding="async"
          initial={{ opacity: 0, y: 60, rotate: 0, scale: 0.9 }}
          animate={{ opacity: 1, x: pose[i].x, y: pose[i].y, rotate: pose[i].r, scale: 1 }}
          transition={{ ...SPRING, delay: 0.08 + i * 0.09 }} style={{ zIndex: i }} />
      ))}
    </div>
  );
}

/** An iPhone-style notification from Folio (or, with `messages`, a bank's text arriving in Messages). */
export function Notice({ title, body, delay = 0.7, when = "now", messages = false }: { title: string; body: string; delay?: number; when?: string; messages?: boolean }) {
  return (
    <motion.div className="sc-notice" aria-hidden="true" initial={{ opacity: 0, y: -26, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ ...SPRING, delay }}>
      <span className="sc-notice-ic">{messages ? <span className="sc-msg"><Icon name="chat" /></span> : <LogoMark size={38} />}</span>
      <span className="sc-notice-t"><span className="sc-row"><b>{messages ? "Messages" : "Folio"}</b><small>{when}</small></span><strong>{title}</strong><span>{body}</span></span>
    </motion.div>
  );
}

/** A number that rolls from `from` to `to` once it's on screen (Reduce Motion: shown at `to`). */
export function Rolling({ from, to, ccy, delay = 900 }: { from: number; to: number; ccy: string; delay?: number }) {
  const [v, setV] = useState(from);
  useEffect(() => { const t = setTimeout(() => setV(to), delay); return () => clearTimeout(t); }, [to, delay]);
  useEffect(() => { if (v !== from) setV(to); }, [to]); // eslint-disable-line react-hooks/exhaustive-deps
  return <Odometer text={money(v, ccy)} />;
}

/** Total balance, as a frosted pill. */
export function BalancePill({ ccy, delay = 0.45 }: { ccy: string; delay?: number }) {
  return (
    <motion.div className="sc-pill" aria-hidden="true" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay }}>
      <small>Total balance · 3 cards</small>
      <b><Rolling from={ex(398240, ccy)} to={ex(412860, ccy)} ccy={ccy} delay={1300} /></b>
    </motion.div>
  );
}

const card = (delay: number) => ({ initial: { opacity: 0, y: 22, scale: 0.97 }, animate: { opacity: 1, y: 0, scale: 1 }, transition: { ...SPRING, delay } });

/** Purchases sorted as they arrive. */
export function Purchases({ ccy, delay = 0, compact = false }: { ccy: string; delay?: number; compact?: boolean }) {
  const rows = ccy === "INR"
    ? [["Swiggy", "Food & drink", "cup", 680], ["Amazon", "Shopping", "bag", 3640], ["Uber", "Transport", "car", 1280]]
    : [["Starbucks", "Food & drink", "cup", 680], ["Uniqlo", "Shopping", "bag", 3640], ["Suica top-up", "Transport", "car", 2000]];
  return (
    <motion.div className="sc-card" aria-hidden="true" {...card(delay)}>
      {!compact && <div className="sc-head"><span>Today</span><small>Sorted automatically</small></div>}
      {(compact ? rows.slice(0, 2) : rows).map(([name, cat, icon, jpy], i) => (
        <motion.div key={name as string} className="sc-tx" initial={{ opacity: 0, x: -10 }} animate={{ opacity: 1, x: 0 }} transition={{ ...SPRING, delay: delay + 0.25 + i * 0.08 }}>
          <span className="sc-ic"><Icon name={icon as string} /></span>
          <span className="sc-grow"><b>{name}</b><small>{cat}</small></span>
          <b className="sc-num">−{money(ex(jpy as number, ccy), ccy)}</b>
        </motion.div>
      ))}
    </motion.div>
  );
}

/** Budget left this month, a daily limit, and how far through the month it is. */
/** `left` and `daily` (major units) personalise it; otherwise an example. */
export function BudgetCard({ ccy, delay = 0, compact = false, left, daily }: { ccy: string; delay?: number; compact?: boolean; left?: number; daily?: number }) {
  const now = new Date(), days = new Date(now.getFullYear(), now.getMonth() + 1, 0).getDate() - now.getDate() + 1;
  const to = left ?? ex(61579, ccy), from = left ? Math.round(left * 1.05) : ex(64579, ccy);
  return (
    <motion.div className="sc-card" aria-hidden="true" {...card(delay)}>
      <div className="sc-head"><span>{now.toLocaleDateString("en-GB", { month: "long" })} budget</span><small>On track</small></div>
      <div className="sc-big"><Rolling from={from} to={to} ccy={ccy} delay={(delay + 0.9) * 1000} /> <span className="unit">left</span></div>
      <div className="sc-bar"><motion.i initial={{ width: 0 }} animate={{ width: "23%" }} transition={{ ...SPRING, delay: delay + 0.35 }} /><s style={{ left: "37%" }} /></div>
      {!compact && <small className="sc-foot">About {money(daily ?? Math.round(to / days), ccy)} a day{daily ? "" : days === 1 ? " for today" : ` for ${days} days`}</small>}
    </motion.div>
  );
}

/** One balance across cards and currencies. */
export function CardsCard({ ccy, delay = 0 }: { ccy: string; delay?: number; compact?: boolean }) {
  return (
    <motion.div className="sc-card sc-cards" aria-hidden="true" {...card(delay)}>
      <img src="/cards/chase-sapphire-reserve.webp" alt="" width={480} height={304} draggable={false} />
      <span className="sc-grow"><small>All cards · 2 currencies</small><b><Rolling from={ex(398240, ccy)} to={ex(412860, ccy)} ccy={ccy} delay={(delay + 0.9) * 1000} /></b></span>
    </motion.div>
  );
}

/** A savings goal filling up. */
/** A year's worth of `monthly` set aside, 38% of the way there (an example of how it fills). */
export function GoalCard({ ccy, delay = 0, monthly }: { ccy: string; delay?: number; compact?: boolean; monthly?: number }) {
  const target = monthly ? monthly * 12 : ex(120000, ccy), saved = Math.round(target * 0.38);
  return (
    <motion.div className="sc-card" aria-hidden="true" {...card(delay)}>
      <div className="sc-head"><span>Set aside first</span><small>38%</small></div>
      <div className="sc-big">{money(saved, ccy)} <span className="unit">of {money(target, ccy)}</span></div>
      <div className="sc-bar"><motion.i initial={{ width: 0 }} animate={{ width: "38%" }} transition={{ ...SPRING, delay: delay + 0.35 }} /></div>
    </motion.div>
  );
}

/**
 * Twelve months of what could be kept, as a line that draws itself in, ending at the year's total.
 * `monthly` is the amount per month (major units).
 */
export function SavingsChart({ monthly, ccy, children }: { monthly: number; ccy: string; children?: React.ReactNode }) {
  const W = 320, H = 150, n = 12;
  // Gently accelerating, like a habit settling in: month 1 keeps less than month 12.
  const pts = Array.from({ length: n }, (_, i) => { const t = (i + 1) / n; return { x: (i / (n - 1)) * W, y: H - 12 - (H - 30) * (t * (0.6 + 0.4 * t)) }; });
  const line = pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.y.toFixed(1)}`).join(" ");
  const area = `${line} L${W} ${H} L0 ${H} Z`;
  const months = Array.from({ length: n }, (_, i) => new Date(new Date().getFullYear(), new Date().getMonth() + i, 1).toLocaleDateString("en-GB", { month: "short" }));
  return (
    <motion.div className="sc-card sc-chart" aria-hidden="true" {...card(0.05)}>
      <div className="sc-head"><span>Kept over the next year</span><small>Example</small></div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none">
        <defs><linearGradient id="scg" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="#4ade80" stopOpacity=".32" /><stop offset="1" stopColor="#4ade80" stopOpacity="0" /></linearGradient></defs>
        {[0.25, 0.5, 0.75].map((f) => <line key={f} x1="0" x2={W} y1={H * f} y2={H * f} className="grid" />)}
        <motion.path d={area} fill="url(#scg)" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5, delay: 0.7 }} />
        <motion.path d={line} className="ln" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.9, ease: [0.23, 1, 0.32, 1], delay: 0.2 }} />
        <motion.circle cx={pts[n - 1].x - 4} cy={pts[n - 1].y} r="5" className="dot" initial={{ scale: 0 }} animate={{ scale: 1 }} transition={{ ...SPRING, delay: 1.05 }} />
      </svg>
      <div className="sc-months">{months.filter((_, i) => i % 2 === 0).map((m) => <span key={m}>{m}</span>)}</div>
      <motion.div className="sc-tag" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ ...SPRING, delay: 1.1 }}>
        <small>A month</small><b><Odometer text={money(monthly, ccy)} /></b>
      </motion.div>
      {children}
    </motion.div>
  );
}

/**
 * How much of onboarding is done, as a thin bar across the top. It moves by scaleX only (compositor,
 * 60fps), easing in and out between steps the way an on-screen move should.
 */
export function TopProgress({ value, label }: { value: number; label: string }) {
  const v = Math.max(0, Math.min(1, value));
  return (
    <div className="wl-bar" role="progressbar" aria-label={label} aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(v * 100)}>
      <i style={{ transform: `scaleX(${v})` }} />
    </div>
  );
}

/** Changing screens: in with a short slide and fade (300 ms, ease-out); out faster (180 ms). */
const EASE_OUT = [0.23, 1, 0.32, 1] as const;
export const STEP_MOTION = {
  variants: {
    in: (d: number) => ({ opacity: 0, x: 24 * d }),
    on: { opacity: 1, x: 0, transition: { duration: 0.3, ease: EASE_OUT } },
    out: (d: number) => ({ opacity: 0, x: -24 * d, transition: { duration: 0.18, ease: EASE_OUT } }),
  },
  initial: "in", animate: "on", exit: "out",
} as const;
/** Rows arrive one after another, 80 ms apart, after the title. */
export const rowIn = (i: number, after = 0.12) => ({
  initial: { opacity: 0, y: 14 }, animate: { opacity: 1, y: 0 },
  transition: { duration: 0.32, ease: EASE_OUT, delay: after + i * 0.08 },
});
