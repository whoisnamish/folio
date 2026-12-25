/** The press-and-hold menu and the category picker, both from Liquid Glass UI. Loaded with the glass engine. */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { GlassDialog, GlassDialogContent, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuSeparator, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import { api, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { slotColor } from "../format.ts";
import { SwitchRow } from "./controls.tsx";
import { haptic } from "./haptics.ts";
import { Icon } from "./Icon.tsx";
import { toast } from "./kit.tsx";
import { TxRow } from "./parts.tsx";
import type { HoldAt } from "./SwipeRow.tsx";
import { canFile, deleteTxn, openCategory } from "./txnActions.tsx";

/** The row lifts and the page dims behind it, while the menu grows out of the finger. */
export function RowMenu({ t, at, hide, onGone }: { t: Txn; at: HoldAt; hide: boolean; onGone: () => void }) {
  const { openTxn, refresh } = useApp();
  const [open, setOpen] = useState(false);
  // Closed for one frame, so the glass has a place to grow from.
  useEffect(() => { let r = requestAnimationFrame(() => { r = requestAnimationFrame(() => setOpen(true)); }); return () => cancelAnimationFrame(r); }, []);
  // While it's up the page stands still: a finger that is still down can't drag it.
  useEffect(() => { const stop = (e: TouchEvent) => { if (e.cancelable) e.preventDefault(); }; document.addEventListener("touchmove", stop, { passive: false }); return () => document.removeEventListener("touchmove", stop); }, []);
  const [going, setGoing] = useState(false);
  /** The menu goes first, all at once; only then does what was chosen open, so the two never move together. */
  const pick = (f: () => void) => () => {
    haptic("selection"); setGoing(true); document.documentElement.classList.add("hold-gone");
    setTimeout(() => { onGone(); f(); requestAnimationFrame(() => document.documentElement.classList.remove("hold-gone")); }, 130);
  };
  const gone = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  useEffect(() => () => { clearTimeout(gone.current); document.documentElement.classList.remove("hold-gone"); }, []);
  const change = (o: boolean) => {
    setOpen(o); if (o || going) return;
    // Tapped away: the pane fades with its words, so no empty pane is left standing.
    setGoing(true); document.documentElement.classList.add("hold-gone");
    gone.current = setTimeout(() => { onGone(); requestAnimationFrame(() => document.documentElement.classList.remove("hold-gone")); }, 160);
  };
  const up = at.rect.bottom > innerHeight - 270;
  const x = Math.max(28, Math.min(innerWidth - 28, at.x));
  return createPortal(
    <div className={`rm ${open ? "open" : ""} ${going ? "going" : ""}`} aria-hidden={!open}>
      <div className="rm-dim" />
      <div className="rm-row" style={{ top: at.rect.top, left: at.rect.left, width: at.rect.width }}><TxRow t={t} hide={hide} still onClick={() => {}} /></div>
      <div className="rm-from" style={{ left: x - 22, top: up ? at.rect.top + 4 : at.rect.bottom - 48 }}>
        <GlassMenu open={open} onOpenChange={change} tempo="quick">
          <GlassMenuTrigger aria-label={`${t.merchant} actions`} className="w-11 h-11 px-0"><span /></GlassMenuTrigger>
          <GlassMenuContent side={up ? "top" : "bottom"} align={x > innerWidth / 2 ? "end" : "start"} className="gm">
            <GlassMenuItem onSelect={pick(() => openTxn(t, { edit: true }))}><Icon name="pencil" />Edit</GlassMenuItem>
            {canFile(t) && <GlassMenuItem onSelect={pick(() => openCategory(t))}><Icon name="grid" />Change category</GlassMenuItem>}
            <GlassMenuItem onSelect={pick(() => openTxn(t, { copy: true }))}><Icon name="copy" />Add it again</GlassMenuItem>
            <GlassMenuSeparator />
            <GlassMenuItem destructive onSelect={pick(() => deleteTxn(t, refresh))}><Icon name="trash" />Delete</GlassMenuItem>
          </GlassMenuContent>
        </GlassMenu>
      </div>
    </div>, document.body);
}

/** One tap files it. A small glass pane in the middle, four across, every category in view. */
export function CategoryDialog({ t, onGone }: { t: Txn; onGone: () => void }) {
  const { categories, refresh } = useApp();
  const [open, setOpen] = useState(false);
  useEffect(() => { const r = requestAnimationFrame(() => setOpen(true)); return () => cancelAnimationFrame(r); }, []);
  // A made-up name ("Apple Pay", "Expense") covers many different shops, so nothing is learned from it by default.
  const [always, setAlways] = useState(!/^(apple pay|expense|unknown merchant)$/i.test(t.merchant) && !categories.some((c) => c.name === t.merchant));
  const shut = () => { setOpen(false); setTimeout(onGone, 260); };
  async function pick(id: number) {
    shut();
    if (id === t.categoryId) return;
    try {
      const r = await api(`/transactions/${t.id}`, { method: "PATCH", body: { categoryId: id, learn: always } });
      haptic("success"); refresh();
      toast(`Moved to ${categories.find((c) => c.id === id)?.name ?? "its new category"}${r.alsoUpdated ? `, with ${r.alsoUpdated} more` : ""}`);
    } catch (e: any) { haptic("error"); toast(e.message); }
  }
  const list = categories.filter((c) => c.kind === "expense" && (c.key !== "uncategorised" || c.id === t.categoryId));
  return (
    <GlassDialog open={open} onOpenChange={(o) => { if (!o) shut(); }}>
      <GlassDialogContent className="cat-pane">
        <GlassDialogTitle>Move {t.merchant} to</GlassDialogTitle>
        <div className="cat-grid" role="group" aria-label="Category">
          {list.map((c) => (
            <button key={c.id} type="button" aria-pressed={c.id === t.categoryId} onClick={() => pick(c.id)} style={{ ["--tint" as any]: slotColor(c.slot) }}><span><Icon name={c.icon} /></span>{c.name.split(" / ")[0]}</button>
          ))}
        </div>
        <SwitchRow checked={always} onChange={setAlways}>{`Always, for ${t.merchant}`}</SwitchRow>
      </GlassDialogContent>
    </GlassDialog>
  );
}
