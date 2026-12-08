import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, type Account, type Category, type Txn, type User } from "./api.ts";
import { Ctx, type Tab } from "./ctx.ts";
import { Icon } from "./ui/Icon.tsx";
import { LogoLoader, LogoMark } from "./ui/Logo.tsx";
import { reducedMotion } from "./ui/spring.ts";
import { Tour } from "./screens/Tour.tsx";
import { Setup } from "./screens/Setup.tsx";
import { applyAccent } from "./ui/accent.ts";
import { ConfirmHost, setCacheOwner, ToastHost, useBackground } from "./ui/kit.tsx";
import { Mesh } from "./ui/Mesh.tsx";
import { Cards } from "./screens/Cards.tsx";
import { handOff } from "./ui/prefs.ts";
import { motion } from "motion/react";
import { Auth } from "./screens/Auth.tsx";
import { Home } from "./screens/Home.tsx";
import { Activity } from "./screens/Activity.tsx";
import { Plan } from "./screens/Plan.tsx";
import { Invest } from "./screens/Invest.tsx";
import { Assistant } from "./screens/Assistant.tsx";
import { Settings } from "./screens/Settings.tsx";
import { AccountSheet, ImportSheet, TxnSheet } from "./screens/sheets.tsx";
import { MotionConfig } from "motion/react";
import { useScreenEntrance } from "./ui/motion.tsx";

/** Phone tab bar. Assistant opens from Home; Profile from the avatar. */
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "home", label: "Home", icon: "home" }, { id: "activity", label: "Activity", icon: "list" }, { id: "plan", label: "Plan", icon: "pie" },
  { id: "invest", label: "Invest", icon: "trend" }, { id: "cards", label: "Cards", icon: "card" },
];
/** Website sidebar. */
const SIDE: { id: Tab; label: string; icon: string }[] = [
  { id: "home", label: "Overview", icon: "grid" }, { id: "activity", label: "Activity", icon: "list" }, { id: "cards", label: "Cards", icon: "card" },
  { id: "invest", label: "Invest", icon: "trend" }, { id: "plan", label: "Budget & plan", icon: "pie" }, { id: "ask", label: "Assistant", icon: "spark" },
];
/** Website top pills. */
const PILLS: { id: Tab; label: string }[] = [{ id: "home", label: "Overview" }, { id: "activity", label: "Activity" }, { id: "cards", label: "Wallets" }, { id: "settings", label: "Settings" }];
const ORDER: Tab[] = ["home", "activity", "plan", "invest", "cards", "ask", "settings"];
const tabFromHash = (): Tab => (ORDER.includes(location.hash.slice(1) as Tab) ? (location.hash.slice(1) as Tab) : "home");
const SWATCH: Record<string, string> = { ember: "#c2412a", plum: "#6b1f4f", graphite: "#2c2f33", ocean: "#0f5f8a", mint: "#1f8f74", sand: "#a8875a", "icici-student": "#6e1a12", "axis-privilege": "#141416" };

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [version, setVersion] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [txn, setTxn] = useState<Txn | "new" | null>(null);
  const [importing, setImporting] = useState<{ text?: string } | null>(null);
  const [account, setAccount] = useState<Account | "new" | null>(null);
  const [tour, setTour] = useState<{ mode: "first" | "replay"; start: number } | null>(null);
  const [setup, setSetup] = useState<"first" | "replay" | null>(null);
  // A new account goes through setup first, then (if they want it) the tour; both start by themselves
  // only until the account has finished or skipped them, and resume where they were left.
  useEffect(() => {
    if (!user || user.onboarded) return;
    if (!user.profile?.setupDone) setSetup((s) => s ?? "first");
    else setTour((t) => t ?? { mode: "first", start: Math.max(1, user.tourStep) });
  }, [user?.id]);
  // The account's accent colours the app and its home-screen icon on every device it signs in on.
  useEffect(() => { if (user) applyAccent(user.accent); }, [user?.accent]);
  const finishSetup = useCallback(({ tour: wantsTour, importNow }: { tour: boolean; importNow: boolean }) => {
    const firstRun = setup === "first";
    setSetup(null);
    goRef.current("home");
    if (wantsTour) setTimeout(() => setTour({ mode: firstRun ? "first" : "replay", start: 1 }), 350);
    else if (firstRun) api("/me", { method: "PATCH", body: { onboarded: true, tourStep: 0 } }).then((r) => setUser(r.user)).catch(() => {});
    if (importNow && !wantsTour) setTimeout(() => setImporting({}), 450);
  }, [setup]);

  useEffect(() => {
    api("/me").then((r) => setUser(r.user)).catch(() => setUser(null));
    const out = () => setUser(null), hash = () => goRef.current(tabFromHash());
    window.addEventListener("folio:signed-out", out);
    window.addEventListener("hashchange", hash);
    return () => { window.removeEventListener("folio:signed-out", out); window.removeEventListener("hashchange", hash); };
  }, []);

  // Text shared into the installed app from the phone's share sheet opens the importer.
  useEffect(() => {
    if (!user) return;
    const shared = new URLSearchParams(location.search).get("share_text");
    if (shared) { setImporting({ text: shared }); history.replaceState(null, "", location.pathname + location.hash); }
  }, [user]);

  useEffect(() => {
    if (!user) return;
    api("/accounts").then((r) => setAccounts(r.accounts)).catch(() => {});
    api("/categories").then((r) => setCategories(r.categories)).catch(() => {});
  }, [user?.id, version]);

  const refresh = useCallback(() => setVersion((v) => v + 1), []);
  /**
   * Page changes slide in the direction of travel (left/right along the tab order) and cross-fade,
   * using View Transitions so the old page animates out while the new one arrives.
   * Tapping the current tab scrolls to the top, as on iOS.
   */
  setCacheOwner(user?.id ?? null);
  const ambient = useBackground();
  const mainRef = useRef<HTMLElement>(null);
  // Until the first screen is ready, the launch loader stays up: logo, then the finished page — no empty page between.
  const [booted, setBooted] = useState(false);
  useScreenEntrance(mainRef, `${tab}:${user?.id ?? ""}`, () => setBooted(true));
  // Once the first screen is ready the launch screen fades away (the logo drifting up as it goes) while
  // the page cascades in beneath it; it is removed once the fade has finished.
  const [veilGone, setVeilGone] = useState(false);
  useEffect(() => { if (booted && !veilGone) { const t = setTimeout(() => setVeilGone(true), reducedMotion() ? 0 : 700); return () => clearTimeout(t); } }, [booted]);
  useEffect(() => { if (user === null) setBooted(true); }, [user]); // the sign-in screen has no data to wait for
  const veil = !veilGone && <div key="veil" className={`auth boot-veil ${booted ? "leaving" : ""}`} aria-busy={!booted}><LogoLoader size={72} /></div>;
  const tabRef = useRef(tab);
  tabRef.current = tab;
  const go = useCallback((t: Tab) => {
    if (location.hash.slice(1) !== t) history.pushState(null, "", `#${t}`);
    if (t === tabRef.current) { window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" }); return; }
    const forward = ORDER.indexOf(t) > ORDER.indexOf(tabRef.current);
    const swap = () => { flushSync(() => setTab(t)); window.scrollTo(0, 0); };
    const vt = (document as any).startViewTransition;
    if (!vt || reducedMotion()) return swap();
    const root = document.documentElement;
    root.dataset.nav = forward ? "forward" : "back";
    vt.call(document, swap).finished.finally(() => { delete root.dataset.nav; });
  }, []);
  const openImportRef = useRef(() => setImporting({}));
  const goRef = useRef(go);
  goRef.current = go;
  const ctx = useMemo(() => ({
    user: user!, setUser, version, refresh, accounts, categories, go, tab,
    startTour: () => setSetup("replay"),
    openTxn: setTxn, openImport: (text?: string) => setImporting({ text }), openAccount: setAccount,
  }), [user, version, refresh, accounts, categories, go, tab]);

  if (user === undefined) return <>{veil}{null}</>;
  if (!user) return <><Auth onDone={(u) => { setUser(u); go("home"); }} />{veil}<ToastHost /></>;

  const Screen = { home: Home, activity: Activity, plan: Plan, invest: Invest, ask: Assistant, cards: Cards, settings: Settings }[tab];
  const search = (q: string) => { handOff("q", q); go("activity"); };
  return (<>{veil}
    <Ctx.Provider value={ctx}>
      <MotionConfig reducedMotion="user" transition={{ type: "spring", bounce: 0, duration: 0.42 }}>
      <Mesh still={!ambient} />
      <div className="app">
        <nav className="sidebar" aria-label="Main">
          <div className="brand"><LogoMark size={30} />Folio</div>
          <form className="side-search" role="search" onSubmit={(e) => { e.preventDefault(); const q = new FormData(e.currentTarget).get("q"); search(String(q ?? "")); }}>
            <Icon name="search" /><input name="q" type="search" placeholder="Search transactions" aria-label="Search transactions" style={{ border: 0, outline: 0, background: "none", minWidth: 0, flex: 1, font: "inherit", color: "var(--label)" }} /><kbd aria-hidden="true">↵</kbd>
          </form>
          {SIDE.map((t) => <button key={t.id} className="side-link" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>{tab === t.id && <motion.span layoutId="side-pill" className="side-pill" aria-hidden="true" />}<Icon name={t.icon} /><span>{t.label}</span></button>)}
          {accounts.length > 0 && <div className="side-label">Accounts</div>}
          {accounts.slice(0, 6).map((a) => (
            <button key={a.id} className="side-acct" onClick={() => setAccount(a)}>
              <span className="sw" style={{ background: SWATCH[a.theme] ?? "var(--teal-700)" }} />
              <span style={{ minWidth: 0 }}><b className="truncate">{a.name}</b><small>{a.last4 ? `•• ${a.last4} · ` : ""}{a.currency}</small></span>
            </button>
          ))}
          <button className="side-acct" onClick={() => setAccount("new")}><span className="sw" style={{ display: "grid", placeItems: "center", background: "var(--fill)" }}><Icon name="plus" width={14} height={14} /></span><span><b>Add account</b></span></button>
          <div style={{ flex: 1, minHeight: 16 }} />
          <button className="side-link" aria-current={tab === "settings" ? "page" : undefined} onClick={() => go("settings")}>{tab === "settings" && <motion.span layoutId="side-pill" className="side-pill" aria-hidden="true" />}<Icon name="user" /><span>Profile & settings</span></button>
        </nav>
        <main className="main" data-section={tab} ref={mainRef}>
          <div className="desk-top desk-only">
            <nav className="top-pills" aria-label="Sections">
              {PILLS.map((p) => <button key={p.id} aria-current={tab === p.id ? "page" : undefined} onClick={() => go(p.id)}>{tab === p.id && <motion.span layoutId="top-knob" className="knob" aria-hidden="true" />}<span>{p.label}</span></button>)}
            </nav>
            <div className="desk-actions">
              <button className="btn gray" onClick={() => openImportRef.current()}><Icon name="tray" width={18} height={18} />Import</button>
              <button className="btn primary" onClick={() => setTxn("new")}><Icon name="plus" width={18} height={18} />Add transaction</button>
            </div>
          </div>
          <Screen key={tab} />
        </main>
        <nav className="tabbar" aria-label="Main">
          {TABS.map((t) => <button key={t.id} className="tab" aria-current={tab === t.id ? "page" : undefined} onClick={() => go(t.id)}>{tab === t.id && <motion.span layoutId="tab-pill" className="tab-pill" aria-hidden="true" />}<Icon name={t.icon} /><span>{t.label}</span></button>)}
        </nav>
        {/* Progressive blur where content meets the screen edges and the floating tab bar. */}
        <div className="edge-blur top" aria-hidden="true"><i /><i /><i /><i /></div>
        <div className="edge-blur bottom" aria-hidden="true"><i /><i /><i /><i /></div>
      </div>
      {txn && <TxnSheet txn={txn} onClose={() => setTxn(null)} />}
      {importing && <ImportSheet initialText={importing.text} onClose={() => setImporting(null)} />}
      {account && <AccountSheet account={account} onClose={() => setAccount(null)} />}
      {tour && <Tour mode={tour.mode} start={tour.start} onClose={() => setTour(null)} />}
      {setup && <Setup mode={setup} onFinish={finishSetup} />}
      <ConfirmHost />
      <ToastHost />
      </MotionConfig>
    </Ctx.Provider>
  </>);
}
