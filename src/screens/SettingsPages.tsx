/**
 * The pages behind Settings: a card's picture (or something drawn) that shows what the page is for, then plain rows.
 * Loaded when Settings has settled. The moving pieces are the onboarding's own: the folder and the small phone.
 */
import "../welcome.css";
import "../pages.css";
import { useEffect, useMemo, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { cardLook, isPale, patternSeed, PRESETS, type CardLook } from "../../shared/cardThemes.ts";
import { CURRENCIES } from "../../shared/money.ts";
import { api, type Account } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fmtDate, formatMoney } from "../format.ts";
import { Art, MovingArt, PAGE_LOOKS } from "../ui/CardArt.tsx";
import { Btn, IconBtn, Select, SwitchRow, TextInput } from "../ui/controls.tsx";
import { FLAP } from "../ui/Folder.tsx";
import { FormTop } from "../ui/Form.tsx";
import { haptic, hapticsOn, setHapticsOn } from "../ui/haptics.ts";
import { Icon } from "../ui/Icon.tsx";
import { confirmAction, Field, Sheet, toast, useLoad, useSheetClose } from "../ui/kit.tsx";
import { logoFor } from "../ui/logos.ts";
import { currencyName } from "../ui/parts.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { handOff, useDark, useTheme, type ThemePref } from "../ui/prefs.ts";
import { disablePush, enablePush, isIOS, pushState, sendTest, showLocal, type PushState, type TestResult } from "../ui/push.ts";
import { WalletCard, markOf } from "../ui/WalletCard.tsx";
import { BANKS, NAME, usePreset, type Attempt, type Source, type Status } from "./Automation.tsx";
import { HowToScene, howTo, Steps } from "./onboarding/HowTo.tsx";
import { Cap } from "./onboarding/parts.tsx";
import { CARD_A, CARD_B, CARD_C, FolderScene, money, pretend, Scene, ShopLogo, shopsFor, TickDot } from "./onboarding/pieces.tsx";

export type Page = "automation" | "security" | "password" | "privacy" | "notify" | "display" | "help";
type Kind = "sms" | "wallet";
const look = (name: string): CardLook => PRESETS.find((p) => p.name === name)!.look;

export function SettingsPage({ page, onPage, onClose, onExport, onDelete }: { page: Page; onPage: (p: Page) => void; onClose: () => void; onExport: () => void; onDelete: () => void }) {
  if (page === "automation") return <Automation onClose={onClose} />;
  if (page === "security") return <Security onClose={onClose} onPassword={() => onPage("password")} />;
  if (page === "password") return <Password onClose={() => onPage("security")} />;
  if (page === "privacy") return <Privacy onClose={onClose} onExport={onExport} onDelete={onDelete} />;
  if (page === "notify") return <Notifications onClose={onClose} />;
  if (page === "display") return <Display onClose={onClose} />;
  return <Help onClose={onClose} />;
}

/** The frame of every page: its picture, a way back, its name. */
function Frame({ title, onClose, onBack, art, ink, full, children }: { title: string; onClose: () => void; /** Inside a page of a page, back goes one step. */ onBack?: () => void; art?: ReactNode; /** Dark words on top: nothing dark is behind them. */ ink?: boolean; full?: boolean; children: ReactNode | ((close: () => void) => ReactNode) }) {
  const sheet = useSheetClose(onClose);
  return (
    <Sheet closeRef={sheet.ref} title={title} onClose={onClose} variant="plain" layer={full ? "page-full" : "page"}>
      {art}
      <div className="sg-bar"><IconBtn icon={onBack ? "back" : "x"} label={onBack ? "Back" : "Close"} onClick={onBack ?? sheet.dismiss} /></div>
      <h2 className={`sg-title ${ink ? "ink" : ""}`}>{title}</h2>
      {typeof children === "function" ? children(sheet.dismiss) : children}
    </Sheet>
  );
}
const Picture = ({ of, seed = 5527, y = 190, tall = 150, className = "" }: { of: CardLook; seed?: number; y?: number; tall?: number; className?: string }) => <MovingArt look={of} seed={seed} className={`card-art sg-art ${className}`} y={y} tall={tall} />;
function Row({ icon, title, sub, end, onClick }: { icon: string; title: string; sub?: ReactNode; end?: ReactNode; onClick?: () => void }) {
  const inside = <><span className="ri"><Icon name={icon} /></span><span className="rt">{title}{sub && <small className="wrap">{sub}</small>}</span>{end}{onClick && <Icon name="chevron" className="chev" />}</>;
  return onClick ? <button type="button" className="r" onClick={onClick}>{inside}</button> : <div className="r">{inside}</div>;
}
const localDay = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
/** "today", "yesterday", "5 Dec". */
function day(iso: string) {
  const d = localDay(new Date(iso)), y = new Date(); y.setDate(y.getDate() - 1);
  return d === localDay(new Date()) ? "today" : d === localDay(y) ? "yesterday" : fmtDate(d, { day: "numeric", month: "short" });
}

/* ---------- Automation: payments fall into the folder ---------- */
/** The latest time a shortcut reached Folio and nothing was added, so a failed tap isn't a mystery. */
function Missed({ a }: { a: Attempt }) {
  const when = new Date(a.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const empty = a.got ? Object.entries(a.got).filter(([, v]) => v !== "filled").map(([k]) => k) : [];
  return <div role="status"><Row icon={a.ok ? "info" : "warn"} title={`Last ${a.kind === "sms" ? "bank text" : "Apple Pay tap"}, ${when}`} sub={a.ok ? (a.result === "duplicate" ? "Already in Folio, so it was skipped." : "It arrived, but it wasn't a purchase.") : `Not added: ${a.error}${empty.length ? ` The shortcut sent no ${empty.join(", ")}.` : ""}`} /></div>;
}
function Automation({ onClose }: { onClose: () => void }) {
  const { version, go, user, setUser, refresh, accounts } = useApp(), dark = useDark();
  const { data } = useLoad<Status>(() => api(`/automation?month=${localDay(new Date()).slice(0, 7)}`), [version]);
  const [open, setOpen] = useState<Kind | null>(null), [tokens, setTokens] = useState({ sms: "", wallet: "" });
  if (open) return <Setup kind={open} token={tokens[open]} setToken={(t) => setTokens({ ...tokens, [open]: t })} hasToken={!!(tokens[open] || data?.keys?.[open])} onBack={() => setOpen(null)} onClose={onClose} />;
  const own = accounts.filter((a) => a.kind === "card").slice(0, 3).reverse(), started = !!data && data.sms.count + data.wallet.count > 0;
  const seen = (data?.shops ?? []).filter((s) => logoFor(s)).slice(0, 3), shops = started ? seen : shopsFor(user.baseCurrency).slice(0, 3).map((s) => s.name);
  const row = (k: Kind, icon: string, name: string) => {
    const got: Source | undefined = data?.[k], on = !!got?.count, l = got?.latest;
    return <Row icon={icon} title={name} onClick={() => setOpen(k)} sub={l ? `Last one ${day(l.at)}, ${l.merchant} ${formatMoney(l.amountMinor, l.currency)}` : k === "sms" ? "Reads your bank's texts" : "Reads what you tap to pay"}
      end={<span className={`rv ${on ? "on" : ""}`}>{!data ? "" : on ? "On" : data.keys?.[k] ? "Not used yet" : "Set up"}</span>} />;
  };
  const wait = data?.needsReview ?? 0;
  return (
    <Frame title="Automation" onClose={onClose} art={dark ? <Picture of={look("Scales")} /> : <div className="card-art sg-sky" />}>
      {(close) => <>
        <Scene height={344} className="sg-folder">
          <FolderScene top={22} cards={own.length ? own : [CARD_A, CARD_B, CARD_C]} label={!data ? " " : started ? "Written down this month" : data.hasToken ? "Listening" : "Payments write"} value={!data ? " " : started ? `${data.month} payment${data.month === 1 ? "" : "s"}` : data.hasToken ? "Ready" : "themselves down"}>
            {data && shops.map((s, i) => <span key={s} className={`sg-in n${i}`}><ShopLogo name={s} /></span>)}
          </FolderScene>
        </Scene>
        <div className="list rows2">{row("wallet", "phone", "Apple Pay")}{row("sms", "chat", "Bank texts")}
          {wait > 0 && <Row icon="help" title={`${wait} to check`} sub={`Folio wasn't sure about ${wait === 1 ? "this one" : "these"}`} onClick={() => { handOff("type", "review"); close(); go("activity"); }} />}
          {data?.last && (!data.last.ok || data.last.result !== "added") && <Missed a={data.last} />}
        </div>
        {data?.hasToken ? <div className="sg-mid"><Btn className="btn small sg-red" onClick={async () => {
          if (!(await confirmAction({ title: "Turn off automations?", message: "Your links are deleted, so both automations stop adding transactions. You can make new ones any time.", confirm: "Turn Off", destructive: true }))) return;
          try { await api("/me/ingest-token", { method: "DELETE" }); setUser({ ...user, hasIngestToken: false }); setTokens({ sms: "", wallet: "" }); refresh(); toast("Automations turned off"); } catch (e: any) { toast(e.message); }
        }}><Icon name="x" />Turn off</Btn></div> : <p className="sg-fine">Both run on your iPhone, through the Shortcuts app. Nothing else on your phone is read.</p>}
      </>}
    </Frame>
  );
}

/** Setting one up: acted out on a small phone, or as words, with the real shortcut one tap away. */
function Setup({ kind, token, setToken, hasToken, onBack, onClose }: { kind: Kind; token: string; setToken: (t: string) => void; hasToken: boolean; onBack: () => void; onClose: () => void }) {
  const { user, setUser, accounts } = useApp(), preset = usePreset(kind), a = kind === "wallet";
  const [n, setN] = useState(0), [words, setWords] = useState(false), [bank, setBank] = useState(BANKS[0].value), s = howTo(kind)[n];
  const cards = accounts.filter((c) => c.kind === "card"), [card, setCard] = useState(cards[0] ? String(cards[0].id) : ""), chosen = cards.find((c) => String(c.id) === card);
  const bankName = BANKS.find((b) => b.value === bank)?.label ?? bank;
  // The key is the link's last part, so the shortcut needs nothing but this one link.
  const at = (t: string) => `${location.origin}/api/ingest/${kind}/${t}`;
  const copy = async (text: string) => { try { await navigator.clipboard.writeText(text); haptic("light"); toast("Your link is copied"); } catch { toast("Couldn't copy. Press and hold the link to copy it."); } };
  async function makeKey(): Promise<string | null> {
    if (hasToken && !(await confirmAction({ title: "Make a new link?", message: `If "${NAME[kind]}" is already in Shortcuts, it stops working until you give it the new one.`, confirm: "New Link" }))) return null;
    try { const r = await api("/me/ingest-token", { body: { kind } }); setToken(r.token); setUser({ ...user, hasIngestToken: true }); haptic("success"); return r.token; }
    catch (e: any) { toast(e.message); return null; }
  }
  /** Copies the link, then opens the ready-made shortcut: Shortcuts asks for the link once, while adding it. */
  async function add() {
    const t = token || (await makeKey()); if (!t) return;
    await copy(at(t)); if (preset) { setN(1); location.href = preset; }
  }
  const trigger = a ? <>Shortcuts › Automation › <b>+</b> › <b>Transaction</b>. Pick {chosen ? <b>{chosen.name}</b> : "your card"}, then <b>Run Immediately</b>.</>
    : <>Shortcuts › Automation › <b>+</b> › <b>Message</b>. Message Contains <b>{bank}</b>, then <b>Run Immediately</b>.</>;
  const steps = [
    ...(preset ? [
      { t: "Add the ready-made shortcut", d: <>Tap <b>Add the shortcut</b> below, open it in Shortcuts, and paste your link when it asks. Folio has already copied it.</> },
      { t: "Turn the automation on", d: <>{trigger} Add the action <b>Run Shortcut</b> › <b>{NAME[kind]}</b>.</> },
    ] : [
      { t: "Start the automation", d: trigger },
      { t: "Send it to Folio", d: a ? <>Add <b>Get Contents of URL</b> and paste your link. Under Show More: Method <b>POST</b>, Request Body <b>JSON</b>, Text fields <b>amount</b>, <b>merchant</b> and <b>card</b> set to the Shortcut Input's Amount, Merchant and Card.</>
        : <>Add <b>Get Contents of URL</b> and paste your link. Under Show More: Method <b>POST</b>, Request Body <b>JSON</b>, one Text field named <b>text</b> set to <b>Shortcut Input</b>.</> },
    ]),
    { t: "Done, nothing else to fill in", d: a ? <>Every Apple Pay tap{chosen ? ` on ${chosen.name}` : ""} is written down as you pay.</> : <>Every {bankName} text is written down as it arrives.</> },
  ];
  const read = words || !preset;
  return (
    <Frame title={a ? "Set up Apple Pay" : "Set up bank texts"} onClose={onClose} onBack={onBack} full art={<Picture of={PAGE_LOOKS.gold} seed={PAGE_LOOKS.gold.seed} className="tall" y={300} tall={200} />}>
      {read ? <div className="sg-words">
        <div className="sg-mid">{a ? cards.length > 0 && <PillSelect label="Card" chevron="updown" value={card} onChange={setCard} options={cards.map((c) => ({ value: String(c.id), label: `${c.name}${c.last4 ? ` ••${c.last4}` : ""}` }))} />
          : <PillSelect label="Bank" chevron="updown" value={bank} onChange={setBank} options={BANKS} />}</div>
        <ol className="au-steps">{steps.map((x, i) => <li key={i}><span className="au-n">{i + 1}</span><div><b>{x.t}</b><p>{x.d}</p></div></li>)}</ol>
        {token && <button type="button" className="au-copy" onClick={() => copy(at(token))}><span><small>Your private link, shown only now. Tap to copy</small><code>{at(token).replace(/^https?:\/\//, "")}</code></span><Icon name="copy" /></button>}
        <p className="au-foot">{a ? "No Transaction in the list? Apple offers it only for some cards and countries, so use bank texts instead. " : ""}Use either Apple Pay or bank texts for a card, not both, or each purchase is counted twice.</p>
      </div> : <>
        <HowToScene kind={kind} step={n} onNext={() => setN((v) => (v < 3 ? v + 1 : 0))} />
        <Steps at={n} onPick={setN} />
        <div key={n} className="wl-say" aria-live="off"><Cap title={s.title} line={s.line} /></div>
      </>}
      <div className="sg-foot"><Btn className="btn primary block" onClick={add}><Icon name={preset ? "layers" : "link"} />{preset ? "Add the shortcut" : token ? "Copy your link" : "Make your link"}</Btn>
        {preset && <button type="button" className="sg-link" onClick={() => setWords(!words)}>{words ? "Show me instead" : "See the steps as words"}</button>}</div>
    </Frame>
  );
}

/* ---------- Security ---------- */
/** "3 min ago", "2 h ago", "5 Dec": when a device was last used. */
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60e3);
  return m < 2 ? "Active now" : m < 60 ? `${m} min ago` : m < 24 * 60 ? `${Math.round(m / 60)} h ago` : fmtDate(iso.slice(0, 10), { day: "numeric", month: "short" });
};
interface Device { id: string; device: string; signedInAt: string; lastSeen: string; current: boolean }
const isPhone = (d: string) => /iPhone|Android|iPad/.test(d);
/** What Folio looks like on a small drawn screen. */
const Tiny = ({ light, card = CARD_C }: { light: boolean; card?: Account }) => <span className={`sg-scr ${light ? "l" : "d"}`}><span className="sg-c"><WalletCard account={card} mini /></span><i /><i /></span>;
function Security({ onClose, onPassword }: { onClose: () => void; onPassword: () => void }) {
  const dark = useDark(), list = useLoad<{ sessions: Device[] }>(() => api("/sessions"), []), [gone, setGone] = useState<string[]>([]);
  const rows = (list.data?.sessions ?? []).filter((d) => !gone.includes(d.id)), here = rows.find((d) => d.current), phone = rows.some((d) => isPhone(d.device)), desk = rows.some((d) => !isPhone(d.device));
  async function end(id: string) {
    try { await api(`/sessions/${id}`, { method: "DELETE" }); haptic("success"); setGone((g) => [...g, ...(id === "others" ? rows.filter((r) => !r.current).map((r) => r.id) : [id])]); }
    catch (e: any) { toast(e.message ?? "Couldn't sign that device out."); }
  }
  const art = dark ? PAGE_LOOKS.gold : PAGE_LOOKS.sand;
  return (
    <Frame title="Security" onClose={onClose} ink={!dark} art={<Picture key={String(dark)} of={art} seed={art.seed} />}>
      <Scene height={214} className="sg-devs">{list.data && <div className={`sg-dev ${phone && desk ? "both" : ""}`}>
        {desk && <div className="sg-lap a-up"><div><Tiny light={!dark} card={CARD_B} /></div><i />{here && !isPhone(here.device) && <TickDot size={34} className="a-pop" />}</div>}
        {phone && <div className="sg-ph a-up"><Tiny light={!dark} />{here && isPhone(here.device) && <TickDot size={34} className="a-pop" />}</div>}
      </div>}</Scene>
      <p className="sg-head">{!list.data ? " " : rows.length === 1 ? "Only this device" : `Signed in on ${rows.length} devices`}</p>
      <div className="list rows2">
        {!list.data && <div className="r"><span className="rt">Loading…</span></div>}
        {rows.map((d) => <Row key={d.id} icon={isPhone(d.device) ? "phone" : "laptop"} title={d.device} sub={`${d.current ? "Signed in" : `${ago(d.lastSeen)}, since`} ${fmtDate(d.signedInAt.slice(0, 10), { day: "numeric", month: "short" })}`}
          end={d.current ? <span className="rv on">This device</span> : <Btn className="btn small" onClick={() => end(d.id)} aria-label={`Sign out ${d.device}`}>Sign out</Btn>} />)}
      </div>
      <div className="list rows2"><Row icon="lock" title="Change password" sub="Signs out every other device" onClick={onPassword} />
        {rows.length > 2 && <Row icon="out" title="Sign out everywhere else" onClick={() => end("others")} />}</div>
      <p className="sg-fine">You stay signed in for 30 days.</p>
    </Frame>
  );
}
/** A new password, in a small window like New plan. */
function Password({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose), { user, setUser } = useApp();
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [show, setShow] = useState(false), [error, setError] = useState(""), [busy, setBusy] = useState(false);
  const left = 10 - [...next].length, ok = !!current && left <= 0;
  async function save(e?: FormEvent) {
    e?.preventDefault(); if (!ok || busy) return; setError(""); setBusy(true);
    try {
      const sub = await navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).catch(() => null);
      await api("/me/password", { body: { current, next, endpoint: sub?.endpoint } }); haptic("success");
      toast(user.hasIngestToken ? "Password changed. Other devices are signed out, and your shortcuts need a new link." : "Password changed. Other devices were signed out."); setUser({ ...user, hasIngestToken: false }); sheet.dismiss();
    } catch (x: any) { haptic("error"); setError(x.message); setBusy(false); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Change password" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={() => void save()} ok={ok} busy={busy} save="Change password">Change password</FormTop>
      <form className="sg-pass" onSubmit={save}>
        <input type="text" hidden autoComplete="username" value={user.email} readOnly />
        <label className="sg-new"><input type={show ? "text" : "password"} aria-label="New password" placeholder="New password" autoComplete="new-password" autoCapitalize="none" spellCheck={false} autoFocus value={next} onChange={(e) => setNext(e.target.value)} />
          <small className={next && left <= 0 ? "ok" : ""}>{!next ? "10 characters or more" : left > 0 ? `${left} more character${left === 1 ? "" : "s"}` : "Long enough"}</small></label>
        <div className="xp-pills"><label className="xp-pill xp-in sg-cur"><Icon name="lock" /><input type={show ? "text" : "password"} aria-label="Current password" placeholder="Current password" autoComplete="current-password" autoCapitalize="none" spellCheck={false} value={current} onChange={(e) => setCurrent(e.target.value)} /></label>
          <button type="button" className="xp-pill" aria-pressed={show} onClick={() => setShow(!show)}><Icon name={show ? "eyeOff" : "eye"} />{show ? "Hide" : "Show"}</button></div>
        {error && <p className="error" role="alert">{error}</p>}
        <button type="submit" hidden />
      </form>
    </Sheet>
  );
}

/* ---------- Privacy ---------- */
function Privacy({ onClose, onExport, onDelete }: { onClose: () => void; onExport: () => void; onDelete: () => void }) {
  const { accounts, user, setUser } = useApp(), [who, setWho] = useState(false);
  const mine = accounts.find((a) => a.kind === "card" && a.last4), c = mine ?? CARD_B, face = useMemo(() => cardLook(c.theme), [c.theme]);
  async function setSmart(on: boolean) { haptic("selection"); setUser({ ...user, smart: on }); try { setUser((await api("/me", { method: "PATCH", body: { smart: on } })).user); } catch (e: any) { setUser(user); toast(e.message); } }
  if (who) return (
    <Frame title="Who helps run Folio" onClose={onClose} onBack={() => setWho(false)} ink>
      <div className="list rows2">
        <Row icon="globe" title="Vercel" sub="Runs Folio's server" /><Row icon="layers" title="Supabase" sub="Keeps the database. Every record is tied to your account" />
        <Row icon="swap" title="European Central Bank, NSE" sub="Give exchange rates (through Frankfurter) and share prices. Neither is told who you are" />
        <Row icon="trend" title="TradingView" sub="Draws market charts. It sees your device while a chart is open" />
        {user.smart != null && <Row icon="spark" title="Vercel AI Gateway, DeepSeek" sub="Reads messages Folio can't, only if you turn it on. It sees the shop, amount and a card's last digits, and goes only to companies that promise to keep nothing" />}<Row icon="key" title="Google" sub="Only if you sign in with it" /><Row icon="mail" title="Resend" sub="Sends password emails" /><Row icon="bell" title="Apple or Google" sub="Deliver notifications, if you turn them on" />
      </div>
    </Frame>
  );
  return (
    <Frame title="Privacy and data" onClose={onClose} art={<Picture of={look("Scales")} />}>
      <div className={`sg-mask ${isPale(face) ? "light" : ""}`} aria-hidden="true"><Art look={face} seed={patternSeed(face, c.last4)} mark={markOf(c)} className="sg-mask-art" />{!markOf(c) && <b>{mine ? c.bank || c.name : "Your bank"}</b>}<p><i /><i /><i /><span>{c.last4}</span></p></div>
      <p className="sg-head">Only the last four digits<small>That's all Folio keeps of a card number, and never a CVV</small></p>
      <div className="list rows2">
        <Row icon="chat" title="Bank texts are read, then masked" sub="Folio's server reads them and keeps them with the payment, card numbers hidden first" />
        <Row icon="lock" title="Your password is scrambled" sub="Nobody can read it, not even Folio" />
        <Row icon="trend" title="Prices never learn who you are" sub="Folio asks for rates and share prices itself" />
        {user.smart != null && <div className="r"><span className="ri"><Icon name="spark" /></span><SwitchRow sub="Sends a message Folio can't read, with long numbers hidden" checked={user.smart} onChange={(v) => void setSmart(v)}>AI for new messages</SwitchRow></div>}
      </div>
      <div className="list rows2"><Row icon="info" title="Who helps run Folio" onClick={() => setWho(true)} /><Row icon="download" title="Download my data" onClick={onExport} /></div>
      <div className="sg-mid"><Btn className="btn danger" onClick={onDelete}><Icon name="trash" />Delete my account</Btn></div>
    </Frame>
  );
}

/* ---------- Notifications ---------- */
const ALERTS: { key: "budget" | "scholarship" | "card" | "transactions" | "daily" | "weekly" | "investing" | "updates" | "quiet"; icon: string; title: string; sub: string }[] = [
  { key: "transactions", icon: "bag", title: "Every transaction", sub: "As each one is added" },
  { key: "budget", icon: "percent", title: "Budget", sub: "Too fast, over, or back under" },
  { key: "scholarship", icon: "cap", title: "Scholarship and income", sub: "Landing soon, in, or still waiting" },
  { key: "card", icon: "card", title: "Bills and cards", sub: "Due soon, or running low" },
  { key: "daily", icon: "sun", title: "Morning summary", sub: "Yesterday, and what's left" },
  { key: "weekly", icon: "calendar", title: "Weekly recap", sub: "On Sunday evening" },
  { key: "investing", icon: "trend", title: "Investments", sub: "A stock moves 4% or more" },
  { key: "updates", icon: "gift", title: "New in Folio", sub: "When there are new things" },
  { key: "quiet", icon: "moon", title: "Quiet hours", sub: "Silent from 11 pm to 7 am" },
];
/** Notifications for this device, and which alerts the account wants (shared by all its devices). */
function Notifications({ onClose }: { onClose: () => void }) {
  const { user, setUser } = useApp(), ccy = user.baseCurrency, prefs: Record<string, boolean> = user.notify ?? {};
  const [state, setState] = useState<PushState | null>(null), [busy, setBusy] = useState(false), [test, setTest] = useState<TestResult | null>(null), [testing, setTesting] = useState(false);
  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);
  async function turnOn() {
    setBusy(true);
    try { const st = await enablePush(); setState(st); if (st === "on") toast("Notifications are on for this device"); else if (st === "denied") toast("Notifications were not allowed"); }
    catch (e: any) { toast(e.message ?? "Couldn't turn on notifications"); } finally { setBusy(false); }
  }
  async function turnOff() { setBusy(true); try { setState(await disablePush()); toast("Notifications are off for this device"); } finally { setBusy(false); } }
  async function runTest() {
    setTesting(true); setTest(null);
    try { const r = await sendTest(); setTest(r); haptic(r.ok ? "success" : "error"); } catch (e: any) { haptic("error"); toast(e.message ?? "Couldn't send a test"); } finally { setTesting(false); }
  }
  async function runLocal() { try { await showLocal(); haptic("success"); } catch (e: any) { haptic("error"); toast(e?.message ?? "This device couldn't show a notification"); } }
  async function setPref(key: string, on: boolean) { haptic("selection"); try { const r = await api("/me", { method: "PATCH", body: { notify: { [key]: on } } }); setUser(r.user); } catch (e: any) { toast(e.message); } }
  const say = state === "needs-home-screen" ? <Row icon="phone" title="Add Folio to your Home Screen first" sub={<>In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>. Open Folio from its icon and come back here.</>} />
    : state === "unsupported" ? <Row icon="warn" title="Not on this device" sub={isIOS() ? "Notifications need iOS 16.4 or later." : "This browser can't receive them. Try Chrome, Edge, Firefox or Safari."} />
    : state === "denied" ? <Row icon="warn" title="Notifications are blocked" sub={isIOS() ? "Turn them on in the iPhone's Settings › Notifications › Folio." : "Allow them for this site in your browser's settings, then come back here."} />
    : state === "on" ? <Row icon="bell" title="On for this device" end={<Btn className="btn small" disabled={busy} onClick={turnOff}>Turn off</Btn>} /> : null;
  return (
    <Frame title="Notifications" onClose={onClose} art={<Picture of={look("Dunes")} y={130} />}>
      <div className="sg-lock" aria-hidden="true"><b>{new Date().toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit" })}</b>
        <div className="sg-note"><img src="/icons/teal-180.png" alt="" /><span><b>Starbucks, {money(pretend(480, ccy), ccy)}</b>{money(pretend(36270, ccy), ccy)} left this month</span><ShopLogo name="Starbucks" /></div><i /></div>
      {state === "off" ? <Btn className="btn primary block" disabled={busy} onClick={turnOn}><Icon name="bell" />Turn on notifications</Btn> : <div className="list rows2">{say ?? <div className="r" />}</div>}
      <div className="list rows2 set-rows">{ALERTS.map((a) => <div className="r" key={a.key}><span className="ri"><Icon name={a.icon} /></span><SwitchRow sub={a.sub} checked={!!prefs[a.key]} onChange={(v) => void setPref(a.key, v)}>{a.title}</SwitchRow></div>)}</div>
      <div className="sg-mid"><Btn className="btn small" disabled={testing} onClick={runTest}><Icon name="send" />{testing ? "Sending…" : "Send a test"}</Btn>{state === "on" && <Btn className="btn small" onClick={runLocal}><Icon name="bell" />Show one here</Btn>}</div>
      {test && <TestReport result={test} />}
    </Frame>
  );
}
/** What each device's push service said to the test, in words a person can act on. */
function TestReport({ result }: { result: TestResult }) {
  if (!result.devices.length) return <p className="footnote" role="status" style={{ margin: 0 }}>No device has notifications on for this account yet. Turn them on above, on the phone you want them on.</p>;
  const date = (d: string) => new Date(d).toLocaleDateString(undefined, { day: "numeric", month: "short" });
  const why = (d: TestResult["devices"][number]) =>
    d.removed ? "Its subscription had expired, so it was removed. Open Folio on that device and turn notifications on again."
    : d.status === 403 ? `${d.service} refused Folio's signature (${d.reason}).`
    : d.status === 400 ? `${d.service} rejected the message (${d.reason}).`
    : `${d.service} didn't accept it${d.status ? ` (${d.status}${d.reason ? `: ${d.reason}` : ""})` : d.reason ? ` (${d.reason})` : ""}.`;
  return (
    <div className="stack" role="status" style={{ gap: 6 }}>
      {result.devices.map((d, i) => (
        <div key={i} className="row" style={{ gap: 10, alignItems: "flex-start" }}>
          <span className={`badge ${d.ok ? "verified" : "neg"}`}>{d.ok ? "Sent" : "Failed"}</span>
          <div className="grow">
            <div className="subhead">{d.thisDevice ? "This device" : `${d.service} device`}<span className="muted"> · on since {date(d.since)}</span></div>
            <div className="footnote muted">{d.ok ? `${d.service} accepted it. It should appear within a few seconds.` : why(d)}</div>
          </div>
        </div>
      ))}
      {result.ok && <p className="caption faint" style={{ margin: 0 }}>Sent but nothing appeared? {isIOS() ? "On the iPhone: Settings → Notifications → Folio → Allow Notifications, and check a Focus mode isn't holding it." : "Check this browser and your system allow notifications from Folio."}</p>}
    </div>
  );
}

/* ---------- Display ---------- */
const THEMES: { value: ThemePref; label: string }[] = [{ value: "system", label: "Automatic" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }];
function Display({ onClose }: { onClose: () => void }) {
  const theme = useTheme(), { user, setUser, refresh, version, accounts } = useApp(), [feel, setFeel] = useState(hapticsOn), fx = useLoad(() => api("/fx"), [version]);
  const card = accounts.find((a) => a.kind === "card") ?? CARD_C;
  async function base(c: string) {
    if (c === user.baseCurrency) return;
    if (!(await confirmAction({ title: `Use ${c}?`, message: `Your budget, category limits, plans and savings goal are converted to ${c} at today's rate.`, confirm: `Use ${c}` }))) return;
    try { const r = await api("/me", { method: "PATCH", body: { baseCurrency: c } }); setUser(r.user); refresh(); toast(`Folio now counts in ${c}`); } catch (e: any) { toast(e.message); }
  }
  return (
    <Frame title="Display" onClose={onClose} ink>
      <div className="sg-looks" role="radiogroup" aria-label="Theme">{THEMES.map((t) => <button key={t.value} type="button" role="radio" aria-checked={theme.pref === t.value} aria-label={t.label} onClick={() => { haptic("selection"); theme.setPref(t.value); }}>
        <span className="sg-ph">{t.value === "system" ? <><Tiny light card={card} /><span className="sg-half"><Tiny light={false} card={card} /></span></> : <Tiny light={t.value === "light"} card={card} />}</span><b>{t.label}</b></button>)}</div>
      <div className="list rows2 set-rows">
        <div className="r"><span className="ri"><Icon name="coins" /></span><span className="rt">Main currency<small className="wrap">For budgets and totals</small></span>
          <PillSelect className="set-pick" align="end" label="Main currency" value={user.baseCurrency} onChange={base} options={CURRENCIES.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` }))} face={<>{user.baseCurrency}<Icon name="chevDown" className="pm-chev" /></>} /></div>
        <div className="r"><span className="ri"><Icon name="wave" /></span><SwitchRow sub="A tap when it's done" checked={feel} onChange={(v) => { setHapticsOn(v); setFeel(v); if (v) haptic("success"); }}>Vibration</SwitchRow></div>
        <Rates data={fx.data} />
      </div>
    </Frame>
  );
}
/** Folio's rates are live; a rate typed here takes their place. */
function Rates({ data }: { data: any }) {
  const { user, refresh } = useApp();
  const [ccy, setCcy] = useState(CURRENCIES.find((c) => c !== user.baseCurrency)!), [rate, setRate] = useState(""), [error, setError] = useState("");
  async function add() { try { await api(`/fx/${ccy}`, { method: "PUT", body: { rate } }); setRate(""); setError(""); refresh(); toast("Rate saved"); } catch (e: any) { setError(e.message); } }
  return (
    <details className="fold"><summary className="r"><span className="ri"><Icon name="swap" /></span><span className="rt">Exchange rates<small className="wrap">{data?.rates.length ? `${data.rates.length} of your own` : "Live. Set your own if you like"}</small></span><Icon name="chevDown" /></summary>
      <div className="stack fold-in" style={{ gap: 12 }}>
        {(data?.rates ?? []).map((r: any) => (
          <div className="between" key={r.currency}><span className="num">1 {r.currency} = {r.rate} {user.baseCurrency}<span className="footnote muted" style={{ display: "block" }}>Set {fmtDate(r.updatedAt)}</span></span>
            <IconBtn icon="trash" label={`Remove ${r.currency} rate`} onClick={async () => { try { await api(`/fx/${r.currency}`, { method: "DELETE" }); refresh(); } catch (e: any) { toast(e.message); } }} /></div>
        ))}
        <div className="form-row">
          <Select label="Currency" value={ccy} onChange={(e) => setCcy(e.target.value)}>{CURRENCIES.filter((c) => c !== user.baseCurrency).map((c) => <option key={c}>{c}</option>)}</Select>
          <Field label={`1 ${ccy} in ${user.baseCurrency}`}><TextInput className="num" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Rate" /></Field>
        </div>
        <Btn className="btn block" type="button" disabled={!rate} onClick={add}>Use this rate</Btn>
        {error && <p className="error" role="alert">{error}</p>}
      </div>
    </details>
  );
}

/* ---------- Help ---------- */
function Help({ onClose }: { onClose: () => void }) {
  const { startTour } = useApp(), touch = matchMedia("(pointer: coarse)").matches;
  const film = (title: string, line: string, of: CardLook, seed: number, run: () => void, picture: ReactNode) => (close: () => void) =>
    <button type="button" className="sg-film" onClick={() => { close(); setTimeout(run, 320); }}><Art look={of} seed={seed} className="sg-film-art" /><span className="sg-film-pic" aria-hidden="true">{picture}</span><span className="sg-film-say"><b>{title}</b><small>{line}</small></span><i><Icon name="start" /></i></button>;
  const tour = film("Tour of Folio", "A minute, on your own numbers", look("Scales"), 5527, startTour, <span className="sg-mini"><span><WalletCard account={CARD_C} mini /></span><svg viewBox="0 0 100 64" preserveAspectRatio="none"><path d={FLAP} /></svg></span>);
  const swipes = film("Swipes and holds", "Try them on a pretend payment", PAGE_LOOKS.pay, PAGE_LOOKS.pay.seed, () => window.dispatchEvent(new Event("folio:lesson")), <span className="sg-swipe"><Icon name="trash" /><span><ShopLogo name="Lawson" /><b>Lawson</b></span><i /></span>);
  return <Frame title="Help" onClose={onClose} ink>{(close) => <>{tour(close)}{touch && swipes(close)}</>}</Frame>;
}
