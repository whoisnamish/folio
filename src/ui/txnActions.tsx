/** What can be done to a transaction from any list: delete (with undo), change its category, and the press-and-hold menu. */
import { Suspense, useEffect, useState } from "react";
import { TZ, type Txn } from "../api.ts";
import { bringGlass, lazyGlass } from "./calm.ts";
import { hideRow, toast, usedKeyboard } from "./kit.tsx";
import type { HoldAt } from "./SwipeRow.tsx";

const RowMenu = lazyGlass(() => import("./TxnPopups.tsx").then((m) => m.RowMenu));
const CategoryDialog = lazyGlass(() => import("./TxnPopups.tsx").then((m) => m.CategoryDialog));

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
      const r = await fetch(`/api/transactions/${id}`, { method: "DELETE", keepalive: true, credentials: "same-origin", headers: { "X-Folio": "1", "X-Tz": TZ } });
      if (!r.ok && r.status !== 404) throw new Error((await r.json().catch(() => null))?.error ?? "Couldn't delete it. Try again.");
      refresh();
    } catch (e: any) { toast(e.message); }
    finally { hideRow(id, false); }
  };
  const timer = setTimeout(run, 5000);
  pending.set(id, run);
  toast(`Deleted ${t.merchant}`, { label: "Undo", onClick: () => { if (pending.delete(id)) { clearTimeout(timer); hideRow(id, false); } } }, 5000, "delete");
  // Someone using a keyboard lands on Undo, not back at the top of the page.
  if (usedKeyboard()) setTimeout(() => { if (document.activeElement === document.body) document.querySelector<HTMLElement>(".toast button")?.focus(); }, 420);
}
/** Only spending and refunds have a category to change. */
export const canFile = (t: Txn) => t.type === "expense" || t.type === "refund";

type Ask = { kind: "menu"; t: Txn; at: HoldAt; hide: boolean } | { kind: "category"; t: Txn };
let ask: (a: Ask) => void = () => {};
export const openRowMenu = (t: Txn, at: HoldAt, hide = false) => ask({ kind: "menu", t, at, hide });
export const openCategory = (t: Txn) => ask({ kind: "category", t });

/** Mounted once in the app: the press-and-hold menu and the category picker, both from the glass library. */
export function TxnActionsHost() {
  const [menu, setMenu] = useState<Extract<Ask, { kind: "menu" }> | null>(null);
  const [cat, setCat] = useState<Txn | null>(null);
  useEffect(() => { ask = (a) => { bringGlass(); a.kind === "menu" ? setMenu(a) : setCat(a.t); }; return () => { ask = () => {}; }; }, []);
  return <Suspense fallback={null}>{menu && <RowMenu key={menu.t.id + menu.at.y} {...menu} onGone={() => setMenu(null)} />}{cat && <CategoryDialog t={cat} onGone={() => setCat(null)} />}</Suspense>;
}

