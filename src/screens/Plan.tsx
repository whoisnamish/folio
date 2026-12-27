import { GOAL_NAME } from "../../shared/focus.ts";
import { Btn, IconBtn } from "../ui/controls.tsx";
import { BigNumber, Choices, DatePill, FormDelete, FormTop, PillInput } from "../ui/Form.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { useState } from "react";
import { api, type Category, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { currencyName, TxRow } from "../ui/parts.tsx";
import { CURRENCIES, decimals, fromMinor, toMinor } from "../../shared/money.ts";
import { fit, fmtDate, fmtMonth, fmtMonthShort, formatMoney, slotColor, symbolOf, todayIso, usedPct } from "../format.ts";
import { BarChart, LineChart } from "../ui/Charts.tsx";
import { Icon, ICON_CHOICES } from "../ui/Icon.tsx";
import { Empty, Notice, Provenance, Ring, Segmented, Sheet, Skeleton, toast, useLoad, useSheetClose, confirmAction } from "../ui/kit.tsx";
import { MerchantMark } from "../ui/MerchantMark.tsx";
import { CountUp } from "../ui/motion.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { PageArt } from "../ui/CardArt.tsx";
import { MonthTitle } from "../ui/MonthTitle.tsx";
import { PlansSection } from "./PlanSheet.tsx";

export function Plan() {
  const [view, setView] = useState<"budget" | "income">(() => (sessionStorage.getItem("folio-plan") as any) ?? "budget");
  const [month, setMonth] = useState(todayIso().slice(0, 7)), [more, setMore] = useState(false);
  return (
    <div className="screen">
      <PageArt of={view} />
      <header className={`top-bar ${view === "budget" ? "on-pale" : ""}`}>
        <MonthTitle month={month} onChange={setMonth} extra={view === "budget" ? [{ icon: "trend", label: "Charts and shops", run: () => setMore(true) }] : undefined} />
        <div className="seg-bud"><Segmented label="View" value={view} onChange={(v) => { setView(v); sessionStorage.setItem("folio-plan", v); }} options={[{ value: "budget", label: "Budget" }, { value: "income", label: "Income" }]} /></div>
      </header>
      {view === "budget" ? <Budget month={month} /> : <Income month={month} />}
      {more && <MonthSheet month={month} setMonth={setMonth} onClose={() => setMore(false)} />}
    </div>
  );
}

// ================================================================ budget
function Budget({ month }: { month: string }) {
  const { user, version, categories } = useApp();
  const now = todayIso().slice(0, 7);
  const [editBudget, setEditBudget] = useState(false);
  const [editCat, setEditCat] = useState<Category | null>(null);
  const { data, error } = useLoad(() => api(`/budget?month=${month}`), [month, version]);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <><Skeleton h={340} /><Skeleton h={260} /></>;
  const s = data.summary, c = s.currency, m = (n: number) => formatMoney(n, c);
  const none = s.budget == null, over = !none && s.remaining < 0, left = s.daysInMonth - s.daysElapsed + 1, current = month === now;
  const big = none ? s.spent : Math.abs(s.remaining), word = none ? "spent" : over ? "over your budget" : current ? "left this month" : "left over";
  const line = none ? "Set a budget to see what you can spend a day" : !current ? "" : over ? `${left} ${left === 1 ? "day" : "days"} to go`
    : left === 1 ? "for today, the last day" : `${m(Math.floor(s.remaining / left))} a day for ${left} days`;
  const used = none ? 0 : Math.min(1, Math.max(0, s.spent / Math.max(1, s.budget)));

  return (
    <>
      {/* The monthly budget's state is the page's own story; only category alerts are added here. */}
      {s.alerts.filter((a: any) => a.scope !== "Monthly budget").map((a: any, i: number) => <Notice key={i} kind={a.level}>{a.text}.</Notice>)}

      <section className="art-top pale" aria-label="Monthly budget">
        <div className="big-num num" style={{ ["--fit" as string]: fit(m(big), 9) }}><CountUp id={`plan-left-${month}`} value={big} format={(v) => m(Math.round(v))} /></div>
        <b className="art-say">{word}</b>
        {line && <small className="num">{line}</small>}
        {!none && <>
          <div className="mbar" role="img" aria-label={`${usedPct(s.pctUsed)} of the budget used`}><i className={over ? "past" : ""} style={{ ["--u" as string]: used }} /></div>
          <div className="between mbar-k"><span className="num">{m(s.spent)} spent</span><span className="num">of {m(s.budget)}</span></div>
        </>}
      </section>

      <section>
        <div className="sec-head"><h2>Where it went</h2><Btn className="btn small" onClick={() => setEditBudget(true)}><Icon name={none ? "plus" : "pencil"} />{none ? "Set budget" : "Edit budget"}</Btn></div>
        {s.categories.length > 0 ? (
          <div className="plane cg">
            {s.categories.map((x: any) => {
              const cat = categories.find((k) => k.id === x.id), past = x.budget != null && x.spent > x.budget, share = x.budget != null ? x.spent / Math.max(1, x.budget) : x.spent / Math.max(1, s.spent);
              return (
                <button className="cg-b" key={x.id} onClick={() => cat && setEditCat(cat)} disabled={!cat} style={{ ["--tint" as string]: slotColor(x.slot) }}>
                  <span className="cg-i"><svg viewBox="0 0 66 66" aria-hidden="true"><circle cx="33" cy="33" r="30" /><circle cx="33" cy="33" r="30" pathLength="100" strokeDasharray={`${x.spent > 0 ? Math.min(100, Math.max(3, share * 100)) : 0} 200`} /></svg><i><Icon name={cat?.icon ?? "tag"} /></i></span>
                  <b className="num" style={{ ["--fit" as string]: fit(m(x.spent), 9) }}>{m(x.spent)}</b>
                  <span className="cg-n">{x.name}</span>
                  {x.budget != null && <small className={`num ${past ? "neg" : ""}`}>{past ? `${m(x.spent - x.budget)} over` : `${m(x.budget - x.spent)} left`}</small>}
                </button>
              );
            })}
          </div>
        ) : <div className="plane"><p className="plane-note">Nothing spent this month.</p></div>}
      </section>
      {s.estimatedPortion !== 0 && <p className="footnote sky-note">{m(s.estimatedPortion)} of this was in other currencies, converted at your own rate or today's.</p>}

      <PlansSection />

      <EmergencyGoal />

      {s.unconverted.length > 0 && <Notice>Not included above: {s.unconverted.map((u: any) => `${formatMoney(u.minor, u.currency)} across ${u.count} ${u.currency} transaction${u.count > 1 ? "s" : ""}`).join(", ")}. The exchange-rate service couldn't be reached; set a rate in Settings to include them.</Notice>}
      {s.transfers.length > 0 && <Notice>{s.transfers.map((t: any) => formatMoney(t.total, t.currency)).join(" + ")} moved to stored-value wallets or other accounts this month is not counted as spending. Journeys and purchases you record from a wallet are.</Notice>}

      {editBudget && <BudgetSheet onClose={() => setEditBudget(false)} />}
      {editCat && <CategorySheet category={editCat} onClose={() => setEditCat(null)} />}
    </>
  );
}

/** What stands behind the month: its pace, the months before it, the shops and what comes back. Opens from the title. */
function MonthSheet({ month, setMonth, onClose }: { month: string; setMonth: (m: string) => void; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, version, categories } = useApp();
  const { data, error } = useLoad(() => api(`/budget?month=${month}`), [month, version]);
  const s = data?.summary, m = (n: number) => formatMoney(n, s.currency);
  return (
    <Sheet closeRef={sheet.ref} title={`${fmtMonth(month)} in detail`} onClose={onClose} variant="plain" layer="month">
      <div className="cs-top"><IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} /><span className="xp-title">{fmtMonth(month)}</span><span style={{ width: 44 }} aria-hidden="true" /></div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <Skeleton h={300} />}
      {data && <>
        <div className="ms-two">
          <div><small>Each day so far</small><b className="num">{m(s.dailyAverage)}</b></div>
          {s.projected != null && <div><small>By the end, at this pace</small><b className="num">{m(s.projected)}</b></div>}
        </div>
        <h3 className="ms-h">Through the month</h3>
        <div className="chart-draw"><LineChart unit={10 ** decimals(user.baseCurrency)} points={s.daily.map((d: any) => ({ label: fmtDate(d.date, { day: "numeric", month: "short" }), value: d.cumulative }))} cutoff={month === todayIso().slice(0, 7) ? s.daysElapsed - 1 : undefined}
          format={m} reference={s.budget != null ? { value: s.budget, label: `Budget ${m(s.budget)}` } : undefined} color="var(--gold)" /></div>
        <h3 className="ms-h">Month by month</h3>
        <BarChart unit={10 ** decimals(user.baseCurrency)} bars={data.comparison.map((x: any) => ({ key: x.month, label: fmtMonthShort(x.month), value: x.spent, tip: `${fmtMonth(x.month)} · ${x.count} transactions` }))} format={m} selected={month} onSelect={setMonth} />
        {s.merchants.length > 0 && <>
          <h3 className="ms-h">Where you went most</h3>
          <div>{s.merchants.map((x: any) => (
            <div className="ms-row" key={x.key ?? x.name}><MerchantMark name={x.name} /><span className="grow" style={{ minWidth: 0 }}><b className="truncate">{x.name}</b><small className="truncate">{[categories.find((k) => k.id === x.categoryId)?.name, `${x.count} visit${x.count === 1 ? "" : "s"}`].filter(Boolean).join(" · ")}</small></span><b className="num">{m(x.total)}</b></div>
          ))}</div>
        </>}
        {data.recurring.length > 0 && <>
          <h3 className="ms-h">Comes back</h3>
          <div>{data.recurring.map((x: any) => (
            <div className="ms-row" key={x.merchantKey}><MerchantLogo merchant={x.merchant} className="tx-icon" fallback={<span className="tx-icon soft" style={{ ["--tint" as any]: "var(--s4)" }}><Icon name="repeat" /></span>} /><span className="grow" style={{ minWidth: 0 }}><b className="truncate">{x.merchant}</b><small className="truncate">{x.cadence === "monthly" ? "Monthly" : "Weekly"}, next around {fmtDate(x.nextExpected, { day: "numeric", month: "short" })}</small></span><b className="num">{formatMoney(x.amountMinor, x.currency)}</b></div>
          ))}</div>
        </>}
      </>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

function BudgetSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, setUser, refresh } = useApp();
  const had = user.monthlyBudgetMinor != null;
  const [budget, setBudget] = useState(had ? String(fromMinor(user.monthlyBudgetMinor!, user.baseCurrency)) : "");
  const [th, setTh] = useState(user.alertThreshold);
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const ok = Number(budget) > 0 || (budget === "" && (had || th !== user.alertThreshold));
  async function save() {
    if (!ok || busy) return;
    setBusy(true); setError("");
    try { const r = await api("/me", { method: "PATCH", body: { monthlyBudget: budget === "" ? null : budget, alertThreshold: th } }); setUser(r.user); refresh(); toast("Budget saved"); sheet.dismiss(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Monthly budget" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={ok} busy={busy} save="Save budget">Monthly budget</FormTop>
      <div className="xp-hero">
        <BigNumber before={symbolOf(user.baseCurrency)} label={`Budget each month in ${user.baseCurrency}`} value={budget} onChange={setBudget} autoFocus={!had} />
        <p className="xp-under">{had && budget === "" ? "No budget" : Number(budget) > 0 ? `a month, about ${formatMoney(Math.round((toMinor(budget, user.baseCurrency) ?? 0) / 30), user.baseCurrency)} a day` : "a month"}</p>
      </div>
      <p className="xp-hint">Tell me when I've used this much of it, or of a category's limit.</p>
      <Choices label="Tell me at" value={th} onChange={setTh} options={[...new Set([50, 70, 80, 90, 100, user.alertThreshold])].sort((a, b) => a - b).map((n) => ({ value: n, label: n === 100 ? "All of it" : `${n}%` }))} />
      {error && <p className="error" role="alert">{error}</p>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

export function CategorySheet({ category, onClose }: { category: Category | "new"; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, refresh } = useApp();
  const c = category === "new" ? null : category;
  const [f, setF] = useState({ name: c?.name ?? "", icon: c?.icon ?? "dots", slot: c?.slot ?? 0, budget: c?.budgetMinor != null ? String(fromMinor(c.budgetMinor, user.baseCurrency)) : "" });
  const [error, setError] = useState("");
  const locked = c && ["uncategorised", "topup", "transfer"].includes(c.key ?? "");
  async function save() {
    try { await api(c ? `/categories/${c.id}` : "/categories", { method: c ? "PATCH" : "POST", body: { ...f, budget: f.budget === "" ? null : f.budget } }); refresh(); toast("Category saved"); sheet.dismiss(); }
    catch (e: any) { setError(e.message); }
  }
  async function remove() {
    if (!c || !(await confirmAction({ title: `Delete “${c.name}”?`, message: "Its transactions move to Uncategorised.", confirm: "Delete Category", destructive: true }))) return;
    try { await api(`/categories/${c.id}`, { method: "DELETE" }); refresh(); toast("Category deleted"); sheet.dismiss(); } catch (e: any) { setError(e.message); }
  }
  return (
    <Sheet closeRef={sheet.ref} title={c ? "Category" : "New category"} onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={f.name.trim() !== ""} save="Save category">{c ? "Category" : "New category"}</FormTop>
      <div className="xp-hero">
        {c?.kind !== "transfer" && <BigNumber before={symbolOf(user.baseCurrency)} label={`Monthly limit in ${user.baseCurrency}`} value={f.budget} onChange={(budget) => setF({ ...f, budget })} />}
        {c?.kind !== "transfer" && <p className="xp-under">{f.budget === "" ? "No monthly limit" : "a month at most"}</p>}
        <input className="xp-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Name, like Coffee" maxLength={40} aria-label="Name" autoFocus={!c} />
      </div>
      <div className="xp-swatches" role="group" aria-label="Colour">{[1, 2, 3, 4, 5, 6, 7, 8, 0].map((n) => <button key={n} type="button" aria-label={n ? `Colour ${n}` : "Grey"} aria-pressed={f.slot === n} onClick={() => setF({ ...f, slot: n })} style={{ ["--tint" as any]: slotColor(n) }} />)}</div>
      <div className="xp-icons" role="group" aria-label="Icon">{ICON_CHOICES.map((i) => <button key={i} type="button" aria-label={i} aria-pressed={f.icon === i} onClick={() => setF({ ...f, icon: i })} style={{ ["--tint" as any]: slotColor(f.slot) }}><Icon name={i} /></button>)}</div>
      {error && <p className="error" role="alert">{error}</p>}
      {c && !locked && <FormDelete onClick={remove}>Delete category</FormDelete>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

// ================================================================ income
const KIND: Record<string, [string, string, number]> = { scholarship: ["Scholarship", "cap", 7], allowance: ["Allowance", "wallet", 3], family: ["Family transfer", "heart", 5], "part-time": ["Part-time income", "bag", 1], other: ["Other income", "in", 0] };
/** "₹50,000 is ¥88,200 today, ¥1,100 less than a month ago": money from home, in the money you live on. */
function WorthLine({ amountMinor, from, w }: { amountMinor: number; from: string; w: { currency: string; nowMinor: number; monthAgoMinor: number | null; stale: boolean } }) {
  const diff = w.monthAgoMinor == null ? 0 : w.nowMinor - w.monthAgoMinor;
  const pct = w.monthAgoMinor ? Math.abs(diff / w.monthAgoMinor) * 100 : 0;
  return (
    <span className="footnote" style={{ display: "block", marginTop: 4 }}>
      {formatMoney(amountMinor, from)} is <b className="num">{formatMoney(w.nowMinor, w.currency)}</b> {w.stale ? "at the last known rate" : "today"}
      {w.monthAgoMinor != null && pct >= 0.1 && <span className={diff < 0 ? "neg" : "pos"}>, {formatMoney(Math.abs(diff), w.currency)} {diff < 0 ? "less" : "more"} than a month ago</span>}
      {w.monthAgoMinor != null && pct < 0.1 && <span className="muted">, about the same as a month ago</span>}
    </span>
  );
}

const STATUS: Record<string, [string, string]> = { received: ["verified", "Received"], partial: ["estimate", "Part received"], overdue: ["over", "Overdue"], expected: ["", "Expected"] };

function Income({ month }: { month: string }) {
  const { version, refresh, openTxn } = useApp();
  const { data, error } = useLoad(() => api("/income"), [version]);
  // Money added with the + that isn't tied to a source yet: it came in, so it is shown.
  const loose = (useLoad(() => api<{ transactions: Txn[] }>("/transactions?type=income"), [version]).data?.transactions ?? []).filter((t) => !t.incomeLinked);
  const sum = useLoad(() => api(`/budget?month=${month}`), [month, version]).data as any;
  const [addSource, setAddSource] = useState(false);
  const [payment, setPayment] = useState<{ source: any; payment: any | null } | null>(null);
  if (error) return <p className="error">{error}</p>;
  if (!data || !sum) return <><Skeleton h={220} /><Skeleton h={160} /></>;
  const c = sum.summary.currency, m = (n: number) => formatMoney(n, c), came = sum.cameIn as number, out = Math.max(0, sum.summary.spent as number), kept = came - out;
  const here = loose.filter((t) => t.date.startsWith(month)), any = data.sources.length > 0 || loose.length > 0;
  const from = [...new Set<string>([...here.map((t) => t.merchant), ...data.sources.filter((s: any) => s.payments.some((p: any) => p.receivedMinor > 0 && p.receivedDate?.startsWith(month))).map((s: any) => s.name)])];
  const due = data.sources.flatMap((s: any) => s.payments.filter((p: any) => p.status === "expected" && p.expectedDate).map((p: any) => ({ s, p }))).sort((a: any, b: any) => a.p.expectedDate.localeCompare(b.p.expectedDate))[0];
  async function removeSource(s: any) {
    if (!(await confirmAction({ title: `Delete “${s.name}”?`, message: "Its payment schedule and received amounts are deleted too.", confirm: "Delete Income", destructive: true }))) return;
    await api(`/income/sources/${s.id}`, { method: "DELETE" }); refresh(); toast("Income source deleted");
  }
  return (
    <>
      <section className="art-top inc" data-tour="income" aria-label="This month">
        <span className="art-mark"><Icon name="briefcase" /></span>
        <div className="big-num num" style={{ ["--fit" as string]: fit(m(came), 9) }}><CountUp id={`came-${month}`} value={came} format={(v) => m(Math.round(v))} /></div>
        <b className="art-say">{came <= 0 ? "Nothing came in yet" : from.length === 1 ? `came in from ${from[0]}` : from.length === 2 ? `came in from ${from[0]} and ${from[1]}` : from.length ? `came in from ${from.length} places` : "came in"}</b>
        {came > 0 && <>
          <div className="mbar" role="img" aria-label={kept >= 0 ? `You kept ${m(kept)}` : `${m(-kept)} more went out than came in`}><i className={kept < 0 ? "past" : "kept"} style={{ ["--u" as string]: kept < 0 ? 1 : kept / came }} /></div>
          <div className="between mbar-k"><span className="num">{kept >= 0 ? `You kept ${m(kept)}` : `${m(-kept)} more went out`}</span><span className="num">{m(out)} spent</span></div>
        </>}
        {came <= 0 && out > 0 && <small className="num">{m(out)} spent this month</small>}
      </section>
      <section>
        <div className="sec-head"><h2>Where it comes from</h2><Btn className="btn small" onClick={() => setAddSource(true)}><Icon name="plus" />Add a source</Btn></div>
        <div className="plane">
          {here.map((t) => <TxRow key={t.id} t={t} onClick={() => openTxn(t)} />)}
          {!any && <p className="plane-note">Your pay, a scholarship or money from family. Add it once, with the day it comes.</p>}
          {any && here.length === 0 && data.sources.length === 0 && <p className="plane-note">Nothing came in this month.</p>}
          {due ? (
            <button className="tx nx" onClick={() => setPayment({ source: due.s, payment: due.p })}><span className="ic"><Icon name="calendar" /></span><span className="t"><b>{due.s.name}</b><small>Expected {fmtDate(due.p.expectedDate, { day: "numeric", month: "long" })}</small></span><span className="a"><b className="num">{formatMoney(due.p.expectedMinor, due.s.currency)}</b></span></button>
          ) : data.sources.length === 0 && (
            <button className="tx nx" onClick={() => setAddSource(true)}><span className="ic"><Icon name="calendar" /></span><span className="t"><b>The next one</b><small>Say when, and Safe to spend counts it</small></span><Icon name="chevron" className="chev" /></button>
          )}
        </div>
        {here.length > 0 && data.sources.length > 0 && <p className="footnote sky-note" style={{ padding: "8px 4px 0" }}>Tap one to say which source it came from.</p>}
      </section>
      {data.sources.length > 0 && <Notice>Only money marked as received is counted. Expected payments are a schedule, and refunds are never income.</Notice>}
      {data.sources.map((s: any) => {
        const [label, icon, slot] = KIND[s.kind] ?? KIND.other;
        return (
          <section key={s.id}>
            <div className="between section-label" style={{ paddingRight: 4 }}>
              <span>{label}{s.recurrence !== "none" ? ` · ${s.recurrence}` : ""}</span>
              <Btn className="btn plain small" style={{ minHeight: 18, color: "var(--negative)", textTransform: "none" }} onClick={() => removeSource(s)}>Delete</Btn>
            </div>
            <div className="list">
              <div className="cell">
                <span className="tx-icon" style={{ ["--tint" as any]: slotColor(slot) }}><Icon name={icon} /></span>
                <span className="grow"><span className="headline">{s.name}</span><span className="footnote muted" style={{ display: "block" }}>{formatMoney(s.receivedMinor, s.currency)} received · {formatMoney(s.outstandingMinor, s.currency)} outstanding</span>
                  {data.worth?.[s.id] && <WorthLine amountMinor={s.amountMinor} from={s.currency} w={data.worth[s.id]} />}
                  {s.receivedMinor + s.outstandingMinor > 0 && <span className="progress thin" style={{ display: "block", marginTop: 8 }} aria-label="Share received"><i style={{ width: `${(s.receivedMinor / (s.receivedMinor + s.outstandingMinor)) * 100}%`, background: slotColor(slot) }} /></span>}</span>
              </div>
              {s.payments.map((p: any) => {
                const [cls, text] = STATUS[p.status];
                return (
                  <button className="cell" key={p.id} onClick={() => setPayment({ source: s, payment: p })}>
                    <span className="grow">
                      <span className="row" style={{ gap: 8 }}><span>{p.expectedDate ? fmtDate(p.expectedDate) : p.receivedDate ? fmtDate(p.receivedDate) : "No date"}</span><span className={`badge ${cls}`}>{text}</span></span>
                      <span className="footnote muted" style={{ display: "block" }}>
                        {p.receivedMinor > 0 ? `Received ${formatMoney(p.receivedMinor, s.currency)} on ${fmtDate(p.receivedDate)}` : `Expected ${formatMoney(p.expectedMinor, s.currency)}`}
                        {p.receivedMinor > 0 && p.outstandingMinor > 0 ? ` · ${formatMoney(p.outstandingMinor, s.currency)} outstanding` : ""}{p.note && p.note !== "From bank message" ? ` · ${p.note}` : ""}
                      </span>
                    </span>
                    <span className="tx-amount" style={{ color: p.receivedMinor > 0 ? "var(--positive)" : "var(--label-2)" }}>{formatMoney(p.receivedMinor > 0 ? p.receivedMinor : p.expectedMinor, s.currency)}</span>
                    <Icon name="chevron" className="chev" />
                  </button>
                );
              })}
              <button className="cell" style={{ color: "var(--accent)" }} onClick={() => setPayment({ source: s, payment: null })}><Icon name="plus" style={{ width: 20, height: 20 }} />Add payment</button>
            </div>
          </section>
        );
      })}
      {addSource && <SourceSheet onClose={() => setAddSource(false)} />}
      {payment && <PaymentSheet {...payment} onClose={() => setPayment(null)} />}
    </>
  );
}

function SourceSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, refresh } = useApp();
  const said = user.profile?.incomes ?? [], kind = ["scholarship", "allowance", "part-time"].find((k) => said.includes(k)) ?? "other"; // what they told us in setup
  const [f, setF] = useState({ kind, name: "", currency: user.baseCurrency, recurrence: "monthly", amount: "", firstDate: "", occurrences: "12" });
  const [error, setError] = useState("");
  async function save() {
    try { await api("/income/sources", { body: f }); refresh(); toast("Income added"); sheet.dismiss(); } catch (e: any) { setError(e.message); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="New income" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={f.name.trim() !== ""} save="Save income">
        <PillSelect label="Repeats" value={f.recurrence} onChange={(recurrence) => setF({ ...f, recurrence })} options={[{ value: "none", label: "Once" }, { value: "weekly", label: "Every week" }, { value: "monthly", label: "Every month" }, { value: "quarterly", label: "Every 3 months" }, { value: "yearly", label: "Every year" }]} />
      </FormTop>
      <div className="xp-hero">
        <BigNumber before={symbolOf(f.currency)} label={`Amount each time in ${f.currency}`} value={f.amount} onChange={(amount) => setF({ ...f, amount })} />
        <input className="xp-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder={f.kind === "scholarship" ? "Name of the scholarship" : "Name, like Monthly allowance"} maxLength={80} aria-label="Name" autoFocus />
      </div>
      <div className="xp-pills">
        <DatePill label="First expected date" before="From" empty="First date" value={f.firstDate} onChange={(firstDate) => setF({ ...f, firstDate })} />
        {f.recurrence !== "none" && <PillInput icon="repeat" after="times" label="How many payments" value={f.occurrences} onChange={(occurrences) => setF({ ...f, occurrences: occurrences.replace(/\./g, "") })} number max={3} />}
        <PillSelect label="Currency" value={f.currency} onChange={(currency) => setF({ ...f, currency })} options={CURRENCIES.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` }))} face={<><Icon name="globe" /><span className="xp-label">{f.currency}</span><Icon name="chevDown" className="pm-chev" /></>} />
      </div>
      <Choices label="Type" value={f.kind} onChange={(kind) => setF({ ...f, kind })} options={Object.entries(KIND).map(([k, [l]]) => ({ value: k, label: l }))} />
      <p className="xp-hint">With an amount and a first date, Folio lists what to expect. Nothing counts until you mark it received.</p>
      {error && <p className="error" role="alert">{error}</p>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

function PaymentSheet({ source, payment, onClose }: { source: any; payment: any | null; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh } = useApp();
  const amt = (n: number) => (n ? String(fromMinor(n, source.currency)) : "");
  const [f, setF] = useState({ expectedDate: payment?.expectedDate ?? "", expected: amt(payment?.expectedMinor ?? 0), received: amt(payment?.receivedMinor ?? 0), receivedDate: payment?.receivedDate ?? "", note: payment?.note ?? "" });
  const [error, setError] = useState("");
  async function save(body: any = f) {
    try { await api(payment ? `/income/payments/${payment.id}` : "/income/payments", { method: payment ? "PATCH" : "POST", body: { ...body, sourceId: source.id } }); refresh(); toast("Saved"); sheet.dismiss(); }
    catch (e: any) { setError(e.message); }
  }
  async function remove() { await api(`/income/payments/${payment.id}`, { method: "DELETE" }); refresh(); toast("Payment deleted"); sheet.dismiss(); }
  return (
    <Sheet closeRef={sheet.ref} title={source.name} onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={() => save()} ok={Number(f.expected) > 0 || Number(f.received) > 0} save="Save payment">{source.name}</FormTop>
      <div className="xp-hero">
        <BigNumber before={symbolOf(source.currency)} label={`Expected in ${source.currency}`} value={f.expected} onChange={(expected) => setF({ ...f, expected })} />
        <p className="xp-under">expected</p>
      </div>
      <div className="xp-pills">
        <DatePill label="Expected date" before="Due" empty="Due date" value={f.expectedDate} onChange={(expectedDate) => setF({ ...f, expectedDate })} />
        <PillInput icon="in" before={`Received ${symbolOf(source.currency)}`} label={`Received in ${source.currency}`} value={f.received} onChange={(received) => setF({ ...f, received })} number />
        {(Number(f.received) > 0 || f.receivedDate) && <DatePill label="Received date" before="On" empty="Date received" value={f.receivedDate} onChange={(receivedDate) => setF({ ...f, receivedDate })} />}
      </div>
      {payment && payment.outstandingMinor > 0 && <div className="xp-center"><button type="button" className="xp-dashed" onClick={() => save({ ...f, received: f.expected, receivedDate: f.receivedDate || todayIso() })}><Icon name="check" />All of it arrived{f.receivedDate ? "" : " today"}</button></div>}
      <input className="xp-note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} placeholder="Note" aria-label="Note" />
      {error && <p className="error" role="alert">{error}</p>}
      {payment && <FormDelete onClick={remove}>Delete payment</FormDelete>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

/**
 * Emergency fund: one goal, the buffer every guide for students abroad recommends (a sudden flight
 * home, a deposit). Progress ring, saved of target, how many months of spending it would cover.
 * What's saved follows an account's balance, or is typed in.
 */
function EmergencyGoal() {
  const { version, accounts, user } = useApp(), name = user.profile?.goalKind ? GOAL_NAME[user.profile.goalKind] : "Emergency fund";
  const [editing, setEditing] = useState(false);
  const { data } = useLoad(() => api("/goal"), [version]);
  if (!data) return null;
  const c = data.currency, m = (n: number) => formatMoney(n, c), g = data.goal;
  const done = g && g.savedMinor >= g.targetMinor;
  return (
    <>
      <section className="card goal-card" aria-label={name}>
        {g ? <>
          <Ring pct={Math.min(100, g.pct)} size={88}><b className="num">{usedPct(g.pct)}</b></Ring>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="eyebrow">{name}</div>
            <div className="headline num">{m(g.savedMinor)} <span className="muted" style={{ fontWeight: 500 }}>of {m(g.targetMinor)}</span></div>
            <div className="footnote muted">
              {done ? "Goal reached. Well done." : `${m(g.targetMinor - g.savedMinor)} to go`}
              {g.monthsCovered != null && ` · covers ${coverage(g.monthsCovered)} of spending`}
            </div>
            <div className="caption faint" style={{ marginTop: 4 }}>{g.account ? `Following ${g.account.name}${g.estimated ? " (converted)" : ""}` : "Amount you entered"}</div>
          </div>
          <Btn className="btn small" onClick={() => setEditing(true)}><Icon name="pencil" />Edit goal</Btn>
        </> : <>
          <span className="goal-ic" aria-hidden="true"><Icon name="shield" /></span>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="eyebrow">{name}</div>
            <div className="subhead">A buffer for the unexpected.</div>
            {data.suggestedMinor > 0 && <div className="footnote muted">Three months of your spending is about {m(data.suggestedMinor)}.</div>}
          </div>
          <Btn className="btn small" onClick={() => setEditing(true)}><Icon name="plus" />Set a goal</Btn>
        </>}
      </section>
      {editing && <GoalSheet name={name} data={data} accounts={accounts} onClose={() => setEditing(false)} />}
    </>
  );
}

/** "1.5 months", "3 years", "over 10 years": how long the fund would last at your usual spending. */
const coverage = (months: number) =>
  months >= 120 ? "over 10 years" : months >= 24 ? `${Math.floor(months / 12)} years` : `${months} month${months === 1 ? "" : "s"}`;

function GoalSheet({ name, data, accounts, onClose }: { name: string; data: any; accounts: { id: number; name: string; currency: string; kind: string; last4: string | null }[]; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh } = useApp();
  const c = data.currency, g = data.goal;
  const [target, setTarget] = useState(g ? String(fromMinor(g.targetMinor, c)) : data.suggestedMinor ? String(fromMinor(data.suggestedMinor, c)) : "");
  const [source, setSource] = useState<string>(g?.account ? String(g.account.id) : "");
  const [saved, setSaved] = useState(g && !g.account ? String(fromMinor(g.savedMinor, c)) : "");
  const [error, setError] = useState("");
  const savings = accounts.filter((a) => a.kind === "bank" || a.kind === "wallet" || a.kind === "cash");
  async function save() {
    try { await api("/goal", { method: "PUT", body: { target, accountId: source ? Number(source) : null, saved: source ? undefined : saved || "0" } }); refresh(); toast("Goal saved"); sheet.dismiss(); }
    catch (e: any) { setError(e.message); }
  }
  async function remove() {
    if (!(await confirmAction({ title: "Remove the goal?", message: "Your accounts and money aren't touched.", confirm: "Remove Goal", destructive: true }))) return;
    await api("/goal", { method: "DELETE" }); refresh(); sheet.dismiss();
  }
  return (
    <Sheet closeRef={sheet.ref} title={name} onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={Number(target) > 0} save="Save goal">{name}</FormTop>
      <div className="xp-hero">
        <BigNumber before={symbolOf(c)} label={`Goal in ${c}`} value={target} onChange={setTarget} autoFocus={!g} />
        <p className="xp-under">to put aside</p>
      </div>
      {data.suggestedMinor > 0 && toMinor(target || "0", c) !== data.suggestedMinor && <div className="xp-center"><button type="button" className="xp-dashed" onClick={() => setTarget(String(fromMinor(data.suggestedMinor, c)))}><Icon name="spark" />3 months of spending, {formatMoney(data.suggestedMinor, c)}</button></div>}
      <p className="xp-hint">{source ? "Follows this account's balance." : savings.length ? "Say what you've saved, or follow an account." : "What have you saved so far?"}</p>
      <div className="xp-pills">
        {!source && <PillInput icon="wallet" before={`Saved ${symbolOf(c)}`} label={`Saved so far in ${c}`} value={saved} onChange={setSaved} number />}
        {savings.length > 0 && <PillSelect icon="bank" label="What counts as saved" value={source} onChange={setSource} options={[{ value: "", label: source ? "I'll say it myself" : "Follow an account" }, ...savings.map((a) => ({ value: String(a.id), label: `${a.name}${a.last4 ? ` ••${a.last4}` : ""}` }))]} />}
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {g && <FormDelete onClick={remove}>Remove goal</FormDelete>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}
