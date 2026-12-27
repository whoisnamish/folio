import { Btn } from "../ui/controls.tsx";
import { BigNumber, Choices, DatePill, FormDelete, FormTop, PillInput } from "../ui/Form.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { useState } from "react";
import { api, type Category, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { currencyName, TxRow } from "../ui/parts.tsx";
import { CURRENCIES, decimals, fromMinor, toMinor } from "../../shared/money.ts";
import { fmtDate, fmtMonth, fmtMonthShort, formatMoney, slotColor, symbolOf, todayIso, usedPct } from "../format.ts";
import { BarChart, Donut, LineChart, type Segment } from "../ui/Charts.tsx";
import { Icon, ICON_CHOICES } from "../ui/Icon.tsx";
import { Empty, MonthNav, Notice, Provenance, Ring, Segmented, Sheet, Skeleton, toast, useLoad, useSheetClose, confirmAction } from "../ui/kit.tsx";
import { MerchantMark } from "../ui/MerchantMark.tsx";
import { CountUp } from "../ui/motion.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { PlansSection } from "./PlanSheet.tsx";

export function Plan() {
  const [view, setView] = useState<"budget" | "income">(() => (sessionStorage.getItem("folio-plan") as any) ?? "budget");
  return (
    <div className="screen">
      <header className="top-bar">
        <h1 className="page-title">Budget</h1>
        <div style={{ width: 210, paddingBottom: 4 }}><Segmented label="View" value={view} onChange={(v) => { setView(v); sessionStorage.setItem("folio-plan", v); }} options={[{ value: "budget", label: "Budget" }, { value: "income", label: "Income" }]} /></div>
      </header>
      {view === "budget" ? <Budget /> : <Income />}
    </div>
  );
}

// ================================================================ budget
function Budget() {
  const { user, version, categories } = useApp();
  const now = todayIso().slice(0, 7);
  const [month, setMonth] = useState(now);
  const [active, setActive] = useState<Segment["id"] | null>(null);
  const [editBudget, setEditBudget] = useState(false);
  const [editCat, setEditCat] = useState<Category | null>(null);
  const { data, error } = useLoad(() => api(`/budget?month=${month}`), [month, version]);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <><Skeleton h={180} /><Skeleton h={260} /></>;
  const s = data.summary, c = s.currency, m = (n: number) => formatMoney(n, c);
  const state = s.budget == null ? "" : s.spent > s.budget ? "over" : s.pctUsed >= user.alertThreshold ? "warning" : "";

  // Donut: top categories keep their own colour; the long tail folds into "Other".
  const spentCats = s.categories.filter((x: any) => x.spent > 0);
  const top = spentCats.slice(0, 7), rest = spentCats.slice(7);
  const segments: Segment[] = [...top.map((x: any) => ({ id: x.id, label: x.name, value: x.spent, color: slotColor(x.slot) })),
    ...(rest.length ? [{ id: "other", label: `${rest.length} more`, value: rest.reduce((a: number, x: any) => a + x.spent, 0), color: "var(--s0)" }] : [])];
  const cutoff = month === now ? s.daysElapsed - 1 : undefined;

  return (
    <>
      <div className="between bud-top"><MonthNav month={month} onChange={setMonth} max={now} /><Btn className="btn small tinted" onClick={() => setEditBudget(true)}><Icon name={s.budget == null ? "plus" : "pencil"} />{s.budget == null ? "Set budget" : "Edit budget"}</Btn></div>

      {/* The monthly budget's state is the hero card's own story; only category alerts are added here. */}
      {s.alerts.filter((a: any) => a.scope !== "Monthly budget").map((a: any, i: number) => <Notice key={i} kind={a.level}>{a.text}.</Notice>)}

      <div className="card budget-hero">
        <Ring pct={s.pctUsed ?? 0} tone={state}>
          <b className="num">{usedPct(s.pctUsed)}</b><span className="caption muted">{s.budget == null ? "no budget" : "used"}</span>
        </Ring>
        <div className="grow">
          <div className="eyebrow">Spent in {fmtMonth(month)}</div>
          <div className="hero" style={{ ["--fit" as string]: Math.min(1, 9 / Math.max(9, m(s.spent).length)) }}><CountUp id={`plan-spent-${month}`} value={s.spent} format={(v) => m(Math.round(v))} /></div>
          <div className="subhead muted">{s.budget == null ? "Set a budget to see what's left." : s.remaining < 0 ? <span className="neg">{m(-s.remaining)} over {m(s.budget)}</span> : `${m(s.remaining)} left of ${m(s.budget)}`}</div>
          <div style={{ marginTop: 8 }}><Provenance kind={s.estimatedPortion ? "estimate" : "verified"} /></div>
          {s.estimatedPortion !== 0 && <p className="caption faint" style={{ marginTop: 6 }}>{m(s.estimatedPortion)} of this was spent in other currencies and converted: at your own rate where you set one, otherwise at today's ECB reference rate.</p>}
        </div>
      </div>

      <div className="stat-grid">
        <div className="stat"><span className="footnote muted">Daily average</span><b className={m(s.projected ?? s.dailyAverage).length > 10 ? "long" : ""}>{m(s.dailyAverage)}</b></div>
        <div className="stat"><span className="footnote muted">Month-end at this pace</span><b className={m(s.projected ?? s.dailyAverage).length > 10 ? "long" : ""}>{s.projected == null ? "—" : m(s.projected)}</b>{s.projected != null && <span className="caption faint">estimate</span>}</div>
      </div>

      <PlansSection />

      <EmergencyGoal />

      {s.unconverted.length > 0 && <Notice>Not included above: {s.unconverted.map((u: any) => `${formatMoney(u.minor, u.currency)} across ${u.count} ${u.currency} transaction${u.count > 1 ? "s" : ""}`).join(", ")}. The exchange-rate service couldn't be reached; set a rate in Settings to include them.</Notice>}
      {s.transfers.length > 0 && <Notice>{s.transfers.map((t: any) => formatMoney(t.total, t.currency)).join(" + ")} moved to stored-value wallets or other accounts this month is not counted as spending. Journeys and purchases you record from a wallet are.</Notice>}

      <div className="grid-2">
        <section className="card stack">
          <div className="headline">Where it went</div>
          {segments.length === 0 ? <Empty icon="pie" title="No spending this month" /> : (
            <>
              <Donut segments={segments} active={active} onActive={setActive} center={(seg) => (
                <div><div className="caption muted truncate">{seg ? seg.label : "Total"}</div><div className="headline num">{m(seg ? seg.value : s.spent)}</div>{seg && <div className="caption faint">{Math.round((seg.value / s.spent) * 100)}%</div>}</div>
              )} />
              <div className="legend">
                {s.categories.map((x: any) => {
                  const cat = categories.find((k) => k.id === x.id);
                  const over = x.budget != null && x.spent > x.budget;
                  return (
                    <button key={x.id} className={`legend-row ${active === x.id ? "on" : active != null && top.some((t: any) => t.id === active) ? "dim" : ""}`}
                      onPointerEnter={() => setActive(x.id)} onPointerLeave={() => setActive(null)} onClick={() => cat && setEditCat(cat)} disabled={!cat}>
                      <span className="swatch" style={{ background: slotColor(x.slot) }} />
                      <span className="grow">
                        <span className="between"><span className="truncate">{x.name}</span><span className="num" style={{ fontWeight: 600 }}>{m(x.spent)}</span></span>
                        {x.budget != null && (
                          <>
                            <span className={`progress thin ${over ? "over" : x.pct >= user.alertThreshold ? "warning" : ""}`} style={{ display: "block", margin: "5px 0 3px" }}><i style={{ width: `${Math.min(100, x.pct)}%` }} /></span>
                            <span className="between caption faint"><span>{usedPct(x.pct)} of {m(x.budget)}</span><span className={over ? "neg" : ""}>{over ? `${m(x.spent - x.budget)} over` : `${m(x.budget - x.spent)} left`}</span></span>
                          </>
                        )}
                      </span>
                    </button>
                  );
                })}
              </div>
              <p className="caption faint">Tap a category to set its budget.</p>
            </>
          )}
        </section>

        <div className="stack" style={{ gap: 16 }}>
          <section className="card stack">
            <div className="headline">Spending through the month</div>
            <div className="chart-draw"><LineChart unit={10 ** decimals(user.baseCurrency)} points={s.daily.map((d: any) => ({ label: fmtDate(d.date, { day: "numeric", month: "short" }), value: d.cumulative }))} cutoff={cutoff}
              format={m} reference={s.budget != null ? { value: s.budget, label: `Budget ${m(s.budget)}` } : undefined} color="var(--s1)" /></div>
          </section>
          <section className="card stack">
            <div className="headline">Month by month</div>
            <BarChart unit={10 ** decimals(user.baseCurrency)} bars={data.comparison.map((x: any) => ({ key: x.month, label: fmtMonthShort(x.month), value: x.spent, tip: `${fmtMonth(x.month)} · ${x.count} transactions` }))} format={m} selected={month} onSelect={setMonth} />
            <p className="caption faint">Tap a bar to open that month.</p>
          </section>
        </div>
      </div>

      {s.merchants.length > 0 && (
        <section className="rise">
          <div className="sec-head"><h2>Top merchants</h2><span className="footnote faint">{fmtMonth(month)}</span></div>
          <div className="merchants">
            {s.merchants.map((x: any, i: number) => {
              const cat = categories.find((k) => k.id === x.categoryId);
              const share = s.spent ? Math.round((x.total / s.spent) * 100) : 0;
              return (
                <div className="merchant" key={x.key ?? x.name} style={{ animationDelay: `${i * 50}ms` }}>
                  <MerchantMark name={x.name} />
                  <div className="mi">
                    <b className="truncate">{x.name}</b>
                    <small className="truncate">{cat ? cat.name : "Uncategorised"}{x.last ? ` · last ${fmtDate(x.last, { day: "numeric", month: "short" })}` : ""}</small>
                    <span className="mbar" aria-hidden="true"><i style={{ width: `${Math.max(2, share)}%`, background: cat ? slotColor(cat.slot) : "var(--s0)" }} /></span>
                  </div>
                  <div className="mv">
                    <b className="num">{m(x.total)}</b>
                    <small>{share}% · {x.count} visit{x.count === 1 ? "" : "s"}{x.count > 1 ? ` · avg ${m(Math.round(x.total / x.count))}` : ""}</small>
                  </div>
                </div>
              );
            })}
          </div>
        </section>
      )}
      {data.recurring.length > 0 && (
        <section>
          <div className="between section-label"><span>Recurring payments</span><Provenance kind="estimate" /></div>
          <div className="list">
            {data.recurring.map((r: any) => (
              <div className="cell" key={r.merchantKey}>
                <MerchantLogo merchant={r.merchant} className="tx-icon" fallback={<span className="tx-icon soft" style={{ ["--tint" as any]: "var(--s4)" }}><Icon name="repeat" /></span>} />
                <span className="grow"><span className="headline">{r.merchant}</span><span className="footnote muted" style={{ display: "block" }}>{r.cadence === "monthly" ? "Monthly" : "Weekly"} · seen {r.occurrences} times · next around {fmtDate(r.nextExpected)}</span></span>
                <span className="tx-amount">{formatMoney(r.amountMinor, r.currency)}</span>
              </div>
            ))}
          </div>
        </section>
      )}
      {editBudget && <BudgetSheet onClose={() => setEditBudget(false)} />}
      {editCat && <CategorySheet category={editCat} onClose={() => setEditCat(null)} />}
    </>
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

function Income() {
  const { version, refresh, openTxn } = useApp();
  const { data, error } = useLoad(() => api("/income"), [version]);
  // Money added with the + that isn't tied to a source yet: it came in, so it is shown.
  const loose = (useLoad(() => api<{ transactions: Txn[] }>("/transactions?type=income"), [version]).data?.transactions ?? []).filter((t) => !t.incomeLinked);
  const [addSource, setAddSource] = useState(false);
  const [payment, setPayment] = useState<{ source: any; payment: any | null } | null>(null);
  if (error) return <p className="error">{error}</p>;
  if (!data) return <Skeleton h={240} />;
  async function removeSource(s: any) {
    if (!(await confirmAction({ title: `Delete “${s.name}”?`, message: "Its payment schedule and received amounts are deleted too.", confirm: "Delete Income", destructive: true }))) return;
    await api(`/income/sources/${s.id}`, { method: "DELETE" }); refresh(); toast("Income source deleted");
  }
  return (
    <>
      <div className="stack" style={{ gap: 16 }} data-tour="income">
      {data.totals.map((t: any) => (
        <div className="grid-2" key={t.currency}>
          {!!(t.scholarshipReceived || t.scholarshipOutstanding) && <div className="card stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 8 }}><span className="tx-icon soft" style={{ ["--tint" as any]: "var(--s7)", width: 30, height: 30 }}><Icon name="cap" /></span><span className="headline">Scholarships{data.totals.length > 1 ? ` in ${t.currency}` : ""}</span></div>
            <div className="between" style={{ alignItems: "flex-end" }}>
              <div><div className="footnote muted">Received</div><div className="hero" style={{ fontSize: 32, lineHeight: "38px" }}>{formatMoney(t.scholarshipReceived, t.currency)}</div></div>
              <div style={{ textAlign: "right" }}><div className="footnote muted">Still expected</div><div className="headline num">{formatMoney(t.scholarshipOutstanding, t.currency)}</div></div>
            </div>
          </div>}
          {!!(t.otherReceived || t.otherOutstanding || !(t.scholarshipReceived || t.scholarshipOutstanding)) && <div className="card stack" style={{ gap: 6 }}>
            <div className="row" style={{ gap: 8 }}><span className="tx-icon soft" style={{ ["--tint" as any]: "var(--s3)", width: 30, height: 30 }}><Icon name="in" /></span><span className="headline">{data.sources.some((s: any) => s.kind === "scholarship") ? "Other income" : "Income"}{data.totals.length > 1 ? ` in ${t.currency}` : ""}</span></div>
            <div className="between" style={{ alignItems: "flex-end" }}>
              <div><div className="footnote muted">Received</div><div className="hero" style={{ fontSize: 32, lineHeight: "38px" }}>{formatMoney(t.otherReceived, t.currency)}</div></div>
              <div style={{ textAlign: "right" }}><div className="footnote muted">Still expected</div><div className="headline num">{formatMoney(t.otherOutstanding, t.currency)}</div></div>
            </div>
          </div>}
        </div>
      ))}
      {data.sources.length === 0 && loose.length === 0 && (
        <div className="card"><Empty icon="in" title="No income recorded">
          <p className="subhead">Add your pay, a client, a scholarship or money from family, with the dates you expect to be paid.</p>
          <Btn className="btn small" onClick={() => setAddSource(true)}><Icon name="plus" />Add income</Btn>
        </Empty></div>
      )}
      </div>
      {loose.length > 0 && (
        <section>
          <div className="sec-head"><h2>Money in</h2>{data.sources.length === 0 && <Btn className="btn small" onClick={() => setAddSource(true)}><Icon name="plus" />Add a source</Btn>}</div>
          <div className="panel" style={{ padding: "6px 10px" }}><div className="tx-list" style={{ margin: 0 }}>{loose.slice(0, 12).map((t) => <TxRow key={t.id} t={t} onClick={() => openTxn(t)} />)}</div></div>
          <p className="footnote sky-note" style={{ padding: "8px 4px 0" }}>{data.sources.length ? "Tap one to say which source it came from." : "Paid regularly? Add it as a source to see what's still to come."}</p>
        </section>
      )}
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
      {data.sources.length > 0 && <Btn className="btn tinted block" onClick={() => setAddSource(true)}><Icon name="plus" />Add income source</Btn>}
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
  const { version, accounts } = useApp();
  const [editing, setEditing] = useState(false);
  const { data } = useLoad(() => api("/goal"), [version]);
  if (!data) return null;
  const c = data.currency, m = (n: number) => formatMoney(n, c), g = data.goal;
  const done = g && g.savedMinor >= g.targetMinor;
  return (
    <>
      <section className="card goal-card" aria-label="Emergency fund">
        {g ? <>
          <Ring pct={Math.min(100, g.pct)} size={88}><b className="num">{usedPct(g.pct)}</b></Ring>
          <div className="grow" style={{ minWidth: 0 }}>
            <div className="eyebrow">Emergency fund</div>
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
            <div className="eyebrow">Emergency fund</div>
            <div className="subhead">A buffer for the unexpected.</div>
            {data.suggestedMinor > 0 && <div className="footnote muted">Three months of your spending is about {m(data.suggestedMinor)}.</div>}
          </div>
          <Btn className="btn small" onClick={() => setEditing(true)}><Icon name="plus" />Set a goal</Btn>
        </>}
      </section>
      {editing && <GoalSheet data={data} accounts={accounts} onClose={() => setEditing(false)} />}
    </>
  );
}

/** "1.5 months", "3 years", "over 10 years": how long the fund would last at your usual spending. */
const coverage = (months: number) =>
  months >= 120 ? "over 10 years" : months >= 24 ? `${Math.floor(months / 12)} years` : `${months} month${months === 1 ? "" : "s"}`;

function GoalSheet({ data, accounts, onClose }: { data: any; accounts: { id: number; name: string; currency: string; kind: string; last4: string | null }[]; onClose: () => void }) {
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
    <Sheet closeRef={sheet.ref} title="Emergency fund" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={Number(target) > 0} save="Save goal">Emergency fund</FormTop>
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
