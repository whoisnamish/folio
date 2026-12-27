import { Avatar, Btn, IconBtn, Select, SwitchRow, TextInput } from "../ui/controls.tsx";
import { Suspense, useEffect, useRef, useState } from "react";
import { lazyGlass } from "../ui/calm.ts";
const PhotoMenu = lazyGlass(() => import("./ProfilePopups.tsx").then((m) => m.PhotoMenu));
const NameDialog = lazyGlass(() => import("./ProfilePopups.tsx").then((m) => m.NameDialog));
import { api, type Category } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES } from "../../shared/money.ts";
import { fmtDate, formatMoney, slotColor } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Field, Sheet, toast, useLoad, useSheetClose, confirmAction, Segmented } from "../ui/kit.tsx";
import { CategorySheet } from "./Plan.tsx";
import { AutomationSheet } from "./Automation.tsx";
import { currencyName } from "../ui/parts.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { takeHandoff, useTheme, type ThemePref } from "../ui/prefs.ts";
const THEME_LABEL: Record<ThemePref, string> = { system: "Automatic", light: "Light", dark: "Dark" };
import { disablePush, enablePush, forgetPush, isIOS, pushState, sendTest, showLocal, type PushState, type TestResult } from "../ui/push.ts";
import { haptic, hapticsOn, setHapticsOn } from "../ui/haptics.ts";

export function Settings() {
  const { user, setUser, version, startTour, accounts, openDesign } = useApp();
  const theme = useTheme();
  const [cat, setCat] = useState<Category | "new" | null>(null);
  const [sheet, setSheet] = useState<"display" | "security" | "help" | "categories" | "notify" | "privacy" | "automation" | null>(() => { const to = takeHandoff("settings"); return to === "notify" || to === "automation" ? to : null; });
  const rules = useLoad(() => api("/categories"), [version]);
  const fx = useLoad(() => api("/fx"), [version]);

  async function signOut() { await forgetPush().catch(() => {}); try { await api("/auth/logout", { method: "POST" }); setUser(null); } catch (e: any) { toast(e.status === 0 ? "You need a connection to sign out." : e.message); } }
  async function exportData() {
    let data;
    try { data = await api("/export"); } catch (e: any) { toast(e.message); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `folio-export-${new Date().toISOString().slice(0, 10)}.json` }).click();
    URL.revokeObjectURL(url);
  }
  async function deleteAccount() {
    let password = "";
    if (!(await confirmAction({ title: "Delete your account?", message: "This permanently deletes your account and every record in it. It cannot be undone.", confirm: "Delete Account", destructive: true, requireText: "DELETE",
      password: { hint: "Signed up with Google? Leave this empty if you signed in within the last 10 minutes.", onPassword: (p) => { password = p; } } }))) return;
    try { await api("/me", { method: "DELETE", body: { password } }); setUser(null); }
    catch (e: any) { toast(e.message ?? "Couldn't delete your account."); }
  }
  const Row = ({ icon, title, sub, value, onClick, danger }: { icon: string; title: string; sub?: string; value?: string; onClick: () => void; danger?: boolean }) => (
    <button className="r" onClick={onClick} style={danger ? { color: "var(--negative)" } : undefined}>
      <span className="ri" data-icon={danger ? "trash" : icon}><Icon name={icon} /></span>
      <span className="rt">{title}{sub && <small>{sub}</small>}</span>
      {value && <span className="rv">{value}</span>}<Icon name="chevron" className="chev" />
    </button>
  );
  const at = <T extends string>(k: T) => sheet === k;
  return (
    <div className="screen stack" style={{ gap: 18 }}>
      <header className="top-bar"><h1 className="page-title">Profile</h1></header>
      <ProfileHead />
      <div className="settings-grid">
        <div className="list rows2 rise">
          <Row icon="bell" title="Notifications" onClick={() => setSheet("notify")} />
          <Row icon="bolt" title="Automation" value={user.hasIngestToken ? "On" : "Off"} onClick={() => setSheet("automation")} />
          {accounts.length > 0 && <Row icon="card" title="Card studio" onClick={openDesign} />}
          <Row icon="grid" title="Categories" onClick={() => setSheet("categories")} />
          <Row icon="sun" title="Display" value={`${THEME_LABEL[theme.pref]} · ${user.baseCurrency}`} onClick={() => setSheet("display")} />
        </div>
        <div className="list rows2 rise">
          <Row icon="lock" title="Security" onClick={() => setSheet("security")} />
          <Row icon="shield" title="Privacy and data" onClick={() => setSheet("privacy")} />
          <Row icon="help" title="Help" onClick={() => setSheet("help")} />
          <Row icon="out" title="Sign out" onClick={signOut} />
        </div>
      </div>

      {at("notify") && <SimpleSheet title="Notifications" onClose={() => setSheet(null)}><Notifications /></SimpleSheet>}
      {at("privacy") && <SimpleSheet title="Privacy and data" onClose={() => setSheet(null)}>
        <p className="subhead">Your password is scrambled before it is saved, so nobody can read it, not even Folio. Every record is tied to your account. Folio stores only the last four digits of a card and never a full number or CVV. Bank messages you paste or forward are sent to Folio's server, read there and kept with the transaction, with card numbers masked first.</p>
        <p className="subhead">Folio runs on Vercel, with its database at Supabase. Exchange rates come from the European Central Bank via Frankfurter and share prices from NSE; neither is told who you are. Market charts come from TradingView, which sees your device when a chart is open. If you use them, Google handles Google sign-in, Resend sends password emails, and Apple or Google deliver notifications.</p>
        <Btn className="btn block" onClick={exportData}><Icon name="download" />Download my data</Btn>
        <Btn className="btn danger block" onClick={() => { setSheet(null); setTimeout(deleteAccount, 280); }}><Icon name="trash" />Delete my account</Btn>
      </SimpleSheet>}
      {at("security") && <SecuritySheet onClose={() => setSheet(null)} />}
      {at("automation") && <AutomationSheet onClose={() => setSheet(null)} />}
      {at("display") && <DisplaySheet fx={fx.data} onClose={() => setSheet(null)} />}
      {at("help") && <SimpleSheet title="Help" onClose={() => setSheet(null)}>
        <div className="list rows2">
          <Row icon="info" title="Tour of Folio" onClick={() => { setSheet(null); setTimeout(startTour, 280); }} />
          {matchMedia("(pointer: coarse)").matches && <Row icon="wave" title="Swipes and holds" onClick={() => { setSheet(null); setTimeout(() => window.dispatchEvent(new Event("folio:lesson")), 280); }} />}
        </div>
      </SimpleSheet>}
      {at("categories") && <CategoriesSheet rules={rules.data?.rules ?? []} onClose={() => setSheet(null)} onOpen={(c) => { setSheet(null); setTimeout(() => setCat(c), 260); }} />}
      {cat && <CategorySheet category={cat} onClose={() => setCat(null)} />}
    </div>
  );
}

/** A photo from the phone, cropped square and shrunk here, so a big picture never leaves the device. */
async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("That file isn't a picture Folio can read."); });
  const side = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 256); g.imageSmoothingQuality = "high";
  g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return c.toDataURL("image/jpeg", 0.86);
}
function ProfileHead() {
  const { user, setUser } = useApp();
  const file = useRef<HTMLInputElement>(null), [naming, setNaming] = useState(false);
  async function save(body: object, said: string) { try { const r = await api("/me", { method: "PATCH", body }); setUser(r.user); haptic("success"); toast(said); } catch (e: any) { toast(e.message); } }
  return (
    <section className="profile-head rise" data-tour="profile">
      <input ref={file} type="file" accept="image/*" hidden aria-label="Profile photo" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { await save({ avatar: await shrink(f) }, "Photo saved"); } catch (x: any) { toast(x.message); } }} />
      <Suspense fallback={<span className="pf-photo"><Avatar className="xl" name={user.name} src={user.avatar} /></span>}><PhotoMenu has={!!user.avatar} onPick={() => file.current?.click()} onRemove={() => save({ avatar: null }, "Photo removed")} onName={() => setNaming(true)}><Avatar className="xl" name={user.name} src={user.avatar} /><i className="pf-cam"><Icon name="camera" /></i></PhotoMenu></Suspense>
      <h1 style={{ overflowWrap: "anywhere" }}>{user.name}</h1>
      <span className="handle">{user.email}</span>
      {naming && <Suspense fallback={null}><NameDialog name={user.name} onSave={(name) => save({ name }, "Name saved")} onGone={() => setNaming(false)} /></Suspense>}
    </section>
  );
}
function DisplaySheet({ fx, onClose }: { fx: any; onClose: () => void }) {
  const theme = useTheme(), { user, setUser, refresh } = useApp(), [feel, setFeel] = useState(hapticsOn);
  async function base(c: string) {
    if (c === user.baseCurrency) return;
    if (!(await confirmAction({ title: `Use ${c}?`, message: `Your budget, category limits, plans and savings goal are converted to ${c} at today's rate.`, confirm: `Use ${c}` }))) return;
    try { const r = await api("/me", { method: "PATCH", body: { baseCurrency: c } }); setUser(r.user); refresh(); toast(`Folio now counts in ${c}`); } catch (e: any) { toast(e.message); }
  }
  return (
    <SimpleSheet title="Display" onClose={onClose}>
      <Segmented label="Theme" value={theme.pref} onChange={theme.setPref} options={[{ value: "system", label: "Automatic" }, { value: "light", label: "Light" }, { value: "dark", label: "Dark" }]} />
      <div className="list rows2 set-rows">
        <div className="r"><span className="ri"><Icon name="coins" /></span><span className="rt">Main currency<small className="wrap">For budgets and totals</small></span>
          <PillSelect className="set-pick" align="end" label="Main currency" value={user.baseCurrency} onChange={base} options={CURRENCIES.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` }))} face={<>{user.baseCurrency}<Icon name="chevDown" className="pm-chev" /></>} /></div>
        <div className="r"><span className="ri"><Icon name="wave" /></span><SwitchRow sub="A tap when it's done" checked={feel} onChange={(v) => { setHapticsOn(v); setFeel(v); if (v) haptic("success"); }}>Vibration</SwitchRow></div>
        <Rates data={fx} />
      </div>
    </SimpleSheet>
  );
}
function SecuritySheet({ onClose }: { onClose: () => void }) {
  const { user, setUser } = useApp();
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [error, setError] = useState("");
  async function save(e: React.FormEvent) { e.preventDefault(); setError(""); try { const sub = await navigator.serviceWorker?.getRegistration().then((r) => r?.pushManager?.getSubscription()).catch(() => null); await api("/me/password", { body: { current, next, endpoint: sub?.endpoint } }); setCurrent(""); setNext(""); toast(user.hasIngestToken ? "Password changed. Other devices are signed out, and your shortcuts need a new link." : "Password changed. Other devices were signed out."); setUser({ ...user, hasIngestToken: false }); } catch (x: any) { setError(x.message); } }
  return (
    <SimpleSheet title="Security" onClose={onClose}>
      <Devices />
      <form className="card stack sec-form" style={{ gap: 12 }} onSubmit={save}>
        <div className="headline">Change password</div>
        <Field label="Current password"><TextInput type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
        <Field label="New password, 10 characters or more"><TextInput type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
        {error && <p className="error" role="alert">{error}</p>}
        <Btn className="btn primary block" type="submit" disabled={!current || next.length < 10}>Change password</Btn>
      </form>
    </SimpleSheet>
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

/** Categories and the merchants Folio has learned, kept out of the main Settings list. */
function CategoriesSheet({ rules, onClose, onOpen }: { rules: any[]; onClose: () => void; onOpen: (c: Category | "new") => void }) {
  const { user, categories, refresh } = useApp();
  return (
    <Sheet title="Categories" cancelLabel="Done" onClose={onClose}>
      <div className="list">
        {categories.map((c) => (
          <button className="cell" key={c.id} onClick={() => onOpen(c)}>
            <span className="tx-icon" style={{ ["--tint" as any]: slotColor(c.slot), width: 30, height: 30 }}><Icon name={c.icon} style={{ width: 17, height: 17 }} /></span>
            <span className="grow truncate">{c.name}</span>
            <span className="value subhead">{c.kind === "transfer" ? "Not spending" : c.budgetMinor != null ? formatMoney(c.budgetMinor, user.baseCurrency) : ""}</span>
            <Icon name="chevron" className="chev" />
          </button>
        ))}
        <button className="cell" onClick={() => onOpen("new")}><Icon name="plus" style={{ width: 20, height: 20 }} />Add category</button>
      </div>
      <div className="section-label" style={{ paddingTop: 8 }}>Learned merchants</div>
      <div className="list">
        {rules.map((r: any) => (
          <div className="cell" key={r.id}>
            <span className="grow"><span>{r.merchant}</span><span className="footnote muted" style={{ display: "block" }}>Always filed under {r.category}</span></span>
            <button className="icon-btn" aria-label={`Forget ${r.merchant}`} style={{ color: "var(--negative)" }} onClick={async () => { try { await api(`/rules/${r.id}`, { method: "DELETE" }); refresh(); toast("Rule removed"); } catch (e: any) { toast(e.message); } }}><Icon name="trash" /></button>
          </div>
        ))}
        {rules.length === 0 && <div className="cell subhead muted">When you change a transaction's category, Folio remembers the merchant and lists it here.</div>}
      </div>
    </Sheet>
  );
}

const ALERTS: { key: "budget" | "scholarship" | "card" | "transactions" | "daily" | "weekly" | "investing" | "updates" | "quiet"; icon: string; title: string; sub: string }[] = [
  { key: "transactions", icon: "tray", title: "Every transaction", sub: "Whenever anyone on your account adds one (pasted SMS, by hand or automatic): what, where and on which card" },
  { key: "budget", icon: "percent", title: "Budget", sub: "Spending fast, at your alert level, over, and back under" },
  { key: "scholarship", icon: "cap", title: "Scholarship and income", sub: "Landing soon, just came in, or still waiting" },
  { key: "card", icon: "card", title: "Bills and cards", sub: "Rent, a bill or a card payment due within three days, and a forex card running low" },
  { key: "daily", icon: "calendar", title: "Morning summary", sub: "Yesterday's spending and what's left for the month" },
  { key: "weekly", icon: "pie", title: "Weekly recap", sub: "Sunday evening: your week against the one before" },
  { key: "investing", icon: "trend", title: "Investments", sub: "When one of your stocks moves 4% or more" },
  { key: "updates", icon: "gift", title: "New in Folio", sub: "When an update brings new things, and what it fixed" },
  { key: "quiet", icon: "moon", title: "Quiet hours", sub: "Nothing between 11 pm and 7 am; it waits for the morning" },
];

/** Push notifications for this device, and which alerts the account wants (shared by all its devices). */
function Notifications() {
  const { user, setUser } = useApp();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { pushState().then(setState).catch(() => setState("unsupported")); }, []);
  const prefs: Record<string, boolean> = user.notify ?? {};
  async function turnOn() {
    setBusy(true);
    try { const st = await enablePush(); setState(st); if (st === "on") toast("Notifications are on for this device"); else if (st === "denied") toast("Notifications were not allowed"); }
    catch (e: any) { toast(e.message ?? "Couldn't turn on notifications"); }
    finally { setBusy(false); }
  }
  async function turnOff() { setBusy(true); try { setState(await disablePush()); toast("Notifications are off for this device"); } finally { setBusy(false); } }
  const [test, setTest] = useState<TestResult | null>(null);
  const [testing, setTesting] = useState(false);
  async function runTest() {
    setTesting(true); setTest(null);
    try { const r = await sendTest(); setTest(r); haptic(r.ok ? "success" : "error"); }
    catch (e: any) { haptic("error"); toast(e.message ?? "Couldn't send a test"); }
    finally { setTesting(false); }
  }
  async function runLocal() {
    try { await showLocal(); haptic("success"); }
    catch (e: any) { haptic("error"); toast(e?.message ?? "This device couldn't show a notification"); }
  }
  async function setPref(key: string, on: boolean) {
    try { const r = await api("/me", { method: "PATCH", body: { notify: { [key]: on } } }); setUser(r.user); } catch (e: any) { toast(e.message); }
  }
  return (
    <section>
      <div className="stack" style={{ gap: 12 }}>
        <div className="card stack notif-card" style={{ gap: 10 }}>
          {state === "needs-home-screen" && (<>
            <div className="headline">Add Folio to your Home Screen first</div>
            <p className="subhead muted" style={{ margin: 0 }}>iPhone delivers notifications to apps on the Home Screen. In Safari, tap <b>Share</b>, then <b>Add to Home Screen</b>, then open Folio from its icon and come back here.</p>
          </>)}
          {state === "unsupported" && <p className="subhead muted" style={{ margin: 0 }}>{isIOS() ? "Notifications need iOS 16.4 or later." : "This browser can't receive notifications. Try Chrome, Edge, Firefox or Safari."}</p>}
          {state === "denied" && (<>
            <div className="headline">Notifications are blocked</div>
            <p className="subhead muted" style={{ margin: 0 }}>{isIOS() ? "Turn them on in the iPhone's Settings → Notifications → Folio." : "Allow notifications for this site in your browser's settings, then come back here."}</p>
          </>)}
          {state === "off" && (<>
            <div className="headline">Get notified about your money</div>
            <p className="subhead muted" style={{ margin: 0 }}>Budget alerts, payments due and new transactions, on your lock screen.</p>
            <Btn className="btn primary" disabled={busy} onClick={turnOn}><Icon name="bell" />Turn on notifications</Btn>
          </>)}
          {state === "on" && (<>
            <div className="row" style={{ gap: 10 }}><span className="badge verified">On</span><span className="subhead">Notifications are on for this device</span></div>
            <Btn className="btn gray" disabled={busy} onClick={turnOff}>Turn off on this device</Btn>
          </>)}
          {state === null && <div className="skeleton" style={{ height: 44 }} />}
        </div>
        <div className="card stack notif-test" style={{ gap: 10 }}>
          <div className="headline">Test notifications</div>
          <p className="subhead muted" style={{ margin: 0 }}>Sends a test to every device with notifications on, and shows what {isIOS() ? "Apple" : "your browser"} said about each.</p>
          <div className="duo">
            <Btn className="btn primary" disabled={testing} onClick={runTest}><Icon name="send" />{testing ? "Sending…" : "Send a test"}</Btn>
            {state === "on" && <Btn className="btn gray" onClick={runLocal}><Icon name="bell" />Show one here</Btn>}
          </div>
          {test && <TestReport result={test} />}
        </div>
        <div className="list">
          {ALERTS.map((a) => (
            <div className="cell notif-row" key={a.key}>
              <span className="tx-icon soft" style={{ ["--tint" as any]: "var(--accent)" }}><Icon name={a.icon} /></span>
              <SwitchRow sub={a.sub} checked={!!prefs[a.key]} onChange={(v) => { haptic("selection"); setPref(a.key, v); }}>{a.title}</SwitchRow>
            </div>
          ))}
        </div>
      </div>
    </section>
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

/** "3 min ago", "2 h ago", "5 Dec": when a device was last used. */
const ago = (iso: string) => {
  const m = Math.round((Date.now() - Date.parse(iso)) / 60e3);
  return m < 2 ? "Active now" : m < 60 ? `${m} min ago` : m < 24 * 60 ? `${Math.round(m / 60)} h ago` : fmtDate(iso.slice(0, 10), { day: "numeric", month: "short" });
};
interface Device { id: string; device: string; signedInAt: string; lastSeen: string; current: boolean }
/** Every device signed in to this account; any but this one can be signed out. */
function Devices() {
  const list = useLoad<{ sessions: Device[] }>(() => api("/sessions"), []);
  const [gone, setGone] = useState<string[]>([]);
  const rows = (list.data?.sessions ?? []).filter((d) => !gone.includes(d.id));
  async function end(id: string) {
    try { await api(`/sessions/${id}`, { method: "DELETE" }); haptic("success"); setGone((g) => [...g, ...(id === "others" ? rows.filter((r) => !r.current).map((r) => r.id) : [id])]); }
    catch (e: any) { toast(e.message ?? "Couldn't sign that device out."); }
  }
  if (!list.data) return <p className="subhead muted">Loading…</p>;
  return (
    <>
      <div className="list rows2">
        {rows.map((d) => (
          <div key={d.id} className="r" style={{ cursor: "default" }}>
            <span className="ri"><Icon name={/iPhone|Android|iPad/.test(d.device) ? "phone" : "globe"} /></span>
            <span className="rt">{d.device}<small className="wrap">{d.current ? "" : `${ago(d.lastSeen)}, `}{d.current ? "Signed" : "signed"} in {fmtDate(d.signedInAt.slice(0, 10), { day: "numeric", month: "short" })}</small></span>{d.current && <span className="rv on">This device</span>}
            {!d.current && <Btn className="btn gray small" onClick={() => end(d.id)} aria-label={`Sign out ${d.device}`}>Sign out</Btn>}
          </div>
        ))}
      </div>
      {rows.length > 2 && <Btn className="btn block" onClick={() => end("others")}><Icon name="out" />Sign out everywhere else</Btn>}
      <p className="caption faint" style={{ margin: "0 4px" }}>You stay signed in for 30 days. A new password signs out every other device.</p>
    </>
  );
}

function SimpleSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const sheet = useSheetClose(onClose);
  return <Sheet closeRef={sheet.ref} title={title} onClose={onClose} cancelLabel="Done">{children}</Sheet>;
}

