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
/** The same deletes, written down until the server has done them: if the phone closes Folio first, the next opening finishes the job. */
const OWED = "folio-owed-deletes";
const owedNow = (): number[] => { try { const v = JSON.parse(localStorage.getItem(OWED) ?? "[]"); return Array.isArray(v) ? v.filter(Number.isInteger) : []; } catch { return []; } };
const owe = (id: number, on: boolean) => { try { const v = owedNow().filter((x) => x !== id); if (on) v.push(id); if (v.length) localStorage.setItem(OWED, JSON.stringify(v)); else localStorage.removeItem(OWED); } catch { /* storage off */ } };
const send = (id: number) => fetch(`/api/transactions/${id}`, { method: "DELETE", keepalive: true, credentials: "same-origin", headers: { "X-Folio": "1", "X-Tz": TZ } });
async function finishOwed(refresh: () => void) {
  const ids = owedNow().filter((id) => !pending.has(id));
  if (!ids.length) return;
  ids.forEach((id) => hideRow(id, true));
  await Promise.all(ids.map(async (id) => { try { const r = await send(id); if (r.ok || r.status === 404) owe(id, false); else if (r.status < 500 && r.status !== 401) { owe(id, false); hideRow(id, false); } } catch { /* no connection: next time */ } }));
  refresh();
}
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
    let r: Response;
    // No connection: it stays hidden and written down, and goes as soon as there is one.
    try { r = await send(id); } catch { toast("Deleted here. It will finish when you're back online."); return; }
    try {
      owe(id, false); // answered, one way or the other
      if (!r.ok && r.status !== 404) throw new Error((await r.json().catch(() => null))?.error ?? "Couldn't delete it. Try again.");
      refresh();
    } catch (e: any) { toast(e.message); }
    finally { hideRow(id, false); }
  };
  const timer = setTimeout(run, 5000);
  pending.set(id, run); owe(id, true);
  toast(`Deleted ${t.merchant}`, { label: "Undo", onClick: () => { if (pending.delete(id)) { owe(id, false); clearTimeout(timer); hideRow(id, false); } } }, 5000, "delete");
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
export function TxnActionsHost({ refresh }: { refresh: () => void }) {
  useEffect(() => { const go = () => void finishOwed(refresh); go(); addEventListener("online", go); return () => removeEventListener("online", go); }, []);
  const [menu, setMenu] = useState<Extract<Ask, { kind: "menu" }> | null>(null);
  const [cat, setCat] = useState<Txn | null>(null);
  useEffect(() => { ask = (a) => { bringGlass(); a.kind === "menu" ? setMenu(a) : setCat(a.t); }; return () => { ask = () => {}; }; }, []);
  return <Suspense fallback={null}>{menu && <RowMenu key={menu.t.id + menu.at.y} {...menu} onGone={() => setMenu(null)} />}{cat && <CategoryDialog t={cat} onGone={() => setCat(null)} />}</Suspense>;
}

