import { lazy, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { flushSync } from "react-dom";
import { api, type Account, type Category, type Txn, type User } from "./api.ts";
import { Ctx, type Tab } from "./ctx.ts";
import { Icon } from "./ui/Icon.tsx";
import { LogoMark } from "./ui/Logo.tsx";
import { BootSplash } from "./ui/Boot.tsx";
import { reducedMotion } from "./ui/spring.ts";
import { ConfirmHost, setCacheOwner, toast, ToastHost, useMedia } from "./ui/kit.tsx";
import { syncPush } from "./ui/push.ts";
import { haptic } from "./ui/haptics.ts";
import { Sky } from "./ui/Sky.tsx";
import { Flag, currencyName } from "./ui/parts.tsx";
import { handOff, usePref } from "./ui/prefs.ts";
import { initial } from "./format.ts";
import { applyIntro } from "./screens/intro.ts";
import { Home } from "./screens/Home.tsx";
import { LiquidPill, useLiquidGlass } from "./ui/Liquid.tsx";
import { FlingBlur } from "./ui/Fling.tsx";
import { MotionConfig } from "motion/react";
import { TxnActionsHost } from "./ui/txnActions.tsx";
import { setTapScreen, startTaps } from "./ui/taps.ts";
import { BellSheet, NewBell } from "./screens/Bell.tsx";

/* Screens and sheets other than Home load on demand (and are fetched in the background after launch).
 * Home stays in the first download, so the app appears as fast as possible. */
/* Onboarding: only for people who aren't signed in. main.tsx starts downloading it at launch for them. */
const Welcome = lazy(() => import("./screens/Welcome.tsx").then((m) => ({ default: m.Welcome })));
const Tour = lazy(() => import("./screens/Tour.tsx").then((m) => ({ default: m.Tour })));
const Setup = lazy(() => import("./screens/Setup.tsx").then((m) => ({ default: m.Setup })));
const Activity = lazy(() => import("./screens/Activity.tsx").then((m) => ({ default: m.Activity })));
const Plan = lazy(() => import("./screens/Plan.tsx").then((m) => ({ default: m.Plan })));
const Invest = lazy(() => import("./screens/Invest.tsx").then((m) => ({ default: m.Invest })));
const Statements = lazy(() => import("./screens/Statements.tsx").then((m) => ({ default: m.Statements })));
const Settings = lazy(() => import("./screens/Settings.tsx").then((m) => ({ default: m.Settings })));
const Cards = lazy(() => import("./screens/Cards.tsx").then((m) => ({ default: m.Cards })));
const AccountSheet = lazy(() => import("./screens/sheets.tsx").then((m) => ({ default: m.AccountSheet })));
const ImportSheet = lazy(() => import("./screens/sheets.tsx").then((m) => ({ default: m.ImportSheet })));
const AddSheet = lazy(() => import("./screens/AddSheet.tsx").then((m) => ({ default: m.AddSheet })));
const Lesson = lazy(() => import("./screens/Lesson.tsx").then((m) => ({ default: m.Lesson })));
const HeatMap = lazy(() => import("./screens/HeatMap.tsx").then((m) => ({ default: m.HeatMap })));
const Market = lazy(() => import("./screens/Market.tsx").then((m) => ({ default: m.Market })));
const GlassTabs = lazy(() => import("./ui/GlassTabs.tsx"));
const SearchSheet = lazy(() => import("./screens/SearchSheet.tsx").then((m) => ({ default: m.SearchSheet })));
const GlassNews = lazy(() => import("./ui/GlassNews.tsx"));
const TxnSheet = lazy(() => import("./screens/sheets.tsx").then((m) => ({ default: m.TxnSheet })));
const CardSheet = lazy(() => import("./screens/CardSheet.tsx").then((m) => ({ default: m.CardSheet })));
/** Fetches the other screens' code once the app is idle, so moving between them never waits. */
const preloadScreens = () => { for (const f of [() => import("./screens/Activity.tsx"), () => import("./screens/Cards.tsx"), () => import("./screens/sheets.tsx"), () => import("./screens/AddSheet.tsx"), () => import("./screens/CardSheet.tsx"), () => import("./screens/Invest.tsx"), () => import("./screens/Plan.tsx"), () => import("./screens/Settings.tsx"), () => import("./screens/Statements.tsx")]) f().catch(() => {}); };

const ORDER: Tab[] = ["home", "activity", "plan", "invest", "cards", "statements", "settings", "market"];
const tabFromHash = (): Tab => (ORDER.includes(location.hash.slice(1) as Tab) ? (location.hash.slice(1) as Tab) : "home");

/** Website sidebar, "Main" group (reference: Cash, Cards, Invest, Rewards, Transfers, Statements). */
const MAIN: { id: string; label: string; icon: string; tab: Tab; type?: string }[] = [
  { id: "cash", label: "Home", icon: "home", tab: "home" },
  { id: "transfers", label: "Transfers", icon: "swap", tab: "activity", type: "transfer" },
  { id: "cards", label: "Cards", icon: "card", tab: "cards" },
  { id: "invest", label: "Invest", icon: "trend", tab: "invest" },
  { id: "budget", label: "Budget", icon: "pie", tab: "plan" },
  { id: "statements", label: "Statements", icon: "doc", tab: "statements" },
];
/** Website top pills. */
const PILLS: { id: Tab; label: string; icon: string }[] = [
  { id: "home", label: "Overview", icon: "home" }, { id: "activity", label: "Activity", icon: "doc" }, { id: "cards", label: "Wallets", icon: "card" }, { id: "settings", label: "Settings", icon: "gear" },
];
/** Phone tab bar, most used first. Profile is the avatar at the top of Home; adding is the + beside the bar. */
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "home", label: "Home", icon: "home" }, { id: "activity", label: "Activity", icon: "list" }, { id: "plan", label: "Budget", icon: "pie" }, { id: "cards", label: "Cards", icon: "card" }, { id: "invest", label: "Invest", icon: "trend" },
];
/** Screens reached from a tab keep that tab lit. */
const UNDER: Partial<Record<Tab, Tab>> = { statements: "activity", market: "invest", settings: "home" };
type Adding = { start: "expense" | "income" | "transfer"; copy?: Txn };

/** Signing in is the one moment the whole page turns: a green glass wave carries Home in. Anywhere it can't play, Home just appears. */
async function enter(change: () => void) {
  let done = false;
  const once = () => { if (!done) { done = true; flushSync(change); } };
  try {
    const { sweepPage } = await import("@/components/liquid-glass/glass-sweep");
    if (!sweepPage({ at: { x: innerWidth / 2, y: innerHeight - 80 }, from: "bottom", colors: ["#0f5c42", "#2a9a6c", "#5fd6a0", "#c9f7de"], work: Promise.resolve(), change: once })) once();
    setTimeout(once, 2500); // never leave someone waiting on an animation
  } catch { once(); }
}

export function App() {
  const [user, setUser] = useState<User | null | undefined>(undefined);
  const [tab, setTab] = useState<Tab>(tabFromHash);
  const [mainItem, setMainItem] = useState<string | null>(null); // which sidebar entry opened Activity
  const [version, setVersion] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [txn, setTxn] = useState<{ t: Txn; edit: boolean } | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [bell, setBell] = useState(false);
  const [lesson, setLesson] = useState(false);
  const [heat, setHeat] = useState(false);
  const [searching, setSearching] = useState(false);
  // Glass is drawn by the graphics chip and takes a moment to prepare: it waits until Home is up and quiet.
  const phone = useMedia("(max-width: 899px)");
  const [settled, setSettled] = useState(false);
  const [plainBar, setPlainBar] = useState(() => { try { return Date.now() - Number(localStorage.getItem("folio-plain-glass") ?? 0) < 30 * 864e5; } catch { return false; } });
  useEffect(() => {
    if (!user) { setSettled(false); return; }
    let idle = 0;
    const t = setTimeout(() => { const f = () => setSettled(true); const r = (window as any).requestIdleCallback; if (r) idle = r(f, { timeout: 3000 }); else f(); }, 1800);
    return () => { clearTimeout(t); if (idle) (window as any).cancelIdleCallback?.(idle); };
  }, [user?.id]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k" && userRef.current) { e.preventDefault(); setSearching(true); } };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, []);
  const userRef = useRef(user); userRef.current = user;
  const [card, setCard] = useState<Account | null>(null);
  const [importing, setImporting] = useState<{ text?: string } | null>(null);
  const [account, setAccount] = useState<Account | "new" | null>(null);
  const [tour, setTour] = useState<{ mode: "first" | "replay"; start: number } | null>(null);
  const [setup, setSetup] = useState<"first" | "replay" | null>(null);
  const [wallets, setWallets] = useState(false);
  const [collapsed, setCollapsed] = usePref<"0" | "1">("folio-side", "0");
  const [acctOpen, setAcctOpen] = usePref<"0" | "1">("folio-side-accts", "1");
  useLiquidGlass();
  // Remember (on this device) whether someone is signed in, so the next launch can fetch their data early.
  // Notifications: re-register this device on each launch (so it can't silently drop off), and when a
  // push arrives while Folio is open, show it in the app with a haptic and fresh numbers.
  useEffect(() => { if (user) syncPush().catch(() => {}); }, [user?.id]);
  useEffect(() => {
    if (!("serviceWorker" in navigator)) return;
    const f = (e: MessageEvent) => {
      if (e.data?.type !== "folio-push") return;
      if (e.data.kind === "transactions") haptic("success");
      refresh();
      if (document.visibilityState === "visible") toast(e.data.body ? `${e.data.title} · ${e.data.body}` : e.data.title, undefined, 4500);
    };
    navigator.serviceWorker.addEventListener("message", f);
    return () => navigator.serviceWorker.removeEventListener("message", f);
  }, []);
  useEffect(() => { if (user === undefined) return; try { if (user) { localStorage.setItem("folio-signed-in", "1"); localStorage.setItem("folio-has-account", "1"); } else localStorage.removeItem("folio-signed-in"); } catch { /* storage off */ } }, [user?.id, user === null]);
  // After launch settles, quietly fetch the other screens' code so switching to them is instant.
  useEffect(() => {
    if (!user) return;
    const idle = (window as any).requestIdleCallback as ((f: () => void, o?: object) => number) | undefined;
    const t = idle ? idle(preloadScreens, { timeout: 4000 }) : window.setTimeout(preloadScreens, 2500);
    return () => { ((window as any).cancelIdleCallback ?? clearTimeout)(t); };
  }, [user?.id]);
  // Keyboard mode: things the arrow keys move change instantly (no animation) until the next pointer input.
  useEffect(() => {
    const root = document.documentElement;
    const key = (e: KeyboardEvent) => { if (e.key.startsWith("Arrow")) root.dataset.kbd = "1"; };
    const pointer = () => { delete root.dataset.kbd; };
    addEventListener("keydown", key, true); addEventListener("pointerdown", pointer, true);
    return () => { removeEventListener("keydown", key, true); removeEventListener("pointerdown", pointer, true); };
  }, []);

  // A new account goes through setup first, then (if they want it) the tour.
  useEffect(() => {
    if (!user || user.onboarded) return;
    if (!user.profile?.setupDone) setSetup((s) => s ?? "first");
    else setTour((t) => t ?? { mode: "first", start: Math.max(1, user.tourStep) });
  }, [user?.id]);
  const finishSetup = useCallback(({ tour: wantsTour, importNow }: { tour: boolean; importNow: boolean }) => {
    const firstRun = setup === "first";
    setSetup(null);
    goRef.current("home");
    if (wantsTour) setTimeout(() => setTour({ mode: firstRun ? "first" : "replay", start: 1 }), 350);
    else if (firstRun) api("/me", { method: "PATCH", body: { onboarded: true, tourStep: 0 } }).then((r) => setUser(r.user)).catch(() => {});
    if (importNow && !wantsTour) setTimeout(() => setImporting({}), 450);
  }, [setup]);

  useEffect(() => {
    api("/me").then((r) => applyIntro(r.user)).then(setUser).catch(() => setUser(null));
    const out = () => setUser(null), hash = () => goRef.current(tabFromHash());
    window.addEventListener("folio:signed-out", out);
    window.addEventListener("hashchange", hash);
    return () => { window.removeEventListener("folio:signed-out", out); window.removeEventListener("hashchange", hash); };
  }, []);
  // The three gestures, once, on a phone: after setup and the tour, when nothing else is open.
  const busy = !!(setup || tour || txn || adding || importing || account || card || bell || searching);
  useEffect(() => {
    if (!user?.onboarded || user.profile?.gesturesSeen || busy || !matchMedia("(pointer: coarse) and (max-width: 899px)").matches) return;
    const t = setTimeout(() => setLesson(true), 1400);
    return () => clearTimeout(t);
  }, [user?.id, user?.onboarded, user?.profile?.gesturesSeen, busy]);
  useEffect(() => (user ? startTaps() : undefined), [user?.id]);
  useEffect(() => { setTapScreen(tab); }, [tab]);
  useEffect(() => { const l = () => setLesson(true), m = () => setHeat(true); addEventListener("folio:lesson", l); addEventListener("folio:heat", m); return () => { removeEventListener("folio:lesson", l); removeEventListener("folio:heat", m); }; }, []);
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
  setCacheOwner(user?.id ?? null);
  // Launch: the logo shows until the account is known, then fades as the first screen rises in.
  const veil = <BootSplash key="boot" ready={user !== undefined} />;

  const tabRef = useRef(tab);
  tabRef.current = tab;
  const go = useCallback((t: Tab) => {
    setMainItem(null);
    if (location.hash.slice(1) !== t) history.pushState(null, "", `#${t}`);
    if (t === tabRef.current) { window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" }); return; }
    setTab(t); // scrolled to the top after the new screen is in place (below), so the old one never jumps
  }, []);
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [tab]);
  const goRef = useRef(go);
  goRef.current = go;
  const ctx = useMemo(() => ({
    user: user!, setUser, version, refresh, accounts, categories, go, tab,
    startTour: () => setSetup("replay"),
    openTxn: (t: Txn | "new" | "new-income" | "new-transfer", how?: { edit?: boolean; copy?: boolean }) => {
      if (typeof t === "string") setAdding({ start: t === "new" ? "expense" : t === "new-income" ? "income" : "transfer" });
      else if (how?.copy) setAdding({ start: "expense", copy: t });
      else setTxn({ t, edit: !!how?.edit });
    },
    openBell: () => setBell(true), openSearch: () => setSearching(true), openImport: (text?: string) => setImporting({ text }), addExpense: () => setAdding({ start: "expense" }), openAccount: setAccount, openCard: setCard,
  }), [user, version, refresh, accounts, categories, go, tab]);

  if (user === undefined) return <><Sky />{veil}</>;
  if (!user) return <><Sky night />{veil}<Suspense fallback={null}><Welcome onDone={(u) => { applyIntro(u).then((v) => enter(() => { setUser(v); go("home"); })); }} /></Suspense><ToastHost /></>;

  const Screen = { home: Home, activity: Activity, plan: Plan, invest: Invest, statements: Statements, cards: Cards, settings: Settings, market: Market }[tab];
  const first = user.name.split(" ")[0];
  const openMain = (m: (typeof MAIN)[number]) => { if (m.type !== undefined) handOff("type", m.type); go(m.tab); setMainItem(m.id); };
  const activeMain = mainItem ?? MAIN.find((m) => m.tab === tab && m.type === undefined)?.id;
  const groups = [...new Set(accounts.map((a) => a.currency))].map((c) => ({ ccy: c, items: accounts.filter((a) => a.currency === c) }));
  const showCard = (a: Account) => { handOff("card", String(a.id)); go("cards"); };
  const search = (q: string) => { handOff("q", q); go("activity"); };

  const plainTabs = (
    <nav className="tabbar" aria-label="Main">
      <LiquidPill item=".tab" />
      {TABS.map((t) => (
        <button key={t.id} className="tab" data-tap={`tab-${t.id}`} aria-current={(UNDER[tab] ?? tab) === t.id ? "page" : undefined} onClick={() => go(t.id)}>
          <Icon name={t.icon} /><span>{t.label}</span>
        </button>
      ))}
    </nav>
  );

  return (<>
    <Sky />
    {veil}
    <FlingBlur />
    <Ctx.Provider value={ctx}>
      <MotionConfig reducedMotion="user" transition={{ type: "spring", bounce: 0, duration: 0.28 }}>
      <div className={`app ${collapsed === "1" ? "side-collapsed" : ""}`}>
        <nav className="side d-only" aria-label="Main">
          <div className="side-top">
            <span className="brand"><LogoMark size={26} /><b>Folio</b></span>
            <button className="icon-btn" aria-label={collapsed === "1" ? "Expand sidebar" : "Collapse sidebar"} aria-pressed={collapsed === "1"} onClick={() => setCollapsed(collapsed === "1" ? "0" : "1")}><Icon name="sidebar" /></button>
          </div>
          <form className="side-search" role="search" onSubmit={(e) => { e.preventDefault(); search(String(new FormData(e.currentTarget).get("q") ?? "")); }}>
            <Icon name="search" /><input name="q" type="search" placeholder="Search…" aria-label="Search transactions" />
          </form>
          <div className="side-label"><span>Main</span></div>
          <div className="side-main">
          <LiquidPill item=".side-link" className="side-lens" draggable={false} />
          {MAIN.map((m) => (
            <button key={m.id} className="side-link" aria-current={activeMain === m.id ? "page" : undefined} onClick={() => openMain(m)} title={m.label}>
              <Icon name={m.icon} /><span>{m.label}</span>
            </button>
          ))}
          </div>
          <div className="side-sep" />
          <div className="side-label"><span>Accounts</span><button aria-label="Show accounts" aria-expanded={acctOpen === "1"} onClick={() => setAcctOpen(acctOpen === "1" ? "0" : "1")}><Icon name="chevUp" /></button></div>
          {acctOpen === "1" && groups.map((g) => (
            <div className="acct-group" key={g.ccy}>
              <div className="acct-head"><Flag ccy={g.ccy} /><span>{currencyName(g.ccy)}</span></div>
              <div className="acct-tree">
                {g.items.map((a) => <button key={a.id} className="acct-item" onClick={() => showCard(a)} title={a.name}><Icon name={a.kind === "wallet" || a.kind === "cash" ? "wallet" : "card"} /><span className="truncate">{a.name}</span></button>)}
                <button className="acct-item add" onClick={() => setAccount("new")}><Icon name="plus" /><span>Add Card</span></button>
              </div>
            </div>
          ))}
          {acctOpen === "1" && groups.length === 0 && <button className="acct-item add" onClick={() => setAccount("new")}><Icon name="plus" /><span>Add an account</span></button>}
          <div style={{ flex: 1, minHeight: 16 }} />
        </nav>

        <main className="main">
          <header className="topbar d-only">
            <nav className="pills" aria-label="Sections">
              <LiquidPill item=".pill" />
              {PILLS.map((p) => p.id === "cards" ? (
                <div key={p.id} style={{ position: "relative" }}>
                  <button className="pill" aria-current={tab === "cards" ? "page" : undefined} aria-haspopup="menu" aria-expanded={wallets} onClick={() => setWallets((w) => !w)}>
                    <span className="pi"><Icon name={p.icon} /></span>{p.label}<Icon name="chevDown" className="caret" />
                  </button>
                  {wallets && <WalletMenu accounts={accounts} onClose={() => setWallets(false)} onAll={() => { setWallets(false); go("cards"); }} onPick={(a) => { setWallets(false); showCard(a); }} onAdd={() => { setWallets(false); setAccount("new"); }} />}
                </div>
              ) : (
                <button key={p.id} className="pill" aria-current={tab === p.id && !(p.id === "activity" && mainItem) ? "page" : undefined} onClick={() => go(p.id)}>
                  <span className="pi"><Icon name={p.icon} /></span>{p.label}
                </button>
              ))}
            </nav>
            <div className="top-icons">
              <NewBell version={version} />
              <button className="avatar" aria-label="Profile and settings" onClick={() => go("settings")}>{initial(first)}</button>
            </div>
          </header>
          <Suspense fallback={<div className="screen"><div className="skeleton" style={{ height: 320 }} /></div>}><Screen key={tab} /></Suspense>
        </main>

        <div className="dock">
          {settled && phone && !plainBar ? <Suspense fallback={plainTabs}><GlassTabs tabs={TABS} current={UNDER[tab] ?? tab} exact={!UNDER[tab]} go={go} onSlow={() => setPlainBar(true)} /></Suspense> : plainTabs}
          <button className="fab" data-tap="add" data-tour="add" aria-label="Add a transaction" onClick={() => setAdding({ start: "expense" })}><Icon name="plus" /></button>
        </div>
      </div>
      <Suspense fallback={null}>
      {card && <CardSheet account={accounts.find((a) => a.id === card.id) ?? card} onClose={() => setCard(null)} />}
      {searching && <SearchSheet onClose={() => setSearching(false)} />}
      {bell && <BellSheet onClose={() => setBell(false)} />}
      {txn && <TxnSheet key={txn.t.id} txn={txn.t} edit={txn.edit} onClose={() => setTxn(null)} />}
      {adding && <AddSheet start={adding.start} copy={adding.copy} onClose={() => setAdding(null)} />}
      {importing && <ImportSheet initialText={importing.text} onClose={() => setImporting(null)} />}
      {account && <AccountSheet account={account} onClose={() => setAccount(null)} />}
      {tour && <Tour mode={tour.mode} start={tour.start} onClose={() => setTour(null)} />}
      {setup && <Setup mode={setup} onFinish={finishSetup} />}
      {lesson && <Lesson onClose={() => setLesson(false)} />}
      {heat && user.owner && <HeatMap onClose={() => setHeat(false)} />}
      </Suspense>
      {settled && <Suspense fallback={null}><GlassNews /></Suspense>}
      <TxnActionsHost />
      <ConfirmHost />
      <ToastHost />
      </MotionConfig>
    </Ctx.Provider>
  </>);
}

function WalletMenu({ accounts, onClose, onAll, onPick, onAdd }: { accounts: Account[]; onClose: () => void; onAll: () => void; onPick: (a: Account) => void; onAdd: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const off = (e: PointerEvent) => { if (!ref.current?.contains(e.target as Node) && !(e.target as HTMLElement).closest("[aria-haspopup]")) onClose(); };
    const key = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("pointerdown", off); document.addEventListener("keydown", key);
    return () => { document.removeEventListener("pointerdown", off); document.removeEventListener("keydown", key); };
  }, [onClose]);
  return (
    <div className="menu" role="menu" ref={ref}>
      <button role="menuitem" onClick={onAll}><Icon name="card" width={18} height={18} />All wallets</button>
      {accounts.map((a) => <button key={a.id} role="menuitem" onClick={() => onPick(a)}><Flag ccy={a.currency} size={22} /><span className="truncate">{a.name}</span><small>{a.last4 ? `•• ${a.last4}` : a.currency}</small></button>)}
      <button role="menuitem" onClick={onAdd}><Icon name="plus" width={18} height={18} />Add an account</button>
    </div>
  );
}
