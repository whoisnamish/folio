import { useMemo, useState } from "react";
import { motion } from "motion/react";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fmtMonth, formatMoney, relTime, slotColor } from "../format.ts";
import { decimals, fromMinor } from "../../shared/money.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Skeleton, ThemeToggle, toast, useLoad, useMedia } from "../ui/kit.tsx";
import { TxnRow } from "../ui/TxnRow.tsx";
import { WalletCard } from "../ui/WalletCard.tsx";
import { CountUp } from "../ui/motion.tsx";
import { handOff, useHideAmounts, usePref } from "../ui/prefs.ts";
import TradingViewWidget from "@/components/TradingViewWidget";
import { MarketSheet } from "./MarketSheet.tsx";

const MASK = "••••••";
const greet = () => { const h = new Date().getHours(); return h < 5 ? "Good night" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
/** minor units in `from` → minor units in `to` at `rate` (1 from = rate to). */
const conv = (minor: number, from: string, to: string, rate: number) => Math.round(fromMinor(minor, from) * rate * 10 ** decimals(to));

/** Live reference rates from the account's base currency, shared by Home and the dashboard. */
function useRates(base: string) {
  const { data } = useLoad(() => api(`/fx/live?base=${base}&to=INR,USD,JPY,EUR`), [base]);
  return data as { base: string; date: string; rates: Record<string, number>; stale: boolean } | undefined;
}

export function Home() {
  const { user, setUser, version, refresh, go, openTxn, openImport, openAccount } = useApp();
  const { data, error } = useLoad(() => api("/home"), [version]);
  const desktop = useMedia("(min-width: 900px)");
  const rates = useRates(user.baseCurrency);
  const [hide, setHide] = useHideAmounts();
  const [shown, setShown] = usePref<string>("folio-display-ccy", user.baseCurrency);
  const [marketOpen, setMarketOpen] = useState(false);
  const first = user.name.split(" ")[0];
  // Base currency first, then INR and USD (what the person asked to switch between), without repeats.
  const ccys = [...new Set([user.baseCurrency, "INR", "USD"])];
  const display = ccys.includes(shown) && (shown === user.baseCurrency || rates?.rates[shown]) ? shown : user.baseCurrency;

  if (error) return <div className="screen"><p className="error">{error}</p></div>;
  if (!data) return <div className="screen"><Skeleton h={340} /><Skeleton h={80} /><Skeleton h={200} /></div>;

  const bal = data.balance as { minor: number; currency: string; counted: number; skipped: number };
  const rate = display === bal.currency ? 1 : rates?.rates[display] ?? null;
  const shownMinor = rate == null ? bal.minor : conv(bal.minor, bal.currency, display, rate);
  const money = (m: number, c: string) => (hide ? MASK : formatMoney(m, c));
  const cards = data.accounts.filter((a: any) => a.kind === "card" || a.kind === "bank");
  const openCard = (id: number) => { handOff("card", String(id)); go("cards"); };
  const markReviewed = async () => { const r = await api("/review", { method: "POST" }); setUser(r.user); refresh(); toast("Marked as reviewed"); };
  const insight = data.insights?.more?.[0];
  const other = ccys.find((c) => c !== user.baseCurrency) ?? "USD";
  const otherRate = rates?.rates[other];

  if (desktop) return <Dashboard data={data} rates={rates} hide={hide} setHide={setHide} display={display} setShown={setShown} ccys={ccys} shownMinor={shownMinor} openCard={openCard} />;

  return (
    <div className="screen home stack" style={{ gap: 22 }}>
      <header className="top-bar">
        <button className="who" onClick={() => go("settings")} aria-label="Profile and settings">
          <span className="avatar" aria-hidden="true">{first[0]?.toUpperCase()}</span>
          <span><small>{greet()}</small><b>{first}</b></span>
        </button>
        <div className="row" style={{ gap: 8 }}>
          <ThemeToggle />
          <button className="circle-btn glass" aria-label="Assistant" onClick={() => go("ask")}><Icon name="spark" /></button>
          <button className="circle-btn glass" aria-label={`${data.sinceLastVisit.count} new since your last visit`} onClick={() => go("activity")}><Icon name="bell" />{data.sinceLastVisit.count > 0 && <span className="dot" />}</button>
        </div>
      </header>

      {/* The glass folder: cards tucked inside, the balance on the front pocket. */}
      <section className="folder rise" aria-label="Balance and cards" data-tour="cards">
        <div className="folder-back" />
        <div className="folder-cards">
          {[...cards].slice(0, 3).reverse().map((a: any) => (
            <div className="folder-card" key={a.id}><WalletCard account={a} peek masked={hide} onClick={() => openCard(a.id)} /></div>
          ))}
          {cards.length === 0 && <button className="folder-card" onClick={() => openAccount("new")} style={{ height: "70%", borderRadius: 20, border: "1.5px dashed rgba(234,250,244,.35)", color: "#eafaf4", display: "grid", placeItems: "center", fontWeight: 600 }}>+ Add your first card</button>}
        </div>
        <div className="folder-pocket">
          <div className="between">
            <span className="lbl">Total balance
              <button className="eye" onClick={() => setHide(!hide)} aria-label={hide ? "Show amounts" : "Hide amounts"} aria-pressed={hide}><Icon name={hide ? "eyeOff" : "eye"} /></button>
            </span>
            <CcySwitch value={display} options={ccys} onChange={setShown} disabled={(c) => c !== user.baseCurrency && !rates?.rates[c]} />
          </div>
          <div className="pocket-row">
            <div style={{ minWidth: 0 }}>
              <div className="big-num num">{hide ? MASK : <CountUp id={`bal-${display}`} value={shownMinor} format={(v) => formatMoney(Math.round(v), display)} />}</div>
              <div className="sub">{display !== bal.currency ? `Converted from ${bal.currency} at today's rate` : `${bal.counted} account${bal.counted === 1 ? "" : "s"}${bal.skipped ? ` · ${bal.skipped} without a rate` : ""}`}</div>
            </div>
            <button className="circle-btn" style={{ background: "rgba(234,250,244,.16)", color: "#eafaf4" }} aria-label="All cards" onClick={() => go("cards")}><Icon name="chevron" /></button>
          </div>
        </div>
      </section>

      <nav className="g-row rise" aria-label="Quick actions">
        <button className="g-action" onClick={() => openTxn("new")}><span className="g-btn ink"><Icon name="plus" /></span>Add</button>
        <button className="g-action" onClick={() => openImport()}><span className="g-btn"><Icon name="tray" /></span>Import</button>
        <button className="g-action" onClick={() => go("plan")}><span className="g-btn"><Icon name="pie" /></span>Budget</button>
        <button className="g-action" onClick={() => go("invest")}><span className="g-btn"><Icon name="trend" /></span>Invest</button>
      </nav>

      <div className="duo-cards rise">
        <button className="gl-card" onClick={() => setShown(display === other ? user.baseCurrency : other)} aria-label="Exchange rate, tap to switch the balance currency">
          <span className="k"><Icon name="swap" />Exchange rate</span>
          <span className="v num">{otherRate ? `${fmtRate(otherRate)}` : "—"}</span>
          <span className="s">{otherRate ? `${other} per 1 ${user.baseCurrency}${rates?.date ? ` · ${new Date(rates.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : ""}` : "Rate unavailable offline"}</span>
        </button>
        <button className="gl-card ink" onClick={() => go("plan")}>
          <span className="k"><Icon name="spark" />Insight</span>
          <span className="s" style={{ fontSize: 13.5, lineHeight: 1.4 }}>{insight?.text ?? data.insights?.change ?? "Add a few transactions and Folio will start spotting patterns."}</span>
        </button>
      </div>

      <MonthPanel s={data.summary} week={data.week} hide={hide} />

      {data.sinceLastVisit.count > 0 && (
        <section className="visit-line" aria-label="Since your last visit">
          <button className="grow" onClick={() => go("activity")}>
            <span className="count-pill">{data.sinceLastVisit.count}</span>
            <span className="grow" style={{ minWidth: 0 }}><span className="headline" style={{ display: "block" }}>New since {relTime(data.sinceLastVisit.since)}</span></span>
          </button>
          <button className="btn small gray" onClick={markReviewed}>Mark reviewed</button>
        </section>
      )}

      <section aria-label="Recent transactions" data-tour="transactions">
        <div className="sec-head"><h2>Transactions</h2>{data.recent.length > 0 && <button onClick={() => go("activity")}>See all</button>}</div>
        <div className="list">
          {data.recent.slice(0, 5).map((t: any) => <TxnRow key={t.id} t={t} onClick={() => openTxn(t)} />)}
          {data.recent.length === 0 && <Empty icon="tray" title="No transactions yet"><p className="subhead">Paste your bank messages and Folio reads the amount, merchant, card and balance.</p><button className="btn primary small" onClick={() => openImport()}>Import bank messages</button></Empty>}
        </div>
        {data.needsReview > 0 && <button className="btn gray block" style={{ marginTop: 12 }} onClick={() => go("activity")}>{data.needsReview} to review</button>}
      </section>

      <Watch onEdit={() => setMarketOpen(true)} />
      {marketOpen && <MarketSheet onClose={() => setMarketOpen(false)} />}
    </div>
  );
}

const fmtRate = (r: number) => (r >= 100 ? r.toFixed(1) : r >= 1 ? r.toFixed(3) : r.toFixed(4));

/** Segmented currency switch; the light knob glides to the chosen currency. */
function CcySwitch({ value, options, onChange, disabled }: { value: string; options: string[]; onChange: (c: string) => void; disabled: (c: string) => boolean }) {
  return (
    <div className="ccy-switch" role="group" aria-label="Show balance in">
      {options.map((c) => (
        <button key={c} aria-pressed={value === c} disabled={disabled(c)} onClick={() => onChange(c)} style={disabled(c) ? { opacity: 0.4 } : undefined}>
          {value === c && <motion.span layoutId="ccy-knob" className="knob" style={{ left: 0, right: 0, top: 0, bottom: 0, zIndex: -1 }} />}
          {c}
        </button>
      ))}
    </div>
  );
}

function MonthPanel({ s, week, hide }: { s: any; week: any[]; hide: boolean }) {
  const { go } = useApp();
  const weekMax = Math.max(1, ...week.map((d: any) => d.total));
  return (
    <button className="month-panel" data-tour="budget" onClick={() => go("plan")} aria-label={`${fmtMonth(s.month)} spending`}>
      <span className="grow">
        <span className="eyebrow">{fmtMonth(s.month)}</span>
        {hide ? <span className="figure">{MASK}</span> : <CountUp id="home-month" className="figure" value={s.spent} format={(v) => formatMoney(Math.round(v), s.currency)} />}
        <span className="footnote muted" style={{ display: "block" }}>
          {s.budget != null ? (s.remaining >= 0 ? `${hide ? MASK : formatMoney(s.remaining, s.currency)} left of budget` : <span className="neg">Over budget</span>) : "spent · no budget set"}
        </span>
      </span>
      <span className="week-wrap">
        <span className="week" aria-hidden="true">
          {week.map((d: any, i: number) => (
            <span className={`day ${i === 6 ? "today" : ""}`} key={d.date}>
              <span className="cap">{d.parts.filter((p: any) => p.value > 0).map((p: any) => <i key={p.slot} style={{ height: `${(p.value / weekMax) * 100}%`, background: slotColor(p.slot) }} />)}</span>
              {new Date(`${d.date}T00:00:00`).toLocaleDateString("en-GB", { weekday: "narrow" })}
            </span>
          ))}
        </span>
      </span>
    </button>
  );
}

function Watch({ onEdit }: { onEdit: () => void }) {
  const { user } = useApp();
  const watch = user.marketSymbols ?? [];
  return (
    <section aria-label="Market watch">
      <div className="sec-head"><h2>Market watch</h2><button onClick={onEdit}>{watch.length ? "Edit" : "Add"}</button></div>
      {watch.length > 0
        ? <div className="market-frame"><TradingViewWidget symbols={watch} /></div>
        : <div className="card"><Empty icon="trend" title="Watch your markets"><p className="subhead">Paste a TradingView link to a stock, index or crypto and its live chart shows here.</p><button className="btn tinted small" onClick={onEdit}>Add a TradingView link</button></Empty></div>}
    </section>
  );
}

/* ============================== Website dashboard ============================== */

/** A column of dots per value: how many are lit shows the size. */
function DotBars({ values, rows = 6, alt = false }: { values: number[]; rows?: number; alt?: boolean }) {
  const max = Math.max(1e-9, ...values.map(Math.abs));
  return (
    <div className="dotbars" aria-hidden="true">
      {values.map((v, i) => { const n = v ? Math.max(1, Math.round((Math.abs(v) / max) * rows)) : 0; return <span key={i}>{Array.from({ length: rows }, (_, j) => <i key={j} className={j < n ? `on ${alt ? "alt" : ""}` : ""} />)}</span>; })}
    </div>
  );
}

function Dashboard({ data, rates, hide, setHide, display, setShown, ccys, shownMinor, openCard }: any) {
  const { user, go, openTxn, openImport, openAccount } = useApp();
  const port = useLoad(() => api("/portfolio?range=1M"), []);
  const s = data.summary, flow: { date: string; in: number; out: number }[] = data.flow, base = data.balance.currency;
  const money = (m: number, c = base) => (hide ? MASK : formatMoney(m, c));
  const last14 = flow.slice(-14);
  const tIn = flow.reduce((a, d) => a + d.in, 0), tOut = flow.reduce((a, d) => a + d.out, 0);
  const cards = data.accounts.filter((a: any) => a.kind === "card" || a.kind === "bank");
  const inr = port.data?.totals?.find((t: any) => t.value != null);
  const portHist: number[] = inr?.history?.map((p: any) => p.value) ?? [];
  const sample = (xs: number[], n: number) => (xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]));
  let run = 0; const netRun = last14.map((d) => (run += d.in - d.out));
  const first = user.name.split(" ")[0];

  return (
    <div className="screen stack" style={{ gap: 18 }}>
      <div className="between dash-hello rise" style={{ alignItems: "flex-end" }}>
        <div><h1>{greet()}, {first}</h1><p>{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long" })} · {data.insights?.change ?? "Here's where your money stands."}</p></div>
        <div className="row" style={{ gap: 8 }}>
          <ThemeToggle />
          <button className="circle-btn glass" onClick={() => setHide(!hide)} aria-pressed={hide} aria-label={hide ? "Show amounts" : "Hide amounts"}><Icon name={hide ? "eyeOff" : "eye"} /></button>
        </div>
      </div>

      <div className="dash">
        <section className="glass panel c-4 rise" aria-label="Cards">
          <div className="panel-h"><h3>My cards</h3><button className="btn plain small" onClick={() => go("cards")}>Manage</button></div>
          <div className="fan">
            {cards.slice(0, 3).map((a: any) => <div key={a.id}><WalletCard account={a} peek masked={hide} onClick={() => openCard(a.id)} /></div>)}
            {cards.length === 0 && <Empty icon="card" title="No cards yet"><button className="btn tinted small" onClick={() => openAccount("new")}>Add a card</button></Empty>}
          </div>
        </section>

        <div className="c-8" style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16 }}>
          <div className="glass stat rise">
            <div className="between"><span className="k"><span className="ic"><Icon name="wallet" /></span>Total balance</span>
              <div className="ccy-switch" style={{ background: "var(--fill)" }} role="group" aria-label="Currency">
                {ccys.map((c: string) => <button key={c} style={{ color: display === c ? "var(--on-ink)" : "var(--label-2)" }} aria-pressed={display === c} disabled={c !== base && !rates?.rates[c]} onClick={() => setShown(c)}>{display === c && <motion.span layoutId="dash-ccy" className="knob" style={{ inset: 0, background: "var(--ink)", zIndex: -1 }} />}{c}</button>)}
              </div>
            </div>
            <span className="v">{money(shownMinor, display)}</span>
            <span className="d">{display !== base ? `Converted from ${base} at the ECB reference rate` : `${data.balance.counted} account${data.balance.counted === 1 ? "" : "s"}`}</span>
            <DotBars values={netRun} />
          </div>
          <button className="glass stat rise" style={{ textAlign: "left" }} onClick={() => go("invest")}>
            <span className="k"><span className="ic"><Icon name="trend" /></span>Portfolio</span>
            <span className="v">{inr ? money(Math.round(inr.value * 100), "INR") : port.data ? (port.data.hasKey ? "No priced holdings" : "Connect Groww") : "…"}</span>
            <span className={`d ${inr?.dayChange > 0 ? "pos" : inr?.dayChange < 0 ? "neg" : ""}`}>{inr ? `${inr.dayChangePct > 0 ? "+" : ""}${inr.dayChangePct ?? 0}% today` : "Live prices from Groww"}</span>
            <DotBars values={sample(portHist, 14)} alt />
          </button>
          <button className="glass stat rise" style={{ textAlign: "left" }} onClick={() => { handOff("q", ""); go("activity"); }}>
            <span className="k"><span className="ic"><Icon name="in" /></span>Money in</span>
            <span className="v pos">{money(tIn)}</span><span className="d">Last 30 days</span>
            <DotBars values={last14.map((d) => d.in)} alt />
          </button>
          <button className="glass stat rise" style={{ textAlign: "left" }} onClick={() => go("plan")}>
            <span className="k"><span className="ic"><Icon name="send" /></span>Money out</span>
            <span className="v">{money(tOut)}</span><span className="d">Last 30 days</span>
            <DotBars values={last14.map((d) => d.out)} />
          </button>
        </div>

        <section className="glass panel c-8 rise" aria-label="Money flow">
          <div className="panel-h"><h3>Money flow</h3><div className="legend2"><span><i style={{ background: "var(--mint-500)" }} />In</span><span><i style={{ background: "var(--teal-600)" }} />Out</span><span className="meta">30 days</span></div></div>
          <Flow flow={flow} />
        </section>

        <section className="glass panel c-4 rise" aria-label="Spending">
          <div className="panel-h"><h3>Spending</h3><span className="meta">{fmtMonth(s.month)}</span></div>
          <Gauge pct={s.budget ? (s.spent / s.budget) * 100 : 0} over={s.budget != null && s.spent > s.budget}>
            <b>{money(s.spent, s.currency)}</b>
            <small>{s.budget != null ? `of ${money(s.budget, s.currency)} budget` : "No budget set"}</small>
          </Gauge>
          <button className="btn gray small" onClick={() => go("plan")}>{s.budget != null ? "Open budget" : "Set a budget"}</button>
        </section>

        <section className="glass panel c-4 rise" aria-label="Monthly overview">
          <div className="panel-h"><h3>Monthly overview</h3><span className="meta">Daily spend</span></div>
          <MonthDots flow={flow} />
        </section>

        <section className="glass panel c-8 rise" aria-label="Transactions">
          <div className="panel-h"><h3>Transactions</h3><div className="row" style={{ gap: 6 }}><button className="btn plain small" onClick={() => openImport()}>Import</button><button className="btn plain small" onClick={() => go("activity")}>See all</button></div></div>
          <div className="list">
            {data.recent.slice(0, 6).map((t: any) => <TxnRow key={t.id} t={t} onClick={() => openTxn(t)} />)}
            {data.recent.length === 0 && <Empty icon="tray" title="No transactions yet"><button className="btn primary small" onClick={() => openImport()}>Import bank messages</button></Empty>}
          </div>
        </section>
      </div>
    </div>
  );
}

function Flow({ flow }: { flow: { date: string; in: number; out: number }[] }) {
  const rows = 8, max = Math.max(1, ...flow.flatMap((d) => [d.in, d.out]));
  const lit = (v: number) => (v > 0 ? Math.max(1, Math.round((v / max) * rows)) : 0);
  return (
    <div className="flow" role="img" aria-label="Money in and out per day over the last 30 days">
      {flow.map((d) => (
        <div className="col" key={d.date} title={`${d.date}`}>
          <div className="up">{Array.from({ length: rows }, (_, j) => <i key={j} className={rows - j <= lit(d.in) ? "on" : ""} />)}</div>
          <div className="dn">{Array.from({ length: rows }, (_, j) => <i key={j} className={j < lit(d.out) ? "on" : ""} />)}</div>
        </div>
      ))}
    </div>
  );
}

/** Half-circle made of dots on three arcs; lit dots show the share of the budget used. */
function Gauge({ pct, over, children }: { pct: number; over: boolean; children: React.ReactNode }) {
  const arcs = useMemo(() => [{ r: 96, n: 26 }, { r: 82, n: 22 }, { r: 68, n: 18 }], []);
  const frac = Math.max(0, Math.min(1, pct / 100));
  return (
    <div className="gauge">
      <svg viewBox="0 0 220 120" role="img" aria-label={`${Math.round(pct)}% of budget used`}>
        {arcs.map(({ r, n }) => Array.from({ length: n }, (_, i) => {
          const a = Math.PI - (i / (n - 1)) * Math.PI, on = i < Math.round(frac * n);
          return <circle key={`${r}-${i}`} cx={110 + r * Math.cos(a)} cy={112 - r * Math.sin(a)} r={4.2} className={on ? (over ? "over" : "on") : ""} />;
        }))}
      </svg>
      <div className="c">{children}</div>
    </div>
  );
}

function MonthDots({ flow }: { flow: { date: string; in: number; out: number }[] }) {
  const now = new Date(), y = now.getFullYear(), m = now.getMonth();
  const days = new Date(y, m + 1, 0).getDate(), lead = (new Date(y, m, 1).getDay() + 6) % 7;
  const byDate = new Map(flow.map((d) => [d.date, d.out]));
  const vals = Array.from({ length: days }, (_, i) => byDate.get(`${y}-${String(m + 1).padStart(2, "0")}-${String(i + 1).padStart(2, "0")}`) ?? 0);
  const max = Math.max(1, ...vals);
  return (
    <div className="stack" style={{ gap: 8 }}>
      <div className="dow" aria-hidden="true">{["M", "T", "W", "T", "F", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}</div>
      <div className="month-dots" role="img" aria-label="Spending per day this month">
        {Array.from({ length: lead }, (_, i) => <span key={`l${i}`} />)}
        {vals.map((v, i) => <i key={i} data-l={v > 0 ? Math.max(1, Math.ceil((v / max) * 4)) : 0} className={i + 1 === now.getDate() ? "today" : i + 1 > now.getDate() ? "future" : ""} title={`${i + 1}`} />)}
      </div>
    </div>
  );
}
