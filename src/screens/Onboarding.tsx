/**
 * Starting with Folio. One question ("What matters most?") decides the rest: what they make, what is set up, what Home says
 * and which tips they get. Everything is shown moving, on black, with the folder from Home in the middle.
 *
 *   before an account:  welcome → matter → detail → sign in
 *   after it:           (matter → detail, if they came in another way) → pay → link → wait → works → load → Home
 *
 *   follow my shares    skips everything about payments
 *   mostly cash         skips connecting
 *   bank texts, not on an iPhone   paste one instead of link and wait
 *   "Not now"           goes on to Home, where "Getting started" keeps what's left
 *
 * The answers live on the device until there is an account (intro.ts). At the end the folder glides to its place on Home.
 */
import "../welcome.css";
import { useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { flushSync } from "react-dom";
import type { Focus, Pay } from "../../shared/focus.ts";
import { FOCUSES, MAX_PLACES } from "../../shared/focus.ts";
import { CURRENCIES } from "../../shared/money.ts";
import { api, type Account, type Txn, type User } from "../api.ts";
import { formatMoney } from "../format.ts";
import { bringGlass } from "../ui/calm.ts";
import { Btn, Slider } from "../ui/controls.tsx";
import { haptic } from "../ui/haptics.ts";
import { Icon } from "../ui/Icon.tsx";
import { confirmAction, toast } from "../ui/kit.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { reducedMotion } from "../ui/spring.ts";
import { WalletCard } from "../ui/WalletCard.tsx";
import { NAME, usePreset } from "./Automation.tsx";
import { applyIntro, readIntro, writeIntro, type Intro } from "./intro.ts";
import { HowToScene, howTo, Steps } from "./onboarding/HowTo.tsx";
import { Cap, Foot, Pick, Top } from "./onboarding/parts.tsx";
import { Backdrop, CARD_LOOKS, FolderScene, GOALS, guessCurrency, money, myCard, PATHS, PAYMENTS, range, Scene, SHARES, shareName, ShopLogo, shopsFor, TickDot, at as delay } from "./onboarding/pieces.tsx";
import { BudgetScene, CardScene, FirstPayment, FocusFilm, GoalScene, IntoFolder, Listening, LockScene, PayFilm, PlacesScene, ShareScene } from "./onboarding/scenes.tsx";
import { SignIn, type Mode } from "./onboarding/SignIn.tsx";

type Step = "welcome" | "matter" | "detail" | "sign" | "pay" | "link" | "wait" | "paste" | "works" | "load";
const IPHONE = typeof navigator !== "undefined" && (/iPhone|iPad|iPod/.test(navigator.userAgent) || (/Mac/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));
const ANDROID = typeof navigator !== "undefined" && /Android/.test(navigator.userAgent);
const flow = (focus: Focus, pay: Pay): Step[] => ["welcome", "matter", "detail", "sign", ...(focus === "invest" ? [] : ["pay" as const, ...(pay === "cash" ? [] : pay === "text" && !IPHONE ? ["paste" as const, "works" as const] : ["link" as const, "wait" as const, "works" as const])]), "load"];
const kept = { get: (k: string) => { try { return localStorage.getItem(k); } catch { return null; } }, set: (k: string, v: string | null) => { try { if (v == null) localStorage.removeItem(k); else localStorage.setItem(k, v); } catch { /* storage off */ } } };
const BASE = "folio-ob-before", ADDED = "folio-ob-added"; // how many automatic payments there were before, and that the shortcut is in

interface App { user: User; accounts: Account[]; setUser: (u: User) => void; refresh: () => void; onLand: () => void; onFinish: () => void }
type Draft = Required<Omit<Intro, "ready">>;
const fresh = (currency: string): Draft => ({ focus: "track", currency, budget: range(currency, "budget").start, goal: { kind: "trip", amount: range(currency, "save").start }, places: [], shares: [SHARES[0][1]], card: { bank: "", last4: "", theme: CARD_LOOKS[0].theme } });

export function Onboarding({ onSignedIn, app }: { onSignedIn?: (u: User) => void; app?: App }) {
  const user = app?.user, hash = location.hash.slice(1), back0 = !app && kept.get("folio-has-account") === "1";
  const [a, setA] = useState<Draft>(() => { const old = readIntro(), c = user?.baseCurrency ?? old?.currency ?? guessCurrency(); return { ...fresh(c), ...old, currency: c, ...(user?.profile.focus ? { focus: user.profile.focus, places: user.profile.places ?? [] } : {}) }; });
  const [pay, setPay] = useState<Pay>(user?.profile.pay ?? (ANDROID ? "text" : "apple"));
  const known = !!user?.profile.focus;
  const [step, setStep] = useState<Step>(() => {
    if (!app) return /^(signup|reset)/.test(hash) || back0 ? "sign" : "welcome";
    if (!known) return "matter";
    const s = user!.profile.setupStep ?? 0, f = flow(a.focus, user!.profile.pay ?? "apple");
    return s >= 3 && f.includes("wait") ? "wait" : s === 2 && f.includes("link") ? "link" : f.includes("pay") ? "pay" : "load";
  });
  const [mode, setMode] = useState<Mode>(back0 || hash.startsWith("reset") ? "login" : "register");
  const [first, setFirst] = useState<Txn | null>(null);
  const [saving, setSaving] = useState(false);
  const answered = useRef(!!readIntro()?.ready), steps = flow(a.focus, pay), i = steps.indexOf(step === "paste" && !steps.includes("paste") ? "wait" : step), floor = !app ? 0 : known ? steps.indexOf("pay") : 1;
  const root = useRef<HTMLDivElement>(null);

  useEffect(() => { const t = setTimeout(bringGlass, 1500); return () => clearTimeout(t); }, []); // once the first page has arrived
  const change = (p: Partial<Draft>) => setA((old) => { const v = { ...old, ...p }; writeIntro({ ...v, ready: false }); return v; });
  const save = (profile: object) => { if (app) api("/me", { method: "PATCH", body: { profile } }).then((r) => app.setUser(r.user)).catch(() => {}); };

  // The page on screen slides off as the next one comes on; only then is the new one drawn.
  const leaving = useRef(false);
  const go = useCallback((to: Step, back = false) => {
    if (leaving.current) return;
    const el = root.current?.querySelector<HTMLElement>(".wl-page");
    const put = () => { leaving.current = false; root.current?.toggleAttribute("data-back", back); flushSync(() => setStep(to)); root.current?.querySelector<HTMLElement>(".wl-page")?.focus({ preventScroll: true }); };
    if (!el || reducedMotion()) return put();
    leaving.current = true;
    el.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: `translate3d(${back ? 34 : -34}px, 0, 0) scale(0.975)` }], { duration: 190, easing: "ease-in", fill: "forwards" }).onfinish = put;
  }, []);
  const next = () => { haptic("light"); go(steps[i + 1]); };
  const prev = step === "sign" && !answered.current ? (back0 ? undefined : () => { setMode("register"); go("welcome", true); })
    : step === "paste" && !steps.includes("paste") ? () => go("wait", true)
    : i > floor && step !== "works" && step !== "load" ? () => go(steps[i - 1], true) : undefined;
  const total = steps.length - 2 - (steps.includes("works") ? 1 : 0);
  const top = (skip?: () => void) => <Top of={step === "sign" && !answered.current ? 0 : total} at={Math.min(i, total)} onBack={prev} onSkip={skip} />;

  /** The answer to "What matters most?" is settled: kept for the account to come, or saved to the one there is. */
  async function settle() {
    if (saving) return;
    const used: Intro = { ...a, places: a.focus === "track" ? a.places : [], ready: true };
    writeIntro(used); answered.current = true;
    if (!app) return next();
    setSaving(true);
    const u = await applyIntro(user!);
    setSaving(false);
    if (!u.profile.focus) { haptic("error"); toast("That didn't save. Check your connection and try again."); return; }
    app.setUser(u); app.refresh(); next();
  }
  const choosePay = () => { save({ pay, setupStep: pay === "cash" ? 1 : 2 }); next(); };
  const arrived = useCallback(async () => {
    const r = await api("/home").catch(() => null), t = [...(r?.recent ?? [])].sort((x: Txn, y: Txn) => (x.createdAt < y.createdAt ? 1 : -1))[0] as Txn | undefined;
    if (!t) return false;
    setFirst(t); app?.refresh(); kept.set(BASE, null); kept.set(ADDED, null); haptic("success"); go("works"); return true;
  }, []);

  // The card they made; once it is saved, the real one.
  const made = useRef(!!readIntro()?.card), mine = app?.accounts.find((x) => x.kind === "card") ?? (a.focus === "cards" && (!app || made.current) ? myCard(a.card) : undefined);
  const thing: Record<Focus, [string, ReactNode]> = { track: ["Kept for you", a.places.length ? `${a.places.length} ${a.places.length === 1 ? "place" : "places"}` : "Payments"], budget: ["To spend a month", money(a.budget, a.currency)], save: [GOALS[a.goal.kind].label, money(a.goal.amount, a.currency)], cards: ["Kept for you", a.card.bank.trim() || "Your card"], invest: ["You follow", a.shares.length === 1 ? shareName(a.shares[0]) : `${a.shares.length} shares`] };
  const list = <T extends string>(o: Record<T, { icon: string; label: string }>, ids: readonly T[]) => ids.map((id) => ({ id, ...o[id] }));

  const page: Record<Step, () => ReactNode> = {
    welcome: () => <><IntoFolder ccy={a.currency} /><Cap title={<>Every payment.<br />One place.</>} line="Folio keeps track, so you don't have to." />
      <Foot><Btn className="btn primary block" onClick={next}>Get started</Btn><button type="button" className="wl-link" onClick={() => { setMode("login"); go("sign"); }}>I have an account</button></Foot></>,
    matter: () => <>{top()}<FocusFilm focus={a.focus} ccy={a.currency} /><Cap title="What matters most?" /><Pick label="What matters most?" options={list(PATHS, FOCUSES)} value={a.focus} onPick={(focus) => { haptic("selection"); change({ focus }); }} /><Foot><Btn className="btn primary block" onClick={next}>Continue</Btn></Foot></>,
    detail: () => <Detail a={a} change={change} top={top()} foot={<Foot><Btn className="btn primary block" disabled={saving || (a.focus === "invest" && !a.shares.length) || (a.focus === "cards" && a.card.last4.length > 0 && a.card.last4.length < 4)} onClick={settle}>Continue</Btn></Foot>} />,
    sign: () => <>{top()}<SignIn mode={mode} setMode={setMode} currency={a.currency} setCurrency={(currency) => { const v = { ...a, currency, ...(currency !== a.currency ? { budget: range(currency, "budget").start, goal: { ...a.goal, amount: range(currency, "save").start } } : {}) }; setA(v); if (answered.current) writeIntro({ ...v, ready: true }); }} onDone={onSignedIn!}
      scene={<LockScene focus={a.focus} label={thing[a.focus][0]} value={thing[a.focus][1]} card={mine} places={a.places} ccy={a.currency} />} /></>,
    pay: () => <>{top()}<PayFilm pay={pay} ccy={a.currency} /><Cap title="How do you pay?" line="Folio can write payments down by itself." /><Pick label="How do you pay?" options={list(PAYMENTS, ANDROID ? ["text", "cash"] : ["apple", "text", "cash"])} value={pay} onPick={(p) => { haptic("selection"); setPay(p); }} /><Foot><Btn className="btn primary block" onClick={choosePay}>Continue</Btn></Foot></>,
    link: () => <Link kind={pay === "text" ? "sms" : "wallet"} top={top(() => go("load"))} onTest={() => { save({ setupStep: 3 }); next(); }} onLater={() => go("load")} />,
    wait: () => <Wait pay={pay} card={mine} top={top(() => go("load"))} arrived={arrived} onPaste={() => go("paste")} />,
    paste: () => <Paste top={top(() => go("load"))} arrived={arrived} />,
    works: () => first && <><FirstPayment shop={first.merchant} amount={formatMoney(first.amountMinor, first.currency).replace(/[.,]00(?=\D*$)/, "")} from={first.source === "wallet" ? "From Apple Pay" : "From your bank text"} icon={first.source === "wallet" ? "phone" : "chat"} /><Cap title="It works!" line="You didn't type a thing." /><Foot><Btn className="btn primary block" onClick={next}>Open my Folio</Btn></Foot></>,
    load: () => <Load app={app!} a={a} mine={mine} pay={pay} connected={!!first} root={root} />,
  };
  return (
    <div ref={root} className={`wl ${app ? "over" : ""}`} data-step={step} role={app ? "dialog" : undefined} aria-modal={app ? true : undefined} aria-label={app ? "Set up Folio" : undefined}>
      <Backdrop of={step === "welcome" || (step === "sign" && !answered.current) ? "start" : a.focus} />
      <div className="wl-col"><div key={step} className="wl-page" tabIndex={-1}>{page[step]()}</div></div>
    </div>
  );
}

/* ---------- making it theirs: a different page for each answer ---------- */
function Detail({ a, change, top, foot }: { a: Draft; change: (p: Partial<Draft>) => void; top: ReactNode; foot: ReactNode }) {
  const ccy = <PillSelect icon="globe" label="Currency" value={a.currency} onChange={(currency) => change({ currency, budget: range(currency, "budget").start, goal: { ...a.goal, amount: range(currency, "save").start } })} options={CURRENCIES.map((c) => ({ value: c, label: c }))} />;
  const slide = (what: "budget" | "save", value: number, set: (v: number) => void, label: string) => { const { min, max, step } = range(a.currency, what); return <div className="wl-slide"><Slider label={label} min={min} max={max} step={step} value={value} onChange={set} color="#ffffff" /></div>; };
  const share = (what: "budget" | "save", v: number) => { const { min, max } = range(a.currency, what); return (v - min) / (max - min); };
  if (a.focus === "track") return <>{top}<PlacesScene picked={a.places} /><Cap title="Where do you go most?" line="Tap a few. They become one-tap buttons." />
    <div className="wl-shops" role="group" aria-label="Shops">{shopsFor(a.currency).map((s, i) => { const on = a.places.includes(s.name); return <button key={s.name} type="button" data-place={s.name} aria-pressed={on} aria-label={s.name} style={{ ["--n" as string]: i }} onClick={() => { if (!on && a.places.length >= MAX_PLACES) return; haptic("selection"); change({ places: on ? a.places.filter((x) => x !== s.name) : [...a.places, s.name] }); }}><ShopLogo name={s.name} /></button>; })}</div>{foot}</>;
  if (a.focus === "budget") return <>{top}<BudgetScene value={a.budget} share={share("budget", a.budget)} ccy={a.currency} /><Cap title="How much a month?" />{slide("budget", a.budget, (budget) => change({ budget }), "Monthly budget")}<div className="wl-chips">{ccy}</div>{foot}</>;
  if (a.focus === "save") return <>{top}<GoalScene value={a.goal.amount} share={share("save", a.goal.amount)} kind={a.goal.kind} ccy={a.currency} /><Cap title="What are you saving for?" />
    <div className="wl-chips">{(Object.keys(GOALS) as (keyof typeof GOALS)[]).map((kind) => <button key={kind} type="button" className="wl-chip" aria-pressed={a.goal.kind === kind} onClick={() => { haptic("selection"); change({ goal: { ...a.goal, kind } }); }}><Icon name={GOALS[kind].icon} />{GOALS[kind].label}</button>)}</div>
    {slide("save", a.goal.amount, (amount) => change({ goal: { ...a.goal, amount } }), "How much")}<div className="wl-chips">{ccy}</div>{foot}</>;
  if (a.focus === "cards") return <>{top}<CardScene card={a.card} /><Cap title="Make it look like yours" />
    <div className="wl-looks" role="radiogroup" aria-label="Card look">{CARD_LOOKS.map((l) => <button key={l.name} type="button" role="radio" aria-checked={a.card.theme === l.theme} aria-label={l.name} onClick={() => { haptic("selection"); change({ card: { ...a.card, theme: l.theme } }); }}><WalletCard account={{ ...myCard({ bank: " ", last4: "", theme: l.theme }), id: 0 }} mini /></button>)}</div>
    <div className="wl-fields"><input value={a.card.bank} maxLength={24} placeholder="Bank" aria-label="Bank" autoComplete="off" enterKeyHint="next" onChange={(e) => change({ card: { ...a.card, bank: e.target.value } })} /><input value={a.card.last4} inputMode="numeric" maxLength={4} placeholder="Last 4" aria-label="Last four digits" autoComplete="off" enterKeyHint="done" onChange={(e) => change({ card: { ...a.card, last4: e.target.value.replace(/\D/g, "").slice(0, 4) } })} /></div>{foot}</>;
  const at = Math.max(0, SHARES.findIndex((s) => s[1] === a.shares[a.shares.length - 1]));
  return <>{top}<ShareScene name={SHARES[at][0]} at={at} /><Cap title="Which do you follow?" line="They go on your Market watch." />
    <div className="wl-chips">{SHARES.map(([name, id]) => { const on = a.shares.includes(id); return <button key={id} type="button" className="wl-chip" aria-pressed={on} onClick={() => { haptic("selection"); change({ shares: on ? a.shares.filter((x) => x !== id) : [...a.shares, id] }); }}>{name}</button>; })}</div>{foot}</>;
}

/* ---------- connecting: acted out, with the real shortcut one tap away ---------- */
function Link({ kind, top, onTest, onLater }: { kind: "wallet" | "sms"; top: ReactNode; onTest: () => void; onLater: () => void }) {
  const [added, setAdded] = useState(() => kept.get(ADDED) === kind), [n, setN] = useState(added ? 1 : 0), [busy, setBusy] = useState(false);
  const preset = usePreset(kind), token = useRef(""), s = howTo(kind)[n];
  const [had, setHad] = useState<{ keys?: { sms: boolean; wallet: boolean }; count: number } | null>(null);
  useEffect(() => { api("/automation").then((r) => { const count = r.sms.count + r.wallet.count; setHad({ keys: r.keys, count }); if (kept.get(BASE) == null) kept.set(BASE, String(count)); }).catch(() => {}); }, []);
  async function add() {
    if (busy) return; setBusy(true);
    try {
      if (!token.current) {
        if (had?.keys?.[kind] && !(await confirmAction({ title: "Make a new link?", message: `If "${NAME[kind]}" is already in Shortcuts, it stops working until you give it the new one.`, confirm: "New Link" }))) return;
        token.current = (await api("/me/ingest-token", { body: { kind } })).token;
      }
      const link = `${location.origin}/api/ingest/${kind}/${token.current}`;
      try { await navigator.clipboard.writeText(link); toast("Your link is copied"); } catch { toast("Couldn't copy the link. Settings, Automation has it too."); }
      kept.set(ADDED, kind); setAdded(true); setN(1); haptic("success");
      if (preset) location.href = preset;
    } catch (e: any) { haptic("error"); toast(e.message); } finally { setBusy(false); }
  }
  return <>{top}<HowToScene kind={kind} step={n} onNext={() => setN((v) => (v < 3 ? v + 1 : added ? 1 : 0))} /><Steps at={n} onPick={setN} /><div key={n} className="wl-say" aria-live="polite"><Cap title={s.title} line={s.line} /></div>
    <Foot>{!IPHONE ? <><Btn className="btn primary block" onClick={onLater}>Do this on my iPhone</Btn><p className="wl-fine">Open Folio there. It waits for you under Getting started.</p></>
      : added ? <><Btn className="btn primary block" onClick={onTest}>Done, test it</Btn><button type="button" className="wl-link" onClick={add}>Add the shortcut again</button></>
      : <Btn className="btn primary block" disabled={busy} onClick={add}><Icon name="layers" />Add the shortcut</Btn>}</Foot></>;
}

/** Folio looks every few seconds until the first payment has come in by itself. */
function Wait({ pay, card, top, arrived, onPaste }: { pay: Pay; card?: Account; top: ReactNode; arrived: () => Promise<boolean>; onPaste: () => void }) {
  const [said, setSaid] = useState(""), since = useRef(new Date().toISOString());
  useEffect(() => {
    let on = true, t = 0, asking = false;
    const look = async () => {
      if (!on || asking) return; asking = true; clearTimeout(t);
      try {
        const r = await api("/automation"), base = Number(kept.get(BASE) ?? 0);
        if (on && r.sms.count + r.wallet.count > base && (await arrived())) return;
        if (on && r.last && !r.last.ok && r.last.at > since.current) setSaid(`It reached Folio, but: ${r.last.error}`);
      } catch { /* no connection: asked again */ } finally { asking = false; }
      if (on) t = window.setTimeout(look, document.hidden ? 15000 : 2500);
    };
    const back = () => { if (!document.hidden) void look(); };
    void look(); document.addEventListener("visibilitychange", back);
    return () => { on = false; clearTimeout(t); document.removeEventListener("visibilitychange", back); };
  }, []);
  return <>{top}<Listening card={card} /><Cap title={pay === "text" ? "Now wait for a text" : "Now pay for something"} line={pay === "text" ? "The next one from your bank shows up here." : "Anything at all. Folio is listening."} />
    <Foot><div className="wl-wait" role="status">{said || "Waiting for your first payment"}</div><Btn className="btn block" onClick={onPaste}>Paste a bank text instead</Btn></Foot></>;
}

/** Without an iPhone, or while waiting: one real bank text, pasted, is read and saved. */
function Paste({ top, arrived }: { top: ReactNode; arrived: () => Promise<boolean> }) {
  const [text, setText] = useState(""), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  async function read(from = text) {
    if (busy || !from.trim()) return; setBusy(true); setError("");
    try {
      const r = await api("/sms/import", { body: { text: from } });
      const got = (r.items ?? []).some((x: any) => x.status === "new" || x.status === "duplicate");
      if (!got || !(await arrived())) { haptic("error"); setError("Folio found no payment in that. Copy the whole message."); }
    } catch (e: any) { haptic("error"); setError(e.message); } finally { setBusy(false); }
  }
  const paste = async () => { try { const t = await navigator.clipboard.readText(); if (t.trim()) { setText(t); void read(t); } else setError("Nothing is copied yet."); } catch { document.querySelector<HTMLTextAreaElement>(".wl-paste")?.focus(); } };
  return <>{top}<PayFilm pay="text" ccy={guessCurrency()} /><Cap title="Copy a bank text" line="Any message about a payment. Folio reads the rest." />
    <textarea className="wl-paste" rows={3} value={text} maxLength={4000} placeholder="Paste it here" aria-label="Bank text" onChange={(e) => { setText(e.target.value); setError(""); }} />{error && <p className="wl-error" role="alert">{error}</p>}
    <Foot><Btn className="btn primary block" disabled={busy} onClick={() => (text.trim() ? read() : paste())}>{busy ? "Reading…" : text.trim() ? "Read it" : "Paste"}</Btn></Foot></>;
}

/* ---------- into the app: cards drop in, things are ticked, and the folder goes to its place on Home ---------- */
function Load({ app, a, mine, pay, connected, root }: { app: App; a: Draft; mine?: Account; pay: Pay; connected: boolean; root: React.RefObject<HTMLDivElement | null> }) {
  const fold = useRef<HTMLDivElement>(null), word = useRef<HTMLSpanElement>(null), [failed, setFailed] = useState(false), [go, setGo] = useState(0);
  const lines = [
    { track: a.places.length ? "Your places are one tap away" : "Your month is ready", budget: `${money(a.budget, a.currency)} a month to spend`, save: `${GOALS[a.goal.kind].label}, ${money(a.goal.amount, a.currency)}`, cards: `${mine?.bank ?? "Your card"} is in`, invest: a.shares.length === 1 ? `${shareName(a.shares[0])} is on your list` : "Your shares are on your list" }[a.focus],
    a.focus === "invest" ? "Market prices are on" : connected ? (pay === "text" ? "Bank texts can be read" : "Apple Pay is connected") : pay === "cash" ? "Adding cash takes two taps" : "Payments can be connected any time",
    "Your Home is made for you",
  ];
  useEffect(() => {
    let on = true; const still = reducedMotion(), wait = (ms: number) => new Promise((r) => setTimeout(r, still ? ms / 3 : ms)), t0 = performance.now();
    const f = fold.current!, papers = [...f.querySelectorAll<HTMLElement>(".f-paper")];
    if (!still) papers.forEach((p, i) => p.animate([{ opacity: 0, transform: `translate3d(0, -260px, 0) rotate(${[-30, 26, -12][i]}deg)` }, { opacity: 1, transform: getComputedStyle(p).transform }], { duration: 700, delay: 300 + i * 750, fill: "backwards", easing: "cubic-bezier(0.22, 1.15, 0.36, 1)" }));
    const says = ["One", "Two", "Done"].map((w, i) => setTimeout(() => { const e = word.current; if (!e) return; e.textContent = w; haptic(i === 2 ? "success" : "light"); if (!still) e.animate([{ opacity: 0, transform: "translateY(14px)" }, { opacity: 1, transform: "none" }], { duration: 260 }); }, still ? 300 * i : 600 + i * 750));
    (async () => {
      let user: User;
      try { user = (await api("/me", { method: "PATCH", body: { profile: { setupDone: true } } })).user; } catch { if (on) setFailed(true); return; }
      if (!on) return;
      app.onLand(); // Home is drawn again with the answers, unseen
      const home = () => document.querySelector<HTMLElement>(".app .folder3"), until = performance.now() + 6000;
      while (on && performance.now() < until && (!document.querySelector(".app .screen") || document.querySelector(".app .screen .skeleton"))) await wait(80);
      await wait(Math.max(0, 2900 - (performance.now() - t0)));
      if (!on) return;
      const h = document.documentElement, el = root.current!, done = () => { app.setUser(user); app.onFinish(); };
      h.classList.remove("setup-open"); // painted behind the black, before anything moves
      await wait(120);
      const to = home()?.getBoundingClientRect(), from = f.getBoundingClientRect(), page = document.querySelector<HTMLElement>(".app .screen");
      if (still || !to || !to.width || to.bottom > innerHeight * 1.2) { const x = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" }); x.onfinish = done; return; }
      const k = from.width / f.offsetWidth, spot = home()!.closest<HTMLElement>("[data-tour]")!, ease = "cubic-bezier(0.22, 1.02, 0.36, 1)";
      spot.style.opacity = "0";
      for (const x of page?.children ?? []) if (x !== spot && !x.contains(spot)) x.animate([{ opacity: 0, transform: "translateY(60px)" }, { opacity: 1, transform: "none" }], { duration: 620, delay: 240, fill: "backwards", easing: ease });
      el.querySelector(".wl-lines")?.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "translateY(30px)" }], { duration: 240, fill: "forwards" });
      el.querySelector(".wl-bg")!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 620, delay: 120, easing: "ease-in-out", fill: "forwards" });
      f.querySelector(".f-body")!.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 260, fill: "forwards" });
      // The cards were only for show, but for the one they made: they sink into the folder on the way.
      papers.slice(0, mine ? 2 : 3).forEach((p, i) => { const t = getComputedStyle(p).transform; p.animate([{ opacity: 1, transform: t }, { opacity: 0, transform: `translate3d(0, 120px, 0) ${t}` }], { duration: 420, delay: i * 60, easing: "cubic-bezier(0.5, 0, 0.8, 0.6)", fill: "forwards" }); });
      f.style.transformOrigin = "0 0";
      f.animate([{ transform: "none" }, { transform: `translate3d(${(to.left - from.left) / k}px, ${(to.top - from.top) / k}px, 0) scale(${to.width / from.width}, ${to.height / from.height})` }], { duration: 760, easing: ease, fill: "forwards" }).onfinish = () => {
        spot.style.opacity = ""; const x = el.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }); x.onfinish = done;
      };
    })();
    return () => { on = false; says.forEach(clearTimeout); };
  }, [go]);
  return <><Scene height={480}><FolderScene top={110} fold={fold} label="Getting ready" value={<span ref={word} style={{ display: "inline-block" }}>Folio</span>} front={mine} /></Scene>
    {failed ? <><Cap title="No connection" line="Everything you chose is safe." /><Foot><Btn className="btn primary block" onClick={() => { setFailed(false); setGo((v) => v + 1); }}>Try again</Btn></Foot></>
      : <ul className="wl-lines">{lines.map((t, i) => <li key={i} className="a-up" style={delay(0.35 + i * 0.75)}><TickDot size={26} className="a-pop" style={delay(0.63 + i * 0.75)} />{t}</li>)}</ul>}</>;
}
