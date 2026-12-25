/** What can be done to a transaction from any list: delete (with undo), change its category, and the press-and-hold menu. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { motion } from "motion/react";
import { api, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { slotColor } from "../format.ts";
import { haptic } from "./haptics.ts";
import { Icon } from "./Icon.tsx";
import { hideRow, Sheet, toast, useSheetClose } from "./kit.tsx";
import { MerchantLogo } from "./MerchantLogo.tsx";
import { TxRow } from "./parts.tsx";
import { CategoryChips } from "./Pills.tsx";
import { txnAmount, txnIcon } from "./TxnRow.tsx";

/** Deletes waiting out their five seconds of undo. Leaving the app finishes them, so none is lost. */
const pending = new Map<number, () => void>();
if (typeof window !== "undefined") {
  const all = () => { for (const run of [...pending.values()]) run(); };
  addEventListener("pagehide", all);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "hidden") all(); });
}
export function deleteTxn(t: Txn, refresh: () => void) {
  const id = t.id;
  hideRow(id, true);
  const run = async () => {
    if (!pending.delete(id)) return;
    clearTimeout(timer);
    try {
      const r = await fetch(`/api/transactions/${id}`, { method: "DELETE", keepalive: true, credentials: "same-origin", headers: { "X-Folio": "1" } });
      if (!r.ok && r.status !== 404) throw new Error((await r.json().catch(() => null))?.error ?? "Couldn't delete it. Try again.");
      refresh();
    } catch (e: any) { toast(e.message); }
    finally { hideRow(id, false); }
  };
  const timer = setTimeout(run, 5000);
  pending.set(id, run);
  toast(`Deleted ${t.merchant}`, { label: "Undo", onClick: () => { if (pending.delete(id)) { clearTimeout(timer); hideRow(id, false); } } }, 5000);
}
/** Only spending and refunds have a category to change. */
export const canFile = (t: Txn) => t.type === "expense" || t.type === "refund";

type Ask = { kind: "menu"; t: Txn; rect: DOMRect; hide: boolean } | { kind: "category"; t: Txn };
let ask: (a: Ask) => void = () => {};
export const openRowMenu = (t: Txn, rect: DOMRect, hide = false) => ask({ kind: "menu", t, rect, hide });
export const openCategory = (t: Txn) => ask({ kind: "category", t });

/** Mounted once in the app: shows the menu and the category picker over whatever asked for them. */
export function TxnActionsHost() {
  const [menu, setMenu] = useState<Extract<Ask, { kind: "menu" }> | null>(null);
  const [cat, setCat] = useState<Txn | null>(null);
  useEffect(() => { ask = (a) => (a.kind === "menu" ? setMenu(a) : setCat(a.t)); return () => { ask = () => {}; }; }, []);
  return <>{menu && <RowMenu {...menu} onClose={() => setMenu(null)} />}{cat && <CategorySheet t={cat} onClose={() => setCat(null)} />}</>;
}

/** The row lifts out of the blurred page with its actions under it, as in Messages and WhatsApp. */
function RowMenu({ t, rect, hide, onClose }: { t: Txn; rect: DOMRect; hide: boolean; onClose: () => void }) {
  const { openTxn, refresh } = useApp();
  const ref = useRef<HTMLDivElement>(null);
  const back = useRef<Element | null>(document.activeElement);
  const items = [
    { label: "Edit", icon: "pencil", run: () => openTxn(t, { edit: true }) },
    ...(canFile(t) ? [{ label: "Change category", icon: "grid", run: () => openCategory(t) }] : []),
    { label: "Add it again", icon: "copy", run: () => openTxn(t, { copy: true }) },
    { label: "Delete", icon: "trash", danger: true, run: () => deleteTxn(t, refresh) },
  ] as { label: string; icon: string; danger?: boolean; run: () => void }[];
  const h = items.length * 50 + 8, below = rect.bottom + 10 + h < innerHeight - 16;
  const rowTop = Math.max(12, Math.min(rect.top, innerHeight - rect.height - 12));
  const top = below ? rowTop + rect.height + 10 : Math.max(12, rowTop - h - 10);
  useEffect(() => {
    ref.current?.querySelector<HTMLElement>("button")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => {
      const all = [...(ref.current?.querySelectorAll<HTMLElement>("button") ?? [])], i = all.indexOf(document.activeElement as HTMLElement);
      if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); onClose(); (back.current as HTMLElement | null)?.focus?.(); }
      else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); all[(i + (e.key === "ArrowDown" ? 1 : all.length - 1)) % all.length]?.focus(); }
    };
    addEventListener("keydown", key, true); addEventListener("resize", onClose);
    return () => { removeEventListener("keydown", key, true); removeEventListener("resize", onClose); };
  }, []);
  const width = Math.min(252, innerWidth - 32), left = Math.max(16, Math.min(rect.left + 8, innerWidth - width - 16));
  return createPortal(
    <motion.div className="rm" initial={{ opacity: 0 }} animate={{ opacity: 1 }} onPointerDown={(e) => { if (!(e.target as Element).closest(".rm-menu")) { e.preventDefault(); onClose(); } }} onContextMenu={(e) => e.preventDefault()}>
      <motion.div className="rm-row" style={{ top: rowTop, left: rect.left, width: rect.width }} initial={{ scale: 1 }} animate={{ scale: 1.03 }} aria-hidden="true"><TxRow t={t} hide={hide} still onClick={() => {}} /></motion.div>
      <motion.div className="rm-menu" role="menu" aria-label={`${t.merchant} actions`} ref={ref} style={{ top, left, width, transformOrigin: below ? "20% 0%" : "20% 100%" }} initial={{ scale: 0.86, opacity: 0 }} animate={{ scale: 1, opacity: 1 }}>
        {items.map((i) => <button key={i.label} role="menuitem" data-tap={`menu-${i.icon}`} className={i.danger ? "danger" : ""} onClick={() => { onClose(); i.run(); }}>{i.label}<Icon name={i.icon} /></button>)}
      </motion.div>
    </motion.div>, document.body);
}

/** One tap files it: no Save button. */
function CategorySheet({ t, onClose }: { t: Txn; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { categories, refresh } = useApp();
  // A made-up name ("Apple Pay", "Expense") covers many different shops, so nothing is learned from it by default.
  const [always, setAlways] = useState(!/^(apple pay|expense|unknown merchant)$/i.test(t.merchant) && !categories.some((c) => c.name === t.merchant));
  const [picked, setPicked] = useState(t.categoryId ?? 0);
  async function pick(id: number) {
    if (!id || id === t.categoryId) return sheet.dismiss();
    setPicked(id);
    try {
      const r = await api(`/transactions/${t.id}`, { method: "PATCH", body: { categoryId: id, learn: always } });
      haptic("success");
      toast(`Moved to ${categories.find((c) => c.id === id)?.name ?? "its new category"}${r.alsoUpdated ? ` · ${r.alsoUpdated} more updated` : ""}`);
      refresh(); sheet.dismiss();
    } catch (e: any) { haptic("error"); setPicked(t.categoryId ?? 0); toast(e.message); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Change category" onClose={onClose} variant="plain" layer="category">
      <div className="cs-top">
        <button className="circle" aria-label="Close" onClick={() => sheet.dismiss()}><Icon name="x" /></button>
        <div className="cs-month"><span>Category</span></div>
        <span style={{ width: 44 }} aria-hidden="true" />
      </div>
      <div className="ct-who">
        <MerchantLogo merchant={t.merchant} className="ct-ic" fallback={<span className="ct-ic" style={{ ["--tint" as any]: slotColor(t.categorySlot) }}><Icon name={txnIcon(t)} /></span>} />
        <b>{t.merchant}</b><span className="num">{txnAmount(t)}</span>
      </div>
      <CategoryChips label="Category" first={99} categories={categories.filter((c) => c.kind === "expense")} selected={picked ? [picked] : []} onChange={(ids) => pick(ids[0] ?? t.categoryId ?? 0)} />
      <label className="ct-always"><input type="checkbox" checked={always} onChange={(e) => setAlways(e.target.checked)} /><span>Always file <b>{t.merchant}</b> here, including past ones</span></label>
    </Sheet>
  );
}
