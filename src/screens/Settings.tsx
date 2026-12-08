import { useEffect, useState } from "react";
import { api, type Category } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES } from "../../shared/money.ts";
import { fmtDate, formatMoney, slotColor } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { LogoMark } from "../ui/Logo.tsx";
import { Field, Sheet, toast, useLoad, useSheetClose, confirmAction, Segmented } from "../ui/kit.tsx";
import { CategorySheet } from "./Plan.tsx";
import { Reveal } from "../ui/Reveal.tsx";
import { takeHandoff } from "../ui/prefs.ts";
import { disablePush, enablePush, isIOS, pushState, type PushState } from "../ui/push.ts";

export function Settings() {
  const { user, setUser, accounts, categories, version, refresh, openAccount, openImport, startTour } = useApp();
  const [cat, setCat] = useState<Category | "new" | null>(null);
  const [sheet, setSheet] = useState<"profile" | "password" | "market" | "ai" | "fx" | "categories" | "notify" | "privacy" | "accounts" | null>(() => (takeHandoff("settings") === "groww" ? "market" : null));
  const rules = useLoad(() => api("/categories"), [version]);
  const fx = useLoad(() => api("/fx"), [version]);

  async function signOut() { await api("/auth/logout", { method: "POST" }); setUser(null); }
  async function exportData() {
    const data = await api("/export");
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `folio-export-${new Date().toISOString().slice(0, 10)}.json` }).click();
    URL.revokeObjectURL(url);
  }
  async function deleteAccount() {
    if (!(await confirmAction({ title: "Delete your account?", message: "This permanently deletes your account and every record in it. It cannot be undone.", confirm: "Delete Account", destructive: true, requireText: "DELETE" }))) return;
    await api("/me", { method: "DELETE" }); setUser(null);
  }
  const Row = ({ icon, title, sub, value, onClick, danger }: { icon: string; title: string; sub?: string; value?: string; onClick: () => void; danger?: boolean }) => (
    <button className="r" onClick={onClick} style={danger ? { color: "var(--negative)" } : undefined}>
      <span className="ri" style={danger ? { color: "var(--negative)" } : undefined}><Icon name={icon} /></span>
      <span className="rt">{title}{sub && <small>{sub}</small>}</span>
      {value && <span className="rv">{value}</span>}<Icon name="chevron" className="chev" />
    </button>
  );
  const handle = "@" + user.email.split("@")[0].toLowerCase().replace(/[^a-z0-9._]/g, "");
  async function invite() {
    const data = { title: "Folio", text: "Folio reads your bank messages and keeps track of your money.", url: location.origin };
    if (navigator.share) { try { await navigator.share(data); } catch { /* share cancelled */ } return; }
    try { await navigator.clipboard.writeText(data.url); toast("Link copied"); } catch { toast(`Share this link: ${data.url}`, undefined, 6000); }
  }

  return (
    <div className="screen stack" style={{ gap: 18 }}>
      <header className="top-bar"><h1 className="page-title">Profile</h1><button className="circle-btn glass" aria-label="Sign out" onClick={signOut}><Icon name="out" /></button></header>

      <div className="profile-layout">
      <aside className="profile-side panel rise" data-tour="profile">
      <section className="profile-head">
        <button className="avatar xl" onClick={() => setSheet("profile")} aria-label="Edit profile">{user.name[0]?.toUpperCase()}</button>
        <h1>{user.name}</h1>
        <span className="handle">{handle} · budgets in {user.baseCurrency}</span>
        <button className="btn gray small" style={{ marginTop: 6, borderRadius: 980 }} onClick={() => setSheet("profile")}>Edit profile</button>
      </section>

      <div className="profile-stats">
        <div><b>{accounts.length}</b><small>Accounts</small></div>
        <div><b>{categories.length}</b><small>Categories</small></div>
        <div><b>{user.baseCurrency}</b><small>Currency</small></div>
      </div>
      <div className="tile-duo">
        <button className="gl-card" onClick={invite}><span className="ti"><Icon name="gift" /></span><span><b>Invite</b><small>Share Folio</small></span></button>
        <button className="gl-card" onClick={startTour}><span className="ti"><Icon name="question" /></span><span><b>Get help</b><small>Replay the guide</small></span></button>
      </div>

      </aside>
      <div className="settings-grid">
        <section className="rise">
          <div className="group-label">Account</div>
          <div className="list rows2">
            <Row icon="user" title="Personal info" sub={user.email} onClick={() => setSheet("profile")} />
            <Row icon="inbox" title="Inbox" sub="Alerts and notifications" onClick={() => setSheet("notify")} />
            <Row icon="doc" title="Statements" sub="Export all your records" onClick={exportData} />
            <Row icon="card" title="Accounts and cards" value={`${accounts.length}`} onClick={() => setSheet("accounts")} />
          </div>
        </section>

        <section className="rise">
          <div className="group-label">Connections</div>
          <div className="list rows2">
            <Row icon="trend" title="Groww" sub="Live Indian share prices" value={user.marketSource === "owner" ? "Owner key" : user.hasMarketKey ? "Connected" : "Not set"} onClick={() => setSheet("market")} />
            <Row icon="spark" title="AI answers (Claude)" value={user.hasAssistantKey ? "Connected" : "Off"} onClick={() => setSheet("ai")} />
            <Row icon="tray" title="Bank message import" value={user.hasIngestToken ? "Token active" : ""} onClick={() => openImport()} />
            <Row icon="swap" title="Exchange rates" sub="Your own rates for budgets" value={fx.data?.rates.length ? `${fx.data.rates.length} set` : "Live"} onClick={() => setSheet("fx")} />
          </div>
        </section>

        <section className="rise">
          <div className="group-label">Settings</div>
          <div className="list rows2">
            <Row icon="pie" title="Categories and budgets" value={`${categories.length}`} onClick={() => setSheet("categories")} />
            <Row icon="repeat" title="Learned merchants" value={`${rules.data?.rules.length ?? 0}`} onClick={() => setSheet("categories")} />
            <Row icon="question" title="Replay the guide" sub="A quick tour of Folio" onClick={startTour} />
            <Row icon="refresh" title="Show setup next time" value={user.onboarded ? "Off" : "On"} onClick={async () => {
              try { const r = await api("/me", { method: "PATCH", body: { onboarded: !user.onboarded } }); setUser(r.user); toast(r.user.onboarded ? "Setup won't show next time" : "Setup will show next time you open Folio"); } catch (e: any) { toast(e.message); }
            }} />
          </div>
        </section>

        <section className="rise">
          <div className="group-label">Security and privacy</div>
          <div className="list rows2">
            <Row icon="lock" title="Change password" onClick={() => setSheet("password")} />
            <Row icon="shield" title="Privacy" sub="How your data is kept" onClick={() => setSheet("privacy")} />
            <Row icon="out" title="Sign out" onClick={signOut} />
            <Row icon="trash" title="Delete account and all data" danger onClick={deleteAccount} />
          </div>
        </section>
      </div>
      </div>

      {sheet === "notify" && <SimpleSheet title="Inbox" onClose={() => setSheet(null)}><Notifications /></SimpleSheet>}
      {sheet === "privacy" && <SimpleSheet title="Privacy" onClose={() => setSheet(null)}>
        <p className="subhead">Passwords are hashed with scrypt, API keys are encrypted at rest, and every record is tied to your account. Folio stores only the last four digits of a card and never a full number or CVV.</p>
        <p className="subhead">Exchange rates come from the European Central Bank via Frankfurter; share prices from Groww using your own key. Nothing about you is sent to either.</p>
        <button className="btn gray block" onClick={exportData}><Icon name="doc" />Download my data</button>
      </SimpleSheet>}
      {sheet === "accounts" && <SimpleSheet title="Accounts and cards" onClose={() => setSheet(null)}>
        <div className="list rows2">
          {accounts.map((a) => <Row key={a.id} icon={a.kind === "wallet" || a.kind === "cash" ? "wallet" : "card"} title={a.name} sub={`${a.last4 ? `•••• ${a.last4} · ` : ""}${a.balanceMinor != null ? formatMoney(a.balanceMinor, a.currency) : a.currency}`} onClick={() => { setSheet(null); openAccount(a); }} />)}
          <Row icon="plus" title="Add account" onClick={() => { setSheet(null); openAccount("new"); }} />
        </div>
      </SimpleSheet>}
      {cat && <CategorySheet category={cat} onClose={() => setCat(null)} />}
      {sheet === "profile" && <ProfileSheet onClose={() => setSheet(null)} />}
      {sheet === "password" && <PasswordSheet onClose={() => setSheet(null)} />}
      {sheet === "market" && <GrowwSheet onClose={() => setSheet(null)} />}
      {sheet === "ai" && <KeySheet field="anthropic" title="AI answers" has={user.hasAssistantKey} onClose={() => setSheet(null)}
        blurb="Without a key, the assistant answers common questions directly from your records. With an Anthropic API key, questions it cannot answer that way are sent to Claude together with a summary of your records (totals, recent transactions, income and holdings — never passwords, card numbers or the original bank messages). Those answers are labelled AI-generated. If Claude declines a request, the API retries it once on a fallback model." />}
      {sheet === "fx" && <FxSheet data={fx.data} onClose={() => setSheet(null)} />}
      {sheet === "categories" && <CategoriesSheet rules={rules.data?.rules ?? []} onClose={() => setSheet(null)} onOpen={(c) => { setSheet(null); setTimeout(() => setCat(c), 260); }} />}
    </div>
  );
}

function ProfileSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, setUser, refresh } = useApp();
  const [name, setName] = useState(user.name), [base, setBase] = useState(user.baseCurrency), [error, setError] = useState("");
  async function save() {
    try {
      const body: any = { name, baseCurrency: base };
      if (base !== user.baseCurrency) body.monthlyBudget = null; // a budget in the old currency no longer applies
      const r = await api("/me", { method: "PATCH", body }); setUser(r.user); refresh(); toast("Saved"); sheet.dismiss();
    } catch (e: any) { setError(e.message); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Profile" onClose={onClose} action={<button className="btn plain" style={{ fontWeight: 700 }} onClick={save}>Save</button>}>
      <Field label="Name"><input className="input" value={name} onChange={(e) => setName(e.target.value)} /></Field>
      <Field label="Main currency for budgets"><select className="input" value={base} onChange={(e) => setBase(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
      {base !== user.baseCurrency && <p className="footnote muted">Changing the main currency clears your monthly budget; category limits keep their numbers and are read in {base}.</p>}
      {error && <p className="error" role="alert">{error}</p>}
    </Sheet>
  );
}
function PasswordSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const [current, setCurrent] = useState(""), [next, setNext] = useState(""), [error, setError] = useState("");
  async function save() { try { await api("/me/password", { body: { current, next } }); toast("Password changed. Other devices were signed out."); sheet.dismiss(); } catch (e: any) { setError(e.message); } }
  return (
    <Sheet closeRef={sheet.ref} title="Change password" onClose={onClose} action={<button className="btn plain" style={{ fontWeight: 700 }} onClick={save}>Save</button>}>
      <Field label="Current password"><input className="input" type="password" autoComplete="current-password" value={current} onChange={(e) => setCurrent(e.target.value)} /></Field>
      <Field label="New password (10 characters or more)"><input className="input" type="password" autoComplete="new-password" value={next} onChange={(e) => setNext(e.target.value)} /></Field>
      {error && <p className="error" role="alert">{error}</p>}
    </Sheet>
  );
}
function KeySheet({ field, title, blurb, has, onClose }: { field: string; title: string; blurb: string; has: boolean; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { setUser, refresh } = useApp();
  const [key, setKey] = useState(""), [error, setError] = useState("");
  async function save(value: string | null) { try { const r = await api("/me/keys", { method: "PUT", body: { [field]: value } }); setUser(r.user); refresh(); toast(value ? "Key saved" : "Key removed"); sheet.dismiss(); } catch (e: any) { setError(e.message); } }
  return (
    <Sheet closeRef={sheet.ref} title={title} onClose={onClose} action={<button className="btn plain" style={{ fontWeight: 700 }} disabled={!key.trim()} onClick={() => save(key)}>Save</button>}>
      <p className="subhead muted">{blurb}</p>
      <Field label={has ? "Replace API key" : "API key"}><input className="input" type="password" autoComplete="off" value={key} onChange={(e) => setKey(e.target.value)} placeholder={has ? "A key is saved (hidden)" : "Paste your key"} /></Field>
      <p className="caption faint">The key is encrypted on the server and never shown again or sent to your browser.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {has && <button className="btn danger block" onClick={() => save(null)}>Remove key</button>}
    </Sheet>
  );
}
function FxSheet({ data, onClose }: { data: any; onClose: () => void }) {
  const { user, refresh } = useApp();
  const [ccy, setCcy] = useState(CURRENCIES.find((c) => c !== user.baseCurrency)!), [rate, setRate] = useState(""), [error, setError] = useState("");
  async function add() { try { await api(`/fx/${ccy}`, { method: "PUT", body: { rate } }); setRate(""); refresh(); toast("Rate saved"); } catch (e: any) { setError(e.message); } }
  return (
    <Sheet title="Exchange rates" onClose={onClose}>
      <p className="subhead muted">Spending in another currency is added to your {user.baseCurrency} budget only if you set a rate here, and is then marked as an estimate. Folio does not guess rates.</p>
      <div className="list">
        {(data?.rates ?? []).map((r: any) => (
          <div className="cell" key={r.currency}><span className="grow num">1 {r.currency} = {r.rate} {user.baseCurrency}<span className="footnote muted" style={{ display: "block" }}>Set {fmtDate(r.updatedAt)}</span></span>
            <button className="icon-btn" aria-label={`Remove ${r.currency} rate`} style={{ color: "var(--negative)" }} onClick={async () => { await api(`/fx/${r.currency}`, { method: "DELETE" }); refresh(); }}><Icon name="trash" /></button></div>
        ))}
        {data?.rates.length === 0 && <div className="cell subhead muted">No rates set.</div>}
      </div>
      <div className="form-row" style={{ gridTemplateColumns: "110px 1fr auto", alignItems: "end" }}>
        <Field label="Currency"><select className="input" value={ccy} onChange={(e) => setCcy(e.target.value)}>{CURRENCIES.filter((c) => c !== user.baseCurrency).map((c) => <option key={c}>{c}</option>)}</select></Field>
        <Field label={`1 ${ccy} in ${user.baseCurrency}`}><input className="input num" inputMode="decimal" value={rate} onChange={(e) => setRate(e.target.value)} placeholder="Rate" /></Field>
        <button className="btn tinted" disabled={!rate} onClick={add}>Set</button>
      </div>
      {error && <p className="error" role="alert">{error}</p>}
    </Sheet>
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
            <button className="icon-btn" aria-label={`Forget ${r.merchant}`} style={{ color: "var(--negative)" }} onClick={async () => { await api(`/rules/${r.id}`, { method: "DELETE" }); refresh(); toast("Rule removed"); }}><Icon name="trash" /></button>
          </div>
        ))}
        {rules.length === 0 && <div className="cell subhead muted">When you change a transaction's category, Folio remembers the merchant and lists it here.</div>}
      </div>
    </Sheet>
  );
}

const ALERTS: { key: "budget" | "scholarship" | "card" | "transactions" | "daily" | "weekly" | "investing" | "quiet"; icon: string; title: string; sub: string }[] = [
  { key: "transactions", icon: "tray", title: "Spending", sub: "\"Spent ¥494 at 7-Eleven\", as bank messages arrive by automatic import" },
  { key: "budget", icon: "percent", title: "Budget", sub: "Spending fast, at your alert level, over, and back under" },
  { key: "scholarship", icon: "cap", title: "Scholarship and income", sub: "Landing soon, just came in, or still waiting" },
  { key: "card", icon: "card", title: "Cards", sub: "A bill due in three days, and a forex card running low" },
  { key: "daily", icon: "calendar", title: "Morning summary", sub: "Yesterday's spending and what's left for the month" },
  { key: "weekly", icon: "pie", title: "Weekly recap", sub: "Sunday evening: your week against the one before" },
  { key: "investing", icon: "trend", title: "Investments", sub: "When one of your stocks moves 4% or more" },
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
  async function test() { try { await api("/push/test", { body: {} }); toast("Sent. It should arrive in a moment."); } catch (e: any) { toast(e.message); } }
  async function setPref(key: string, on: boolean) {
    try { const r = await api("/me", { method: "PATCH", body: { notify: { [key]: on } } }); setUser(r.user); } catch (e: any) { toast(e.message); }
  }
  return (
    <section>
      <div className="section-label">Notifications</div>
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
            <button className="btn primary" disabled={busy} onClick={turnOn}><Icon name="bell" />Turn on notifications</button>
          </>)}
          {state === "on" && (<>
            <div className="row" style={{ gap: 10 }}><span className="badge verified">On</span><span className="subhead">Notifications are on for this device</span></div>
            <div className="duo"><button className="btn gray" onClick={test}>Send a test</button><button className="btn gray" disabled={busy} onClick={turnOff}>Turn off here</button></div>
          </>)}
          {state === null && <div className="skeleton" style={{ height: 44 }} />}
        </div>
        <div className="list">
          {ALERTS.map((a) => (
            <label className="cell notif-row" key={a.key}>
              <span className="tx-icon soft" style={{ ["--tint" as any]: "var(--accent)" }}><Icon name={a.icon} /></span>
              <span className="grow"><span className="headline" style={{ display: "block" }}>{a.title}</span><span className="footnote muted">{a.sub}</span></span>
              <input type="checkbox" role="switch" className="switch" checked={!!prefs[a.key]} onChange={(e) => setPref(a.key, e.target.checked)} aria-label={a.title} />
            </label>
          ))}
        </div>
      </div>
    </section>
  );
}

function SimpleSheet({ title, onClose, children }: { title: string; onClose: () => void; children: React.ReactNode }) {
  const sheet = useSheetClose(onClose);
  return <Sheet closeRef={sheet.ref} title={title} onClose={onClose} cancelLabel="Done">{children}</Sheet>;
}

/** Groww: TOTP key (no daily approval), approval key + secret, or a daily access token. */
type GrowwMode = "totp" | "approval" | "token";
const GROWW_MODES: Record<GrowwMode, { key: string; secret?: string; hint: string; help: string }> = {
  totp: { key: "TOTP token", secret: "TOTP secret", hint: "The code under the QR (A–Z, 2–7)", help: "On Groww → Trading APIs, choose “Generate TOTP token”. Copy the token, then the secret shown under the QR code. No daily approval needed." },
  approval: { key: "API key", secret: "API secret", hint: "Shown next to the key on Groww", help: "On Groww → Trading APIs, “Generate API key” gives a key and a secret. Each day it needs approving on Groww before prices load." },
  token: { key: "Access token", hint: "", help: "Paste an access token generated on Groww. It expires every day at 6:00 IST." },
};
function GrowwSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, setUser, refresh } = useApp();
  const [mode, setMode] = useState<GrowwMode>("totp");
  const [key, setKey] = useState(""), [secret, setSecret] = useState(""), [error, setError] = useState("");
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<{ ok: boolean; holdings?: number; error?: string; check?: { mode: string; keyLength: number; secretLength: number; keyIsJwt: boolean } } | null>(null);
  const m = GROWW_MODES[mode];
  const ready = key.trim() && (!m.secret || secret.trim());
  async function test() { setTesting(true); setResult(null); try { setResult(await api("/portfolio/test", { method: "POST" })); } catch (e: any) { setResult({ ok: false, error: e.message }); } finally { setTesting(false); } }
  async function save(clear = false) {
    setError("");
    try {
      const s = secret.trim();
      const body = clear ? { growwKey: null, growwSecret: null } : { growwKey: key.trim(), growwSecret: !m.secret ? null : mode === "totp" ? `totp:${s}` : s };
      const r = await api("/me/keys", { method: "PUT", body });
      setUser(r.user); refresh(); setKey(""); setSecret("");
      if (clear) { toast("Groww disconnected"); sheet.dismiss(); return; }
      toast("Saved. Checking with Groww…"); test();
    } catch (e: any) { setError(e.message); }
  }
  // Plain text boxes masked with CSS: browsers and password managers don't auto-fill those with a login password.
  const secretBox = { type: "text", autoComplete: "off", autoCorrect: "off", autoCapitalize: "off", spellCheck: false, "data-1p-ignore": "", "data-lpignore": "true", "data-form-type": "other", className: "input masked" } as const;
  const check = result?.check;
  return (
    <Sheet closeRef={sheet.ref} title="Groww" onClose={onClose} action={user.marketSource === "owner" ? undefined : <button className="btn plain" style={{ fontWeight: 700 }} disabled={!ready} onClick={() => save()}>Save</button>}>
      {user.marketSource === "owner"
        ? <><p className="subhead">This account uses the owner's Groww key from the server environment.</p>
            <button className="btn gray block" disabled={testing} onClick={test}>{testing ? "Checking with Groww…" : "Test connection"}</button>
            {result && <div className={`notice ${result.ok ? "" : "over"}`} role="status"><Icon name={result.ok ? "check" : "warn"} /><span>{result.ok ? `Connected. Groww returned ${result.holdings} holding${result.holdings === 1 ? "" : "s"}.` : result.error}</span></div>}</>
        : <>
          <p className="subhead muted">Folio reads live NSE prices and your demat holdings with your own Groww Trade API key.</p>
          <Segmented label="Key type" value={mode} onChange={(v) => { setMode(v); setError(""); }} options={[{ value: "totp", label: "TOTP" }, { value: "approval", label: "Key + secret" }, { value: "token", label: "Access token" }]} />
          <p className="caption muted">{m.help}</p>
          <Field label={m.key}><input {...secretBox} name="groww-key" value={key} onChange={(e) => setKey(e.target.value)} placeholder={user.hasMarketKey ? "A key is saved (hidden). Paste to replace" : "Paste from Groww"} /></Field>
          {m.secret && <Field label={m.secret}><input {...secretBox} name="groww-secret" value={secret} onChange={(e) => setSecret(e.target.value)} placeholder={m.hint} /></Field>}
          <p className="caption faint">Encrypted on the server, never shown again or sent to your browser, and used only for your account.</p>
          {error && <p className="error" role="alert">{error}</p>}
          {user.hasMarketKey && <button className="btn gray block" disabled={testing} onClick={test}>{testing ? "Checking with Groww…" : "Test connection"}</button>}
          {result && <div className={`notice ${result.ok ? "" : "over"}`} role="status"><Icon name={result.ok ? "check" : "warn"} /><span>{result.ok ? `Connected. Groww returned ${result.holdings} holding${result.holdings === 1 ? "" : "s"}.` : result.error}</span></div>}
          {check && <p className="caption muted">Saved: {check.mode === "totp" ? "TOTP" : check.mode === "approval" ? "key + secret" : "access token"} · key {check.keyLength} characters{check.keyIsJwt ? "" : " (doesn't look like a Groww key, which starts “eyJ”)"}{check.mode !== "token" ? ` · secret ${check.secretLength} characters` : ""}</p>}
          {user.hasMarketKey && <button className="btn danger block" onClick={() => save(true)}>Disconnect Groww</button>}
        </>}
    </Sheet>
  );
}
