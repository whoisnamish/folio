/**
 * Adding a transaction, all on one screen: type the amount and save. The card used last is already
 * picked, the shops you buy from most are one tap to add again, and the shop itself is optional.
 */
import { GlassPopover, GlassPopoverContent, GlassPopoverTitle, GlassPopoverTrigger } from "@/components/liquid-glass/glass-popover";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { api, ApiError, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES, decimals, fromMinor } from "../../shared/money.ts";
import { fmtDate, formatMoney, symbolOf, todayIso } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { haptic } from "../ui/haptics.ts";
import { Segmented, Sheet, toast, useLoad, useMedia, useSheetClose } from "../ui/kit.tsx";
import { Btn } from "../ui/controls.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { Pill, PillSelect } from "../ui/Pills.tsx";
import { markAdded, Odometer } from "../ui/parts.tsx";
import { takeHandoff } from "../ui/prefs.ts";
import { addDay } from "./sheets.tsx";

interface Repeat { merchant: string; amountMinor: number; currency: string; categoryId: number | null; accountId: number | null }
export type Adding = { start: "expense" | "income" | "transfer"; copy?: Txn };
/** Slides up as a small card and can be pulled down or tapped away, like every other sheet. */
export function AddSheet({ start, copy, onClose }: Adding & { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  return <Sheet closeRef={sheet.ref} title="New transaction" onClose={onClose} variant="plain" layer="add"><AddForm start={start} copy={copy} done={() => sheet.dismiss()} /></Sheet>;
}

/** The + itself: the library's popover, so the button opens into the form and folds back into the +. */
export default function AddPopover({ adding, setAdding }: { adding: Adding | null; setAdding: (a: Adding | null) => void }) {
  const last = useRef<Adding>({ start: "expense" }); if (adding) last.current = adding;
  // Pulled down past a third of its height, or flicked, it goes, as a sheet would. It follows the finger by transform alone.
  const box = useRef<HTMLDivElement>(null), pull = useRef<{ y: number; t: number; d: number } | null>(null);
  const start = (e: React.TouchEvent) => { pull.current = (e.target as Element).closest(".ad-keys, .ad-line, input") ? null : { y: e.touches[0].clientY, t: performance.now(), d: 0 }; };
  const move = (e: React.TouchEvent) => { const g = pull.current, el = box.current; if (!g || !el) return; g.d = Math.max(0, e.touches[0].clientY - g.y); el.style.transition = "none"; el.style.transform = g.d > 8 ? `translate3d(0, ${g.d * 0.5}px, 0)` : ""; };
  const end = () => {
    const g = pull.current, el = box.current; pull.current = null; if (!g || !el) return;
    el.style.transition = "transform 220ms cubic-bezier(0.23, 1, 0.32, 1)"; el.style.transform = "";
    if (g.d > el.offsetHeight / 3 || (g.d > 40 && g.d / (performance.now() - g.t) > 0.5)) setAdding(null);
  };
  return (
    <GlassPopover open={!!adding} onOpenChange={(o) => setAdding(o ? { start: "expense" } : null)} tempo="quick" from="bottom">
      <GlassPopoverTrigger className="fab bg-[var(--ctl)]" data-tour="add" aria-label="Add a transaction"><Icon name="plus" /></GlassPopoverTrigger>
      <GlassPopoverContent over="edge" side="top" align="end" className="pop add-pop">
        <GlassPopoverTitle className="sr">New transaction</GlassPopoverTitle>
        <div ref={box} style={{ touchAction: "pan-x" }} onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}><AddForm key={adding ? "on" : "off"} {...last.current} done={() => setAdding(null)} /></div>
      </GlassPopoverContent>
    </GlassPopover>
  );
}

/** A second tap on Save lands where the window was: it isn't meant for the page underneath. */
function guardTaps(ms = 450) {
  const eat = (e: Event) => { if ((e.target as Element | null)?.closest?.(".toast")) return; e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  const kinds = ["pointerdown", "touchend", "click"] as const;
  for (const k of kinds) addEventListener(k, eat, { capture: true, passive: false });
  setTimeout(() => { for (const k of kinds) removeEventListener(k, eat, true); }, ms);
}

function AddForm({ start, copy, done }: Adding & { done: () => void }) {
  const sheet = { dismiss: done };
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
  // The amount and the keypad come with the window; the pills under them follow once it has stopped moving.
  const [rest, setRest] = useState(false);
  useEffect(() => { const t = setTimeout(() => startTransition(() => setRest(true)), 260); return () => clearTimeout(t); }, []);
  const [note, setNote] = useState(!!copy?.note);
  const [typing, setTyping] = useState(false); // the phone's keyboard is up: the keypad steps aside
  const [error, setError] = useState("");
  const [dup, setDup] = useState<Partial<typeof f> | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false), sent = useRef({ what: "", id: "" });
  const touch = useMedia("(pointer: coarse)");
  // The card used last, until one is chosen here.
  const chose = useRef(!!f.accountId);
  useEffect(() => {
    const id = quick.data?.accountId ?? (accounts.length === 1 ? accounts[0].id : null);
    if (!chose.current && id && accounts.some((a) => a.id === id)) setF((p) => (p.accountId ? p : { ...p, accountId: String(id) }));
  }, [quick.data, accounts]);

  const cash = f.type === "withdrawal", spend = f.type === "expense" || f.type === "refund", dec = decimals(f.currency);
  const amountOk = Number(f.amount) > 0;
  const symbol = symbolOf(f.currency);
  const [whole, frac] = (f.amount || "0").split(".");
  const shown = Number(whole || 0).toLocaleString(f.currency === "INR" ? "en-IN" : "en-US") + (frac !== undefined ? `.${frac}` : "");
  const cats = categories.filter((c) => (f.type === "transfer" ? c.kind === "transfer" : c.kind === "expense"));

  function key(k: string) {
    haptic("selection");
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
    if (lock.current || !(Number(v.amount) > 0)) return;
    lock.current = true; setBusy(true); setError(""); setDup(null);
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
    // The same entry sent again after a lost reply carries the same mark, so it is saved once.
    const what = JSON.stringify(body);
    if (sent.current.what !== what) sent.current = { what, id: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("") };
    body.reqId = sent.current.id;
    try {
      const { transaction: t } = await api("/transactions", { method: "POST", body });
      markAdded(t.id); haptic("success"); guardTaps(); refresh(); sheet.dismiss();
      toast(`${t.categoryKey === "cash" ? "Cash withdrawal" : t.merchant} · ${formatMoney(t.amountMinor, t.currency)} added`,
        { label: "Undo", onClick: () => { api(`/transactions/${t.id}`, { method: "DELETE" }).then(refresh).catch((e) => toast(e.message)); } }, 5000);
    } catch (e: any) {
      haptic("error"); setError(e.message);
      if (e instanceof ApiError && e.status === 409) setDup(over);
    } finally { lock.current = false; setBusy(false); }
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
  const kinds = [{ value: "expense", label: "Spent" }, { value: "income", label: "Income" }, { value: "transfer", label: "Transfer" }, ...(["refund", "withdrawal"].includes(f.type) ? [{ value: f.type, label: f.type === "refund" ? "Refund" : "Cash" }] : [])];
  // Someone with money in more than one currency finds it first, not off the edge.
  const mixed = new Set(accounts.map((a) => a.currency)).size > 1;
  const currency = <PillSelect icon="globe" label="Currency" value={f.currency} onChange={(currency) => setF({ ...f, currency, amount: decimals(currency) ? f.amount : f.amount.split(".")[0] })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />;
  return (
    <div className={`ad ${typing && touch ? "typing" : ""}`}>
      <Segmented label="Type" value={f.type} onChange={(type) => setF({ ...f, type, categoryId: 0 })} options={kinds} />
      <div className="xp-hero">
        <div className="xp-amount num" role="status" aria-label={`Amount ${symbol}${shown}`}><span aria-hidden="true">{symbol}</span><i className={f.amount ? "" : "none"}><Odometer text={shown} /></i></div>
        <input className="xp-name" value={f.merchant} maxLength={80} onChange={(e) => setF({ ...f, merchant: e.target.value })} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={blur} enterKeyHint="done"
          aria-label={f.type === "income" ? "From" : f.type === "transfer" || cash ? "Description" : "Merchant"} placeholder={cash ? "Cash withdrawal" : f.type === "transfer" ? "What for?" : f.type === "income" ? "Who paid you?" : "Where?"} />
      </div>
      {rest && f.type === "expense" && repeats.length > 0 && (
        <div className="ad-line" role="group" aria-label={amountOk ? "Shops you use" : "Add again"} data-no-pull>
          {repeats.map((r) => (
            <button key={r.merchant} className="ad-rep" aria-pressed={f.merchant === r.merchant} onPointerDown={(e) => typing && e.preventDefault()} onClick={() => repeat(r)} aria-label={amountOk ? `At ${r.merchant}` : `Add ${r.merchant} ${formatMoney(r.amountMinor, r.currency)} again`}>
              <MerchantLogo merchant={r.merchant} className="ic" fallback={<span className="ic"><Icon name={r.merchant === "Bus" ? "bus" : r.merchant === "Train" ? "train" : categories.find((c) => c.id === r.categoryId)?.icon ?? "bag"} /></span>} />
              <span>{r.merchant}</span>{!amountOk && <small className="num">{formatMoney(r.amountMinor, r.currency)}</small>}
            </button>
          ))}
        </div>
      )}
      {!rest ? <div className="ad-line" aria-hidden="true" /> : <div className="ad-line ad-meta ad-in" data-no-pull>
        {mixed && currency}
        <PillSelect icon={f.type === "transfer" ? "swap" : "card"} label="Account" value={f.accountId} onChange={(accountId) => { chose.current = true; setF({ ...f, accountId }); }}
          options={[{ value: "", label: f.type === "transfer" ? "From…" : f.type === "income" || f.type === "refund" ? "Into…" : "No card" }, ...acct]} />
        {f.type === "transfer" && <PillSelect icon="wallet" label="To" value={f.transferAccountId} onChange={(transferAccountId) => setF({ ...f, transferAccountId })} options={[{ value: "", label: "To…" }, ...acct.filter((a) => a.value !== f.accountId)]} />}
        {spend && <PillSelect icon={cats.find((c) => c.id === f.categoryId)?.icon ?? "grid"} label="Category" value={String(f.categoryId || "")} onChange={(v) => setF({ ...f, categoryId: Number(v) || 0 })} options={[{ value: "", label: "Automatic" }, ...cats.filter((c) => c.key !== "uncategorised").map((c) => ({ value: String(c.id), label: c.name.split(" / ")[0] }))]} />}
        <Pill icon="calendar" label={dayLabel}><input type="date" className="xp-date" value={f.date} aria-label="Date" onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} /></Pill>
        {!mixed && currency}
        <button type="button" className="xp-pill" aria-expanded={note} onClick={() => setNote(!note)}><Icon name="note" />Note</button>
        <button type="button" className="xp-pill" onClick={() => { sheet.dismiss(); setTimeout(() => openImport(), 260); }}><Icon name="chat" />Paste a message</button>
      </div>}
      {note && <input className="xp-note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onFocus={() => setTyping(true)} onBlur={() => setTyping(false)} onKeyDown={blur} enterKeyHint="done" placeholder="Add a note" aria-label="Note" maxLength={300} />}
      <div className="ad-keys" role="group" aria-label="Amount keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
          <button type="button" key={k} onClick={() => key(k)} aria-label={k === "del" ? "Delete" : k} disabled={k === "." && !dec}>{k === "del" ? <Icon name="back" /> : k}</button>
        ))}
      </div>
      {error && <p className="error" role="alert" style={{ textAlign: "center" }}>{error}</p>}
      {dup ? <Btn className="btn primary block" onClick={() => save(dup, true)}>Add it anyway</Btn>
        : <Btn className="btn primary block" disabled={!amountOk || busy} onClick={() => save()}>{amountOk ? `Save ${symbol}${shown}` : "Save"}</Btn>}
    </div>
  );
}
