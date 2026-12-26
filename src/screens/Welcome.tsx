/**
 * Before an account (value before effort): what gets in the way → what it's costing → each problem
 * with Folio's fix, in the person's own numbers → save it to an account (Google or email).
 * Folio's night: dark glass over the dot-cloud sky, segmented progress, two-tone titles, glossy
 * objects (a wallet of real card art, stickers that land as you pick), one metallic pill per screen.
 *
 * The answers are kept on this device (folio-intro) and saved to the account right after sign-up
 * (App applies them), so the setup that follows skips what was already asked.
 */
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { api, type User } from "../api.ts";
import { CURRENCIES, toMinor } from "../../shared/money.ts";
import { Icon } from "../ui/Icon.tsx";
import { Select, Slider, TextInput } from "../ui/controls.tsx";
import { bringGlass } from "../ui/calm.ts";
import { Odometer } from "../ui/parts.tsx";
import { haptic } from "../ui/haptics.ts";
import { cap, readIntro, writeIntro } from "./intro.ts";
import { BudgetCard, CardsCard, GoalCard, Notice, Purchases, STEP_MOTION, SavingsChart, ex, money } from "../ui/Showcase.tsx";
import { Chip, Obj, StickerBoard, Title, TopBar, Wallet, type Sticker } from "../ui/Bento.tsx";

type Step = "welcome" | "problem" | "missing" | "fix" | "account";
const FLOW: Step[] = ["welcome", "problem", "missing", "fix", "account"];

export const PROBLEMS = [
  { id: "spending", obj: "receipt", tint: "#ff4f9a", chip: "Where it goes", sticker: "Where'd it go?", sub: "I lose track of what I spend", x: 6, y: 12, r: -8 },
  { id: "bills", obj: "calendar", tint: "#ff8a1f", chip: "Surprise bills", sticker: "Surprise bill", sub: "Renewals and dues catch me out", x: 44, y: 34, r: 7 },
  { id: "spread", obj: "card", tint: "#3d8bff", chip: "Too many cards", sticker: "Card chaos", sub: "Spread over cards and currencies", x: 8, y: 58, r: 5 },
  { id: "overspend", obj: "moneyout", tint: "#ff4747", chip: "Overspending", sticker: "Broke by the 25th", sub: "It's gone before month-end", x: 40, y: 8, r: -5 },
  { id: "saving", obj: "moneybag", tint: "#1fbf6a", chip: "Not saving", sticker: "Savings: zero", sub: "Nothing left to put aside", x: 38, y: 64, r: -9 },
] as const;
type ProblemId = (typeof PROBLEMS)[number]["id"];

/** A first guess at the person's currency from their time zone (they can change it). */
function guessCurrency() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  if (/Tokyo/.test(tz)) return "JPY";
  if (/Kolkata|Calcutta/.test(tz)) return "INR";
  if (/London/.test(tz)) return "GBP";
  if (/Singapore/.test(tz)) return "SGD";
  if (/^Europe\//.test(tz)) return "EUR";
  if (/^America\//.test(tz)) return "USD";
  return "JPY";
}
const SPEND: Record<string, { min: number; max: number; step: number; start: number }> = {
  JPY: { min: 30000, max: 600000, step: 5000, start: 150000 }, INR: { min: 10000, max: 400000, step: 5000, start: 60000 },
};
const spendRange = (c: string) => SPEND[c] ?? { min: 500, max: 12000, step: 100, start: 3000 };
/** The share of spending the example assumes becomes visible enough to keep. Stated on screen. */
const KEEP = 0.1;

const ERRORS: Record<string, string> = {
  "google-off": "Google sign-in isn't switched on for this Folio yet. Use email for now.",
  "google-cancelled": "Google sign-in was cancelled.",
  "google-state": "That sign-in took too long. Try again.",
  "google-unverified": "That Google account's email isn't verified.",
  "google-password": "This email already has a password. Sign in with that instead.",
  "google-failed": "Couldn't finish signing in with Google. Try again.",
};

export function Welcome({ onDone }: { onDone: (u: User) => void }) {
  const hash = location.hash.slice(1);
  const returning = (() => { try { return localStorage.getItem("folio-has-account") === "1"; } catch { return false; } })();
  const saved = useMemo(readIntro, []);
  const [step, setStep] = useState<Step>(hash.startsWith("signup") || hash.startsWith("reset") || returning ? "account" : "welcome");
  const [dir, setDir] = useState(1);
  const [problems, setProblems] = useState<ProblemId[]>((saved?.problems as ProblemId[] | undefined) ?? []);
  const [currency, setCurrency] = useState(saved?.currency ?? guessCurrency());
  const [spend, setSpend] = useState(saved?.spend ?? spendRange(saved?.currency ?? guessCurrency()).start);
  const [spendIn, setSpendIn] = useState(currency); // the currency that amount was said in: another one chosen later says nothing about it
  const [mode, setMode] = useState<"register" | "login">(returning || hash.startsWith("reset") ? "login" : "register");
  const at = FLOW.indexOf(step);
  // The fix is told one problem at a time: your problem → what it costs you → Folio's fix for you.
  const [fixAt, setFixAt] = useState(0);

  useEffect(() => { if (problems.length) writeIntro({ problems, spend: spendIn === currency ? spend : undefined, currency }); }, [problems, spend, spendIn, currency]);
  useEffect(() => { const t = setTimeout(bringGlass, 1500); return () => clearTimeout(t); }, []); // once the first page has arrived
  useEffect(() => { document.documentElement.dataset.onboarding = "1"; return () => { delete document.documentElement.dataset.onboarding; }; }, []);

  const chosen = PROBLEMS.filter((p) => problems.includes(p.id));
  const list = chosen.length ? chosen : PROBLEMS.slice(0, 2);
  const monthly = Math.round(spend * KEEP);
  const go = (s: Step, d?: number) => { setDir(d ?? (FLOW.indexOf(s) >= at ? 1 : -1)); setStep(s); };
  const next = () => {
    haptic("light");
    if (step === "fix" && fixAt < list.length - 1) { setDir(1); setFixAt(fixAt + 1); return; }
    if (step === "missing") setFixAt(0);
    go(FLOW[Math.min(at + 1, FLOW.length - 1)]);
  };
  const back = () => {
    if (step === "fix" && fixAt > 0) { setDir(-1); setFixAt(fixAt - 1); return; }
    if (step === "account") setFixAt(Math.max(0, list.length - 1));
    go(FLOW[Math.max(at - 1, 0)]);
  };
  const toggle = (id: ProblemId) => { haptic("selection"); setProblems((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };
  const pickCurrency = (c: string) => { setCurrency(c); setSpend(spendRange(c).start); setSpendIn(c); };
  const key = step === "fix" ? `fix-${fixAt}` : step;
  // Segments: welcome, problem, cost, fix (filling across its problems), account.
  const part = step === "fix" ? (fixAt + 1) / list.length : 1;
  const stickers: Sticker[] = chosen.map((p) => ({ id: p.id, obj: p.obj, text: p.sticker, tint: p.tint, x: p.x, y: p.y, r: p.r }));
  const total = money(ex(412860, currency), currency);

  return (
    <MotionConfig reducedMotion="user">
      <div className="ob">
        <TopBar n={FLOW.length} at={returning && step === "account" ? FLOW.length - 1 : at} part={part}
          onBack={at > 0 && !(step === "account" && returning) ? back : undefined} onSkip={step !== "account" && step !== "welcome" ? () => go("account") : undefined} />
        <div className="ob-stage">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div key={key} className={`ob-step is-${step}`} custom={dir} {...STEP_MOTION}>
              {step === "welcome" && <>
                <div className="ob-hero"><Wallet total={total} chip="3 cards, auto-sorted" /></div>
                <Title lead="Your money," rest="finally clear." sub="Every card, bill and currency, sorted the second your bank texts you." />
                <Foot>
                  <button className="ob-cta" onClick={next}>See how it works</button>
                  <button className="ob-alt" onClick={() => { setMode("login"); go("account"); }}>I already have an account</button>
                </Foot>
              </>}

              {step === "problem" && <>
                <Title lead="What gets" rest="in the way?" sub="Pick any. Each one lands on your sheet, and Folio shapes itself around it." />
                <div className="ob-hero"><StickerBoard items={stickers} empty="Your problems land here" hint="Tap a chip again to peel it off" /></div>
                <div className="ob-chips" role="group" aria-label="What gets in the way">
                  {PROBLEMS.map((p, i) => <Chip key={p.id} i={i} obj={p.obj} tint={p.tint} label={p.chip} on={problems.includes(p.id)} onClick={() => toggle(p.id)} />)}
                </div>
                <Foot><button className="ob-cta" disabled={!problems.length} onClick={next}>{problems.length ? "That's me" : "Pick at least one"}</button></Foot>
              </>}

              {step === "missing" && <>
                <Title lead="Here's what" rest="it's costing you." sub="Example: a tenth of what you spend, kept once you can see it." />
                <motion.div className="ob-amount" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35, delay: 0.1 }}>
                  <b><Odometer text={money(monthly * 12, currency)} /></b><small>a year, slipping away</small>
                </motion.div>
                <div className="ob-hero"><div className="ob-widget"><SavingsChart monthly={monthly} ccy={currency} /></div></div>
                <div className="ob-range">
                  <span className="row"><span>You spend about <b><Odometer text={money(spend, currency)} /></b> a month</span>
                    <Select className="ob-ccy" label="Currency" value={currency} onChange={(e) => pickCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select></span>
                  <Slider label="Monthly spending" {...spendRange(currency)} value={spend} onChange={setSpend} />
                </div>
                <Foot><button className="ob-cta" onClick={next}>Show me the fix</button></Foot>
              </>}

              {step === "fix" && <Story p={list[fixAt]} n={fixAt + 1} of={list.length} ccy={currency} spend={spend} monthly={monthly}
                cta={<button className="ob-cta" onClick={next}>{fixAt === list.length - 1 ? "Save my plan" : "Next problem"}</button>} />}

              {step === "account" && <Account returning={returning} mode={mode} setMode={setMode} currency={currency} setCurrency={setCurrency} total={total} error={ERRORS[new URLSearchParams(hash.split("?")[1] ?? "").get("error") ?? ""] ?? ""} onDone={onDone} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}

/** The bottom of a screen: pushed down, holding the one main button. */
const Foot = ({ children }: { children: React.ReactNode }) => <div className="ob-foot ob-foot-in">{children}</div>;

/** One problem: their words, what it costs them, and Folio's fix, shown with their own numbers. */
function Story({ p, n, of, ccy, spend, monthly, cta }: { p: (typeof PROBLEMS)[number]; n: number; of: number; ccy: string; spend: number; monthly: number; cta: React.ReactNode }) {
  const step = ccy === "JPY" ? 1000 : ccy === "INR" ? 500 : 10;
  const budget = Math.max(step, Math.round((spend * 0.9) / step) * step), daily = Math.round(budget / 30);
  const plan: Record<ProblemId, { cost: string; lead: string; rest: string; widget: React.ReactNode }> = {
    spending: { cost: `${money(spend, ccy)} a month you can't trace`, lead: "Every purchase,", rest: "sorted for you.", widget: <Purchases ccy={ccy} delay={0.3} /> },
    bills: { cost: "Renewals you'd have cancelled", lead: "Warned before", rest: "every bill.", widget: <Notice title="Netflix renews tomorrow" body={`${money(ex(1490, ccy), ccy)} on Sapphire Reserve`} delay={0.3} when="9:41" /> },
    spread: { cost: "No clear total of what you have", lead: "One balance,", rest: "every card.", widget: <CardsCard ccy={ccy} delay={0.3} /> },
    overspend: { cost: "No warning until it's too late", lead: `${money(daily, ccy)} a day`, rest: "keeps you on track.", widget: <BudgetCard ccy={ccy} delay={0.3} left={Math.round(budget * 0.77)} daily={daily} /> },
    saving: { cost: `${money(monthly, ccy)} a month you could keep`, lead: `${money(monthly, ccy)} saved,`, rest: "before you spend.", widget: <GoalCard ccy={ccy} delay={0.3} monthly={monthly} /> },
  };
  const x = plan[p.id];
  return (
    <>
      <motion.div className="ob-problem" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}>
        <span className="ob-chip-ic" style={{ background: p.tint }}><Obj name={p.obj} size={22} /></span>
        <span><small>Your problem{of > 1 ? ` · ${n} of ${of}` : ""}</small><b>{p.sub}</b></span>
      </motion.div>
      <motion.p className="ob-cost" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: 0.1 }}><i />Costing you: {x.cost}</motion.p>
      <Title lead={x.lead} rest={x.rest} />
      <div className="ob-hero"><div className="ob-widget">{x.widget}</div></div>
      <Foot>{cta}</Foot>
    </>
  );
}

/** Google's "G", in its own colours (Google's sign-in branding guidelines). */
const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

/** Save the plan to an account: Google first, email instead; sign in for people coming back. */
function Account({ returning, mode, setMode, currency, setCurrency, total, error: initialError, onDone }: { returning: boolean; mode: "register" | "login"; setMode: (m: "register" | "login") => void; currency: string; setCurrency: (c: string) => void; total: string; error: string; onDone: (u: User) => void }) {
  const [email, setEmail] = useState(returning || mode === "login");
  const [google, setGoogle] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<User | null>(null);
  const [canReset, setCanReset] = useState(false);
  // Password reset: "forgot" asks for the email; a link from the email opens here with #reset?token=…
  const resetToken = location.hash.startsWith("#reset") ? new URLSearchParams(location.hash.split("?")[1] ?? "").get("token") : null;
  const [forgot, setForgot] = useState<"" | "ask" | "sent">("");
  useEffect(() => { api("/auth/providers").then((r) => { setGoogle(!!r.google); setCanReset(!!r.passwordReset); }).catch(() => {}); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError("");
    try {
      const r = await api(`/auth/${mode}`, { body: { ...f, baseCurrency: currency } });
      haptic("success");
      try { localStorage.setItem("folio-has-account", "1"); } catch { /* storage off */ }
      setDone(r.user);
      setTimeout(() => onDone(r.user), 1000);
    } catch (err: any) { haptic("error"); setError(err.message); setBusy(false); }
  }

  async function sendReset(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try { await api("/auth/forgot", { body: { email: f.email } }); haptic("success"); setForgot("sent"); }
    catch (err: any) { haptic("error"); setError(err.message); }
    finally { setBusy(false); }
  }
  async function chooseNew(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const r = await api("/auth/reset", { body: { token: resetToken, password: f.password } });
      haptic("success");
      try { localStorage.setItem("folio-has-account", "1"); } catch { /* storage off */ }
      history.replaceState(null, "", "#home");
      setDone(r.user); setTimeout(() => onDone(r.user), 1000);
    } catch (err: any) { haptic("error"); setError(err.message); setBusy(false); }
  }

  if (!done && resetToken) return (
    <>
      <Title lead="Choose a new" rest="password." sub="At least 10 characters. Every device signed in to Folio will be signed out." />
      <form className="ob-form" onSubmit={chooseNew} id="ob-reset">
        <TextInput className="ob-gi" type="password" value={f.password} onChange={set("password")} placeholder="New password (10+ characters)" aria-label="New password" autoComplete="new-password" minLength={10} maxLength={256} required autoFocus />
      </form>
      {error && <p className="ob-error" role="alert">{error}</p>}
      <Foot>
        <button className="ob-cta" form="ob-reset" disabled={busy}>{busy ? "One moment…" : "Save and sign in"}</button>
        <button className="ob-link" onClick={() => { history.replaceState(null, "", "#signup"); location.reload(); }}>Back to <b>Sign in</b></button>
      </Foot>
    </>
  );

  if (!done && forgot) return (
    <>
      <Title lead={forgot === "sent" ? "Check your" : "Reset your"} rest={forgot === "sent" ? "email." : "password."}
        sub={forgot === "sent" ? `If ${f.email} has a Folio account, a link to choose a new password is on its way. It works for 30 minutes.` : "Enter the email you signed up with and we'll send you a link."} />
      {forgot === "ask" && (
        <form className="ob-form" onSubmit={sendReset} id="ob-forgot">
          <TextInput className="ob-gi" type="email" value={f.email} onChange={set("email")} placeholder="Email" aria-label="Email" autoComplete="email" required autoFocus />
        </form>
      )}
      {error && <p className="ob-error" role="alert">{error}</p>}
      <Foot>
        {forgot === "ask" && <button className="ob-cta" form="ob-forgot" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</button>}
        <button className="ob-link" onClick={() => { setForgot(""); setError(""); }}>Back to <b>Sign in</b></button>
      </Foot>
    </>
  );

  if (done) return (
    <div className="ob-hero" role="status">
      <div style={{ display: "grid", justifyItems: "center", gap: 16 }}>
        <motion.span initial={{ scale: 0.6, rotate: -20, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", visualDuration: 0.45, bounce: 0.4 }}><Obj name="done" size={96} /></motion.span>
        <Title center lead={mode === "login" ? "Welcome" : "Saved,"} rest={mode === "login" ? "back." : `${cap(done.name.split(" ")[0])}.`} />
      </div>
    </div>
  );

  return (
    <>
      {!email && <div className="ob-hero"><Wallet total={total} chip="Your plan is ready" /></div>}
      <Title lead={mode === "register" ? "Save your" : "Welcome"} rest={mode === "register" ? "plan." : "back."} sub={mode === "register" ? "So everything you picked is here tomorrow." : "Sign in to pick up where you left off."} />
      <AnimatePresence initial={false}>
        {email && (
          <motion.form key="form" className="ob-form" onSubmit={submit} id="ob-auth" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} exit={{ opacity: 0 }} transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}>
            {mode === "register" && <TextInput className="ob-gi" value={f.name} onChange={set("name")} placeholder="Your name" aria-label="Your name" autoComplete="name" required />}
            <TextInput className="ob-gi" type="email" value={f.email} onChange={set("email")} placeholder="Email" aria-label="Email" autoComplete="email" required />
            <TextInput className="ob-gi" type="password" value={f.password} onChange={set("password")} placeholder={mode === "register" ? "Password (10+ characters)" : "Password"} aria-label="Password"
              autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 10 : undefined} required />
            {mode === "register" && (
              <div className="ob-line"><span>Main currency</span>
                <Select className="ob-ccy" label="Main currency" value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>
              </div>
            )}
          </motion.form>
        )}
      </AnimatePresence>
      {error && <p className="ob-error" role="alert">{error}</p>}
      <Foot>
        {email
          ? <button key="send" className="ob-cta" form="ob-auth" disabled={busy}>{busy ? "One moment…" : mode === "register" ? "Create account" : "Sign in"}</button>
          : google
            ? <button className="ob-cta" onClick={() => { location.href = `/api/auth/google?currency=${encodeURIComponent(currency)}`; }}><GoogleG />Continue with Google</button>
            : <button key="email" type="button" className="ob-cta" onClick={() => setEmail(true)}>Continue with email</button>}
        {!email && google && <button className="ob-alt" onClick={() => setEmail(true)}>Use email instead</button>}
        {email && mode === "login" && canReset && <button className="ob-link" onClick={() => { setForgot("ask"); setError(""); }}>Forgot your password?</button>}
        <button className="ob-link" onClick={() => { setMode(mode === "register" ? "login" : "register"); setEmail(true); setError(""); }}>
          {mode === "register" ? <>Already have an account? <b>Sign in</b></> : <>New to Folio? <b>Create an account</b></>}
        </button>
      </Foot>
    </>
  );
}
