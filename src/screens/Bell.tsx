/**
 * The bell. It unfolds into a small pane with only what's new since it was last opened: money warnings,
 * and transactions that were added meanwhile. Closing it marks them seen, and the bell goes grey.
 */
import { useEffect, useRef, useState } from "react";
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverTitle, GlassPopoverTrigger } from "@/components/liquid-glass/glass-popover";
import { api, type Txn } from "../api.ts";
import { useApp, type Tab } from "../ctx.ts";
import { Icon } from "../ui/Icon.tsx";
import { useBackCloses } from "../ui/kit.tsx";
import { TxnMark } from "../ui/parts.tsx";
import { txnAmount } from "../ui/TxnRow.tsx";
import { handOff, useHideAmounts } from "../ui/prefs.ts";
import { veilText } from "../format.ts";

interface Alert { id: string; icon: string; tone: "over" | "warning" | "info"; title: string; body: string; go: string }
interface Feed { alerts: Alert[]; recent: Txn[]; newCount: number }
const SEEN = "folio-seen-alerts";
const seen = (): string[] => { try { const v = JSON.parse(localStorage.getItem(SEEN) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const markSeen = (ids: string[]) => { try { localStorage.setItem(SEEN, JSON.stringify(ids)); } catch { /* storage off */ } };
const ago = (iso: string) => { const m = Math.round((Date.now() - Date.parse(iso)) / 6e4); return m < 60 ? `${Math.max(1, m)} min ago` : m < 1440 ? `${Math.round(m / 60)} h ago` : `${Math.round(m / 1440)} days ago`; };

export default function Bell({ version }: { version: number }) {
  const { user, openTxn, go, setUser, refresh } = useApp();
  const [hide] = useHideAmounts();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [open, setOpen] = useState(false);
  // What was new when it was opened stays put while it's open, whatever is marked behind it.
  const shown = useRef<{ alerts: Alert[]; fresh: Txn[]; since: string } | null>(null);
  useEffect(() => { api<Feed>("/notifications").then(setFeed).catch(() => {}); }, [version]);
  const now = { alerts: (feed?.alerts ?? []).filter((a) => !seen().includes(a.id)), fresh: (feed?.recent ?? []).filter((t) => t.isNew), since: user.lastReviewedAt };
  const n = now.alerts.length + now.fresh.length, view = open && shown.current ? shown.current : now;
  function change(o: boolean) {
    if (o) shown.current = now;
    setOpen(o);
    if (!o && feed) {
      markSeen(feed.alerts.map((a) => a.id));
      if (feed.newCount) api("/review", { method: "POST" }).then((r) => { setUser(r.user); refresh(); }).catch(() => {}); else setFeed({ ...feed });
    }
  }
  useBackCloses(open, () => change(false));
  const then = (f: () => void) => () => { change(false); setTimeout(f, 200); };
  const lead = (a: Alert) => then(() => {
    if (a.go === "review") { handOff("type", "review"); go("activity"); }
    else if (a.go === "income" || a.go === "plan") { try { sessionStorage.setItem("folio-plan", a.go === "income" ? "income" : "budget"); } catch { /* storage off */ } go("plan"); }
    else go(a.go as Tab);
  });
  const room = Math.max(2, 5 - view.alerts.length); // stays small: the rest is in Activity
  const empty = !view.alerts.length && !view.fresh.length;
  return (
    <GlassPopover open={open} onOpenChange={change} tempo="quick" from="top">
      <GlassPopoverTrigger className={`bell bg-[var(--ctl)] ${n ? "has" : "none"}`} aria-label={n ? `Notifications: ${n} new` : "Notifications: nothing new"}><Icon name="bell" />{n > 0 && <i className="ping" />}</GlassPopoverTrigger>
      <GlassPopoverContent over="edge" side="bottom" align="end" className="pop bell-pop">
        <GlassPopoverTitle className="pop-title">{empty ? "Nothing new" : "New"}<small>{empty ? `since you looked ${ago(view.since)}` : `since ${ago(view.since)}`}</small></GlassPopoverTitle>
        {!empty && <div className="pop-list">
          {view.alerts.map((a) => <button key={a.id} className={`pr ${a.tone}`} onClick={lead(a)}><span className="ic mark"><Icon name={a.icon} /></span><span className="t"><b>{veilText(a.title)}</b><small>{veilText(a.body)}</small></span></button>)}
          {view.fresh.slice(0, room).map((t) => <button key={t.id} className="pr" onClick={then(() => openTxn(t))}><TxnMark t={t} /><span className="t"><b>{t.merchant}</b><small>{(t.categoryName ?? (t.type === "income" ? "Money in" : "Transfer")).split(" / ")[0]}</small></span><b className="num">{hide ? "••••" : txnAmount(t)}</b></button>)}
        </div>}
        {view.fresh.length > room && <GlassPopoverClose onClick={() => setTimeout(() => go("activity"), 200)}>{view.fresh.length - room} more in Activity</GlassPopoverClose>}
      </GlassPopoverContent>
    </GlassPopover>
  );
}
