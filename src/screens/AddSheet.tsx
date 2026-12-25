/**
 * Adding a transaction, all on one screen: type the amount and save. The card used last is already
 * picked, the shops you buy from most are one tap to add again, and the shop itself is optional.
 */
import { useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES, decimals, fromMinor } from "../../shared/money.ts";
import { fmtDate, formatMoney, todayIso } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { haptic } from "../ui/haptics.ts";
import { Sheet, toast, useLoad, useMedia, useSheetClose } from "../ui/kit.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { CategoryChips, Pill, PillSelect } from "../ui/Pills.tsx";
import { markAdded } from "../ui/parts.tsx";
import { takeHandoff } from "../ui/prefs.ts";
import { addDay, TYPES } from "./sheets.tsx";

interface Repeat { merchant: string; amountMinor: number; currency: string; categoryId: number | null; accountId: number | null }
export function AddSheet({ start, copy, onClose }: { start: "expense" | "income" | "transfer"; copy?: Txn; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, accounts, categories, refresh, openImport } = useApp();
  const quick = useLoad(() => api<{ accountId: number | null; repeats: Repeat[] }>("/quick"), []);
  const handed = useRef<string | null | undefined>(undefined);
  if (handed.current === undefined) handed.current = takeHandoff("txn-account");
  const copiedCash = copy?.type === "transfer" && copy.categoryKey === "cash";
  const [f, setF] = useState({
    type: (copy ? (copiedCash ? "withdrawal" : copy.type) : start) as string, amount: copy ? String(fromMinor(copy.amountMinor, copy.currency)) : "", currency: copy?.currency ?? user.baseCurrency,
    merchant: copy?.merchant ?? "", date: todayIso(), time: "", categoryId: copy?.categoryId && !copiedCash ? copy.categoryId : 0,
    accountId: copy?.accountId ? String(copy.accountId) : handed.current ?? "", transferAccountId: copy?.transferAccountId ? String(copy.transferAccountId) : "", note: copy?.note ?? "",
  });
  const [note, setNote] = useState(!!copy?.note);
  const [typing, setTyping] = useState(false); // the phone's keyboard is up: the keypad steps aside
  const [error, setError] = useState("");
  const [dup, setDup] = useState<Partial<typeof f> | null>(null);
  const [busy, setBusy] = useState(false);
  const touch = useMedia("(pointer: coarse)");
  // The card used last, until one is chosen here.
  const chose = useRef(!!f.accountId);
  useEffect(() => {
    const id = quick.data?.accountId ?? (accounts.length === 1 ? accounts[0].id : null);
    if (!chose.current && id && accounts.some((a) => a.id === id)) setF((p) => (p.accountId ? p : { ...p, accountId: String(id) }));
  }, [quick.data, accounts]);

  const cash = f.type === "withdrawal", spend = f.type === "expense" || f.type === "refund", dec = decimals(f.currency);
  const amountOk = Number(f.amount) > 0;
  const symbol = formatMoney(0, f.currency).replace(/[\d.,\s]+/, "");
  const [whole, frac] = (f.amount || "0").split(".");
  const shown = Number(whole || 0).toLocaleString("en-US") + (frac !== undefined ? `.${frac}` : "");
  const cats = categories.filter((c) => (f.type === "transfer" ? c.kind === "transfer" : c.kind === "expense"));

  function key(k: string) {
    setError("");
    setF((p) => {
      let a = p.amount;
      if (k === "del") a = a.slice(0, -1);
      else if (k === ".") { if (decimals(p.currency) && !a.includes(".")) a = (a || "0") + "."; }
      else if (a.includes(".") ? a.split(".")[1].length < decimals(p.currency) : a.replace(/^0+/, "").length < 10) a = a === "0" ? k : a + k;
      return { ...p, amount: a };
    });
  }
  async function save(over: Partial<typeof f> = {}, force = false) {
    const v = { ...f, ...over };
    if (busy || !(Number(v.amount) > 0)) return;
    setBusy(true); setError(""); setDup(null);
    const isCash = v.type === "withdrawal";
    // No shop typed: the category's name says enough, or the kind of entry it is.
    const merchant = v.merchant.trim() || (isCash ? "Cash withdrawal" : categories.find((c) => c.id === v.categoryId)?.name) || { income: "Money in", refund: "Refund", transfer: "Transfer" }[v.type] || "Expense";
    const body: any = { type: isCash ? "transfer" : v.type, amount: v.amount, currency: v.currency, merchant, date: v.date, time: v.time || null, note: v.note, accountId: v.accountId ? Number(v.accountId) : null };
    if (isCash) body.cashWithdrawal = true;
    else {
      if (v.type === "transfer") body.transferAccountId = v.transferAccountId ? Number(v.transferAccountId) : null;
      if (v.type !== "income" && v.categoryId) body.categoryId = v.categoryId;
    }
    if (force) body.force = true;
    try {
      const { transaction: t } = await api("/transactions", { method: "POST", body });
      markAdded(t.id); haptic("success"); refresh(); sheet.dismiss();
      toast(`${t.categoryKey === "cash" ? "Cash withdrawal" : t.merchant} · ${formatMoney(t.amountMinor, t.currency)} added`,
        { label: "Undo", onClick: () => { api(`/transactions/${t.id}`, { method: "DELETE" }).then(refresh).catch((e) => toast(e.message)); } }, 5000);
    } catch (e: any) {
      haptic("error"); setError(e.message);
      if (e instanceof ApiError && e.status === 409) setDup(over);
    } finally { setBusy(false); }
  }
  /** With no amount yet, the same purchase again; with one typed, it only fills in the shop. */
  function repeat(r: Repeat) {
    const fill = { merchant: r.merchant, categoryId: r.categoryId ?? 0, accountId: r.accountId && accounts.some((a) => a.id === r.accountId) ? String(r.accountId) : f.accountId };
    if (amountOk) { chose.current = true; setF({ ...f, ...fill }); return; }
    save({ ...fill, type: "expense", amount: String(fromMinor(r.amountMinor, r.currency)), currency: r.currency });
  }
  const q = f.merchant.trim().toLowerCase();
  const repeats = useMemo(() => (quick.data?.repeats ?? []).filter((r) => !typing || !q || r.merchant.toLowerCase().includes(q)), [quick.data, q, typing]);

  // A real keyboard types the amount straight away, and Enter saves.
  const live = useRef({ key, save }); live.current = { key, save };
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      if (e.key === "Enter" && !(el instanceof HTMLButtonElement) && !(el instanceof HTMLSelectElement)) { e.preventDefault(); live.current.save(); return; }
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) return;
      if (/^\d$/.test(e.key) || e.key === ".") live.current.key(e.key); else if (e.key === "Backspace") live.current.key("del");
    };
    addEventListener("keydown", on); return () => removeEventListener("keydown", on);
  }, []);
  const blur = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter" && touch) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); e.currentTarget.blur(); } };

  const today = todayIso();
  const dayLabel = f.date === today ? "Today" : f.date === addDay(today, -1) ? "Yesterday" : fmtDate(f.date, { day: "numeric", month: "short" });
  const acct = accounts.map((a) => ({ value: String(a.id), label: `${a.name}${a.last4 ? ` ••${a.last4}` : ""}` }));
  return (
    <Sheet closeRef={sheet.ref} title="New transaction" onClose={onClose} variant="plain" layer="add">
      <div className={`ad ${typing && touch ? "typing" : ""}`}>
        <div className="cs-top">
          <button className="circle" aria-label="Close" data-tap="sheet-close" onClick={() => sheet.dismiss()}><Icon name="x" /></button>
          <PillSelect label="Type" chevron="updown" value={f.type} onChange={(type) => setF({ ...f, type, categoryId: 0 })} options={TYPES.map((x) => ({ value: x.value as string, label: x.value === "expense" ? "Spent" : x.label }))} />
          <button className="circle" aria-label="Paste a bank message instead" data-tap="add-paste" onClick={() => { sheet.dismiss(); setTimeout(() => openImport(), 260); }}><Icon name="chat" /></button>
        </div>

        <div className="xp-hero">
          <div className="xp-amount num" role="status" aria-label={`Amount ${symbol}${shown}`}><span aria-hidden="true">{symbol}</span><i className={f.amount ? "" : "none"}>{shown}</i></div>
          <input className="xp-name" value={f.merchant} maxLength={80} onChange={(e) => setF({ ...f, merchant: e.target.value })} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={blur} enterKeyHint="done"
            aria-label={f.type === "income" ? "From" : f.type === "transfer" || cash ? "Description" : "Merchant"} placeholder={cash ? "Cash withdrawal" : f.type === "transfer" ? "What for? Optional" : f.type === "income" ? "Who paid you? Optional" : "Where? Optional"} />
        </div>

        {f.type === "expense" && repeats.length > 0 && (
          <div className="ad-line" role="group" aria-label={amountOk ? "Shops you use" : "Add again"} data-no-pull>
            {repeats.map((r) => (
              <button key={r.merchant} className="ad-rep" data-tap="add-repeat" aria-pressed={f.merchant === r.merchant} onPointerDown={(e) => typing && e.preventDefault()} onClick={() => repeat(r)} aria-label={amountOk ? `At ${r.merchant}` : `Add ${r.merchant} ${formatMoney(r.amountMinor, r.currency)} again`}>
                <MerchantLogo merchant={r.merchant} className="ic" fallback={<span className="ic"><Icon name={categories.find((c) => c.id === r.categoryId)?.icon ?? "bag"} /></span>} />
                <span>{r.merchant}</span>{!amountOk && <small className="num">{formatMoney(r.amountMinor, r.currency)}</small>}
              </button>
            ))}
          </div>
        )}

        <div className="ad-line" data-no-pull>
          <PillSelect icon={cash || f.type === "transfer" ? "swap" : "card"} label="Account" value={f.accountId} onChange={(accountId) => { chose.current = true; setF({ ...f, accountId }); }}
            options={[{ value: "", label: cash ? "Withdrawn from…" : f.type === "transfer" ? "From…" : f.type === "income" || f.type === "refund" ? "Into…" : "No card" }, ...acct]} />
          {f.type === "transfer" && <PillSelect icon="wallet" label="To" value={f.transferAccountId} onChange={(transferAccountId) => setF({ ...f, transferAccountId })} options={[{ value: "", label: "To…" }, ...acct.filter((a) => a.value !== f.accountId)]} />}
          <Pill icon="calendar" label={dayLabel}><input type="date" className="xp-date" value={f.date} aria-label="Date" onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} /></Pill>
          <PillSelect icon="globe" label="Currency" value={f.currency} onChange={(currency) => setF({ ...f, currency, amount: decimals(currency) ? f.amount : f.amount.split(".")[0] })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />
          <button className="xp-pill" aria-expanded={note} onClick={() => setNote(!note)}><Icon name="pencil" />Note</button>
        </div>
        {note && <input className="xp-note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={blur} enterKeyHint="done" placeholder="Add a note" aria-label="Note" maxLength={300} />}

        {spend && <div className="ad-cats" data-no-pull><CategoryChips label="Category" first={99} categories={cats} selected={f.categoryId ? [f.categoryId] : []} onChange={(ids) => setF({ ...f, categoryId: ids[0] ?? 0 })} /></div>}
        {cash && <p className="xp-hint">Moves money into your Cash wallet. It isn't counted as spending.</p>}
        {f.type === "transfer" && <p className="xp-hint">Moves money between your accounts. It isn't counted as spending.</p>}

        <div className="ad-keys" role="group" aria-label="Amount keypad">
          {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
            <button key={k} data-tap="add-key" onClick={() => key(k)} aria-label={k === "del" ? "Delete" : k} disabled={k === "." && !dec}>{k === "del" ? <Icon name="back" /> : k}</button>
          ))}
        </div>
        {error && <p className="error" role="alert" style={{ textAlign: "center" }}>{error}</p>}
        <div className="ad-bar">
          {dup ? <button className="cs-transfer" onClick={() => save(dup, true)}>Add it anyway</button>
            : <button className="cs-transfer" data-tap="add-save" disabled={!amountOk || busy} onClick={() => save()}><Icon name="check" />{amountOk ? `Save ${symbol}${shown}` : "Save"}</button>}
        </div>
      </div>
    </Sheet>
  );
}
