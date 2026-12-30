/**
 * Adding a transaction, all on one screen: type the amount and save. The card used last is already
 * picked, pasting a bank message comes first in the row, and the shop is optional.
 */
import { GlassButton } from "@/components/liquid-glass/glass-button";
import { createPortal } from "react-dom";
import { startTransition, useEffect, useLayoutEffect, useRef, useState } from "react";
import { api, ApiError, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES, decimals, fromMinor, toMinor } from "../../shared/money.ts";
import { fmtDate, formatMoney, symbolOf, todayIso } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { haptic } from "../ui/haptics.ts";
import { Segmented, Sheet, toast, useLoad, useMedia, useSheetClose } from "../ui/kit.tsx";
import { Btn } from "../ui/controls.tsx";
import { Pill, PillSelect } from "../ui/Pills.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { markAdded, Odometer } from "../ui/parts.tsx";
import { takeHandoff } from "../ui/prefs.ts";
import { addDay } from "./sheets.tsx";
import { ReceiptPhoto, type Photo } from "./ReceiptPhoto.tsx";

export type Adding = { start: "expense" | "income" | "transfer"; copy?: Txn; /** Goes on to the coin once it is saved. */ split?: boolean };
/** Slides up as a small card and can be pulled down or tapped away, like every other sheet. */
export function AddSheet({ start, copy, split, onClose }: Adding & { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  return <Sheet closeRef={sheet.ref} title="New transaction" onClose={onClose} variant="plain" layer="add"><AddForm start={start} copy={copy} split={split} done={() => sheet.dismiss()} /></Sheet>;
}

/**
 * The + itself, and its window. The window grows out of the button by transform and opacity alone, over glass
 * that doesn't change while it moves, so the phone's compositor plays it at its own frame rate. The frost comes
 * in once it has landed. The library's popover redrew liquid glass, a clip and a blur on every frame instead.
 * The form is built ahead of time, while the app is quiet, so a tap has nothing to build.
 */
export default function AddPopover({ adding, setAdding }: { adding: Adding | null; setAdding: (a: Adding | null) => void }) {
  const last = useRef<Adding>({ start: "expense" }); if (adding) last.current = adding;
  const { user } = useApp();
  const open = !!adding;
  const win = useRef<HTMLDivElement>(null), fab = useRef<HTMLButtonElement>(null);
  const [gen, setGen] = useState(0); // a new number is a fresh form
  const [ready, setReady] = useState(false);
  const [settled, setSettled] = useState(false); // the motion is over
  if (open && !ready) setReady(true);
  useEffect(() => {
    const w = window as any, warm = () => startTransition(() => setReady(true));
    const id = w.requestIdleCallback ? w.requestIdleCallback(warm, { timeout: 2500 }) : setTimeout(warm, 1200);
    return () => (w.cancelIdleCallback ?? clearTimeout)(id);
  }, []);
  // Once it has shrunk away, what was typed goes and the next form is made.
  const was = useRef(false);
  useEffect(() => {
    if (open) { was.current = true; return; }
    setSettled(false);
    if (!was.current) return;
    const t = setTimeout(() => { was.current = false; last.current = { start: "expense" }; startTransition(() => setGen((g) => g + 1)); }, 260);
    return () => clearTimeout(t);
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const el = win.current!, vv = window.visualViewport;
    let typed = false; // a keyboard closed it: the focus goes back to the +
    el.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      const at = e.target as Element;
      if (at.closest?.('[role="menu"], [role="listbox"]') || (e.key === "Escape" && [...document.querySelectorAll<HTMLElement>('[role="menu"], [role="listbox"]')].some((m) => m.offsetHeight > 0 && getComputedStyle(m).visibility !== "hidden"))) return; // a menu above it keeps its own keys
      if (e.key === "Escape") { typed = true; e.stopPropagation(); e.preventDefault(); setAdding(null); return; }
      if (e.key === "Enter") typed = true;
      if (e.key !== "Tab") return;
      const all = [...el.querySelectorAll<HTMLElement>("button, input, [tabindex='0']")].filter((x) => !(x as HTMLButtonElement).disabled && x.tabIndex >= 0 && x.getClientRects().length);
      const first = all[0], end = all[all.length - 1], now = document.activeElement;
      if (first && (e.shiftKey ? now === first || now === el : now === end)) { e.preventDefault(); (e.shiftKey ? end : first).focus(); }
    };
    // Above the phone's keyboard, and never taller than what can be seen.
    const fit = () => { const under = vv ? innerHeight - vv.height - vv.offsetTop : 0; el.style.setProperty("--kb", `${under > 80 ? Math.round(under) : 0}px`); };
    // Too tall for the screen (a phone held sideways): a finger scrolls it instead of pulling it closed.
    const size = new ResizeObserver(() => el.toggleAttribute("data-tall", el.scrollHeight > el.clientHeight + 1));
    size.observe(el); if (el.firstElementChild) size.observe(el.firstElementChild);
    addEventListener("keydown", key, true); vv?.addEventListener("resize", fit); vv?.addEventListener("scroll", fit); fit();
    return () => {
      size.disconnect(); removeEventListener("keydown", key, true); vv?.removeEventListener("resize", fit); vv?.removeEventListener("scroll", fit);
      (document.activeElement as HTMLElement | null)?.blur?.();
      if (typed) requestAnimationFrame(() => fab.current?.focus({ preventScroll: true }));
    };
  }, [open]);

  // Pulled down past a third of its height, or flicked, it goes, as a sheet would. It follows the finger by transform alone.
  const pull = useRef<{ y: number; t: number; d: number } | null>(null);
  const start = (e: React.TouchEvent) => { pull.current = win.current?.hasAttribute("data-tall") || (e.target as Element).closest(".nt-keys, .nt-line, .rc-view, input") ? null : { y: e.touches[0].clientY, t: performance.now(), d: 0 }; };
  const move = (e: React.TouchEvent) => { const g = pull.current, el = win.current; if (!g || !el) return; g.d = Math.max(0, e.touches[0].clientY - g.y); if (g.d > 8) { el.style.transition = "none"; el.style.transform = `translate3d(0, ${g.d * 0.5}px, 0)`; } };
  const end = () => {
    const g = pull.current, el = win.current; pull.current = null; if (!g || !el) return;
    el.style.transition = ""; el.style.transform = "";
    if (g.d > el.offsetHeight / 3 || (g.d > 40 && g.d / (performance.now() - g.t) > 0.5)) setAdding(null);
  };
  return (<>
    <GlassButton ref={fab} material="tinted" pull={false} className="fab bg-[var(--ctl)]" data-tour="add" aria-label="Add a transaction" aria-haspopup="dialog" aria-expanded={open} onClick={() => setAdding({ start: "expense" })}><Icon name="plus" /></GlassButton>
    {createPortal(<>
      <div className={`add-veil ${open ? "open" : ""}`} data-glass-skip="" aria-hidden="true" onClick={() => setAdding(null)} />
      <div ref={win} data-glass-skip="" className={`add-pop ${open ? "open" : ""} ${open && settled ? "settled" : ""}`} role="dialog" aria-modal="true" aria-label="New transaction" tabIndex={-1} inert={!open}
        onTransitionEnd={(e) => { if (open && e.target === e.currentTarget && e.propertyName === "transform") setSettled(true); }}
        onTouchStart={start} onTouchMove={move} onTouchEnd={end} onTouchCancel={end}>
        {ready && <AddForm key={`${user.id}-${gen}-${last.current.start}-${last.current.copy?.id ?? ""}-${last.current.split ? "split" : ""}`} {...last.current} on={open} done={() => setAdding(null)} />}
      </div>
    </>, document.body)}
  </>);
}

/** A second tap on Save lands where the window was: it isn't meant for the page underneath. */
function guardTaps(ms = 450) {
  const eat = (e: Event) => { if ((e.target as Element | null)?.closest?.(".toast")) return; e.stopPropagation(); if (e.cancelable) e.preventDefault(); };
  const kinds = ["pointerdown", "touchend", "click"] as const;
  for (const k of kinds) addEventListener(k, eat, { capture: true, passive: false });
  setTimeout(() => { for (const k of kinds) removeEventListener(k, eat, true); }, ms);
}

function AddForm({ start, copy, split, done, on = true }: Adding & { done: () => void; on?: boolean }) {
  const sheet = { dismiss: done };
  const { user, version, accounts, categories, refresh, openImport, openSplit } = useApp();
  const [share, setShare] = useState(!!split);
  const quick = useLoad(() => api<{ accountId: number | null }>("/quick"), [version]);
  const handed = useRef<string | null | undefined>(undefined);
  if (handed.current === undefined) handed.current = on ? takeHandoff("txn-account") : null;
  const copiedCash = copy?.type === "transfer" && copy.categoryKey === "cash";
  const [f, setF] = useState({
    type: (copy ? (copiedCash ? "withdrawal" : copy.type) : start) as string, amount: copy ? String(fromMinor(copy.amountMinor, copy.currency)) : "", currency: copy?.currency ?? user.baseCurrency,
    merchant: copy?.merchant ?? "", date: todayIso(), time: "", categoryId: copy?.categoryId && !copiedCash ? copy.categoryId : 0,
    accountId: copy?.accountId ? String(copy.accountId) : handed.current ?? "", transferAccountId: copy?.transferAccountId ? String(copy.transferAccountId) : "", note: copy?.note ?? "",
  });
  const chose = useRef(!!f.accountId), opened = useRef(f.date);
  // The amount and the keypad come with the window; the pills under them follow once it has stopped moving.
  const [rest, setRest] = useState(false);
  // Built ahead of time, it is brought up to date as it opens: the day may have turned, or a card asked for it.
  useLayoutEffect(() => {
    if (!on) return;
    const from = copy ? null : takeHandoff("txn-account"), now = todayIso();
    if (from) chose.current = true;
    setF((p) => ((from && from !== p.accountId) || (p.date === opened.current && now !== p.date) ? { ...p, accountId: from ?? p.accountId, date: p.date === opened.current ? now : p.date } : p));
    opened.current = now;
  }, [on]);
  useEffect(() => { const t = setTimeout(() => startTransition(() => setRest(true)), 420); return () => clearTimeout(t); }, []);
  const [note, setNote] = useState(!!copy?.note);
  const [typing, setTyping] = useState(false); // the phone's keyboard is up: the keypad steps aside
  // Leaving the field by tapping a pill: the keypad waits for that tap to land, or it would push the pill from under the finger.
  const leave = useRef(0);
  const focusIn = () => { clearTimeout(leave.current); setTyping(true); }, focusOut = () => { clearTimeout(leave.current); leave.current = window.setTimeout(() => setTyping(false), 220); };
  const [error, setError] = useState("");
  const [dup, setDup] = useState<Partial<typeof f> | null>(null);
  const [busy, setBusy] = useState(false);
  const lock = useRef(false), sent = useRef({ what: "", id: "" });
  const touch = useMedia("(pointer: coarse)");
  // The card used last, until one is chosen here.
  useEffect(() => {
    const id = quick.data?.accountId ?? (accounts.length === 1 ? accounts[0].id : null);
    if (!chose.current && id && accounts.some((a) => a.id === id)) setF((p) => (p.accountId ? p : { ...p, accountId: String(id) }));
  }, [quick.data, accounts]);

  // ---------- a photo of a receipt ----------
  const [photo, setPhoto] = useState<Photo | null>(null), [keys, setKeys] = useState(false); // `keys`: the keypad is back, to put the total right
  const camera = useRef<HTMLInputElement>(null), stop = useRef<AbortController | null>(null), urls = useRef<string[]>([]);
  const guess = useRef<string | undefined>(undefined);
  const forget = () => { stop.current?.abort(); stop.current = null; for (const u of urls.current.splice(0)) URL.revokeObjectURL(u); guess.current = undefined; };
  useEffect(() => forget, []);
  const dropPhoto = () => { forget(); setPhoto(null); setKeys(false); setF((p) => ({ ...p, amount: "", merchant: "", date: todayIso(), time: "" })); };
  async function readPhoto(file: File) {
    forget(); setError(""); setDup(null); setKeys(false);
    const link = (b: Blob) => { const u = URL.createObjectURL(b); urls.current.push(u); return u; };
    const halt = (stop.current = new AbortController()), mine = () => stop.current === halt;
    setPhoto({ file, url: link(file), step: null });
    try {
      const { readReceipt } = await import("../receipt/index.ts");
      const r = await readReceipt(file, { today: todayIso(), base: user.baseCurrency, mine: accounts.map((a) => a.currency) }, (step) => { if (mine()) setPhoto((p) => p && { ...p, step }); }, halt.signal);
      if (!mine()) return;
      guess.current = r.category;
      const same = (a: (typeof accounts)[number]) => a.currency === r.currency;
      const from = r.paid === "cash" ? accounts.find((a) => a.kind === "cash" && same(a)) ?? null : r.last4 ? accounts.find((a) => a.last4 === r.last4) : undefined;
      if (from !== undefined) chose.current = true;
      setF((p) => ({ ...p, type: "expense", amount: r.amount ?? "", currency: r.currency, merchant: r.shop ?? "", date: r.date ?? todayIso(), time: r.date ? r.time ?? "" : "", categoryId: 0, accountId: from === undefined ? p.accountId : from ? String(from.id) : "" }));
      if (!r.amount) { setPhoto(null); haptic("error"); setError(r.shop || r.date ? "Folio couldn't find the total. Type it here." : "Folio couldn't read that. Try again closer, in good light."); return; }
      haptic("success"); setPhoto({ file, url: urls.current[0], step: null, read: r, paper: link(r.picture) });
      // The bank may have told Folio already.
      const day = r.date ?? todayIso(), { transactions } = await api<{ transactions: Txn[] }>(`/transactions?type=expense&from=${addDay(day, -1)}&to=${addDay(day, 1)}`);
      const twin = transactions.find((t) => t.currency === r.currency && fromMinor(t.amountMinor, t.currency) === Number(r.amount));
      if (twin && mine()) setPhoto((p) => p && { ...p, twin: `${twin.merchant}, ${fmtDate(twin.date, { day: "numeric", month: "short" })}` });
    } catch (e: any) {
      if (!mine() || e?.name === "AbortError") return;
      if (e instanceof ApiError) return; // it was read; only the look for a twin failed
      setPhoto(null); haptic("error");
      setError(e?.why === "download" ? "The receipt reader couldn't be fetched. Check your connection and try again." : e?.why === "picture" ? "That picture couldn't be opened. Try another one." : "Folio couldn't read that. Try again closer, in good light.");
    }
  }
  const paperUp = !!photo && !keys, read = photo?.read, asRead = !!read && f.amount === read.amount;
  const sum = (s: string) => formatMoney(toMinor(s, read!.currency)!, read!.currency).replace(/\.00$/, "");

  const cash = f.type === "withdrawal", spend = f.type === "expense" || f.type === "refund", dec = decimals(f.currency);
  const amountOk = Number(f.amount) > 0, sharing = share && f.type === "expense";
  const symbol = symbolOf(f.currency);
  const [whole, frac] = (f.amount || "0").split(".");
  const shown = Number(whole || 0).toLocaleString(f.currency === "INR" ? "en-IN" : "en-US") + (frac !== undefined ? `.${frac}` : "");
  const cats = categories.filter((c) => (f.type === "transfer" ? c.kind === "transfer" : c.kind === "expense"));

  function key(k: string) {
    if (photo && !photo.read) return; // still reading
    if (paperUp) setKeys(true);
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
      else if (v.type === "expense" && guess.current) body.guess = guess.current;
    }
    if (force) body.force = true;
    // The same entry sent again after a lost reply carries the same mark, so it is saved once.
    const what = JSON.stringify(body);
    if (sent.current.what !== what) sent.current = { what, id: Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, "0")).join("") };
    body.reqId = sent.current.id;
    try {
      const { transaction: t } = await api("/transactions", { method: "POST", body });
      markAdded(t.id); haptic("success"); guardTaps(); refresh(); sheet.dismiss();
      if (sharing) { setTimeout(() => openSplit({ txn: t }), 300); return; }
      toast(`${t.categoryKey === "cash" ? "Cash withdrawal" : t.merchant} · ${formatMoney(t.amountMinor, t.currency)} added`,
        { label: "Undo", onClick: () => { api(`/transactions/${t.id}`, { method: "DELETE" }).then(refresh).catch((e) => toast(e.message)); } }, 5000);
    } catch (e: any) {
      haptic("error"); setError(e.message);
      if (e instanceof ApiError && e.status === 409) setDup(over);
    } finally { lock.current = false; setBusy(false); }
  }
  // A real keyboard types the amount straight away, and Enter saves.
  const live = useRef({ key, save }); live.current = { key, save };
  useEffect(() => {
    if (!on) return;
    const press = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const el = document.activeElement;
      if (e.key === "Enter" && !(el instanceof HTMLButtonElement) && !(el instanceof HTMLSelectElement)) { e.preventDefault(); live.current.save(); return; }
      if (el instanceof HTMLInputElement || el instanceof HTMLSelectElement) return;
      if (/^\d$/.test(e.key) || e.key === ".") live.current.key(e.key); else if (e.key === "Backspace") live.current.key("del");
    };
    addEventListener("keydown", press); return () => removeEventListener("keydown", press);
  }, [on]);
  const blur = (e: React.KeyboardEvent<HTMLInputElement>) => { if (e.key === "Enter" && touch) { e.stopPropagation(); e.nativeEvent.stopImmediatePropagation(); e.currentTarget.blur(); } };

  const today = todayIso();
  const dayLabel = f.date === today ? "Today" : f.date === addDay(today, -1) ? "Yesterday" : fmtDate(f.date, { day: "numeric", month: "short" });
  const acct = accounts.map((a) => ({ value: String(a.id), label: `${a.name}${a.last4 ? ` ••${a.last4}` : ""}` }));
  const kinds = [{ value: "expense", label: "Spent" }, { value: "income", label: "Income" }, { value: "transfer", label: "Transfer" }, ...(f.type === "withdrawal" ? [{ value: "withdrawal", label: "Cash" }] : [{ value: "refund", label: "Refund" }])];
  /** Pay lands in a bank account or cash, not on the credit card used last. */
  const owed = (id: string) => /credit/i.test(accounts.find((a) => String(a.id) === id)?.cardType ?? "");
  const pickType = (type: string) => setF((p) => ({ ...p, type, categoryId: 0, accountId: chose.current ? p.accountId : (type === "income" || type === "transfer") ? (owed(p.accountId) ? String(accounts.find((a) => !owed(String(a.id)))?.id ?? "") : p.accountId) : accounts.some((a) => a.id === quick.data?.accountId) ? String(quick.data!.accountId) : p.accountId }));
  // Someone with money in more than one currency finds it first, not off the edge.
  const mixed = new Set(accounts.map((a) => a.currency)).size > 1;
  const currency = <PillSelect icon="globe" label="Currency" value={f.currency} onChange={(currency) => setF({ ...f, currency, amount: decimals(currency) ? f.amount : f.amount.split(".")[0] })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />;
  return (
    <div className={`nt ${typing && touch ? "typing" : ""} ${paperUp ? "photo" : ""}`}>
      {paperUp ? <ReceiptPhoto photo={photo} onClose={dropPhoto} /> : <Segmented label="Type" value={f.type} onChange={pickType} options={kinds} />}
      <input ref={camera} type="file" accept="image/*" hidden aria-label="Photo of a receipt" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) void readPhoto(file); }} />
      {!(paperUp && !read) && <><div className="xp-hero" key={paperUp ? "photo" : "keys"}>
        <div className={`xp-amount num ${paperUp ? "rc-amount" : ""}`} title={paperUp ? "Change the amount" : undefined} onClick={paperUp ? () => { haptic("selection"); setKeys(true); } : undefined} role="status" aria-label={`Amount ${symbol}${shown}`}><span aria-hidden="true">{symbol}</span><i className={f.amount ? "" : "none"}><Odometer text={shown} /></i></div>
        <input className="xp-name" value={f.merchant} maxLength={80} onChange={(e) => setF({ ...f, merchant: e.target.value })} onFocus={focusIn} onBlur={focusOut} onKeyDown={blur} enterKeyHint="done"
          aria-label={f.type === "income" ? "From" : f.type === "transfer" || cash ? "Description" : "Merchant"} placeholder={f.type === "refund" ? "Who gave it back?" : cash ? "Cash withdrawal" : f.type === "transfer" ? "What for?" : f.type === "income" ? "Who paid you?" : "Where?"} />
        {read && asRead && (photo.twin ? <div className="rc-found look"><Icon name="warn" />Already in Folio? {photo.twin}</div>
          : read.sure ? <div className="rc-found"><Icon name="check" />{read.proof ? `Matches ${sum(read.proof.paid)} paid, ${sum(read.proof.change)} change` : "Adds up with the rest of the receipt"}</div>
          : <div className="rc-found look"><Icon name="warn" />Check this is the total</div>)}
      </div>
      {/* Not sure of the total: the other sums on the paper are one tap away. */}
      {paperUp && read && !read.sure && read.others.length > 0 && <div className="nt-line rc-others" role="group" aria-label="Other amounts on the receipt" data-no-pull>
        {[...new Set([read.amount!, ...read.others])].slice(0, 5).map((a) => <button key={a} type="button" className="xp-pill" aria-pressed={f.amount === a} onClick={() => { haptic("selection"); setF({ ...f, amount: a }); }}>{sum(a)}</button>)}
      </div>}
      {/* The places they said they go to: one tap instead of typing. */}
      {!photo && f.type === "expense" && !!user.profile?.places?.length && <div className="nt-line nt-places" role="group" aria-label="Your places" data-no-pull>
        {user.profile.places.map((p) => <button key={p} type="button" className="xp-pill" aria-pressed={f.merchant === p} onClick={() => { haptic("selection"); setF({ ...f, merchant: f.merchant === p ? "" : p }); }}><MerchantLogo merchant={p} fallback={null} />{p}</button>)}
      </div>}
      {!rest ? <div className="nt-line" aria-hidden="true" /> : <div className={`nt-line nt-meta nt-in ${f.type === "transfer" ? "two" : ""}`} data-no-pull>
        {!photo && <button type="button" className="xp-pill" aria-label="Paste a message" onClick={() => { sheet.dismiss(); setTimeout(() => openImport(), 260); }}><Icon name="chat" />Paste</button>}
        {!paperUp && !copy && (f.type === "expense" || photo) && <button type="button" className="xp-pill" onClick={() => { if (photo) { setKeys(false); return; } void import("../receipt/index.ts").then((m) => m.getReady()).catch(() => {}); camera.current?.click(); }}><Icon name="camera" />{photo ? "See the photo" : "Receipt photo"}</button>}
        {f.type === "expense" && <button type="button" className="xp-pill" aria-label="Split with friends" aria-pressed={share} onClick={() => { haptic("selection"); setShare(!share); }}><Icon name="users" />Split</button>}
        {mixed && f.type !== "transfer" && currency}
        <PillSelect icon={f.type === "transfer" ? "swap" : "card"} label="Account" value={f.accountId} onChange={(accountId) => { chose.current = true; setF({ ...f, accountId }); }}
          options={[{ value: "", label: f.type === "transfer" ? "From…" : f.type === "income" || f.type === "refund" ? "Into…" : "No card" }, ...acct]} />
        {f.type === "transfer" && <PillSelect icon="wallet" label="To" value={f.transferAccountId} onChange={(transferAccountId) => setF({ ...f, transferAccountId })} options={[{ value: "", label: "To…" }, ...acct.filter((a) => a.value !== f.accountId)]} />}
        {spend && <PillSelect icon={(cats.find((c) => c.id === f.categoryId) ?? (read && cats.find((c) => c.key === guess.current)))?.icon ?? "grid"} label="Category" value={String(f.categoryId || "")} onChange={(v) => setF({ ...f, categoryId: Number(v) || 0 })} options={[{ value: "", label: (read && categories.find((c) => c.key === guess.current)?.name.split(" / ")[0]) || "Automatic" }, ...cats.filter((c) => c.key !== "uncategorised").map((c) => ({ value: String(c.id), label: c.name.split(" / ")[0] }))]} />}
        <Pill icon="calendar" label={dayLabel}><input type="date" className="xp-date" value={f.date} aria-label="Date" onChange={(e) => e.target.value && setF({ ...f, date: e.target.value })} /></Pill>
        {(!mixed || f.type === "transfer") && currency}
        <button type="button" className="xp-pill" aria-expanded={note} onClick={() => setNote(!note)}><Icon name="note" />Note</button>
      </div>}
      {note && <input className="xp-note" value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} onFocus={focusIn} onBlur={focusOut} onKeyDown={blur} enterKeyHint="done" placeholder="Add a note" aria-label="Note" maxLength={300} />}
      {!paperUp && <div className="nt-keys" role="group" aria-label="Amount keypad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => (
          <button type="button" key={k} onClick={() => key(k)} aria-label={k === "del" ? "Delete" : k} disabled={k === "." && !dec}>{k === "del" ? <Icon name="back" /> : k}</button>
        ))}
      </div>}
      {error && <p className="error" role="alert" style={{ textAlign: "center" }}>{error}</p>}
      {dup ? <Btn className="btn primary block" onClick={() => save(dup, true)}>Add it anyway</Btn>
        : <Btn className="btn primary block" disabled={!amountOk || busy} onClick={() => save()}>{amountOk ? `${sharing ? "Split" : "Save"} ${symbol}${shown}` : sharing ? "Split" : "Save"}</Btn>}
      </>}
    </div>
  );
}
