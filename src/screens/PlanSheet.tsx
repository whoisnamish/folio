/**
 * Plans: an amount for a stretch of days (a trip, the rest of the month, a week), counting every
 * wallet and category unless some are picked, and leaving out any that shouldn't count.
 */
import { Btn, IconBtn } from "../ui/controls.tsx";
import { useState } from "react";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fromMinor } from "../../shared/money.ts";
import { fmtDate, formatMoney, symbolOf, todayIso } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Sheet, toast, useLoad, useSheetClose, confirmAction } from "../ui/kit.tsx";
import { CategoryChips, Pill, PillSelect } from "../ui/Pills.tsx";
import { haptic } from "../ui/haptics.ts";

export interface PlanView {
  id: number; name: string; amountMinor: number; currency: string; repeat: "once" | "weekly" | "monthly";
  startDate: string; endDate: string; periodStart: string; periodEnd: string;
  accountIds: number[]; categoryIds: number[]; excludedIds: number[];
  spentMinor: number; remainingMinor: number; pct: number; estimated: boolean;
  status: "upcoming" | "active" | "ended"; totalDays: number; daysLeft: number; perDayMinor: number | null;
}

const addDays = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);
const short = (d: string) => fmtDate(d, { day: "numeric", month: "short" });

/** Stands for spending with no card, which is what a deleted card's spending becomes. */
const NO_CARD = 0;
/** The last day of a month that starts on `d`: 5 Dec runs to 4 Jan. */
const monthFrom = (d: string) => { const [y, m, day] = d.split("-").map(Number), last = new Date(Date.UTC(y, m + 1, 0)).getUTCDate(); return addDays(new Date(Date.UTC(y, m, Math.min(day, last))).toISOString().slice(0, 10), -1); };
export function PlansSection() {
  const { version } = useApp();
  const { data } = useLoad(() => api<{ plans: PlanView[] }>("/plans"), [version]);
  const [open, setOpen] = useState<PlanView | "new" | null>(null);
  const plans = (data?.plans ?? []).filter((p) => p.status !== "ended" || p.repeat !== "once" || p.periodEnd >= addDays(todayIso(), -14));
  return (
    <section>
      <div className="sec-head"><h2>Plans</h2><Btn className="btn small tinted" onClick={() => setOpen("new")}><Icon name="plus" />New plan</Btn></div>
      {plans.length === 0 ? (
        <button className="pl-empty" onClick={() => setOpen("new")}>
          <Icon name="plane" />
          <span><b>Plan for a trip or a few weeks</b><small>Set an amount for some dates and see what you can spend each day.</small></span>
        </button>
      ) : (
        <div className="pl-list">{plans.map((p) => <PlanCard key={p.id} p={p} onOpen={() => setOpen(p)} />)}</div>
      )}
      {open && <PlanSheet plan={open} onClose={() => setOpen(null)} />}
    </section>
  );
}

function PlanCard({ p, onOpen }: { p: PlanView; onOpen: () => void }) {
  const m = (n: number) => formatMoney(n, p.currency);
  const over = p.remainingMinor < 0;
  const when = p.status === "upcoming" ? `Starts ${short(p.periodStart)}` : p.status === "ended" ? `Ended ${short(p.periodEnd)}` : p.daysLeft === 1 ? "Last day" : `${p.daysLeft} days left`;
  return (
    <button className={`pl-card ${over ? "over" : ""}`} onClick={onOpen}>
      <div className="between"><b className="truncate">{p.name}</b><small className="faint">{short(p.periodStart)} – {short(p.periodEnd)}{p.repeat !== "once" ? ` · ${p.repeat}` : ""}</small></div>
      <div className="pl-bar" aria-hidden="true"><i style={{ width: `${Math.min(100, Math.max(0, p.pct))}%` }} /></div>
      <div className="between">
        <span className="footnote">{over ? <span className="neg">{m(-p.remainingMinor)} over {m(p.amountMinor)}</span> : <><b className="num">{m(p.remainingMinor)}</b> left of {m(p.amountMinor)}{p.estimated ? " · est." : ""}</>}</span>
        <span className="footnote muted">{when}{!over && p.status === "active" && p.perDayMinor != null ? ` · ${m(p.perDayMinor)}/day` : ""}</span>
      </div>
    </button>
  );
}

export function PlanSheet({ plan, onClose }: { plan: PlanView | "new"; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, accounts, categories, refresh } = useApp();
  const p = plan === "new" ? null : plan;
  const today = todayIso();
  const [f, setF] = useState({
    name: p?.name ?? "", amount: p ? String(fromMinor(p.amountMinor, p.currency)) : "", repeat: p?.repeat ?? "once",
    startDate: p?.startDate ?? today, endDate: p?.endDate ?? addDays(today, 30),
    accountIds: (p?.accountIds ?? []).filter((id) => id === NO_CARD || accounts.some((a) => a.id === id)), categoryIds: (p?.categoryIds ?? []).filter((id) => categories.some((c) => c.id === id)), excludedIds: (p?.excludedIds ?? []).filter((id) => categories.some((c) => c.id === id)),
  });
  const [leaveOut, setLeaveOut] = useState((p?.excludedIds.length ?? 0) > 0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const cats = categories.filter((c) => c.kind === "expense");
  const symbol = symbolOf(user.baseCurrency);
  const ok = Number(f.amount) > 0 && f.name.trim() !== "" && f.endDate >= f.startDate;

  // A weekly or monthly plan is one period long; keep the end inside it when the repeat changes.
  function setRepeat(repeat: typeof f.repeat) {
    const end = repeat === "weekly" ? addDays(f.startDate, 6) : repeat === "monthly" ? monthFrom(f.startDate) : f.endDate;
    setF({ ...f, repeat, endDate: repeat === "once" ? f.endDate : end });
  }
  async function save() {
    if (!ok || busy) return;
    setBusy(true); setError("");
    try {
      await api(p ? `/plans/${p.id}` : "/plans", { method: p ? "PATCH" : "POST", body: { ...f, excludedIds: leaveOut ? f.excludedIds : [] } });
      haptic("success"); toast(p ? "Plan saved" : `${f.name.trim()} planned`); refresh(); sheet.dismiss();
    } catch (e: any) { haptic("error"); setError(e.message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!p || !(await confirmAction({ title: `Delete “${p.name}”?`, message: "Your transactions stay as they are.", confirm: "Delete Plan", destructive: true }))) return;
    try { await api(`/plans/${p.id}`, { method: "DELETE" }); refresh(); toast("Plan deleted"); sheet.dismiss(); } catch (e: any) { setError(e.message); }
  }
  const walletLabel = f.accountIds.length === 0 ? "All wallets" : f.accountIds.length === 1 ? (f.accountIds[0] === NO_CARD ? "No card" : accounts.find((a) => a.id === f.accountIds[0])?.name ?? "1 wallet") : `${f.accountIds.length} wallets`;

  return (
    <Sheet closeRef={sheet.ref} title={p ? p.name : "New plan"} onClose={onClose} variant="plain">
      <div className="cs-top xp-top">
        <IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} />
        <PillSelect label="Repeat" chevron="updown" value={f.repeat} onChange={setRepeat}
          options={[{ value: "once", label: "Once" }, { value: "weekly", label: "Every week" }, { value: "monthly", label: "Every month" }]} />
        <button className={`circle xp-done ${ok ? "on" : ""}`} aria-label="Save plan" disabled={!ok || busy} onClick={save}><Icon name="check" /></button>
      </div>

      <div className="xp-hero">
        <label className="xp-amount num">
          <span aria-hidden="true">{symbol}</span>
          <input inputMode="decimal" value={f.amount} placeholder="0" aria-label={`Amount in ${user.baseCurrency}`} autoFocus={!p}
            onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} style={{ width: `${Math.max(1, f.amount.length || 1) + 0.3}ch` }} />
        </label>
        <input className="xp-name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="Plan name, like Trip to Osaka" maxLength={60} aria-label="Plan name" />
      </div>

      <div className="xp-pills">
        <Pill icon="calendar" label={`${short(f.startDate)} to ${short(f.endDate)}`} chevron={null} className="xp-dates">
          <input type="date" className="xp-date" value={f.startDate} aria-label="Starts" onChange={(e) => e.target.value && setF({ ...f, startDate: e.target.value, endDate: f.repeat === "monthly" ? monthFrom(e.target.value) : f.repeat === "weekly" ? addDays(e.target.value, 6) : f.endDate < e.target.value ? e.target.value : f.endDate })} />
          <input type="date" className="xp-date" value={f.endDate} min={f.startDate} aria-label="Ends" onChange={(e) => e.target.value && setF({ ...f, endDate: e.target.value })} />
        </Pill>
        <WalletPicker label={walletLabel} accounts={accounts} value={f.accountIds} onChange={(accountIds) => setF({ ...f, accountIds })} />
      </div>

      <p className="xp-hint">{f.categoryIds.length ? "Counts only these categories." : "Counts every category. Pick some to count only those."}</p>
      <CategoryChips label="Count these categories" multi categories={cats.filter((c) => !(leaveOut && f.excludedIds.includes(c.id)))} selected={f.categoryIds} onChange={(categoryIds) => setF({ ...f, categoryIds })} />

      {!leaveOut ? (
        <div className="xp-center"><button className="xp-dashed" onClick={() => setLeaveOut(true)}><Icon name="plus" />Leave out</button></div>
      ) : (
        <>
          <p className="xp-hint">Left out: spending here doesn't count toward the plan.</p>
          <CategoryChips label="Leave out these categories" multi categories={cats.filter((c) => !f.categoryIds.includes(c.id))} selected={f.excludedIds} onChange={(excludedIds) => setF({ ...f, excludedIds })} />
        </>
      )}

      {p && p.status !== "upcoming" && (
        <p className="xp-hint">So far: {formatMoney(p.spentMinor, p.currency)} spent{p.status === "active" && p.perDayMinor != null && p.remainingMinor > 0 ? `, ${formatMoney(p.perDayMinor, p.currency)} a day for the ${p.daysLeft} days left` : ""}.</p>
      )}
      {error && <p className="error" role="alert">{error}</p>}
      {p && <div className="xp-center"><Btn className="btn plain small" style={{ color: "var(--negative)" }} onClick={remove}><Icon name="trash" />Delete plan</Btn></div>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

/** A pill that opens a short list of wallets to count; none picked means all of them. */
function WalletPicker({ label, accounts, value, onChange }: { label: string; accounts: { id: number; name: string; last4: string | null }[]; value: number[]; onChange: (ids: number[]) => void }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" className="xp-pill" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="card" /><span className="xp-label">{label}</span><span className={`xp-chev down ${open ? "open" : ""}`} aria-hidden="true" /></button>
      {open && (
        <div className="xp-chips xp-wallets" role="group" aria-label="Wallets to count">
          <button type="button" className="xp-chip" aria-pressed={value.length === 0} onClick={() => onChange([])}>All wallets</button>
          {[...(value.includes(NO_CARD) ? [{ id: NO_CARD, name: "No card", last4: null }] : []), ...accounts].map((a) => (
            <button key={a.id} type="button" className="xp-chip" aria-pressed={value.includes(a.id)} onClick={() => onChange(value.includes(a.id) ? value.filter((x) => x !== a.id) : [...value, a.id])}>
              {a.name}{a.last4 ? ` ••${a.last4}` : ""}
            </button>
          ))}
        </div>
      )}
    </>
  );
}
