import { startTransition, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ComponentType } from "react";
import { flushSync } from "react-dom";
import { fromCopy, saved, WHO } from "./saved.ts";
import { api, type Account, type Category, type Txn, type User } from "./api.ts";
import { Ctx, type Tab } from "./ctx.ts";
import { Icon } from "./ui/Icon.tsx";
import { LogoMark } from "./ui/Logo.tsx";
import { BootSplash } from "./ui/Boot.tsx";
import { reducedMotion } from "./ui/spring.ts";
import { ConfirmHost, setCacheOwner, toast, ToastHost, useBackCloses, useMedia } from "./ui/kit.tsx";
import { syncPush } from "./ui/push.ts";
import { haptic } from "./ui/haptics.ts";
import { Sky } from "./ui/Sky.tsx";
import { Flag, currencyName } from "./ui/parts.tsx";
import { handOff, useHideAmounts, usePref } from "./ui/prefs.ts";
import { applyIntro } from "./screens/intro.ts";
import { Home } from "./screens/Home.tsx";
import { useLiquidGlass } from "./ui/glare.ts";
import { later } from "./ui/later.ts";
import { Catch } from "./ui/Catch.tsx";
import type { Adding } from "./screens/AddSheet.tsx";
import { keepNewest } from "./ui/newest.ts";
import { newsWasSeen } from "./ui/newsSeen.ts";
import { monthSeen, monthWasSeen } from "./ui/monthSeen.ts";
import { shiftMonth, todayIso } from "./format.ts";
import type { MonthEnd } from "../server/services/monthEnd.ts";
import type { News } from "../shared/releases.ts";
import { bringGlass, lazyGlass } from "./ui/calm.ts";
import { Avatar } from "./ui/controls.tsx";
import { TxnActionsHost } from "./ui/txnActions.tsx";

/* Screens and sheets other than Home load on demand (and are fetched in the background after launch).
 * Home stays in the first download, so the app appears as fast as possible. */
/** A screen that uses the animation library brings it along. */
const withMotion = <P extends object>(load: () => Promise<ComponentType<P>>) => later<P>(async () => {
  const [C, { MotionScope }] = await Promise.all([load(), import("./ui/MotionScope.tsx")]);
  return (p: P) => <MotionScope><C {...p} /></MotionScope>;
});
/* Onboarding, before and after there is an account. main.tsx starts downloading it at launch for whoever isn't signed in. */
const Onboarding = later(() => import("./screens/Onboarding.tsx").then((m) => m.Onboarding));
const Tour = withMotion(() => import("./screens/Tour.tsx").then((m) => m.Tour));
const Activity = withMotion(() => import("./screens/Activity.tsx").then((m) => m.Activity));
const Plan = withMotion(() => import("./screens/Plan.tsx").then((m) => m.Plan));
const Invest = withMotion(() => import("./screens/Invest.tsx").then((m) => m.Invest));
const Statements = withMotion(() => import("./screens/Statements.tsx").then((m) => m.Statements));
const Settings = later(() => import("./screens/Settings.tsx").then((m) => m.Settings));
const Cards = later(() => import("./screens/Cards.tsx").then((m) => m.Cards));
const CardDesign = later(() => import("./screens/CardDesign.tsx").then((m) => m.CardDesign));
const AccountSheet = later(() => import("./screens/sheets.tsx").then((m) => m.AccountSheet));
const ImportSheet = later(() => import("./screens/sheets.tsx").then((m) => m.ImportSheet));
const AddSheet = later(() => import("./screens/AddSheet.tsx").then((m) => m.AddSheet));
const Lesson = withMotion(() => import("./screens/Lesson.tsx").then((m) => m.Lesson));
const WhatsNew = later(() => import("./ui/WhatsNew.tsx").then((m) => m.default));
const MonthCard = later(() => import("./ui/MonthCard.tsx").then((m) => m.default));
const Ahead = later(() => import("./screens/Ahead.tsx").then((m) => m.Ahead));
import type { SplitOf } from "./screens/Split.tsx";
const Friends = later(() => import("./screens/Friends.tsx").then((m) => m.Friends));
const Split = later(() => import("./screens/Split.tsx").then((m) => m.Split));
const Market = later(() => import("./screens/Market.tsx").then((m) => m.Market));
const GlassTabs = lazyGlass(() => import("./ui/GlassTabs.tsx").then((m) => m.default));
export const Bell = lazyGlass(() => import("./screens/Bell.tsx").then((m) => m.default));
export const SafeHow = lazyGlass(() => import("./screens/SafeHow.tsx").then((m) => m.default));
const GlassNews = later(() => import("./ui/GlassNews.tsx").then((m) => m.default));
const AddPopover = lazyGlass(() => import("./screens/AddSheet.tsx").then((m) => m.default));
const LiquidPill = later(() => import("./ui/Liquid.tsx").then((m) => m.LiquidPill));
const TxnSheet = later(() => import("./screens/sheets.tsx").then((m) => m.TxnSheet));
const CardSheet = later(() => import("./screens/CardSheet.tsx").then((m) => m.CardSheet));
const CardFlip = later(() => import("./screens/CardFlip.tsx").then((m) => m.CardFlip));
/** Fetches the other screens' code once the app is idle, so moving between them never waits. */
const preloadScreens = async () => {
  const quiet = () => new Promise<void>((r) => { const idle = (window as any).requestIdleCallback; if (idle) idle(() => r(), { timeout: 1500 }); else setTimeout(r, 120); });
  // One at a time, in the gaps, so a tap in the first seconds never waits behind them.
  for (const f of [() => import("./screens/Activity.tsx"), () => import("./screens/Cards.tsx"), () => import("./screens/sheets.tsx"), () => import("./screens/AddSheet.tsx"), () => import("./screens/CardSheet.tsx"), () => import("./screens/CardFlip.tsx"), () => import("./screens/Invest.tsx"), () => import("./screens/Plan.tsx"), () => import("./screens/Settings.tsx"), () => import("./screens/Statements.tsx"), () => import("./screens/Search.tsx"), () => import("./ui/TxnPopups.tsx"), () => import("./screens/Market.tsx"), () => import("./screens/Friends.tsx"), () => import("./screens/Split.tsx"), () => import("./ui/GlassTabs.tsx"), () => import("./screens/Bell.tsx"), () => import("./ui/PillMenu.tsx"), () => import("./ui/MotionScope.tsx")]) { await f().catch(() => {}); await quiet(); }
};

const ORDER: Tab[] = ["home", "activity", "plan", "invest", "cards", "statements", "settings", "market", "ahead", "friends"];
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
const SCREENS = { home: Home, activity: Activity, plan: Plan, invest: Invest, statements: Statements, cards: Cards, settings: Settings, market: Market, ahead: Ahead, friends: Friends };
/** Phone tab bar, most used first. Icons only; each is named for screen readers. Cards open from Home, Profile is the avatar there, and adding is the + beside the bar. */
const TABS: { id: Tab; label: string; icon: string }[] = [
  { id: "home", label: "Home", icon: "home" }, { id: "activity", label: "Activity", icon: "list" }, { id: "plan", label: "Budget", icon: "pie" }, { id: "invest", label: "Invest", icon: "trend" },
];
/** Screens reached from a tab keep that tab lit. */
const UNDER: Partial<Record<Tab, Tab>> = { statements: "activity", market: "invest", settings: "home", cards: "home", ahead: "home", friends: "home" };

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
  const [user, setUser] = useState<User | null | undefined>(() => saved("/me")?.user);
  const signedIn = useRef(false); signedIn.current = !!user;
  const [tab, setTab] = useState<Tab>(tabFromHash);
  useEffect(() => { document.documentElement.dataset.at = tab; }, [tab]);
  const [lit, setLit] = useState<Tab>(tabFromHash);
  const [mainItem, setMainItem] = useState<string | null>(null); // which sidebar entry opened Activity
  const [version, setVersion] = useState(0);
  const [accounts, setAccounts] = useState<Account[]>(() => saved("/accounts")?.accounts ?? []);
  const [categories, setCategories] = useState<Category[]>(() => saved("/categories")?.categories ?? []);
  const [txn, setTxn] = useState<{ t: Txn; edit: boolean } | null>(null);
  const [adding, setAdding] = useState<Adding | null>(null);
  const [lesson, setLesson] = useState(false);
  // Setting up covers the app; it is uncovered by the setup's own last move (or here, should that never come).
  const [setup, setSetup] = useState(false);
  useLayoutEffect(() => { document.documentElement.classList.toggle("setup-open", setup); return () => document.documentElement.classList.remove("setup-open"); }, [setup]);
  const newHere = useRef(false); if (setup) newHere.current = true; // enough to take in for one visit
  const [tour, setTour] = useState<{ mode: "first" | "replay"; start: number } | null>(null);
  // Glass is drawn by the graphics chip and takes a moment to prepare: it waits until Home is up and quiet.
  const [settled, setSettled] = useState(false);
  useEffect(() => {
    if (!user) { setSettled(false); return; }
    if (setup || tour) return; // nothing heavy while they are being shown around
    let idle = 0;
    const t = setTimeout(() => { const f = () => { bringGlass(); setSettled(true); }; const r = (window as any).requestIdleCallback; if (r) idle = r(f, { timeout: 3000 }); else f(); }, 1800);
    return () => { clearTimeout(t); if (idle) (window as any).cancelIdleCallback?.(idle); };
  }, [user?.id, setup, !!tour]);
  const phone = useMedia("(max-width: 899px)"), flips = useMedia("(max-width: 699px)"); // where windows are sheets, a card turns over
  const [card, setCard] = useState<Account | null>(null);
  const [importing, setImporting] = useState<{ text?: string } | null>(null);
  const [account, setAccount] = useState<Account | "new" | null>(null);
  const [design, setDesign] = useState(false);
  const [split, setSplit] = useState<SplitOf | null>(null);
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
  useLayoutEffect(() => {
    if (!user || user.onboarded) return;
    if (!user.profile?.setupDone) setSetup(true);
    else setTour((t) => t ?? { mode: "first", start: Math.max(1, user.tourStep) });
  }, [user?.id]);
  // Home is drawn again with the answers while it is still covered; then the folder lands on it and the short tour starts.
  const landing = useCallback(() => { if (tabRef.current !== "home") goRef.current("home"); setVersion((v) => v + 1); }, []);
  const landed = useCallback(() => { setSetup(false); setTimeout(() => setTour({ mode: "first", start: 1 }), 650); }, []);

  useEffect(() => {
    api("/me").then((r) => applyIntro(r.user)).then((u) => setUser((old) => (old && JSON.stringify(old) === JSON.stringify(u) ? old : u)))
      .catch((e) => setUser((old) => (e?.status === 0 && old ? old : null))); // no connection: the saved Home stays up
    const out = () => setUser(null), hash = () => {
      // A reset link opened in a tab that is already on Folio.
      if (/^#reset\?/.test(location.hash)) { location.reload(); return; }
      if (signedIn.current) goRef.current(tabFromHash());
    };
    window.addEventListener("folio:signed-out", out);
    window.addEventListener("hashchange", hash);
    return () => { window.removeEventListener("folio:signed-out", out); window.removeEventListener("hashchange", hash); };
  }, []);
  const [news, setNews] = useState<News | null>(null);
  const [month, setMonth] = useState<{ m: MonthEnd; first: boolean } | null>(null);
  // Fetched and drawn before it shows, so the card never arrives blank.
  const showMonth = useCallback(async (of: string, first: boolean) => {
    const [{ monthEnd: m }, card] = await Promise.all([api<{ monthEnd: MonthEnd | null }>(`/month-end?month=${of}`), import("./ui/MonthCard.tsx")]);
    if (!m) return null;
    await card.readyMonth(of); return () => setMonth({ m, first });
  }, []);
  const openMonth = useCallback((of: string) => { showMonth(of, false).then((show) => (show ? show() : toast("Nothing was spent that month")), () => toast("Couldn’t open it. Try again.")); }, []);
  // The three gestures, once, on a phone: after setup and the tour, when nothing else is open.
  const busy = !!(setup || tour || txn || adding || importing || account || design || card || split || month);
  useEffect(() => {
    if (!user?.onboarded || newHere.current || user.profile?.gesturesSeen || busy || news || !matchMedia("(pointer: coarse) and (max-width: 899px)").matches) return;
    const t = setTimeout(() => setLesson(true), 1400);
    return () => clearTimeout(t);
  }, [user?.id, user?.onboarded, user?.profile?.gesturesSeen, busy, news]);
  // Last month's card, the first time Folio is open on this device in a new month; coming back to an open Folio counts.
  // What's new waits for the next visit then: one thing at a time.
  const last = shiftMonth(todayIso().slice(0, 7), -1), monthDue = !!user?.onboarded && !monthWasSeen(user.id, last);
  const [monthAsked, setMonthAsked] = useState(""), monthCame = useRef(false), quiet = useRef(true); quiet.current = !busy && !lesson && !news;
  useEffect(() => {
    if (!monthDue || newHere.current || monthAsked === last || busy || lesson || news || !settled) return;
    let on = true; const id = user!.id;
    showMonth(last, true).then((show) => {
      if (!on || !quiet.current) return;
      monthSeen(id, last); if (show) { monthCame.current = true; show(); }
      setMonthAsked(last);
    }, () => { if (on) setMonthAsked(last); }); // no connection: the next visit
    return () => { on = false; };
  }, [user?.id, monthDue, last, monthAsked, busy, lesson, news, settled, version]);
  // What changed since they were last here, once, when Folio is up and nothing else is open.
  useEffect(() => {
    if (!user?.onboarded || !user.news || newsWasSeen(user.id, user.news.id) || news || busy || lesson || !settled || monthCame.current || (monthDue && monthAsked !== last)) return;
    const n = user.news, t = setTimeout(() => setNews(n), 500);
    return () => clearTimeout(t);
  }, [user?.id, user?.onboarded, user?.news?.id, busy, lesson, settled, monthDue, monthAsked, last]);
  // A newer Folio takes over by itself, but never while something is open or being typed.
  const free = useRef(true); free.current = !!user?.onboarded && !busy && !lesson && !news;
  useEffect(() => keepNewest(() => free.current && !document.activeElement?.matches("input, textarea") && !document.querySelector(".sheet, .rm, [data-glass-popup]")), []);
  useEffect(() => { const l = () => setLesson(true); addEventListener("folio:lesson", l); return () => removeEventListener("folio:lesson", l); }, []);
  // Text shared into the installed app from the phone's share sheet opens the importer.
  useEffect(() => {
    if (!user) return;
    const shared = new URLSearchParams(location.search).get("share_text");
    if (shared) { setImporting({ text: shared }); history.replaceState(null, "", location.pathname + location.hash); }
  }, [user]);
  // One person's things never stay for the next: cleared on signing out, and every other tab starts again when the person changes.
  const who = useRef<number | null>(null); who.current = user?.id ?? null;
  useEffect(() => {
    if (user === null) { setAccounts([]); setCategories([]); }
    if (user) try { localStorage.setItem(WHO, String(user.id)); } catch { /* storage off */ }
    const on = (e: StorageEvent) => { if (e.key === WHO && (localStorage.getItem(WHO) ?? "") !== String(who.current ?? "")) location.reload(); };
    addEventListener("storage", on); return () => removeEventListener("storage", on);
  }, [user?.id, user === null]);
  useEffect(() => {
    if (!user) return;
    let mine = true;
    api("/accounts").then((r) => mine && setAccounts((old) => (JSON.stringify(old) === JSON.stringify(r.accounts) ? old : r.accounts))).catch(() => {});
    api("/categories").then((r) => mine && setCategories((old) => (JSON.stringify(old) === JSON.stringify(r.categories) ? old : r.categories))).catch(() => {});
    return () => { mine = false; };
  }, [user?.id, version]);

  const fresh = useRef(Date.now());
  // Opened from the keyboard, a pop-up or menu takes the focus, so the next Tab moves inside it and not behind it.
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (e.key !== "Enter" && e.key !== " " && e.key !== "ContextMenu" && !(e.shiftKey && e.key === "F10")) return;
      const from = document.activeElement; if (from?.matches("input, textarea")) return;
      setTimeout(() => {
        const now = document.activeElement;
        if (now && now !== from && now !== document.body) return; // it has gone somewhere by itself
        const open = [...document.querySelectorAll<HTMLElement>("[data-glass-popup], .add-pop, .rm")].filter((x) => x.offsetHeight > 0 && !x.contains(from)).pop();
        open?.querySelector<HTMLElement>('[role="menuitemradio"][aria-checked="true"], [role="option"][aria-selected="true"], [role="menuitem"], [role="menuitemradio"], [role="option"], button:not([disabled]), input, [tabindex="0"]')?.focus({ preventScroll: true });
      }, 380);
    };
    addEventListener("keydown", on); return () => removeEventListener("keydown", on);
  }, []);
  const refresh = useCallback(() => { fresh.current = Date.now(); setVersion((v) => v + 1); }, []);
  // Coming back to Folio, or back online, shows what other devices and shortcuts added meanwhile.
  useEffect(() => {
    if (!user) return;
    const back = () => { if (document.visibilityState === "visible" && navigator.onLine !== false && Date.now() - fresh.current > 15_000) refresh(); };
    const online = () => refresh();
    document.addEventListener("visibilitychange", back); addEventListener("focus", back); addEventListener("online", online);
    return () => { document.removeEventListener("visibilitychange", back); removeEventListener("focus", back); removeEventListener("online", online); };
  }, [user?.id]);
  // The + is a step the phone's Back undoes, like any other window.
  useBackCloses(!!adding, () => setAdding(null));
  // A card that was removed takes its window with it.
  useEffect(() => { if (card && !accounts.some((a) => a.id === card.id)) setCard(null); }, [accounts]);
  setCacheOwner(user?.id ?? null);
  // Launch: the logo shows until the account is known, then fades as the first screen rises in.
  // Opened from the copy on this device, there is nothing to wait for and so no logo.
  const veil = fromCopy ? null : <BootSplash key="boot" ready={user !== undefined} />;

  const tabRef = useRef(tab);
  tabRef.current = tab;
  const go = useCallback((t: Tab) => {
    setMainItem(null);
    if (location.hash.slice(1) !== t) history.pushState(null, "", `#${t}`);
    if (t === tabRef.current) { window.scrollTo({ top: 0, behavior: reducedMotion() ? "auto" : "smooth" }); return; }
    haptic("selection");
    document.documentElement.style.setProperty("--go", `${Math.sign(ORDER.indexOf(t) - ORDER.indexOf(tabRef.current)) * 26}px`); // the screen comes from the side it lives on
    setLit(t); // the bar answers at once
    startTransition(() => setTab(t)); // the screen follows without ever holding up the bar's motion; scrolled to the top after the new screen is in place (below), so the old one never jumps
  }, []);
  useLayoutEffect(() => { window.scrollTo(0, 0); }, [tab]);
  const goRef = useRef(go);
  goRef.current = go;
  const ctx = useMemo(() => ({
    user: user!, setUser, version, refresh, accounts, categories, go,
    startTour: () => { goRef.current("home"); setTimeout(() => setTour({ mode: "replay", start: 1 }), 350); },
    openTxn: (t: Txn | "new" | "new-income" | "new-transfer", how?: { edit?: boolean; copy?: boolean }) => {
      if (typeof t === "string") setAdding({ start: t === "new" ? "expense" : t === "new-income" ? "income" : "transfer" });
      else if (how?.copy) setAdding({ start: "expense", copy: t });
      else setTxn({ t, edit: !!how?.edit });
    },
    openImport: (text?: string) => setImporting({ text }), addExpense: (split?: boolean) => setAdding({ start: "expense", split }), openAccount: setAccount, openDesign: () => setDesign(true), openSplit: setSplit, openMonth, openCard: setCard,
  }), [user, version, refresh, accounts, categories, go]);

  // Opening something over the page (the +, a sheet) doesn't draw the page again: it only listens to what it uses.
  const [hidden] = useHideAmounts();
  const page = useMemo(() => { const Screen = SCREENS[tab]; return <Catch key={tab}><Screen /></Catch>; }, [tab, hidden]);

  if (user === undefined) return <><Sky />{veil}</>;
  if (!user) return <><Sky night />{veil}<Suspense fallback={null}><Onboarding onSignedIn={(u) => { applyIntro(u).then((v) => { const put = () => { setUser(v); go("home"); }; if (v.onboarded) void enter(put); else put(); }); }} /></Suspense><ToastHost /></>;

  const first = user.name.split(" ")[0];
  const openMain = (m: (typeof MAIN)[number]) => { if (m.type !== undefined) handOff("type", m.type); go(m.tab); setMainItem(m.id); };
  const activeMain = mainItem ?? MAIN.find((m) => m.tab === tab && m.type === undefined)?.id;
  const groups = [...new Set(accounts.map((a) => a.currency))].map((c) => ({ ccy: c, items: accounts.filter((a) => a.currency === c) }));
  const showCard = (a: Account) => { handOff("card", String(a.id)); go("cards"); };
  const search = (q: string) => { handOff("q", q); go("activity"); };

  // Holds the bar's place for the moment before the glass is ready.
  const standIn = <><div className="gt stand-in" role="group" aria-label="Main">{TABS.map((t) => <button key={t.id} aria-label={t.label} className={(UNDER[lit] ?? lit) === t.id ? "on" : ""} onClick={() => go(t.id)}><Icon name={t.icon} /></button>)}</div><button className="fab" aria-label="Add a transaction" onClick={() => { bringGlass(); setAdding({ start: "expense" }); }}><Icon name="plus" /></button></>;

  return (<>
    <Sky />
    {veil}
    <Ctx.Provider value={ctx}>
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
          {!phone && <Suspense fallback={null}><LiquidPill item=".side-link" className="side-lens" draggable={false} /></Suspense>}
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
              {!phone && <Suspense fallback={null}><LiquidPill item=".pill" /></Suspense>}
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
              <Suspense fallback={<span className="bell stand"><Icon name="bell" /></span>}><Bell version={version} /></Suspense>
              <button className="ava-btn" aria-label="Profile and settings" onClick={() => go("settings")}><Avatar name={first} src={user.avatar} /></button>
            </div>
          </header>
          <Suspense fallback={<div className="screen"><div className="skeleton" style={{ height: 320 }} /></div>}>{page}</Suspense>
        </main>

        <div className="dock">
          {phone && <Suspense fallback={standIn}>
            <GlassTabs tabs={TABS} current={UNDER[lit] ?? lit} exact={!UNDER[lit]} go={go} />
            <AddPopover adding={adding} setAdding={setAdding} />
          </Suspense>}
        </div>
      </div>
      <Suspense fallback={null}>
      {card && (flips ? <CardFlip key={card.id} account={accounts.find((a) => a.id === card.id) ?? card} onClose={() => setCard(null)} /> : <CardSheet account={accounts.find((a) => a.id === card.id) ?? card} onClose={() => setCard(null)} />)}
      {txn && <TxnSheet key={txn.t.id} txn={txn.t} edit={txn.edit} onClose={() => setTxn(null)} />}
      {adding && !phone && <AddSheet start={adding.start} copy={adding.copy} split={adding.split} onClose={() => setAdding(null)} />}
      {importing && <ImportSheet initialText={importing.text} onClose={() => setImporting(null)} />}
      {design && <CardDesign onClose={() => setDesign(false)} />}
      {split && <Split of={split} onClose={() => setSplit(null)} />}
      {account && <AccountSheet account={account} onClose={() => setAccount(null)} />}
      {tour && <Tour tab={tab} mode={tour.mode} start={tour.start} aside={!!(adding || txn || importing || account)} onClose={() => setTour(null)} />}
      {setup && <Onboarding app={{ user, accounts, setUser, refresh, onLand: landing, onFinish: landed }} />}
      {month && <MonthCard m={month.m} first={month.first} onClose={() => setMonth(null)} />}
      {news && <WhatsNew news={news} onClose={() => setNews(null)} />}
      {lesson && <Lesson onClose={() => setLesson(false)} />}
      </Suspense>
      {settled && <Suspense fallback={null}><GlassNews /></Suspense>}
      <TxnActionsHost refresh={refresh} />
      <ConfirmHost />
      <ToastHost />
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
