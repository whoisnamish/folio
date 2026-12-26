import { Btn, IconBtn, Select, SwitchRow, TextInput, DateField } from "../ui/controls.tsx";
import { haptic } from "../ui/haptics.ts";
import { deleteTxn } from "../ui/txnActions.tsx";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Account, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES, fromMinor } from "../../shared/money.ts";
import { SAMPLE_MESSAGES } from "../../shared/sms.ts";
import { fmtDate, formatMoney, slotColor, symbolOf, todayIso } from "../format.ts";
import { txnAmount, txnCard, txnCategory, txnIcon } from "../ui/TxnRow.tsx";
import { Field, Notice, Segmented, Sheet, toast, useLoad, useSheetClose, confirmAction } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { WalletCard } from "../ui/WalletCard.tsx";
import { reducedMotion } from "../ui/spring.ts";
import { GlassCard } from "@/components/liquid-glass/glass-card";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { CategoryChips, Pill, PillSelect } from "../ui/Pills.tsx";
import { Automation } from "./Automation.tsx";

export const TYPES = [{ value: "expense", label: "Expense" }, { value: "refund", label: "Refund" }, { value: "income", label: "Money in" }, { value: "transfer", label: "Transfer" }, { value: "withdrawal", label: "Cash" }] as const;
/** Cash taken out of an ATM: stored as a transfer into the Cash wallet, so it is never counted as spending. */
const isCash = (t: Txn | null) => !!t && t.type === "transfer" && t.categoryKey === "cash";

// ---------------------------------------------------------------- transaction
/** A transaction's details, and editing it. New ones start in AddSheet. */
export function TxnSheet({ txn: t, edit = false, onClose }: { txn: Txn; edit?: boolean; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, accounts, categories, refresh } = useApp();
  const [mode, setMode] = useState<"view" | "edit">(edit ? "edit" : "view");
  const [showSms, setShowSms] = useState(false);
  const [f, setF] = useState({
    type: (isCash(t) ? "withdrawal" : t.type) as string, amount: String(fromMinor(t.amountMinor, t.currency)), currency: t.currency,
    merchant: t.merchant, date: t.date, time: t.time?.slice(0, 5) ?? "", categoryId: t.categoryId ? String(t.categoryId) : "",
    accountId: t.accountId ? String(t.accountId) : "", transferAccountId: t.transferAccountId ? String(t.transferAccountId) : "", note: t.note ?? "",
  });
  const first = useRef(f);
  const [learn, setLearn] = useState(true);
  const [error, setError] = useState("");
  const [dup, setDup] = useState(false);
  const [busy, setBusy] = useState(false);
  const [sourceId, setSourceId] = useState("");
  const sources = useLoad(() => (t.type === "income" && !t.incomeLinked ? api("/income") : Promise.resolve({ sources: [] })), [t.id]);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });
  const cats = categories.filter((c) => (f.type === "transfer" ? c.kind === "transfer" : c.kind === "expense"));
  const cash = f.type === "withdrawal";
  const categoryChanged = !cash && f.categoryId !== "" && Number(f.categoryId) !== t.categoryId && f.type !== "income";
  const amountOk = Number(f.amount) > 0;
  async function save(force = false) {
    setBusy(true); setError(""); setDup(false);
    const body: any = { type: cash ? "transfer" : f.type, amount: f.amount, currency: f.currency, merchant: f.merchant, date: f.date, time: f.time || null, note: f.note, accountId: f.accountId ? Number(f.accountId) : null };
    if (cash) body.cashWithdrawal = true;
    else {
      if (f.type === "transfer") body.transferAccountId = f.transferAccountId ? Number(f.transferAccountId) : null;
      if (f.type !== "income") body.categoryId = f.categoryId ? Number(f.categoryId) : null;
    }
    // Only what was changed here: a note added on another device meanwhile stays.
    if (f.type === first.current.type) {
      const was = first.current, same: [string, (keyof typeof f)[]][] = [["type", ["type"]], ["cashWithdrawal", ["type", "currency"]], ["amount", ["amount", "currency"]], ["currency", ["currency"]], ["merchant", ["merchant"]], ["date", ["date"]], ["time", ["time"]], ["note", ["note"]], ["accountId", ["accountId"]], ["transferAccountId", ["transferAccountId"]], ["categoryId", ["categoryId"]]];
      for (const [k, from] of same) if (from.every((x) => f[x] === was[x])) delete body[k];
      if (!Object.keys(body).length && !force && !t.needsReview) { setBusy(false); sheet.dismiss(); return; }
    }
    if (categoryChanged) body.learn = learn;
    if (force) body.force = true;
    try {
      const r = await api(`/transactions/${t.id}`, { method: "PATCH", body });
      toast(r.alsoUpdated ? `Saved. ${r.alsoUpdated} more from ${f.merchant} updated.` : "Saved");
      haptic("success");
      refresh(); sheet.dismiss();
    } catch (e: any) {
      haptic("error");
      if (e instanceof ApiError && e.status === 409) setDup(true);
      setError(e.message);
    } finally { setBusy(false); }
  }
  /** Deleting is undoable for five seconds, so it needs no confirmation (alerts.md: no alerts for undoable actions). */
  function remove() { sheet.dismiss(); deleteTxn(t, refresh); }
  async function linkIncome() {
    try { await api(`/transactions/${t.id}/link-income`, { body: { sourceId: Number(sourceId) } }); toast("Recorded as income"); refresh(); sheet.dismiss(); }
    catch (e: any) { setError(e.message); }
  }

  // ---------- details (read) ----------
  // Only what the header doesn't already say: when, what paid, how the bank wrote it, your note, and
  // where it came from (the original bank message opens in place). Edit and Delete are in the bar below.
  if (mode === "view") {
    const tint = t.type === "income" || t.type === "refund" ? "var(--positive)" : slotColor(t.type === "transfer" ? 0 : t.categorySlot);
    const notCounted = isCash(t) ? "Cash withdrawal · not counted as spending" : t.type === "transfer" ? "Moved · not counted as spending" : null;
    const acct = accounts.find((x) => x.id === t.accountId);
    const inflow = t.type === "income" || t.type === "refund";
    const descriptor = t.rawDescriptor && t.rawDescriptor !== t.merchant ? t.rawDescriptor : null;
    const paid = t.type === "transfer" ? txnCard(t) : acct ? acct.name : t.paymentMethod ?? null;
    const paidSub = t.type === "transfer" ? "Moved between your accounts" : t.last4 ? `•••• ${t.last4}` : acct ? acct.currency : null;
    return (
      <Sheet closeRef={sheet.ref} title={`${t.merchant} details`} onClose={onClose} variant="plain" layer="transaction">
        <div className="cs-top">
          <IconBtn icon="back" label="Close" onClick={() => sheet.dismiss()} />
          <div className="cs-month"><span>{fmtDate(t.date, { day: "numeric", month: "short", year: "numeric" })}</span></div>
          <span style={{ width: 44 }} aria-hidden="true" />
        </div>

        <section className="td-hero">
          <MerchantLogo merchant={t.merchant} className="td-ic" fallback={<span className="td-ic" style={{ ["--tint" as any]: tint }}><Icon name={txnIcon(t)} /></span>} />
          <div className="td-name">{t.merchant}</div>
          <div className={`td-amt num ${inflow ? "pos" : ""}`}>{txnAmount(t)}</div>
          <div className="row" style={{ gap: 6, justifyContent: "center", flexWrap: "wrap" }}>
            {t.type !== "income" && <span className="badge" style={{ background: "rgba(23,34,31,.06)", color: "var(--ink-2)" }}>{txnCategory(t)}</span>}
            {notCounted && <span className="badge">{notCounted}</span>}
            {t.needsReview && <span className="badge estimate">Needs review</span>}
            {t.recurring && <span className="badge">Recurring</span>}
          </div>
        </section>

        {/* The details, as Wallet shows them: no labels, each line led by what it is. Liquid glass,
            tinted like the profile card. The date is in the pill above, so only the time is here. */}
        <GlassCard material="tinted" className="td-info">
          {paid && (
            <div className="td-row">
              <span className="td-lead"><Icon name={t.type === "transfer" ? "swap" : acct && acct.kind !== "card" ? "wallet" : "card"} /></span>
              <span className="td-main"><b>{paid}</b>{paidSub && <small>{paidSub}</small>}</span>
            </div>
          )}
          {(t.time || t.dateInferred) && (
            <div className="td-row">
              <span className="td-lead"><Icon name="clock" /></span>
              <span className="td-main"><b className="num">{t.time ? t.time.slice(0, 5) : "Time not given"}</b><small>{[t.tz, t.dateInferred ? "Date assumed from the message" : null].filter(Boolean).join(" · ") || "Local time"}</small></span>
            </div>
          )}
          {descriptor && (
            <div className="td-row">
              <span className="td-lead"><Icon name="receipt" /></span>
              <span className="td-main"><b className="td-mono">{descriptor}</b><small>How your bank wrote it</small></span>
            </div>
          )}
          {t.note && (
            <div className="td-row">
              <span className="td-lead"><Icon name="pencil" /></span>
              <span className="td-main"><b className="td-note">{t.note}</b></span>
            </div>
          )}
          {t.rawSms ? (
            <button className="td-row td-source" aria-expanded={showSms} onClick={(e) => {
              const opening = !showSms; setShowSms(opening);
              // Once it has opened, bring the whole message into view above the Edit bar.
              if (opening) { const box = (e.currentTarget.parentElement as HTMLElement | null)?.querySelector(".td-bubble"); setTimeout(() => box?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "nearest" }), 300); }
            }}>
              <span className="td-lead"><Icon name="chat" /></span>
              <span className="td-main"><b>{t.source === "wallet" ? "From Apple Wallet" : "From a bank message"}</b><small>{showSms ? "Tap to hide it" : "Tap to read the original"}</small></span>
              <Icon name="chevron" className={`chev ${showSms ? "open" : ""}`} />
            </button>
          ) : (
            <div className="td-row">
              <span className="td-lead"><Icon name="user" /></span>
              <span className="td-main"><b>{t.source === "manual" ? "Added by you" : t.source === "wallet" ? "From Apple Wallet" : "From a bank message"}</b></span>
            </div>
          )}
          {t.rawSms && <div className={`td-sms ${showSms ? "open" : ""}`} aria-hidden={!showSms}><div><p className="td-bubble">{t.rawSms}</p></div></div>}
        </GlassCard>

        {t.type === "income" && !t.incomeLinked && (sources.data?.sources.length ?? 0) > 0 && (
          <div className="card stack">
            <span className="footnote muted">This money is not counted as income until you say where it came from.</span>
            <div className="row">
              <Select className="grow bare" label="Income source" value={sourceId} onChange={(e) => setSourceId(e.target.value)}>
                <option value="">Choose a source</option>
                {sources.data!.sources.filter((x: any) => x.currency === t.currency).map((x: any) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </Select>
              <Btn className="btn primary" disabled={!sourceId} onClick={linkIncome}>Record</Btn>
            </div>
          </div>
        )}
        {error && <p className="error" role="alert">{error}</p>}
        <div style={{ height: 70 }} />
        <div className="cs-bar">
          <Btn className="primary sheet-go" onClick={() => setMode("edit")}><Icon name="pencil" />Edit transaction</Btn>
          <IconBtn className="sheet-more del" icon="trash" label="Delete transaction" onClick={remove} />
        </div>
      </Sheet>
    );
  }

  // ---------- edit ----------
  // One centred column of pills, as in the plan sheet: what kind, how much, where, when, which
  // wallet and currency, then the category as chips. Every pill opens the platform's own picker.
  const today = todayIso();
  const dayLabel = f.date === today ? "Today" : f.date === addDay(today, -1) ? "Yesterday" : fmtDate(f.date, { day: "numeric", month: "short" });
  const acctOptions = [{ value: "", label: cash ? "Withdrawn from…" : f.type === "transfer" ? "From…" : f.type === "income" || f.type === "refund" ? "Into…" : "Paid with…" },
    ...accounts.map((a) => ({ value: String(a.id), label: `${a.name}${a.last4 ? ` ••${a.last4}` : ""}` }))];
  return (
    <Sheet closeRef={sheet.ref} title="Edit transaction" onClose={onClose} variant="plain" layer="edit">
      <div className="stack" style={{ gap: "inherit", display: "contents" }} onKeyDown={(e) => { if (e.key === "Enter" && e.target instanceof HTMLInputElement && !e.nativeEvent.isComposing && amountOk && !busy) { e.preventDefault(); save(); } }}>
      <div className="cs-top xp-top">
        <IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} />
        <PillSelect label="Type" chevron="updown" value={f.type} onChange={(type) => setF({ ...f, type, categoryId: "", merchant: type === "withdrawal" && !f.merchant ? "Cash withdrawal" : f.merchant })}
          options={TYPES.map((x) => ({ value: x.value as string, label: x.value === "expense" ? "Spent" : x.label }))} />
        <button className={`circle xp-done ${amountOk && !busy ? "on" : ""}`} aria-label="Save changes" disabled={busy || !amountOk} onClick={() => save()}><Icon name="check" /></button>
      </div>

      <div className="xp-hero">
          <label className="xp-amount num">
            <span aria-hidden="true">{symbolOf(f.currency)}</span>
            <input inputMode="decimal" value={f.amount} aria-label="Amount" onChange={(e) => setF({ ...f, amount: e.target.value.replace(/[^\d.]/g, "") })} style={{ width: `${Math.max(1, f.amount.length) + 0.3}ch` }} />
          </label>
        <input className="xp-name" value={f.merchant} onChange={set("merchant")} aria-label={f.type === "income" ? "From" : f.type === "transfer" || cash ? "Description" : "Merchant"}
          placeholder={cash ? "Cash withdrawal" : f.type === "transfer" ? "Like Mobile Suica top-up" : f.type === "income" ? "Who paid you" : "Where, like Lawson"} />
      </div>

      <div className="xp-pills">
        <Pill icon="calendar" label={`${dayLabel}${f.time ? ` · ${f.time}` : ""}`} className="xp-dates">
          <input type="date" className="xp-date" value={f.date} aria-label="Date" onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} />
          <input type="time" className="xp-date" value={f.time} aria-label={`Time${t.tz ? ` (${t.tz})` : ""}`} onChange={set("time")} />
        </Pill>
        <PillSelect icon={cash || f.type === "transfer" ? "swap" : "card"} label="Account" value={f.accountId} onChange={(accountId) => setF({ ...f, accountId })} options={acctOptions} />
        {f.type === "transfer" && (
          <PillSelect icon="wallet" label="To" value={f.transferAccountId} onChange={(transferAccountId) => setF({ ...f, transferAccountId })}
            options={[{ value: "", label: "To…" }, ...accounts.filter((a) => String(a.id) !== f.accountId).map((a) => ({ value: String(a.id), label: a.name }))]} />
        )}
        <PillSelect icon="globe" label="Currency" value={f.currency} onChange={(currency) => setF({ ...f, currency })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
      </div>
      {t.dateInferred && <Notice>The bank message had no date, so the day it was imported was used. Check it.</Notice>}

      {f.type !== "income" && !cash && (
        <>
          <CategoryChips label="Category" categories={cats} selected={f.categoryId ? [Number(f.categoryId)] : []} onChange={(ids) => setF({ ...f, categoryId: ids[0] ? String(ids[0]) : "" })} />
        </>
      )}
      <input className="xp-note" value={f.note} onChange={set("note")} placeholder="Add a note" aria-label="Note" maxLength={500} />

      {cash && <p className="xp-hint">Cash withdrawals move money from your card into your Cash wallet and aren't counted as spending. Add what you buy with the cash as separate expenses.</p>}
      {f.type === "transfer" && <p className="xp-hint">Transfers and top-ups move money and aren't counted as spending. Add what you spend from the wallet as separate expenses.</p>}
      {categoryChanged && (
        <SwitchRow checked={learn} onChange={setLearn}>{`Always file ${f.merchant} here`}</SwitchRow>
      )}
      {error && <p className="error" role="alert" style={{ textAlign: "center" }}>{error}</p>}
      {dup && <div className="xp-center"><Btn className="btn gray" onClick={() => save(true)}>Save anyway</Btn></div>}
      <div style={{ height: 24 }} />
      </div>
    </Sheet>
  );
}

export const addDay = (d: string, n: number) => new Date(Date.parse(`${d}T00:00:00Z`) + n * 864e5).toISOString().slice(0, 10);

// ---------------------------------------------------------------- SMS import
const STATUS: Record<string, [string, string]> = { new: ["verified", "New"], duplicate: ["", "Duplicate"], ignored: ["", "Ignored"], balance: ["estimate", "Balance only"] };

/** Bank messages in: paste them, choose a file, or set up automatic logging. */
export function ImportSheet({ initialText, onClose }: { initialText?: string; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh, user, setUser } = useApp();
  const [mode, setMode] = useState<"paste" | "file" | "auto">("paste");
  const [text, setText] = useState(initialText ?? "");
  const [file, setFile] = useState<{ name: string; content: string } | null>(null);
  const [items, setItems] = useState<any[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const payload = mode === "file" ? (file ? { file } : null) : text.trim() ? { text } : null;

  // Live preview: nothing is saved until Import is pressed.
  useEffect(() => {
    clearTimeout(timer.current);
    if (mode === "auto") return;
    if (!payload) { setItems(null); setError(""); return; }
    timer.current = setTimeout(() => api("/sms/preview", { body: payload }).then((r) => { setItems(r.items); setError(""); }).catch((e) => { setItems(null); setError(e.message); }), 350);
    return () => clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text, file, mode]);

  const fresh = items?.filter((i) => i.status === "new").length ?? 0, balances = items?.filter((i) => i.status === "balance").length ?? 0;
  const example = mode === "paste" && text === SAMPLE_MESSAGES.join("\n");
  async function run() {
    if (example) return;
    setBusy(true);
    try {
      const r = await api("/sms/import", { body: payload });
      if (r.imported) haptic("success");
      toast(`${r.imported} added${r.duplicates ? ` · ${r.duplicates} duplicate${r.duplicates > 1 ? "s" : ""} skipped` : ""}${r.ignored ? ` · ${r.ignored} ignored` : ""}${r.recategorised ? ` · ${r.recategorised} earlier recategorised` : ""}`);
      refresh(); sheet.dismiss();
    } catch (e: any) { haptic("error"); setError(e.message); } finally { setBusy(false); }
  }

  return (
    <Sheet closeRef={sheet.ref} title="Import bank messages" onClose={onClose} variant="plain" layer="import">
      <div className="cs-top">
        <IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} />
        <PillSelect label="Import method" chevron="updown" value={mode} onChange={setMode} options={[{ value: "paste", label: "Paste messages" }, { value: "file", label: "From a file" }, { value: "auto", label: "Automatic" }]} />
        <span style={{ width: 44 }} aria-hidden="true" />
      </div>
      {mode === "paste" && (
        <div className="im-box">
          <textarea value={text} onChange={(e) => setText(e.target.value)} placeholder="Paste your bank messages here" aria-label="Bank messages" autoFocus rows={items ? 3 : 6} />
          {!text && <p>Folio reads the amount, shop and card from each one. Only what you paste is read.</p>}
          {!text && <button className="xp-chip" onClick={() => setText(SAMPLE_MESSAGES.join("\n"))}><Icon name="spark" />Try an example</button>}
          {text && <button className="im-clear" aria-label="Clear the messages" onClick={() => setText("")}><Icon name="x" /></button>}
        </div>
      )}
      {mode === "file" && (
        <label className="im-box im-file">
          <span className="td-lead"><Icon name="tray" /></span>
          <b>{file ? file.name : "Choose a file"}</b>
          <p>Plain text with one message per line, a JSON list, or an XML export from an Android SMS backup app.</p>
          <input type="file" className="sr" accept=".txt,.csv,.json,.xml,text/plain,application/json,text/xml" onChange={async (e) => { const fl = e.target.files?.[0]; if (fl) setFile({ name: fl.name, content: await fl.text() }); }} />
        </label>
      )}
      {mode === "auto" && <Automation onDone={() => sheet.dismiss()} />}
      {error && <p className="error" role="alert" style={{ textAlign: "center" }}>{error}</p>}
      {mode !== "auto" && items && (
        <>
          <div className="day-head between"><span>{items.length} message{items.length === 1 ? "" : "s"}</span><span>{fresh} new</span></div>
          <div className="panel" style={{ padding: "6px 10px" }}>
            {items.map((it, i) => {
              const p = it.parsed, [cls, label] = STATUS[it.status], name = p.merchant?.name ?? (p.class === "balance" ? "Balance update" : p.class === "transaction" ? "Unknown shop" : "Not a transaction");
              return (
                <div className="tx" key={i} style={{ opacity: it.status === "new" || it.status === "balance" ? 1 : 0.55 }}>
                  <MerchantLogo merchant={name} className="ic" fallback={<span className="ic"><Icon name={p.class === "transaction" ? (p.type === "transfer" ? "swap" : "bag") : "chat"} /></span>} />
                  <span className="t"><b>{name}</b><small>{it.reason ?? ([it.category, p.date && fmtDate(p.date), p.type === "transfer" && "not spending"].filter(Boolean).join(" · ") || "Bank message")}</small>
                    {p.balanceMinor != null && it.status !== "duplicate" && <small>Balance {formatMoney(p.balanceMinor, p.balanceCurrency)}</small>}</span>
                  <span className="a">{p.amountMinor != null && <b>{formatMoney(p.amountMinor, p.currency)}</b>}<small className={cls === "estimate" ? "pending" : ""}>{label}</small></span>
                </div>
              );
            })}
          </div>
        </>
      )}
      {mode !== "auto" && (
        <div className="ad-bar">
          <Btn className="primary sheet-go" disabled={busy || example || (!fresh && !balances)} onClick={run}><Icon name="check" />{example ? "Only an example, not saved" : fresh ? `Import ${fresh} transaction${fresh === 1 ? "" : "s"}` : balances ? "Update balance" : items ? "Nothing new to import" : "Import"}</Btn>
        </div>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- account
const THEMES = ["icici-student", "axis-privilege", "ember", "plum", "graphite", "ocean", "mint", "sand"];
export function AccountSheet({ account, onClose }: { account: Account | "new"; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh, user } = useApp();
  const a = account === "new" ? null : account;
  const [f, setF] = useState({
    kind: a?.kind ?? "card", bank: a?.bank ?? "", name: a?.name ?? "", cardType: a?.cardType ?? "", last4: a?.last4 ?? "", currency: a?.currency ?? user.baseCurrency,
    theme: a?.theme ?? "graphite", balance: a?.balanceMinor != null ? String(fromMinor(a.balanceMinor, a.currency)) : "",
    cardLine: a?.cardLine ?? "auto", statementDay: a?.statementDay ? String(a.statementDay) : "", dueDay: a?.dueDay ? String(a.dueDay) : "", lastTopup: a?.lastTopup ?? "",
  });
  const credit = /credit/i.test(f.cardType), prepaid = /prepaid|forex/i.test(f.cardType) || f.kind === "wallet";
  const showCycle = f.cardLine === "cycle" || (f.cardLine === "auto" && (credit || !!f.statementDay));
  const showTopup = f.cardLine === "topup" || (f.cardLine === "auto" && prepaid);
  const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const originalBalance = a?.balanceMinor != null ? String(fromMinor(a.balanceMinor, a.currency)) : "";
  async function save() {
    const body: any = { ...f, name: f.name || [f.bank, f.cardType].filter(Boolean).join(" "), statementDay: f.statementDay || null, dueDay: f.dueDay || null, lastTopup: f.lastTopup || null };
    if (f.kind === "cash") Object.assign(body, { bank: "", cardType: "", last4: "", name: f.name || "Cash" });
    if (f.kind === "bank") body.cardType = "";
    if (f.balance === originalBalance) delete body.balance; else body.balance = f.balance === "" ? null : f.balance;
    try { await api(a ? `/accounts/${a.id}` : "/accounts", { method: a ? "PATCH" : "POST", body }); toast("Saved"); refresh(); sheet.dismiss(); }
    catch (e: any) { setError(e.message); }
  }
  async function remove() {
    if (!a || !(await confirmAction({ title: `Remove ${a.name}?`, message: "Its transactions are kept but will no longer be linked to this account.", confirm: "Remove Account", destructive: true }))) return;
    await api(`/accounts/${a.id}`, { method: "DELETE" }); toast("Account removed"); refresh(); sheet.dismiss();
  }
  const preview: Account = { id: 0, kind: f.kind, bank: f.bank || null, name: f.name || "Account", cardType: f.cardType || null, last4: /^\d{4}$/.test(f.last4) ? f.last4 : null, currency: f.currency, theme: f.theme,
    balanceMinor: f.balance === originalBalance ? a?.balanceMinor ?? null : null, balanceAsOf: a?.balanceAsOf ?? null, balanceSource: a?.balanceSource ?? null,
    cardLine: f.cardLine as any, statementDay: f.statementDay ? Number(f.statementDay) : null, dueDay: f.dueDay ? Number(f.dueDay) : null, lastTopup: f.lastTopup || null };
  return (
    <Sheet closeRef={sheet.ref} title={a ? "Account" : "New account"} onClose={onClose} action={<Btn className="btn plain" style={{ fontWeight: 700 }} onClick={save}>Save</Btn>}>
      <div style={{ maxWidth: 340, margin: "0 auto", width: "100%" }}><WalletCard account={preview} /></div>
      <div className="row" style={{ justifyContent: "center", gap: 10 }} role="group" aria-label="Card colour">
        {THEMES.map((t) => <button key={t} aria-label={t} aria-pressed={f.theme === t} onClick={() => setF({ ...f, theme: t })} className={`pay-card ${t}`} style={{ width: 34, height: 34, aspectRatio: "1", borderRadius: 17, padding: 0, outline: f.theme === t ? "3px solid var(--accent)" : "none", outlineOffset: 2 }} />)}
      </div>
      <Select label="Type" value={f.kind} onChange={set("kind")}><option value="card">Card</option><option value="bank">Bank account</option><option value="wallet">Stored-value wallet</option><option value="cash">Cash</option></Select>
      {f.kind !== "cash" && <div className={f.kind === "bank" ? "" : "form-row"}>
        <Field label="Bank or issuer"><TextInput className="input" value={f.bank} onChange={set("bank")} placeholder="e.g. Axis Bank" /></Field>
        {f.kind !== "bank" && <Field label="Card type"><TextInput className="input" value={f.cardType} onChange={set("cardType")} placeholder="e.g. Forex Prepaid Card" /></Field>}
      </div>}
      <Field label="Name"><TextInput className="input" value={f.name} onChange={set("name")} placeholder={f.kind === "cash" ? "Cash" : "Shown in your activity"} /></Field>
      <div className={f.kind === "cash" ? "" : "form-row"}>
        {f.kind !== "cash" && <Field label="Last four digits"><TextInput className="input num" inputMode="numeric" maxLength={4} value={f.last4} onChange={(e) => setF({ ...f, last4: e.target.value.replace(/\D/g, "").slice(0, 4) })} placeholder="0000" /></Field>}
        <Select label="Currency" value={f.currency} onChange={set("currency")}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>
      </div>
      {(f.kind === "card" || f.kind === "wallet") && (
        <div className="card stack" style={{ gap: 12 }}>
          <Segmented label="Show on card" value={f.cardLine} onChange={(v) => setF({ ...f, cardLine: v })}
            options={[{ value: "auto", label: "Auto" }, { value: "cycle", label: "Billing cycle" }, { value: "topup", label: "Last top-up" }, { value: "updated", label: "Balance" }]} />
          {showCycle && (
            <div className="form-row">
              <Select label="Statement day" value={f.statementDay} onChange={set("statementDay")}><option value="">Not set</option>{DAYS.map((d) => <option key={d} value={d}>{d}</option>)}</Select>
              <Select label="Payment due day" value={f.dueDay} onChange={set("dueDay")}><option value="">Not set</option>{DAYS.map((d) => <option key={d} value={d}>{d}</option>)}</Select>
            </div>
          )}
          {showTopup && <DateField label="Last top-up" clear value={f.lastTopup} onChange={(lastTopup) => setF({ ...f, lastTopup })} />}
          <p className="caption faint" style={{ margin: 0 }}>
            {f.cardLine === "auto" ? "Automatic shows the billing cycle once a statement day is set, the last top-up for prepaid and forex cards, and otherwise when the balance was last updated."
              : showCycle ? "The cycle closes on the statement day each month; the payment is due on the due day after it."
              : showTopup ? "Money added to this card (a transfer in or money received) also updates the date automatically."
              : "Shows when the balance was last updated, and whether it came from a bank message."}
          </p>
        </div>
      )}
      <Field label={credit ? "What you owe now (leave empty if you don't know it)" : "Balance (leave empty if you don't know it)"}><TextInput className="input num" inputMode="decimal" value={f.balance} onChange={set("balance")} placeholder="Unknown" /></Field>
      <p className="caption faint" style={{ marginTop: -8, paddingLeft: 4 }}>{f.kind === "cash" ? "What you spend in cash comes off this, and cash you take out is added." : "Folio matches bank messages to this account by its last four digits and never asks for the full number or CVV."}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {a && <Btn className="btn danger block" onClick={remove}><Icon name="trash" />Remove account</Btn>}
    </Sheet>
  );
}
