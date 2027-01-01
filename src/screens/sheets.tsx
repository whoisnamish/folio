import { Btn, IconBtn, Select, SwitchRow, TextInput, DateField } from "../ui/controls.tsx";
import { haptic } from "../ui/haptics.ts";
import { canFile, deleteTxn, openCategory } from "../ui/txnActions.tsx";
import { useEffect, useRef, useState } from "react";
import { api, ApiError, type Account, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES, fromMinor } from "../../shared/money.ts";
import { SAMPLE_MESSAGES } from "../../shared/sms.ts";
import { dayLabel, fit, fmtDate, formatMoney, slotColor, symbolOf, todayIso } from "../format.ts";
import { txnAmount, txnCard, txnCategory } from "../ui/TxnRow.tsx";
import { Field, Notice, Segmented, Sheet, toast, useLoad, useSheetClose, confirmAction } from "../ui/kit.tsx";
import { Icon } from "../ui/Icon.tsx";
import { DEFAULT_THEME } from "../../shared/cardThemes.ts";
import { WalletCard } from "../ui/WalletCard.tsx";
import { reducedMotion } from "../ui/spring.ts";
import { CardArt } from "../ui/CardArt.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { CategoryChips, Pill, PillSelect } from "../ui/Pills.tsx";
import { BigNumber, Choices, DatePill, FormDelete, FormTop, PillInput } from "../ui/Form.tsx";
import { currencyName, TxnMark } from "../ui/parts.tsx";
import { AutomationLink } from "./Automation.tsx";

export const TYPES = [{ value: "expense", label: "Expense" }, { value: "refund", label: "Refund" }, { value: "income", label: "Money in" }, { value: "transfer", label: "Transfer" }, { value: "withdrawal", label: "Cash" }] as const;
/** Cash taken out of an ATM: stored as a transfer into the Cash wallet, so it is never counted as spending. */
const isCash = (t: Txn | null) => !!t && t.type === "transfer" && t.categoryKey === "cash";

// ---------------------------------------------------------------- transaction
/** A transaction's details, and editing it. New ones start in AddSheet. */
export function TxnSheet({ txn: t, edit = false, onClose }: { txn: Txn; edit?: boolean; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { accounts, categories, refresh, openTxn, openSplit } = useApp();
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
  // How often this shop came up in the same month.
  const visits = useLoad(() => (t.type === "expense" && !edit ? api<{ transactions: Txn[] }>(`/transactions?type=expense&month=${t.date.slice(0, 7)}&q=${encodeURIComponent(t.merchant)}`) : Promise.resolve({ transactions: [] })), [t.id]).data?.transactions.filter((x) => x.merchant === t.merchant && x.currency === t.currency) ?? [];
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
  const toSplit = () => { void import("./Split.tsx"); void import("../coin/coin.ts").catch(() => {}); sheet.dismiss(); setTimeout(() => openSplit({ txn: t }), 320); };
  async function linkIncome() {
    try { await api(`/transactions/${t.id}/link-income`, { body: { sourceId: Number(sourceId) } }); toast("Recorded as income"); refresh(); sheet.dismiss(); }
    catch (e: any) { setError(e.message); }
  }

  // ---------- details (read) ----------
  // Only what the header doesn't already say: when, what paid, how the bank wrote it, your note, and
  // where it came from (the original bank message opens in place). Edit and Delete are in the bar below.
  if (mode === "view") {
    const notCounted = isCash(t) ? "Cash withdrawal · not counted as spending" : t.type === "transfer" ? "Moved · not counted as spending" : null;
    const acct = accounts.find((x) => x.id === t.accountId);
    const inflow = t.type === "income" || t.type === "refund";
    const descriptor = t.rawDescriptor && t.rawDescriptor !== t.merchant ? t.rawDescriptor : null;
    const paid = t.type === "transfer" ? txnCard(t) : acct ? acct.name : t.paymentMethod ?? null;
    const paidSub = t.type === "transfer" ? "Moved between your accounts" : t.last4 ? `•••• ${t.last4}` : acct ? acct.currency : null;
    return (
      <Sheet closeRef={sheet.ref} title={`${t.merchant} details`} onClose={onClose} variant="plain" layer="transaction">
        <CardArt account={acct} />
        <div className="cs-top td-top">
          <IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} />
          <IconBtn icon="pencil" label="Edit transaction" onClick={() => setMode("edit")} />
        </div>

        <section className="td-hero">
          <TxnMark t={t} className="td-ic" />
          <div className={`td-amt num ${inflow ? "pos" : ""}`} style={{ ["--fit" as string]: fit(txnAmount(t), 9) }}>{t.type === "expense" ? formatMoney(t.amountMinor, t.currency) : txnAmount(t)}</div>
          <div className="td-name">{t.merchant}</div>
          <div className="td-when num">{dayLabel(t.date).replace("Upcoming · ", "")}{t.time ? `, ${t.time.slice(0, 5)}` : ""}{t.tz ? ` ${t.tz}` : ""}</div>
          {(notCounted || t.needsReview || t.recurring || t.dateInferred) && <div className="row" style={{ gap: 6, justifyContent: "center", flexWrap: "wrap", marginTop: 6 }}>
            {notCounted && <span className="badge">{notCounted}</span>}
            {t.needsReview && <span className="badge estimate">Needs review</span>}
            {t.recurring && <span className="badge">Comes back</span>}
            {t.dateInferred && <span className="badge">Day assumed from the message</span>}
          </div>}
        </section>

        <div className="td-info">
          {t.type !== "income" && (canFile(t)
            ? <button className="td-kv" onClick={() => openCategory(t)}><span>Category</span><b><i className="td-dot" style={{ background: slotColor(t.categorySlot) }} /><span className="truncate">{txnCategory(t).replace("Refund · ", "")}</span><Icon name="chevron" className="chev" /></b></button>
            : <div className="td-kv"><span>Category</span><b><span className="truncate">{txnCategory(t)}</span></b></div>)}
          {paid && <div className="td-kv"><span>{t.type === "transfer" ? "Moved" : inflow ? "Into" : "Paid with"}</span><b className="num"><span className="truncate">{paid}</span>{t.type !== "transfer" && t.last4 ? <span>•• {t.last4}</span> : null}</b></div>}
          {t.type === "expense" && <div className="td-kv"><span>{t.date.slice(0, 7) === todayIso().slice(0, 7) ? "This month" : fmtDate(t.date, { month: "long" })}</span><b className="num">{visits.length ? `${visits.length} ${visits.length === 1 ? "visit" : "visits"}, ${formatMoney(visits.reduce((n, x) => n + x.amountMinor, 0), t.currency)}` : ""}</b></div>}
          {t.type === "expense" && t.splitId && <button className="td-kv" onClick={toSplit}><span>Your part</span><b className="num"><span>{formatMoney(t.amountMinor - (t.sharedMinor ?? 0), t.currency)}</span><Icon name="chevron" className="chev" /></b></button>}
          {descriptor && <div className="td-kv"><span>On the bank's list</span><b className="td-mono"><span className="truncate">{descriptor}</span></b></div>}
          {t.note && <div className="td-kv wrap"><span>Note</span><b>{t.note}</b></div>}
          {t.rawSms ? (
            <button className="td-kv" aria-expanded={showSms} onClick={(e) => {
              const opening = !showSms; setShowSms(opening);
              if (opening) { const box = (e.currentTarget.parentElement as HTMLElement | null)?.querySelector(".td-bubble"); setTimeout(() => box?.scrollIntoView({ behavior: reducedMotion() ? "auto" : "smooth", block: "nearest" }), 300); }
            }}><span>{t.source === "wallet" ? "From Apple Wallet" : "From a bank message"}</span><b>{showSms ? "Hide it" : "Read it"}<Icon name="chevron" className={`chev ${showSms ? "open" : ""}`} /></b></button>
          ) : <div className="td-kv"><span>Added</span><b>{t.source === "manual" ? "By you" : t.source === "wallet" ? "From Apple Wallet" : "From a bank message"}</b></div>}
          {t.rawSms && <div className={`td-sms ${showSms ? "open" : ""}`} aria-hidden={!showSms}><div><p className="td-bubble">{t.rawSms}</p></div></div>}
        </div>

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
        <div className="td-acts">
          {t.type === "expense" && !t.splitId && <Btn className="btn small" onClick={toSplit}><Icon name="split" />Split it</Btn>}
          <Btn className="btn small" onClick={() => { sheet.dismiss(); setTimeout(() => openTxn(t, { copy: true }), 320); }}><Icon name="repeat" />Add it again</Btn>
          <Btn className="btn small danger" aria-label="Delete transaction" onClick={remove}><Icon name="trash" />Delete</Btn>
        </div>
        <div style={{ height: 8 }} />
      </Sheet>
    );
  }

  // ---------- edit ----------
  // One centred column of pills, as in the plan sheet: what kind, how much, where, when, which
  // wallet and currency, then the category as chips. Every pill opens the platform's own picker.
  const today = todayIso();
  const dayText = f.date === today ? "Today" : f.date === addDay(today, -1) ? "Yesterday" : fmtDate(f.date, { day: "numeric", month: "short" });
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
        <Pill icon="calendar" label={`${dayText}${f.time ? ` · ${f.time}` : ""}`} className="xp-dates">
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
  const { refresh } = useApp();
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
  // Messages Folio has never met: once the typing has stopped, they're read with AI, if the person turned that on.
  const unread = !!items?.some((i) => i.open);
  useEffect(() => {
    if (!unread || !payload) return;
    let gone = false;
    const wait = setTimeout(() => api("/sms/preview", { body: { ...payload, read: true } }).then((r) => { if (!gone) setItems(r.items.map((i: any) => ({ ...i, open: false }))); }).catch(() => { if (!gone) setItems((x) => x?.map((i) => ({ ...i, open: false })) ?? null); }), 600);
    return () => { gone = true; clearTimeout(wait); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [unread, text, file, mode]);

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
      {mode === "auto" && <AutomationLink onGo={() => sheet.dismiss()} />}
      {error && <p className="error" role="alert" style={{ textAlign: "center" }}>{error}</p>}
      {mode !== "auto" && items && (
        <>
          <div className="day-head between"><span>{items.length} message{items.length === 1 ? "" : "s"}</span><span>{fresh} new</span></div>
          <div className="panel" style={{ padding: "6px 10px" }}>
            {items.map((it, i) => {
              const p = it.parsed, [cls, label] = STATUS[it.status], name = p.merchant?.name ?? (p.class === "balance" ? "Balance update" : p.class === "transaction" ? "Unknown shop" : it.open ? "A new kind of message" : "Not a transaction");
              return (
                <div className="tx" key={i} style={{ opacity: it.status === "new" || it.status === "balance" ? 1 : 0.55 }}>
                  <MerchantLogo merchant={name} className="ic" fallback={<span className="ic"><Icon name={p.class === "transaction" ? (p.type === "transfer" ? "swap" : "bag") : "chat"} /></span>} />
                  <span className="t"><b>{name}</b><small>{it.open ? "Reading it\u2026" : it.reason ?? ([it.category, p.date && fmtDate(p.date), p.type === "transfer" && "not spending"].filter(Boolean).join(" · ") || "Bank message")}</small>
                    {p.balanceMinor != null && it.status !== "duplicate" && <small>Balance {formatMoney(p.balanceMinor, p.balanceCurrency)}</small>}</span>
                  <span className="a">{p.amountMinor != null && <b>{formatMoney(p.amountMinor, p.currency)}</b>}<small className={cls === "estimate" ? "pending" : ""}>{it.open ? "" : p.smart && it.status === "new" ? "Read by AI" : label}</small></span>
                </div>
              );
            })}
          </div>
        </>
      )}
      {mode !== "auto" && (
        <div className="nt-bar">
          <Btn className="primary sheet-go" disabled={busy || example || (!fresh && !balances)} onClick={run}><Icon name="check" />{example ? "Only an example, not saved" : fresh ? `Import ${fresh} transaction${fresh === 1 ? "" : "s"}` : balances ? "Update balance" : unread ? "Reading\u2026" : items ? "Nothing new to import" : "Import"}</Btn>
        </div>
      )}
    </Sheet>
  );
}

// ---------------------------------------------------------------- account
export function AccountSheet({ account, onClose }: { account: Account | "new"; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh, user, setUser } = useApp();
  const a = account === "new" ? null : account;
  const [f, setF] = useState({
    kind: a?.kind ?? "card", bank: a?.bank ?? "", name: a?.name ?? "", cardType: a?.cardType ?? "", last4: a?.last4 ?? "", currency: a?.currency ?? user.baseCurrency,
    balance: a?.balanceMinor != null ? String(fromMinor(a.balanceMinor, a.currency)) : "",
    cardLine: a?.cardLine ?? "auto", statementDay: a?.statementDay ? String(a.statementDay) : "", dueDay: a?.dueDay ? String(a.dueDay) : "", lastTopup: a?.lastTopup ?? "", expiry: a?.expiry ?? "",
  });
  const printed = user.profile?.cardName ?? user.name, [holder, setHolder] = useState(printed);
  const credit = /credit/i.test(f.cardType), prepaid = /prepaid|forex/i.test(f.cardType) || f.kind === "wallet";
  const plastic = f.kind === "card" || f.kind === "wallet";
  const showCycle = f.cardLine === "cycle" || (f.cardLine === "auto" && (credit || !!f.statementDay));
  const showTopup = f.cardLine === "topup" || (f.cardLine === "auto" && prepaid);
  const DAYS = Array.from({ length: 31 }, (_, i) => String(i + 1));
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const originalBalance = a?.balanceMinor != null ? String(fromMinor(a.balanceMinor, a.currency)) : "";
  async function save() {
    const body: any = { ...f, name: f.name || [f.bank, f.cardType].filter(Boolean).join(" "), statementDay: f.statementDay || null, dueDay: f.dueDay || null, lastTopup: f.lastTopup || null, expiry: f.kind === "card" && f.expiry ? f.expiry : null };
    if (f.kind === "cash") Object.assign(body, { bank: "", cardType: "", last4: "", name: f.name || "Cash" });
    if (f.kind === "bank") body.cardType = "";
    if (busy) return;
    setBusy(true); setError("");
    if (f.balance === originalBalance) delete body.balance; else body.balance = f.balance === "" ? null : f.balance;
    try { await api(a ? `/accounts/${a.id}` : "/accounts", { method: a ? "PATCH" : "POST", body });
      if (plastic && holder.trim() !== printed) setUser((await api("/me", { method: "PATCH", body: { profile: { cardName: holder.trim() === user.name ? "" : holder } } })).user);
      toast("Saved"); refresh(); sheet.dismiss(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  async function remove() {
    if (!a || !(await confirmAction({ title: `Remove ${a.name}?`, message: "Its transactions are kept but will no longer be linked to this account.", confirm: "Remove Account", destructive: true }))) return;
    await api(`/accounts/${a.id}`, { method: "DELETE" }); toast("Account removed"); refresh(); sheet.dismiss();
  }
  const preview: Account = { id: 0, kind: f.kind, bank: f.bank || null, name: f.name || "Account", cardType: f.cardType || null, last4: /^\d{4}$/.test(f.last4) ? f.last4 : null, currency: f.currency, theme: a?.theme ?? DEFAULT_THEME,
    balanceMinor: f.balance === originalBalance ? a?.balanceMinor ?? null : null, balanceAsOf: a?.balanceAsOf ?? null, balanceSource: a?.balanceSource ?? null,
    cardLine: f.cardLine as any, statementDay: f.statementDay ? Number(f.statementDay) : null, dueDay: f.dueDay ? Number(f.dueDay) : null, lastTopup: f.lastTopup || null };
  return (
    <Sheet closeRef={sheet.ref} title={a ? "Account" : "New account"} onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={f.kind === "cash" || !!(f.name.trim() || f.bank.trim())} busy={busy} save="Save account">
        <PillSelect label="Type" value={f.kind} onChange={(kind) => setF({ ...f, kind })} options={[{ value: "card", label: "Card" }, { value: "bank", label: "Bank account" }, { value: "wallet", label: "Prepaid wallet" }, { value: "cash", label: "Cash" }]} />
      </FormTop>
      <div className="xp-card"><WalletCard account={preview} live /></div>
      <div className="xp-hero">
        <BigNumber signed before={symbolOf(f.currency)} label={credit ? "What you owe now" : "Balance"} value={f.balance} onChange={(balance) => setF({ ...f, balance })} />
        <p className="xp-under">{credit ? "owed now" : "in it now"}{f.balance === "" ? ", if you know it" : ""}</p>
        <input className="xp-name" value={f.name} onChange={set("name")} placeholder={f.kind === "cash" ? "Cash" : "Name, like Travel card"} maxLength={60} aria-label="Name" />
      </div>
      <div className="xp-pills">
        {f.kind !== "cash" && <PillInput icon="bank" label="Bank or issuer" placeholder="Bank" value={f.bank} onChange={(bank) => setF({ ...f, bank })} />}
        {f.kind !== "cash" && <PillInput icon="card" before="••••" label="Last four digits" placeholder="0000" value={f.last4} onChange={(v) => setF({ ...f, last4: v.replace(/\D/g, "").slice(0, 4) })} number max={4} />}
        {(f.kind === "card" || f.kind === "wallet") && <PillInput icon="tag" label="Card type" placeholder="Credit, debit, forex" value={f.cardType} onChange={(cardType) => setF({ ...f, cardType })} />}
        {f.kind === "card" && <PillInput icon="calendar" before="Expires" label="Expiry, month and year" placeholder="MM/YY" value={f.expiry} onChange={(v) => { const d = v.replace(/\D/g, "").slice(0, 4); setF({ ...f, expiry: d.length > 2 ? `${d.slice(0, 2)}/${d.slice(2)}` : d }); }} number max={5} />}
        {plastic && <PillInput icon="user" label="Name printed on your cards" placeholder={user.name} value={holder} onChange={setHolder} max={40} />}
        <PillSelect label="Currency" value={f.currency} onChange={(currency) => setF({ ...f, currency })} options={CURRENCIES.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` }))} face={<><Icon name="globe" /><span className="xp-label">{f.currency}</span><Icon name="chevDown" className="pm-chev" /></>} />
      </div>
      {(f.kind === "card" || f.kind === "wallet") && <>
        <p className="xp-hint">Under the balance, show</p>
        <Choices label="Show on card" value={f.cardLine} onChange={(cardLine) => setF({ ...f, cardLine })} options={[{ value: "auto", label: "What fits" }, { value: "cycle", label: "Billing dates" }, { value: "topup", label: "Last top-up" }, { value: "updated", label: "Last update" }]} />
        {(showCycle || showTopup) && <div className="xp-pills">
          {showCycle && <PillSelect icon="calendar" label="Statement day" value={f.statementDay} onChange={(statementDay) => setF({ ...f, statementDay })} options={[{ value: "", label: "Statement day" }, ...DAYS.map((d) => ({ value: d, label: `Statement on ${d}` }))]} />}
          {showCycle && <PillSelect icon="bell" label="Payment due day" value={f.dueDay} onChange={(dueDay) => setF({ ...f, dueDay })} options={[{ value: "", label: "Due day" }, ...DAYS.map((d) => ({ value: d, label: `Due on ${d}` }))]} />}
          {showTopup && <DatePill label="Last top-up" before="Topped up" empty="Last top-up" value={f.lastTopup} onChange={(lastTopup) => setF({ ...f, lastTopup })} />}
        </div>}
      </>}
      <p className="xp-hint">{f.kind === "cash" ? "Cash you spend comes off this, and cash you take out is added." : "The last four digits match bank messages to it. Your name is on the back of every card. Folio never asks for the full number or the code."}</p>
      {error && <p className="error" role="alert">{error}</p>}
      {a && <FormDelete onClick={remove}>Remove account</FormDelete>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}
