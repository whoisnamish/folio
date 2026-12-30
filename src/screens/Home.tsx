import { Suspense, useEffect, useMemo, useState } from "react";
import { api, type Account } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fmtDate, fmtMonth, formatMoney, usedPct, veilText } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { LogoMark } from "../ui/Logo.tsx";
import { Empty, Skeleton, useLoad, useMedia } from "../ui/kit.tsx";
import { Folder } from "../ui/Folder.tsx";
import { COLOURS, cardLook } from "../../shared/cardThemes.ts";
import { WalletCard } from "../ui/WalletCard.tsx";
const WalletCardMini = ({ account }: { account: Account }) => <WalletCard account={account} mini />;
import { Amt, Delta, Flag, MASK, Odometer, Squares, TxRow, convMinor, currencyName, useRates } from "../ui/parts.tsx";
import { pushState } from "../ui/push.ts";
import { handOff, useHideAmounts, usePref } from "../ui/prefs.ts";
import { Bell } from "../App.tsx";
import { SafeCard } from "./Safe.tsx";
import { FriendsLine } from "../ui/Friend.tsx";
import { keepTrying } from "../ui/later.ts";
import { Avatar, Btn, IconBtn } from "../ui/controls.tsx";
import { flushSync } from "react-dom";
import { PillSelect } from "../ui/Pills.tsx";

const greet = () => { const h = new Date().getHours(); return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const monthShort = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short" });
const pctChange = (now: number, before: number) => (before ? ((now - before) / Math.abs(before)) * 100 : null);
const shortDate = (d: string) => fmtDate(d, { day: "numeric", month: "short" });

export interface Overview {
  currency: string;
  months: { month: string; in: number; out: number; moved: number; byCategory: Record<string, number>; card: number; other: number; thirds: [number, number, number]; days: number }[];
  week: { in: number; out: number; net: number };
  categories: { id: string; name: string; icon: string; slot: number }[];
  points: { date: string; row: string; v: number }[];
  expected: { date: string; v: number; name: string; kind: string }[];
}
interface IncomeSource { id: number; kind: string; name: string; currency: string; receivedMinor: number; outstandingMinor: number; next: { expectedDate: string | null; outstandingMinor: number; status: string } | null }

/** Search brings the glass engine with it, so it loads after Home is up (and at the latest when a finger lands on the magnifier). */
type SearchView = typeof import("./Search.tsx").Search;
let SearchNow: SearchView | null = null;
const loadSearch = () => keepTrying(() => import("./Search.tsx")).then((m) => { SearchNow = m.Search; });
/** Once it's here it opens in the same tap, which is what lets an iPhone bring its keyboard up. Before that, a plain field holds the place. */
function SearchHere({ onClose }: { onClose: () => void }) {
  const [, again] = useState(0);
  useEffect(() => { if (SearchNow) return; let on = true; void loadSearch().then(() => { if (on) again(1); }); return () => { on = false; }; }, []);
  if (SearchNow) return <SearchNow onClose={onClose} />;
  return <><div className="gs-dim" onClick={onClose} aria-hidden="true" /><div className="gs"><span className="gi plain-gi gs-field bg-[var(--ctl)] text-[color:var(--ink)]"><Icon name="search" /><input autoFocus aria-label="Search Folio" placeholder="Search" /></span><button className="gs-close" onClick={onClose}>Cancel</button></div></>;
}

/** Shared by both layouts: data, display currency and the balance converted into it. */
function useHomeData() {
  const { user, version } = useApp();
  const home = useLoad(() => api("/home"), [version], { saved: "/home" });
  const ov = useLoad<Overview>(() => api("/overview?months=7"), [version], { saved: "/overview?months=7" });
  const rates = useRates(user.baseCurrency);
  const [hide, setHide] = useHideAmounts();
  const [shown, setShown] = usePref<string>("folio-display-ccy", user.baseCurrency);
  const ccys = useMemo(() => [...new Set([user.baseCurrency, "INR", "USD", "JPY", "EUR"])], [user.baseCurrency]);
  const display = shown === user.baseCurrency || rates?.rates[shown] ? shown : user.baseCurrency;
  const toDisplay = (minor: number) => {
    if (display === user.baseCurrency) return minor;
    const r = rates?.rates[display];
    return r ? convMinor(minor, user.baseCurrency, display, r) : minor;
  };
  return { home, ov, rates, hide, setHide, display, setShown, ccys, toDisplay };
}

/** Cards and bank accounts first, then wallets and cash. */
const faceOrder = (accounts: Account[]) => [...accounts].sort((a, b) => Number(b.kind === "card") - Number(a.kind === "card"));
/** The next scholarship (or other) payment still owed, for "expected" notes. */
const nextIncome = (income: IncomeSource[] | undefined) => (income ?? []).find((s) => s.next && s.next.outstandingMinor > 0 && s.next.expectedDate);

export function Home() {
  const desktop = useMedia("(min-width: 900px)");
  return desktop ? <OverviewScreen /> : <Cash />;
}

/* ================================ Website: Overview ================================ */

function OverviewScreen() {
  const { user, go, openTxn, openImport, openAccount, openCard, addExpense } = useApp();
  const d = useHomeData();
  const port = useLoad(() => api("/portfolio?range=1M&quick=1"), [], { then: () => api("/portfolio?range=1M") });
  const [frontId, setFrontId] = useState<number | null>(null);
  const data = d.home.data, ov = d.ov.data;
  const first = user.name.split(" ")[0];

  const hello = (
    <div className="hello g12 rise">
      <div>
        <h1>{greet()}, {first}</h1>
        <p>{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>
        {data?.insights?.change && <p className="insight">{veilText(data.insights.change)}</p>}
      </div>
      <div className="hello-actions">
        <PillSelect className="ccy-glass" align="end" label="Show amounts in" value={d.display} onChange={d.setShown} options={d.ccys.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}`, disabled: c !== user.baseCurrency && !d.rates?.rates[c] }))} face={<><Flag ccy={d.display} size={26} />{d.display}<Icon name="chevDown" /></>} />
        <Btn className="btn gray" onClick={() => openTxn("new-income")}><Icon name="in" />Add Income</Btn>
        <Btn className="btn primary" onClick={addExpense}><Icon name="plus" />Add Expense</Btn>
      </div>
    </div>
  );
  if (d.home.error) return <div className="screen">{hello}<p className="error">{d.home.error}</p></div>;
  if (!data || !ov) return <div className="screen ov-grid">{hello}<div className="g4"><Skeleton h={330} /></div><div className="g8"><Skeleton h={330} /></div><div className="g8"><Skeleton h={380} /></div><div className="g4"><Skeleton h={380} /></div></div>;

  const cards = faceOrder(data.accounts);
  const front = cards.find((a) => a.id === frontId) ?? cards[0];
  const months = ov.months, cur = months[months.length - 1], prev = months[months.length - 2];
  const bal = data.balance as { minor: number; currency: string; counted: number };
  const monthNet = cur.in - cur.out;
  const pf = port.data?.totals?.find((t: any) => t.currency === "INR" && t.value != null);
  const pfHist: number[] = pf?.history?.map((p: any) => p.value) ?? [];
  const sample = (xs: number[], n: number) => (xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]));
  // Twelve weekly columns for the tile sparklines, from the same per-day points as Money Flow.
  const weekly = (pick: (row: string) => boolean) => {
    const out = Array(12).fill(0), now = Date.now();
    for (const p of ov.points) if (pick(p.row)) { const age = Math.floor((now - Date.parse(`${p.date}T12:00:00`)) / (7 * 864e5)); if (age >= 0 && age < 12) out[11 - age] += p.v; }
    return out;
  };
  const wIn = weekly((r) => r === "in"), wOut = weekly((r) => r !== "in" && r !== "moved");
  let back = bal.minor;
  const wBal = wIn.map((_, i) => 11 - i).map((k) => { const v = back; back -= wIn[k] - wOut[k]; return v; }).reverse();
  const owed = nextIncome(data.income);

  return (
    <div className="screen ov-grid">
      {hello}
      {data.safe && <SafeCard safe={data.safe} hide={d.hide} className="g12" />}
      {data.friends && <FriendsLine of={data.friends} hide={d.hide} className="g12" />}
      {user.profile?.focus && <SetupProgress hasCard={cards.length > 0} hasBudget={data.summary.budget != null} hasTxn={data.recent.length > 0} className="g12" />}

      <section className="panel g4 cards-panel rise d1" aria-label="Your cards" data-tour="cards">
        <div className="panel-h"><h3>Your cards</h3><Btn className="btn plain small" onClick={() => go("cards")}>Manage</Btn></div>
        {cards.length ? (
          <Folder cards={cards} frontId={front?.id ?? null} onPick={setFrontId} onOpen={openCard} masked={d.hide}>
            <div className="row2">
              <div style={{ minWidth: 0 }}>
                <div className="k truncate">{front.name}</div>
                <div className="v">{front.balanceMinor != null ? <Amt roll minor={front.balanceMinor} ccy={front.currency} hide={d.hide} className="light" /> : <span style={{ fontSize: 18 }}>No balance yet</span>}</div>
              </div>
              <button className="f-open" onClick={() => openCard(front)} aria-label={`Open ${front.name}`}><Icon name="chevron" /></button>
            </div>
          </Folder>
        ) : <Empty icon="card" title="No cards yet"><Btn className="btn small" onClick={() => openAccount("new")}><Icon name="plus" />Add a card</Btn></Empty>}
      </section>

      <section className="g8 tiles rise d2" aria-label="Summary" data-tour="summary">
        <button className="tile2" onClick={() => d.setHide(!d.hide)} aria-pressed={d.hide} title={d.hide ? "Show amounts" : "Hide amounts"}>
          <span className="tk"><span className="ti"><Icon name="wallet" /></span>Total balance{bal.counted > 0 && <Delta pct={pctChange(bal.minor, bal.minor - monthNet)} />}</span>
          <span className={`tv ${bal.counted ? "" : "muted"}`}>{bal.counted ? <Amt roll minor={d.toDisplay(bal.minor)} ccy={d.display} hide={d.hide} /> : "Not known yet"}</span>
          <span className="tsub">{!bal.counted ? "Add a balance to a card or account" : <>{bal.counted} account{bal.counted === 1 ? "" : "s"}{d.display !== bal.currency ? ` · converted from ${bal.currency}` : ""}</>}</span>
          <Squares values={!bal.counted ? [] : wBal.map((v) => Math.max(0, v))} />
        </button>
        <button className="tile2" onClick={() => go("plan")}>
          <span className="tk"><span className="ti"><Icon name="in" /></span>Money in<Delta pct={pctChange(cur.in, prev?.in ?? 0)} /></span>
          <span className="tv pos"><Amt roll minor={d.toDisplay(cur.in)} ccy={d.display} hide={d.hide} /></span>
          <span className="tsub">{owed ? <>{owed.name.split(" (")[0]} · <Amt minor={owed.next!.outstandingMinor} ccy={owed.currency} hide={d.hide} /> {owed.next!.status === "overdue" ? "overdue since" : "due"} {shortDate(owed.next!.expectedDate!)}</> : `${fmtMonth(cur.month)}`}</span>
          <Squares values={wIn} />
        </button>
        <button className="tile2" onClick={() => go("plan")}>
          <span className="tk"><span className="ti"><Icon name="arrowUR" /></span>Money out<Delta pct={pctChange(cur.out, prev?.out ?? 0)} invert /></span>
          <span className="tv"><Amt roll minor={d.toDisplay(cur.out)} ccy={d.display} hide={d.hide} /></span>
          <span className="tsub">{fmtMonth(cur.month)} · vs <Amt minor={d.toDisplay(prev?.out ?? 0)} ccy={d.display} hide={d.hide} /> last month</span>
          <Squares values={wOut} tone="red" />
        </button>
        <button className="tile2" onClick={() => go("invest")}>
          <span className="tk"><span className="ti"><Icon name="trend" /></span>Portfolio<Delta pct={pf?.dayChangePct} /></span>
          <span className="tv">{pf ? <Amt minor={Math.round(pf.value * 100)} ccy="INR" hide={d.hide} /> : <span className="v-note">{port.data ? "Nothing yet" : "…"}</span>}</span>
          <span className="tsub">{pf ? "Prices from NSE" : "Add the shares you own"}</span>
          <Squares values={sample(pfHist, 12)} />
        </button>
      </section>

      <MoneyFlow ov={ov} hide={d.hide} className="g8" />
      <SpendingPanel month={cur} budget={data.summary.budget} currency={ov.currency} hide={d.hide} className="g4" />
      <BalancesPanel accounts={data.accounts} base={bal.currency} rates={d.rates?.rates} hide={d.hide} className="g4" />

      <section className="panel g8 rise d5" aria-label="Transactions" data-tour="transactions">
        <div className="panel-h">
          <div className="tx-head"><h3>Transactions</h3><small><Amt minor={Math.abs(ov.week.net)} ccy={ov.currency} hide={d.hide} sign={ov.week.net >= 0 ? "+" : "−"} /> net this week</small></div>
          <div className="row" style={{ gap: 4 }}><Btn className="btn plain small" onClick={() => openImport()}>Import</Btn><Btn className="btn plain small" style={{ color: "var(--ink)" }} onClick={() => go("activity")}>View all</Btn></div>
        </div>
        <div className="tx-list">
          {data.recent.slice(0, 6).map((t: any) => <TxRow key={t.id} t={t} hide={d.hide} onClick={() => openTxn(t)} />)}
          {data.recent.length === 0 && <Empty icon="tray" title="No transactions yet"><Btn className="btn primary small" onClick={() => openImport()}>Import bank messages</Btn></Empty>}
        </div>
      </section>
    </div>
  );
}

/** Category colours for Money Flow: distinct, readable on the light panels. */
const FLOW_COLORS = ["#e5484d", "#f08c4a", "#e7b23e", "#8d6ad8", "#3d7fd6"];

/**
 * Money Flow: one column per month. Money in rises above the line (solid = received, outlined =
 * still expected); spending hangs below it, stacked by category. Hovering or tapping a month shows
 * its totals in the header.
 */
export function MoneyFlow({ ov, hide, className = "" }: { ov: Overview; hide: boolean; className?: string }) {
  const months = ov.months;
  const [sel, setSel] = useState(months[months.length - 1].month);
  const m = months.find((x) => x.month === sel) ?? months[months.length - 1];
  const totals = new Map<string, number>();
  for (const x of months) for (const [k, v] of Object.entries(x.byCategory)) totals.set(k, (totals.get(k) ?? 0) + v);
  const top = [...totals].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 5).map(([k]) => k);
  const name = (k: string) => (k === "none" ? "Uncategorised" : ov.categories.find((c) => c.id === k)?.name ?? "Other");
  const expectedBy = (mm: string) => ov.expected.filter((e) => e.date.startsWith(mm)).reduce((a, e) => a + e.v, 0);
  const segs = (x: (typeof months)[number]) => {
    const parts = top.map((k, i) => ({ k, v: Math.max(0, x.byCategory[k] ?? 0), c: FLOW_COLORS[i] }));
    const rest = Math.max(0, x.out - parts.reduce((a, p) => a + p.v, 0));
    return [...parts, { k: "other", v: rest, c: "#b9c3c6" }];
  };
  const maxIn = Math.max(1, ...months.map((x) => x.in + expectedBy(x.month)));
  const maxOut = Math.max(1, ...months.map((x) => x.out));
  const max = Math.max(maxIn, maxOut);
  const net = m.in - m.out;
  return (
    <section className={`panel flow2 rise d3 ${className}`} aria-label="Money flow" data-tour="money">
      <div className="panel-h">
        <div><h3>Money Flow</h3><small className="faint">Money in and out by month · {fmtMonth(months[0].month).split(" ")[0]} – {fmtMonth(months[months.length - 1].month)}</small></div>
        <PillSelect className="month-select" align="end" label="Month" value={m.month} onChange={setSel} options={months.map((x) => ({ value: x.month, label: fmtMonth(x.month) }))} />
      </div>
      <div className="flow-sum">
        <div><small><i style={{ background: "var(--green-500)" }} />Money in</small><b className="pos"><Amt roll minor={m.in} ccy={ov.currency} hide={hide} /></b>{expectedBy(m.month) > 0 && <span className="faint">+ <Amt minor={expectedBy(m.month)} ccy={ov.currency} hide={hide} /> expected</span>}</div>
        <div><small><i style={{ background: "var(--red-500)" }} />Money out</small><b><Amt roll minor={m.out} ccy={ov.currency} hide={hide} /></b></div>
        <div><small>Net</small><b className={net >= 0 ? "pos" : "neg"}><Amt roll minor={Math.abs(net)} ccy={ov.currency} hide={hide} sign={net >= 0 ? "+" : "−"} /></b></div>
      </div>
      <div className="flow-chart2" role="img" aria-label={`Money in and money out for each month from ${fmtMonth(months[0].month)} to ${fmtMonth(months[months.length - 1].month)}`}>
        <span className="axis top">{hide ? "" : formatMoney(max, ov.currency)}</span>
        <span className="axis mid">0</span>
        <span className="axis bot">{hide ? "" : formatMoney(max, ov.currency)}</span>
        {months.map((x) => {
          const exp = expectedBy(x.month);
          return (
            <button key={x.month} className={`fcol ${x.month === m.month ? "on" : ""}`} onClick={() => setSel(x.month)} onMouseEnter={() => setSel(x.month)} aria-label={`${fmtMonth(x.month)}: ${formatMoney(x.in, ov.currency)} in, ${formatMoney(x.out, ov.currency)} out`}>
              <span className="up">
                {exp > 0 && <i className="exp" style={{ height: `${(exp / max) * 100}%` }} />}
                <i className="in" style={{ height: `${(x.in / max) * 100}%` }} />
              </span>
              <span className="dn">{segs(x).filter((s) => s.v > 0).map((s) => <i key={s.k} style={{ height: `${(s.v / max) * 100}%`, background: s.c }} />)}</span>
              <span className="mx">{monthShort(x.month)}</span>
            </button>
          );
        })}
      </div>
      <div className="flow-legend">
        <span><i style={{ background: "var(--green-500)" }} />Money in</span>
        {ov.expected.length > 0 && <span><i className="exp" />Expected income</span>}
        {top.map((k, i) => <span key={k}><i style={{ background: FLOW_COLORS[i] }} />{name(k)} <em><Amt minor={totals.get(k) ?? 0} ccy={ov.currency} hide={hide} /></em></span>)}
        <span><i style={{ background: "#b9c3c6" }} />Other</span>
      </div>
    </section>
  );
}

/** Spending: dots fill with the share of the monthly budget used, coloured by card vs cash & wallets. */
function SpendingPanel({ month, budget, currency, hide, className = "" }: { month: Overview["months"][number]; budget: number | null; currency: string; hide: boolean; className?: string }) {
  const { go } = useApp();
  const total = Math.max(0, month.card + month.other);
  const cardShare = total ? Math.max(0, month.card) / total : 0;
  const used = budget ? Math.min(1, total / budget) : total ? 1 : 0;
  const over = budget != null && total > budget;
  const arcs = [{ r: 104, n: 30 }, { r: 91, n: 26 }, { r: 78, n: 22 }];
  return (
    <section className={`panel rise d3 ${className}`} aria-label="Spending">
      <div className="panel-h"><h3>Spending</h3><button className="arrow-btn" aria-label="Open budget" onClick={() => go("plan")}><Icon name="arrowUR" /></button></div>
      <div className="gauge3">
        <svg viewBox="0 0 236 126" role="img" aria-label={budget ? `${Math.round((total / budget) * 100)}% of the monthly budget used` : "Spending this month"}>
          {arcs.map(({ r, n }) => Array.from({ length: n }, (_, i) => {
            const f = i / (n - 1), a = Math.PI - f * Math.PI;
            const lit = f <= used + 1e-9 && total > 0;
            const fill = !lit ? "rgba(23,34,31,.08)" : over ? "var(--red-500)" : f <= used * cardShare ? "var(--green-900)" : "var(--green-400)";
            return <circle key={`${r}-${i}`} cx={118 + r * Math.cos(a)} cy={118 - r * Math.sin(a)} r={3.9} fill={fill} className="gdot" style={{ animationDelay: `${Math.round(f * 500)}ms` }} />;
          }))}
        </svg>
        <div className="c"><small>TOTAL SPENT</small><b><Amt roll minor={total} ccy={currency} hide={hide} /></b>{budget != null && <span className="faint">of <Amt minor={budget} ccy={currency} hide={hide} /></span>}</div>
      </div>
      <div className="split">
        <div><b><i style={{ background: "var(--green-900)" }} />{Math.round(cardShare * 100)}%</b><small>Card · <Amt minor={Math.max(0, month.card)} ccy={currency} hide={hide} /></small></div>
        <div><b><i style={{ background: "var(--green-400)" }} />{total ? 100 - Math.round(cardShare * 100) : 0}%</b><small>Cash & wallets · <Amt minor={Math.max(0, month.other)} ccy={currency} hide={hide} /></small></div>
      </div>
    </section>
  );
}

/** Colour of each card finish, for the balance split bar. */
/** Each account's part of the bar: its card's own colour, or the next one along when it has none. */
const BAR = ["#c9a45c", "#5f93b8", "#b8622f", "#5cc48c", "#8d6bb0", "#8a949b"];

/**
 * Balances: money that sits in an account (cash, wallets like Suica, prepaid forex cards, bank
 * accounts) — not credit cards, whose balance is money owed. A split bar shows how the total is
 * spread; each row is one account with its last update. Amounts in other currencies are converted
 * for the total and the split at the live rate, and shown in their own currency on the row.
 */
function BalancesPanel({ accounts, base, rates, hide, className = "" }: { accounts: Account[]; base: string; rates?: Record<string, number>; hide: boolean; className?: string }) {
  const { openCard, openAccount } = useApp();
  const held = accounts.filter((a) => a.balanceMinor != null && !/credit/i.test(a.cardType ?? ""));
  const inBase = (a: Account) => (a.currency === base ? a.balanceMinor! : rates?.[a.currency] ? convMinor(a.balanceMinor!, a.currency, base, 1 / rates[a.currency]) : null);
  const rows = held.map((a) => ({ a, v: inBase(a) })).sort((x, y) => (y.v ?? 0) - (x.v ?? 0));
  const total = rows.reduce((t, r) => t + Math.max(0, r.v ?? 0), 0);
  const when = (a: Account) => a.lastTopup && /prepaid|forex/i.test(a.cardType ?? "") ? `Topped up ${shortDate(a.lastTopup)}`
    : a.balanceAsOf ? `Updated ${shortDate(a.balanceAsOf.slice(0, 10))}${a.balanceSource === "sms" ? " · bank message" : ""}` : "Entered by you";
  return (
    <section className={`panel bal-panel rise d4 ${className}`} aria-label="Balances" data-tour="balances">
      <div className="panel-h"><h3>Balances</h3><button className="arrow-btn" aria-label="Add an account" onClick={() => openAccount("new")}><Icon name="plus" /></button></div>
      {rows.length === 0 ? <Empty icon="wallet" title="No balances yet"><p className="footnote muted">Cash, Suica and prepaid cards show here once they have a balance.</p></Empty> : <>
        <div className="bal-total">
          <small>Across {rows.length} account{rows.length === 1 ? "" : "s"}</small>
          <b><Amt roll minor={total} ccy={base} hide={hide} /></b>
        </div>
        <div className="bal-split" role="img" aria-label="How your balance is split between accounts">
          {rows.filter((r) => (r.v ?? 0) > 0).map((r, i) => <i key={r.a.id} title={r.a.name} style={{ flexGrow: r.v!, background: COLOURS[cardLook(r.a.theme).colour].dot ?? BAR[i % BAR.length] }} />)}
        </div>
        <div className="bal-rows">
          {rows.map(({ a, v }) => (
            <button key={a.id} className="bal-row" onClick={() => openCard(a)}>
              <span className="bal-mini"><WalletCardMini account={a} /></span>
              <span className="bal-mid"><b className="truncate">{a.name}</b><small className="truncate">{when(a)}</small></span>
              <span className="bal-amt"><b className="num"><Amt minor={a.balanceMinor!} ccy={a.currency} hide={hide} /></b><small>{v != null && total ? `${Math.round((Math.max(0, v) / total) * 100)}%` : a.currency}</small></span>
            </button>
          ))}
        </div>
      </>}
    </section>
  );
}

/* ================================ Phone: Home ================================ */

function Cash() {
  const { user, go, openTxn, openImport, openAccount, openCard, version } = useApp();
  const [finding, setFinding] = useState(false);
  const d = useHomeData();
  const [frontId, setFrontId] = useState<number | null>(null);
  const data = d.home.data;
  const first = user.name.split(" ")[0];
  const top = (
    <header className={`m-top ${finding ? "finding" : ""}`}>
      {finding && <SearchHere onClose={() => setFinding(false)} />}
      <span className="brand"><LogoMark size={30} /><b>Folio</b></span>
      <div className="r">
        <IconBtn icon="search" label="Search" onPointerDown={() => { void loadSearch(); }} onClick={() => { flushSync(() => setFinding(true)); }} />
        <Suspense fallback={<span className="bell stand"><Icon name="bell" /></span>}><Bell version={version} /></Suspense>
        <button className="ava-btn" aria-label="Profile and settings" onClick={() => go("settings")}><Avatar name={first} src={user.avatar} /></button>
      </div>
    </header>
  );
  if (d.home.error) return <div className="screen">{top}<p className="error">{d.home.error}</p></div>;
  if (!data) return <div className="screen">{top}<Skeleton h={320} /><Skeleton h={90} /><Skeleton h={80} /></div>;

  const cards = faceOrder(data.accounts);
  const front = cards.find((a) => a.id === frontId) ?? cards[0];
  const bal = data.balance as { minor: number; currency: string; counted: number };
  const s = data.summary;
  const other = d.ccys.find((c) => c !== user.baseCurrency) ?? "USD";
  const rate = d.rates?.rates[other], prevRate = d.rates?.previous?.[other];
  const daysLeft = (() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate() - n.getDate() + 1; })();
  const monthPct = (() => { const n = new Date(), days = new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate(); return Math.round(((n.getDate() - 1 + n.getHours() / 24) / days) * 100); })();
  const owed = nextIncome(data.income);

  return (
    <div className="screen" style={{ gap: 22 }}>
      {top}

      <section className="rise" aria-label="Balance and cards" data-tour="cards">
        <Folder cards={cards} frontId={front?.id ?? null} onPick={setFrontId} onOpen={openCard} onFlap={() => go(user.profile?.focus === "invest" && !bal.counted ? "market" : "cards")} masked={d.hide} className="m-folder" empty={{ label: "Add your card", onClick: () => openAccount("new") }}>
          <div className="k">{bal.counted || !user.profile?.focus ? "Balance" : <FaceLabel />}{(bal.counted > 0 || user.profile?.focus !== "invest") && <button onClick={() => d.setHide(!d.hide)} aria-label={d.hide ? "Show balance" : "Hide balance"} aria-pressed={d.hide}><Icon name={d.hide ? "eye" : "eyeOff"} /></button>}</div>
          <div className="row2">
            {/* A long balance shrinks to fit beside the currency pill instead of pushing it off the card. */}
            <div className="v" style={{ ["--fit" as string]: bal.counted ? Math.min(1, 11 / Math.max(11, formatMoney(d.toDisplay(bal.minor), d.display).length)) : 1 }}>{bal.counted ? <Amt roll minor={d.toDisplay(bal.minor)} ccy={d.display} hide={d.hide} className="light" /> : user.profile?.focus ? <Face spent={s.spent} ccy={s.currency} hide={d.hide} /> : <span style={{ fontSize: 20 }}>Not known yet</span>}</div>
            {(bal.counted > 0 || !user.profile?.focus) && <PillSelect className="ccy-pill" align="end" label="Show balance in" value={d.display} onChange={d.setShown} options={d.ccys.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}`, disabled: c !== user.baseCurrency && !d.rates?.rates[c] }))} face={<><Flag ccy={d.display} />{d.display}<Icon name="chevDown" className="chev" /></>} />}
          </div>
        </Folder>
      </section>

      {(data.recent.length === 0 || user.profile?.focus) && <SetupProgress hasCard={cards.length > 0} hasBudget={s.budget != null} hasTxn={data.recent.length > 0} />}

      {data.safe && <SafeCard safe={data.safe} hide={d.hide} />}
      {data.friends && <FriendsLine of={data.friends} hide={d.hide} />}

      <button className="budget-card rise d2" onClick={() => go("plan")} data-tour="budget">
        {s.budget != null ? <>
          <b><Amt roll minor={Math.abs(s.remaining)} ccy={s.currency} hide={d.hide} /> {s.remaining >= 0 ? "left this month" : "over budget"}</b>
          <small><Amt roll minor={s.spent} ccy={s.currency} hide={d.hide} /> spent{s.remaining > 0 && !data.safe ? <> · about <Amt roll minor={Math.floor(s.remaining / daysLeft)} ccy={s.currency} hide={d.hide} /> a day for {daysLeft} day{daysLeft === 1 ? "" : "s"}</> : ""}</small>
          {/* The bar is how much is spent; the tick is how far through the month it is. */}
          <span className="budget-track">
            <span className={`progress thin grow-in ${s.spent > s.budget ? "over" : s.pctUsed >= user.alertThreshold ? "warning" : ""}`}><i style={{ width: `${Math.min(100, s.pctUsed)}%` }} /></span>
            <i className="month-tick" style={{ left: `${monthPct}%` }} aria-hidden="true" />
          </span>
          <small className="faint">{usedPct(s.pctUsed)} of budget used · {monthPct}% of {fmtMonth(s.month).split(" ")[0]} gone</small>
        </> : <>
          <b>Set a monthly budget</b>
          <small>{s.spent < 0 ? <><Amt roll minor={-s.spent} ccy={s.currency} hide={d.hide} /> more came back than went out in {fmtMonth(s.month).split(" ")[0]}.</> : <><Amt roll minor={s.spent} ccy={s.currency} hide={d.hide} /> spent so far in {fmtMonth(s.month).split(" ")[0]}.</>} A budget shows what's left and a daily limit.</small>
        </>}
        {owed && (owed.next!.status === "overdue" || !data.safe?.payday) && <small className="insight-line"><Icon name={owed.kind === "scholarship" ? "cap" : "in"} />{owed.name.split(" (")[0]}: {d.hide ? MASK : formatMoney(owed.next!.outstandingMinor, owed.currency)} {owed.next!.status === "overdue" ? "expected since" : "expected"} {shortDate(owed.next!.expectedDate!)}{owed.next!.status === "overdue" ? " · not marked received yet" : ""}</small>}
      </button>

      <div className="sec-title rise d2"><h2>Recent</h2>{data.recent.length > 0 && <button onClick={() => go("activity")}>See all</button>}</div>
      <section className="panel rise d2" style={{ padding: "8px 10px" }} aria-label="Recent transactions" data-tour="transactions">
        <div className="tx-list" style={{ margin: 0 }}>
          {data.recent.slice(0, 5).map((t: any) => <TxRow key={t.id} t={t} hide={d.hide} onClick={() => openTxn(t)} />)}
          {data.recent.length === 0 && <Empty icon="tray" title="No transactions yet"><p className="footnote muted">Paste your bank messages and Folio reads the amount, merchant and card.</p><Btn className="btn gray small" onClick={() => openImport()}>Import bank messages</Btn></Empty>}
        </div>
      </section>

      {data.recent.length > 0 && !user.profile?.focus && <SetupProgress hasCard={cards.length > 0} hasBudget={s.budget != null} hasTxn />}
      <QuietNudge recent={data.recent} onPaste={() => openImport()} />

      {/* Reference information, not an action: it sits below the things you do, and the balance's own
          currency pill is where the display currency changes. */}
      <div className="fx-row rise d4" aria-label="Exchange rate">
        <span className="flags2"><Flag ccy={user.baseCurrency} /><Flag ccy={other} /></span>
        <span className="grow">
          <b className="num">{rate ? <>1 {user.baseCurrency} = <Odometer text={rate >= 1 ? rate.toFixed(2) : rate.toFixed(4)} /> {other}</> : "Rate unavailable"}</b>
          <small>{d.rates?.date ? `ECB reference rate · ${new Date(d.rates.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Live rate"}</small>
        </span>
        {rate && prevRate ? <Delta pct={((rate - prevRate) / prevRate) * 100} /> : null}
      </div>
          </div>
  );
}

/** Until a balance is known, the folder says what matters to its owner: what went out, what is put aside, what they follow. */
function FaceLabel() {
  const { user } = useApp(), p = user.profile;
  return <>{p?.focus === "save" ? `Saved for ${{ trip: "a trip", laptop: "a laptop", cushion: "a cushion" }[p.goalKind ?? "cushion"]}` : p?.focus === "invest" ? "You follow" : "Spent this month"}</>;
}
function Face({ spent, ccy, hide }: { spent: number; ccy: string; hide: boolean }) {
  const { user, version } = useApp(), focus = user.profile?.focus;
  const goal = useLoad(() => (focus === "save" ? api("/goal") : Promise.resolve(null)), [version, focus]).data as any;
  if (focus === "invest") { const n = user.marketSymbols.length; return <span>{n} {n === 1 ? "share" : "shares"}</span>; }
  if (focus === "save" && goal?.goal) return <Amt roll minor={goal.goal.savedMinor} ccy={goal.currency} hide={hide} className="light" />;
  return <Amt roll minor={spent} ccy={ccy} hide={hide} className="light" />;
}

/**
 * Getting set up. Whoever told Folio what matters to them sees up to three things still to do, chosen for that answer; it is
 * gone once all are done. Everyone else sees the next of four.
 */
function SetupProgress({ hasCard, hasBudget, hasTxn, className = "" }: { hasCard: boolean; hasBudget: boolean; hasTxn: boolean; className?: string }) {
  const { user, version, go, openAccount, addExpense } = useApp(), { focus, pay } = user.profile ?? {};
  const [push, setPush] = useState<boolean | null>(null);
  useEffect(() => { pushState().then((st) => setPush(st === "on")).catch(() => setPush(false)); }, []);
  const auto = pay === "apple" || pay === "text";
  const more = useLoad(async () => (focus ? { linked: auto ? await api("/automation").then((r) => r.sms.count + r.wallet.count > 0) : true, saved: focus === "save" ? await api("/goal").then((r) => (r.goal?.savedMinor ?? 0) > 0) : true, owns: focus === "invest" ? await api("/portfolio?quick=1").then((r) => (r.holdings ?? []).length > 0) : true } : null), [version, focus, auto]).data;
  if (push === null || (focus && !more)) return null;
  const card = { done: hasCard, icon: "card", label: "Add your card", run: () => openAccount("new") }, txn = { done: hasTxn, icon: "plus", label: "Add your first payment", run: addExpense },
    budget = { done: hasBudget, icon: "pie", label: "Set a monthly budget", run: () => go("plan") }, bell = { done: push, icon: "bell", label: "Turn on notifications", run: () => { handOff("settings", "notify"); go("settings"); } };
  const link = { done: !!more?.linked, icon: pay === "text" ? "chat" : "phone", label: pay === "text" ? "Connect your bank texts" : "Connect Apple Pay", run: () => { handOff("settings", "automation"); go("settings"); } };
  const steps = !focus ? [card, txn, budget, bell]
    : focus === "invest" ? [{ done: !!more?.owns, icon: "trend", label: "Add what you own", run: () => go("invest") }, bell]
    : [...(auto ? [link] : []), ...(focus === "save" ? [{ done: !!more?.saved, icon: "plant", label: "Put the first money aside", run: () => go("plan") }] : []), txn, card, bell];
  const done = steps.filter((x) => x.done).length, left = steps.filter((x) => !x.done), next = left[0];
  if (!next) return null;
  const head = <><span className="sp-top"><b>{focus ? "Getting started" : "Finish setting up"}</b><small>{done} of {steps.length} done</small></span>
    <span className="sp-bar" aria-hidden="true">{steps.map((x, i) => <i key={i} className={i < done ? "on" : ""} />)}</span></>;
  if (focus) return <section className={`home-setup rows rise d2 ${className}`} aria-label="Getting started" data-tour="todo">{head}<div>{left.slice(0, 3).map((x) => <button key={x.label} type="button" onClick={x.run}><Icon name={x.icon} /><span>{x.label}</span><Icon name="chevron" /></button>)}</div></section>;
  return <button className="home-setup rise d2" onClick={next.run}>{head}<span className="sp-next">Next: {next.label}<Icon name="chevron" /></span></button>;
}

/**
 * Nothing added for four days or more: the budget is probably missing bank texts. A quiet card, not
 * an alert, with the paste sheet one tap away. Gone once something new is added.
 */
function QuietNudge({ recent, onPaste }: { recent: { createdAt: string }[]; onPaste: () => void }) {
  if (!recent.length) return null;
  const last = recent.reduce((a, t) => (t.createdAt > a ? t.createdAt : a), "");
  const days = Math.floor((Date.now() - Date.parse(last)) / 864e5);
  if (!last || days < 4) return null;
  return (
    <button className="quiet-nudge rise d2" onClick={onPaste}>
      <span className="qn-ic" aria-hidden="true"><Icon name="chat" /></span>
      <span className="grow" style={{ minWidth: 0 }}><b>Any bank texts to add?</b><small>Nothing new for {days} days. Paste them in and your budget is right again.</small></span>
      <Icon name="chevron" className="chev" />
    </button>
  );
}
