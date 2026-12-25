/** The bell: what needs attention first, then everything added lately. Opening it marks the new ones as seen. */
import { useEffect, useState } from "react";
import { api, type Txn } from "../api.ts";
import { useApp, type Tab } from "../ctx.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Sheet, Skeleton, useLoad, useSheetClose } from "../ui/kit.tsx";
import { TxRow } from "../ui/parts.tsx";
import { handOff, useHideAmounts } from "../ui/prefs.ts";

interface Alert { id: string; icon: string; tone: "over" | "warning" | "info"; title: string; body: string; go: string }
interface Feed { alerts: Alert[]; recent: Txn[]; newCount: number }
const SEEN = "folio-seen-alerts";
const seen = (): string[] => { try { const v = JSON.parse(localStorage.getItem(SEEN) ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } };
const markSeen = (ids: string[]) => { try { localStorage.setItem(SEEN, JSON.stringify(ids)); } catch { /* storage off */ } window.dispatchEvent(new Event("folio:bell")); };

/** A dot while there is something new to look at. */
export function NewBell({ version = 0, className = "circle" }: { version?: number; className?: string }) {
  const { openBell } = useApp();
  const [feed, setFeed] = useState<Feed | null>(null);
  const [, again] = useState(0);
  useEffect(() => { api<Feed>("/notifications").then(setFeed).catch(() => {}); }, [version]);
  useEffect(() => { const f = () => again((n) => n + 1); addEventListener("folio:bell", f); return () => removeEventListener("folio:bell", f); }, []);
  const old = seen(), n = (feed?.newCount ?? 0) + (feed?.alerts.filter((a) => !old.includes(a.id)).length ?? 0);
  return <button className={className} data-tap="bell" aria-label={n ? `Notifications: ${n} new` : "Notifications: all caught up"} onClick={openBell}><Icon name="bell" />{n > 0 && <span className="ping" />}</button>;
}

export function BellSheet({ onClose }: { onClose: () => void }) {
  const { version, openTxn, go, setUser, refresh } = useApp();
  const [hide] = useHideAmounts();
  const { data, error } = useLoad(() => api<Feed>("/notifications"), [version]);
  // Seen on closing, not on opening, so what's new stays marked while you look at it.
  const done = () => {
    if (data) markSeen(data.alerts.map((a) => a.id));
    if (data?.newCount) api("/review", { method: "POST" }).then((r) => { setUser(r.user); refresh(); }).catch(() => {});
    onClose();
  };
  const sheet = useSheetClose(done);
  const open = (a: Alert) => {
    sheet.dismiss();
    if (a.go === "review") { handOff("type", "review"); go("activity"); }
    else if (a.go === "income" || a.go === "plan") { try { sessionStorage.setItem("folio-plan", a.go === "income" ? "income" : "budget"); } catch { /* storage off */ } go("plan"); }
    else go(a.go as Tab);
  };
  const fresh = data?.recent.filter((t) => t.isNew) ?? [], earlier = data?.recent.filter((t) => !t.isNew) ?? [];
  const list = (ts: Txn[]) => <div className="panel" style={{ padding: "6px 10px" }}><div className="tx-list" style={{ margin: 0 }}>{ts.map((t) => <TxRow key={t.id} t={t} hide={hide} onClick={() => openTxn(t)} />)}</div></div>;
  return (
    <Sheet closeRef={sheet.ref} title="Notifications" onClose={done} variant="plain" layer="bell">
      <div className="cs-top">
        <button className="circle" aria-label="Close" onClick={() => sheet.dismiss()}><Icon name="x" /></button>
        <div className="cs-month"><span>Notifications</span></div>
        <button className="circle" aria-label="Choose what you're notified about" onClick={() => { sheet.dismiss(); handOff("settings", "notify"); go("settings"); }}><Icon name="gear" /></button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
      {!data && !error && <><Skeleton h={84} /><Skeleton h={220} /></>}
      {data && data.alerts.length > 0 && (
        <div className="panel bl-alerts">
          {data.alerts.map((a) => (
            <button key={a.id} className={`tx bl ${a.tone}`} data-tap="bell-alert" onClick={() => open(a)}>
              <span className="ic"><Icon name={a.icon} /></span><span className="t"><b>{hide ? a.title.replace(/[¥₹$€£]\S*\d/g, "••••") : a.title}</b><small>{hide ? a.body.replace(/[¥₹$€£]\S*\d/g, "••••") : a.body}</small></span><Icon name="chevron" className="chev" />
            </button>
          ))}
        </div>
      )}
      {data && data.alerts.length === 0 && fresh.length === 0 && <p className="bl-ok"><Icon name="check" />You're all caught up</p>}
      {fresh.length > 0 && <><div className="day-head between"><span>New</span><span>{fresh.length}</span></div>{list(fresh)}</>}
      {earlier.length > 0 && <><div className="day-head"><span>Added earlier</span></div>{list(earlier)}</>}
      {data && data.recent.length === 0 && <Empty icon="bell" title="Nothing added yet"><p className="footnote muted">New transactions, budget warnings and bills will show here.</p></Empty>}
    </Sheet>
  );
}
