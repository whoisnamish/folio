import { useMemo, useState } from "react";
import { api, type Account } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fmtMonth, formatMoney } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { LogoMark } from "../ui/Logo.tsx";
import { Empty, Skeleton, useLoad, useMedia } from "../ui/kit.tsx";
import { WalletCard } from "../ui/WalletCard.tsx";
import { Amt, Delta, Flag, MASK, Squares, TxRow, convMinor, currencyName, useRates } from "../ui/parts.tsx";
import { handOff, useHideAmounts, usePref } from "../ui/prefs.ts";
import { NewBell } from "../App.tsx";

const greet = () => { const h = new Date().getHours(); return h < 5 ? "Good evening" : h < 12 ? "Good morning" : h < 18 ? "Good afternoon" : "Good evening"; };
const monthShort = (m: string) => new Date(`${m}-01T00:00:00`).toLocaleDateString("en-GB", { month: "short" });
const pctChange = (now: number, before: number) => (before ? ((now - before) / Math.abs(before)) * 100 : null);

interface Overview {
  currency: string;
  months: { month: string; in: number; out: number; moved: number; byCategory: Record<string, number>; card: number; other: number; thirds: [number, number, number]; days: number }[];
  week: { in: number; out: number; net: number };
  categories: { id: string; name: string; icon: string; slot: number }[];
  points: { date: string; row: string; v: number }[];
}

/** Shared by both layouts: data, display currency and the balance converted into it. */
function useHomeData() {
  const { user, version } = useApp();
  const home = useLoad(() => api("/home"), [version]);
  const ov = useLoad<Overview>(() => api("/overview?months=7"), [version]);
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

export function Home() {
  const desktop = useMedia("(min-width: 900px)");
  return desktop ? <Overview /> : <Cash />;
}

/* ================================ Website: Overview ================================ */

function Overview() {
  const { user, go, openTxn, openImport, openAccount } = useApp();
  const d = useHomeData();
  const port = useLoad(() => api("/portfolio?range=1M"), []);
  const [frontId, setFrontId] = useState<number | null>(null);
  const [flowMonth, setFlowMonth] = useState<string | null>(null);
  const data = d.home.data, ov = d.ov.data;
  const first = user.name.split(" ")[0];

  const hello = (
    <div className="hello rise">
      <div><h1>{greet()}, {first}</h1><p>{new Date().toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric" })}</p>{d.home.data?.insights?.change && <p className="insight">{d.home.data.insights.change}</p>}</div>
      <div className="hello-actions">
        <label className="ccy-glass" title="Show amounts in another currency"><Flag ccy={d.display} size={26} />{d.display}<Icon name="chevDown" />
          <select value={d.display} onChange={(e) => d.setShown(e.target.value)} aria-label="Show amounts in">{d.ccys.map((c) => <option key={c} value={c} disabled={c !== user.baseCurrency && !d.rates?.rates[c]}>{c} · {currencyName(c)}</option>)}</select>
        </label>
        <button className="btn gray" onClick={() => openTxn("new")}><Icon name="arrowUR" />Add Expense</button>
        <button className="btn primary" onClick={() => openTxn("new-income")}><Icon name="plus" />Add Income</button>
      </div>
    </div>
  );
  if (d.home.error) return <div className="screen">{hello}<p className="error">{d.home.error}</p></div>;
  if (!data || !ov) return <div className="screen">{hello}<Skeleton h={220} /><Skeleton h={110} /><div className="dash"><Skeleton h={420} /><Skeleton h={300} /><Skeleton h={300} /></div></div>;

  const cards = faceOrder(data.accounts).slice(0, 5);
  const front = cards.find((a) => a.id === frontId) ?? cards[0];
  // Fan: the chosen card in front, the rest alternating left and right behind it.
  const others = cards.filter((a) => a.id !== front?.id);
  const slots: [Account, number][] = front ? [[front, 0], ...others.map((a, i): [Account, number] => [a, i % 2 === 0 ? -(Math.floor(i / 2) + 1) : Math.floor(i / 2) + 1])] : [];
  const fanStyle = (s: number) => {
    const a = Math.abs(s), dir = Math.sign(s);
    return { left: "50%", zIndex: 10 - a, transform: `translateX(calc(-50% + ${dir * (a === 1 ? 58 : 108)}%)) translateY(${a * 14}px) rotateY(${s === 0 ? -6 : -dir * (16 + a * 6)}deg) scale(${1 - a * 0.07})` };
  };

  const months = ov.months, cur = months[months.length - 1], prev = months[months.length - 2];
  const bal = data.balance as { minor: number; currency: string; counted: number };
  const monthNet = cur.in - cur.out;
  const balDelta = pctChange(bal.minor, bal.minor - monthNet);
  const pf = port.data?.totals?.find((t: any) => t.currency === "INR" && t.value != null);
  const pfHist: number[] = pf?.history?.map((p: any) => p.value) ?? [];
  // Twelve weekly columns for the stat-strip staircases, from the same per-day points as Money Flow.
  const weekly = (pick: (row: string) => boolean) => {
    const out = Array(12).fill(0), now = Date.now();
    for (const p of ov.points) if (pick(p.row)) { const age = Math.floor((now - Date.parse(`${p.date}T12:00:00`)) / (7 * 864e5)); if (age >= 0 && age < 12) out[11 - age] += p.v; }
    return out;
  };
  const wIn = weekly((r) => r === "in"), wOut = weekly((r) => r !== "in" && r !== "moved");
  let back = bal.minor;
  const wBal = wIn.map((_, i) => 11 - i).map((k) => { const v = back; back -= wIn[k] - wOut[k]; return v; }).reverse();
  const sample = (xs: number[], n: number) => (xs.length <= n ? xs : Array.from({ length: n }, (_, i) => xs[Math.round((i * (xs.length - 1)) / (n - 1))]));

  return (
    <div className="screen" style={{ gap: 0 }}>
      {hello}

      <section className="stage rise d1" aria-label="Your cards" data-tour="cards">
        <span className="stage-label">Your cards</span>
        <div className="stage-cards">
          {slots.map(([a, s]) => (
            <div key={a.id} className="sc" style={fanStyle(s)}>
              <WalletCard account={a} peek={s !== 0} masked={d.hide} onClick={() => { if (s === 0) { handOff("card", String(a.id)); go("cards"); } else setFrontId(a.id); }} />
            </div>
          ))}
          {cards.length === 0 && <button className="btn gray" style={{ position: "absolute", left: "50%", top: "30%", transform: "translateX(-50%)" }} onClick={() => openAccount("new")}><Icon name="plus" />Add your first card</button>}
        </div>
        {front && <div className="stage-side"><b>{front.cardType ?? front.name}</b><small>{front.balanceMinor != null ? <Amt minor={front.balanceMinor} ccy={front.currency} hide={d.hide} /> : "No balance yet"}</small></div>}
      </section>

      <section className="stats rise d2" aria-label="Summary">
        <div className="stat2">
          <div style={{ minWidth: 0 }}>
            <div className="k">Total Balance <Delta pct={balDelta} /></div>
            <div className="v"><Amt minor={d.toDisplay(bal.minor)} ccy={d.display} hide={d.hide} /></div>
          </div>
          <Squares values={wBal.map((v) => Math.max(0, v))} />
        </div>
        <button className="stat2" onClick={() => { handOff("type", "income"); go("activity"); }}>
          <div style={{ minWidth: 0 }}>
            <div className="k">Money In <Delta pct={pctChange(cur.in, prev?.in ?? 0)} /></div>
            <div className="v"><Amt minor={d.toDisplay(cur.in)} ccy={d.display} hide={d.hide} /></div>
          </div>
          <Squares values={wIn} />
        </button>
        <button className="stat2" onClick={() => go("plan")}>
          <div style={{ minWidth: 0 }}>
            <div className="k">Money Out <Delta pct={pctChange(cur.out, prev?.out ?? 0)} invert /></div>
            <div className="v"><Amt minor={d.toDisplay(cur.out)} ccy={d.display} hide={d.hide} /></div>
          </div>
          <Squares values={wOut} tone="red" />
        </button>
        <button className="stat2" onClick={() => go("invest")}>
          <div style={{ minWidth: 0 }}>
            <div className="k">Portfolio <Delta pct={pf?.dayChangePct} /></div>
            <div className="v">{pf ? <Amt minor={Math.round(pf.value * 100)} ccy="INR" hide={d.hide} /> : <span className="v-note">{port.data ? (port.data.hasKey ? "No priced holdings" : "Connect Groww") : "…"}</span>}</div>
          </div>
          <Squares values={sample(pfHist, 12)} />
        </button>
      </section>

      <div className="dash">
        <MoneyFlow ov={ov} month={flowMonth ?? cur.month} setMonth={setFlowMonth} hide={d.hide} />
        <SpendingPanel month={cur} currency={ov.currency} hide={d.hide} />
        <MonthlyPanel months={months} currency={ov.currency} hide={d.hide} />
        <section className="panel a-tx rise d5" aria-label="Transactions" data-tour="transactions">
          <div className="panel-h">
            <div className="tx-head"><h3>Transactions</h3><small><Amt minor={Math.abs(ov.week.net)} ccy={ov.currency} hide={d.hide} sign={ov.week.net >= 0 ? "+" : "−"} /> net this week</small></div>
            <div className="row" style={{ gap: 4 }}><button className="btn plain small" onClick={() => openImport()}>Import</button><button className="btn plain small" style={{ color: "var(--ink)" }} onClick={() => go("activity")}>View All</button></div>
          </div>
          <div className="tx-list">
            {data.recent.slice(0, 6).map((t: any) => <TxRow key={t.id} t={t} hide={d.hide} onClick={() => openTxn(t)} />)}
            {data.recent.length === 0 && <Empty icon="tray" title="No transactions yet"><button className="btn primary small" onClick={() => openImport()}>Import bank messages</button></Empty>}
          </div>
        </section>
      </div>
    </div>
  );
}

/** Money Flow: one row per kind of money, dots across the months sized by amount. */
function MoneyFlow({ ov, month, setMonth, hide }: { ov: Overview; month: string; setMonth: (m: string) => void; hide: boolean }) {
  const { go } = useApp();
  const months = ov.months;
  const sel = months.find((m) => m.month === month) ?? months[months.length - 1];
  // Rows: income, the four biggest spending categories over the period, then money moved between accounts.
  const totals = new Map<string, number>();
  for (const m of months) for (const [k, v] of Object.entries(m.byCategory)) totals.set(k, (totals.get(k) ?? 0) + v);
  const top = [...totals].filter(([, v]) => v > 0).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([k]) => k);
  const catName = (k: string) => ov.categories.find((c) => c.id === k)?.name ?? "Other";
  const rows: { key: string; label: string; tone: "in" | "out" | "moved" }[] = [
    { key: "in", label: "Income", tone: "in" },
    ...top.map((k) => ({ key: k, label: catName(k).split(/[ &/]/)[0], tone: "out" as const })),
    { key: "moved", label: "Moved", tone: "moved" },
  ];
  const max = Math.max(1, ...ov.points.map((p) => p.v));
  const n = months.length, selIdx = months.indexOf(sel);
  const place = (date: string) => {
    const i = months.findIndex((m) => m.month === date.slice(0, 7));
    if (i < 0) return null;
    const day = Number(date.slice(8, 10)), m = months[i];
    return { i, x: (i + 0.18 + 0.64 * ((day - 1) / Math.max(1, m.days - 1))) / n };
  };
  return (
    <section className="panel a-flow rise d3" aria-label="Money flow">
      <div className="panel-h">
        <h3>Money Flow</h3>
        <label className="month-select">{fmtMonth(sel.month).split(" ")[0]}<Icon name="chevDown" />
          <select value={sel.month} onChange={(e) => setMonth(e.target.value)} aria-label="Month">{months.map((m) => <option key={m.month} value={m.month}>{fmtMonth(m.month)}</option>)}</select>
        </label>
      </div>
      <button className="flow-big" onClick={() => { handOff("type", "income"); go("activity"); }}>
        <small>Money in</small>
        <b><Amt minor={sel.in} ccy={ov.currency} hide={hide} /></b>
      </button>
      <div className="flow-chart" role="img" aria-label={`Money in and out by month, ${fmtMonth(months[0].month)} to ${fmtMonth(months[n - 1].month)}`}>
        <div className="flow-grid" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>{months.map((m, i) => <i key={m.month} className={i === selIdx ? "on" : ""} />)}</div>
        {rows.map((r) => {
          const color = (i: number) => r.tone === "in" ? (i === selIdx ? "var(--green-900)" : "#c4cdd0") : r.tone === "moved" ? (i === selIdx ? "var(--red-500)" : "#f1aeb1") : (i === selIdx ? "#ec7075" : "#f5c2c4");
          const pts = ov.points.filter((p) => p.row === r.key).map((p) => ({ ...p, at: place(p.date) })).filter((p) => p.at);
          return (
            <div className="flow-row" key={r.key}>
              <span className="lbl">{r.label}</span>
              <div className="track">
                {pts.map((p, k) => {
                  const size = r.tone === "in" ? 12 + 18 * Math.sqrt(p.v / max) : 6 + 11 * Math.sqrt(p.v / max);
                  return <i key={k} className={`flow-dot ${r.tone === "in" ? "big" : ""}`} style={{ left: `${p.at!.x * 100}%`, width: size, height: size, background: color(p.at!.i) }} />;
                })}
              </div>
            </div>
          );
        })}
      </div>
      <div className="flow-x" style={{ gridTemplateColumns: `repeat(${n}, 1fr)` }}>{months.map((m) => <button key={m.month} className={m.month === sel.month ? "on" : ""} onClick={() => setMonth(m.month)}>{monthShort(m.month)}</button>)}</div>
    </section>
  );
}

/** Spending: a half-circle of dots split between card spending and everything else (cash, wallets, bank). */
function SpendingPanel({ month, currency, hide }: { month: Overview["months"][number]; currency: string; hide: boolean }) {
  const { go } = useApp();
  const total = Math.max(0, month.card + month.other);
  const cardShare = total ? Math.max(0, month.card) / total : 0;
  const arcs = [{ r: 104, n: 31 }, { r: 92, n: 27 }, { r: 80, n: 23 }];
  return (
    <section className="panel a-spend rise d3" aria-label="Spending">
      <div className="panel-h"><h3>Spending</h3><button className="arrow-btn" aria-label="Open budget" onClick={() => go("plan")}><Icon name="arrowUR" /></button></div>
      <div className="gauge2">
        <svg viewBox="0 0 230 124" role="img" aria-label={`${Math.round(cardShare * 100)}% of this month's spending on cards`}>
          {arcs.map(({ r, n }, ring) => Array.from({ length: n }, (_, i) => {
            const f = i / (n - 1), a = Math.PI - f * Math.PI;
            const on = total > 0;
            const fill = !on ? "rgba(23,34,31,.08)" : f <= cardShare ? "var(--green-900)" : "var(--green-400)";
            // Outer rings solid, inner rings lighter, as in the reference.
            const op = on ? 1 - ring * 0.18 : 1;
            return <circle key={`${r}-${i}`} cx={115 + r * Math.cos(a)} cy={116 - r * Math.sin(a)} r={4.4 - ring * 0.35} fill={fill} opacity={op} />;
          }))}
        </svg>
        <div className="c"><Icon name="card" /><small>TOTAL SPENT</small><b><Amt minor={total} ccy={currency} hide={hide} /></b></div>
      </div>
      <div className="split">
        <div><b><i style={{ background: "var(--green-900)" }} />{Math.round(cardShare * 100)}%</b><small>Card · <Amt minor={Math.max(0, month.card)} ccy={currency} hide={hide} /></small></div>
        <div><b><i style={{ background: "var(--green-400)" }} />{total ? 100 - Math.round(cardShare * 100) : 0}%</b><small>Cash & wallets · <Amt minor={Math.max(0, month.other)} ccy={currency} hide={hide} /></small></div>
      </div>
    </section>
  );
}

/** Monthly Overview: each month split into thirds; squares stack with spending, the top one marks a jump or a drop. */
function MonthlyPanel({ months, currency, hide }: { months: Overview["months"]; currency: string; hide: boolean }) {
  const { go } = useApp();
  const cur = months[months.length - 1], net = cur.in - cur.out;
  const max = Math.max(1, ...months.flatMap((m) => m.thirds));
  const ROWS = 11;
  let prev = 0;
  return (
    <section className="panel a-month rise d4" aria-label="Monthly overview">
      <div className="panel-h"><h3>Monthly Overview</h3><button className="arrow-btn" aria-label="Open activity" onClick={() => go("activity")}><Icon name="arrowUR" /></button></div>
      <div className="mo-head">
        <b><Amt minor={Math.abs(net)} ccy={currency} hide={hide} sign={net < 0 ? "−" : undefined} /><small>{monthShort(cur.month)} net</small></b>
        <div className="mo-legend"><span><i />Jump</span><span><i className="o" />Drop</span></div>
      </div>
      <div className="mo-chart" role="img" aria-label="Spending in each third of each month">
        {months.map((m) => (
          <div className="mo-month" key={m.month}>
            {m.thirds.map((v, k) => {
              const h = v > 0 ? Math.max(1, Math.round((v / max) * ROWS)) : 0;
              const mark = h ? (v >= prev ? "jump" : "drop") : "";
              prev = v;
              return (
                <div className="mo-col" key={k}>
                  {Array.from({ length: ROWS }, (_, j) => <i key={j} className={j < h - 1 ? (j > h * 0.66 ? "l3" : j > h * 0.33 ? "l2" : "") : j === h - 1 ? mark : "bg"} />)}
                </div>
              );
            })}
          </div>
        ))}
      </div>
      <div className="mo-x">{months.map((m) => <span key={m.month} className={m.month === cur.month ? "on" : ""}>{monthShort(m.month)}</span>)}</div>
    </section>
  );
}

/* ================================ Phone: Cash ================================ */

function Cash() {
  const { user, go, openTxn, openImport, openAccount, version } = useApp();
  const d = useHomeData();
  const [backFirst, setBackFirst] = useState(false);
  const data = d.home.data;
  const first = user.name.split(" ")[0];
  const top = (
    <header className="m-top">
      <span className="brand"><LogoMark size={24} /><b>Folio</b></span>
      <div className="r">
        <NewBell onClick={() => go("activity")} version={version} />
        <button className="avatar" aria-label="Profile and settings" onClick={() => go("settings")}>{first[0]?.toUpperCase()}</button>
      </div>
    </header>
  );
  if (d.home.error) return <div className="screen">{top}<p className="error">{d.home.error}</p></div>;
  if (!data) return <div className="screen">{top}<Skeleton h={304} /><Skeleton h={90} /><Skeleton h={80} /></div>;

  const cards = faceOrder(data.accounts);
  const pair = backFirst ? [cards[0], cards[1]] : [cards[1], cards[0]]; // [behind, in front]
  const front = pair[1] ?? cards[0];
  const bal = data.balance as { minor: number; currency: string };
  const s = data.summary;
  const other = d.ccys.find((c) => c !== user.baseCurrency) ?? "USD";
  const rate = d.rates?.rates[other], prevRate = d.rates?.previous?.[other];
  const insight: string | undefined = data.insights?.more?.find((m: any) => !/budget/i.test(m.key))?.text;
  const daysLeft = (() => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth() + 1, 0).getDate() - n.getDate() + 1; })();

  return (
    <div className="screen" style={{ gap: 22 }}>
      {top}

      <section className="wallet rise" aria-label="Balance and cards" data-tour="cards">
        {/* The holder: one outline with a tab rising from the top edge, as in the reference. */}
        <svg className="wallet-shape" viewBox="0 0 360 304" preserveAspectRatio="none" aria-hidden="true">
          <path d="M0 46Q0 14 32 14H110Q117 14 120 7Q123 0 131 0H229Q237 0 240 7Q243 14 250 14H328Q360 14 360 46V272Q360 304 328 304H32Q0 304 0 272Z" />
        </svg>
        <div className="wallet-cards">
          {pair.map((a, i) => a && (
            <div key={a.id}><WalletCard account={a} peek masked={d.hide} onClick={() => { if (i === 1) { handOff("card", String(a.id)); go("cards"); } else setBackFirst((b) => !b); }} /></div>
          ))}
          {cards.length === 0 && <button className="btn gray" style={{ position: "absolute", left: 0, right: 0, top: 30 }} onClick={() => openAccount("new")}><Icon name="plus" />Add your first card</button>}
        </div>
        <div className="pocket">
          <div className="k">Balance<button onClick={() => d.setHide(!d.hide)} aria-label={d.hide ? "Show balance" : "Hide balance"} aria-pressed={d.hide}><Icon name={d.hide ? "eye" : "eyeOff"} /></button></div>
          <div className="row2">
            <div className="v"><Amt minor={d.toDisplay(bal.minor)} ccy={d.display} hide={d.hide} className="light" /></div>
            <label className="ccy-pill"><Flag ccy={d.display} />{d.display}<Icon name="chevDown" className="chev" />
              <select value={d.display} onChange={(e) => d.setShown(e.target.value)} aria-label="Show balance in">
                {d.ccys.map((c) => <option key={c} value={c} disabled={c !== user.baseCurrency && !d.rates?.rates[c]}>{c} · {currencyName(c)}</option>)}
              </select>
            </label>
          </div>
        </div>
      </section>

      <nav className="acts rise d1" aria-label="Quick actions">
        <button className="act" onClick={() => openTxn("new")}><span className="c"><Icon name="arrowUR" /></span>Add Expense</button>
        <button className="act" onClick={() => openTxn("new-income")}><span className="c"><Icon name="plus" /></span>Add Income</button>
        <button className="act" onClick={() => (front ? openAccount(front) : openAccount("new"))}><span className="c"><Icon name="bank" /></span>Card Details</button>
        <button className="act" onClick={() => { handOff("type", ""); go("activity"); }}><span className="c"><Icon name="receipt" /></span>Statements</button>
      </nav>

      <div className="sec-title rise d2"><h2>Exchange Rate</h2></div>
      <button className="fx-row rise d2" onClick={() => d.setShown(d.display === other ? user.baseCurrency : other)} aria-label={`Exchange rate. Tap to show your balance in ${d.display === other ? user.baseCurrency : other}`}>
        <span className="flags2"><Flag ccy={user.baseCurrency} /><Flag ccy={other} /></span>
        <span className="grow">
          <b className="num">{rate ? `1 ${user.baseCurrency} = ${rate >= 1 ? rate.toFixed(2) : rate.toFixed(4)} ${other}` : "Rate unavailable"}</b>
          <small>{d.rates?.date ? `ECB reference rate · ${new Date(d.rates.date).toLocaleDateString("en-GB", { day: "numeric", month: "short" })}` : "Live rate"}</small>
        </span>
        {rate && prevRate ? <Delta pct={((rate - prevRate) / prevRate) * 100} /> : null}
      </button>

      <button className="budget-card rise d3" onClick={() => go("plan")} data-tour="budget">
        {s.budget != null ? <>
          <b>{d.hide ? MASK : formatMoney(Math.max(0, s.remaining), s.currency)} {s.remaining >= 0 ? "left this month" : "over budget"}</b>
          <small>{d.hide ? MASK : formatMoney(s.spent, s.currency)} spent{s.remaining > 0 ? ` · about ${d.hide ? MASK : formatMoney(Math.floor(s.remaining / daysLeft), s.currency)} a day for ${daysLeft} day${daysLeft === 1 ? "" : "s"}` : ""}</small>
          <span className={`progress thin ${s.spent > s.budget ? "over" : s.pctUsed >= user.alertThreshold ? "warning" : ""}`}><i style={{ width: `${Math.min(100, s.pctUsed)}%` }} /></span>
          {insight && <small className="insight-line"><Icon name="spark" />{insight}</small>}
        </> : <>
          <b>Set a monthly budget</b>
          <small>{d.hide ? MASK : formatMoney(s.spent, s.currency)} spent so far in {fmtMonth(s.month).split(" ")[0]}. A budget shows what's left and a daily limit.</small>
        </>}
      </button>

      <div className="sec-title rise d4"><h2>Transactions</h2>{data.recent.length > 0 && <button onClick={() => go("activity")}>See all</button>}</div>
      <section className="panel rise d4" style={{ padding: "8px 10px" }} aria-label="Recent transactions" data-tour="transactions">
        <div className="tx-list" style={{ margin: 0 }}>
          {data.recent.slice(0, 5).map((t: any) => <TxRow key={t.id} t={t} hide={d.hide} onClick={() => openTxn(t)} />)}
          {data.recent.length === 0 && <Empty icon="tray" title="No transactions yet"><p className="footnote muted">Paste your bank messages and Folio reads the amount, merchant and card.</p><button className="btn primary small" onClick={() => openImport()}>Import bank messages</button></Empty>}
        </div>
      </section>
      {data.needsReview > 0 && <button className="btn gray block" onClick={() => go("activity")}>{data.needsReview} to review</button>}
    </div>
  );
}
