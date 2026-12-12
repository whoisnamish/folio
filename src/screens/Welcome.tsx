/**
 * Before an account: what gets in the way → what it's costing → each problem with Folio's fix →
 * create the account (Google or email). Two light panels on a black frame: a tactile picture (real
 * cards, inked stamps, 3D objects, the real pieces of Folio) and the words with one black button.
 *
 * The answers are kept on this device (folio-intro) and saved to the account right after sign-up
 * (App applies them), so the setup that follows skips what was already asked.
 */
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { api, type User } from "../api.ts";
import { CURRENCIES, toMinor } from "../../shared/money.ts";
import { Icon } from "../ui/Icon.tsx";
import { Odometer } from "../ui/parts.tsx";
import { haptic } from "../ui/haptics.ts";
import { BudgetCard, CardFan, CardsCard, GoalCard, Notice, Purchases, STEP_MOTION, SavingsChart, TopProgress, ex, money } from "../ui/Showcase.tsx";
import { Float, Heading, Obj, Pocket, Stamp, Tile } from "../ui/Bento.tsx";

type Step = "welcome" | "problem" | "missing" | "fix" | "account";
const FLOW: Step[] = ["welcome", "problem", "missing", "fix", "account"];

export const PROBLEMS = [
  { id: "spending", obj: "receipt", title: "Where it goes", sub: "I lose track of what I spend" },
  { id: "bills", obj: "spiral-calendar", title: "Surprise bills", sub: "Renewals and dues catch me out" },
  { id: "spread", obj: "credit-card", title: "Too many cards", sub: "Spread over cards and currencies" },
  { id: "overspend", obj: "money-with-wings", title: "Overspending", sub: "It's gone before month-end" },
  { id: "saving", obj: "money-bag", title: "Not saving", sub: "Nothing left to put aside" },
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

interface Intro { problems: ProblemId[]; spend: number; currency: string }
const KEY = "folio-intro";
const readIntro = (): Intro | null => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v && Array.isArray(v.problems) ? v : null; } catch { return null; } };
const writeIntro = (v: Intro) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };

/**
 * After sign-up or sign-in: save what was answered before the account existed, once, to a new
 * account's profile (never over setup someone has already done). Returns the updated user.
 */
export async function applyIntro(u: User): Promise<User> {
  const v = readIntro();
  if (!v) return u;
  try { localStorage.removeItem(KEY); } catch { /* storage off */ }
  if (u.profile?.setupDone || u.profile?.problems?.length) return u;
  const goals = [...new Set(v.problems.map((p) => ({ spending: "spending", spread: "spending", bills: "budget", overspend: "budget", saving: "saving" } as const)[p]))];
  const spendMinor = toMinor(String(v.spend), v.currency) ?? undefined;
  try {
    const r = await api("/me", { method: "PATCH", body: { profile: { problems: v.problems, goals, spendMinor, setupStep: Math.max(u.profile?.setupStep ?? 0, 2) }, ...(CURRENCIES.includes(v.currency) ? { baseCurrency: v.currency } : {}) } });
    return r.user;
  } catch { return u; }
}

const ERRORS: Record<string, string> = {
  "google-off": "Google sign-in isn't switched on for this Folio yet. Use email for now.",
  "google-cancelled": "Google sign-in was cancelled.",
  "google-state": "That sign-in took too long. Try again.",
  "google-unverified": "That Google account's email isn't verified.",
  "google-failed": "Couldn't finish signing in with Google. Try again.",
};

export function Welcome({ onDone }: { onDone: (u: User) => void }) {
  const hash = location.hash.slice(1);
  const returning = (() => { try { return localStorage.getItem("folio-has-account") === "1"; } catch { return false; } })();
  const saved = useMemo(readIntro, []);
  const [step, setStep] = useState<Step>(hash.startsWith("signup") || returning ? "account" : "welcome");
  const [dir, setDir] = useState(1);
  const [problems, setProblems] = useState<ProblemId[]>(saved?.problems ?? []);
  const [currency, setCurrency] = useState(saved?.currency ?? guessCurrency());
  const [spend, setSpend] = useState(saved?.spend ?? spendRange(saved?.currency ?? guessCurrency()).start);
  const [mode, setMode] = useState<"register" | "login">(returning ? "login" : "register");
  const at = FLOW.indexOf(step);
  // The fix is told one problem at a time: your problem → what it costs you → Folio's fix for you.
  const [fixAt, setFixAt] = useState(0);

  useEffect(() => { if (problems.length) writeIntro({ problems, spend, currency }); }, [problems, spend, currency]);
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
  const pickCurrency = (c: string) => { setCurrency(c); setSpend(spendRange(c).start); };
  // Progress counts each problem's screen: welcome, problem, cost, one per problem, account.
  const units = 4 + list.length;
  const done = step === "fix" ? 3 + fixAt + 1 : step === "account" ? units : at + 1;
  const key = step === "fix" ? `fix-${fixAt}` : step;
  const cta = (label: string, disabled = false) => <button className="ob-cta" disabled={disabled} onClick={next}>{label}</button>;

  return (
    <MotionConfig reducedMotion="user">
      <div className="ob">
        <TopProgress value={returning && step === "account" ? 1 : done / units} label="Onboarding progress" />
        <div className="ob-stage">
          <nav className="ob-nav">
            {at > 0 && !(step === "account" && returning) ? <button className="ob-back" onClick={back} aria-label="Back"><Icon name="back" /></button> : <span />}
            {step !== "account" && step !== "welcome" ? <button className="ob-skip" onClick={() => go("account")}>Skip</button> : <span />}
          </nav>
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div key={key} className={`ob-step is-${step}`} custom={dir} {...STEP_MOTION}>
              {step === "welcome" && <>
                <section className="pn pn-main">
                  <Heading eyebrow="Personal finance, simplified" title="Your Money, Finally Clear" sub="Every card, bill and currency in one place. No spreadsheets. No surprises." />
                  <div className="ob-actions">
                    <button className="ob-cta" onClick={next}>See How It Works</button>
                    <button className="ob-ghost" onClick={() => { setMode("login"); go("account"); }}>Sign In</button>
                  </div>
                </section>
                <section className="pn pn-art pn-pockets" aria-hidden="true">
                  <Pocket color="#e4e3fb" label="Rent day" line="Due Dec 25" amount={money(ex(85000, currency), currency)} x="-10%" y="44%" r={-22} w={170} delay={0.05} />
                  <Pocket color="#f8e14f" label="Osaka trip" line="Saving · 62%" amount={money(ex(48000, currency), currency)} x="64%" y="26%" r={12} w={176} delay={0.12} />
                  <Pocket color="#f6c391" label="Coffee runs" line="Dec 1 – Dec 31" amount={money(ex(4280, currency), currency)} x="6%" y="8%" r={-12} w={182} delay={0.2}>
                    <Stamp word="PAID" line="12 DEC" color="#7a2a33" x="40%" y="62%" r={-12} w={92} delay={0.6} />
                  </Pocket>
                  <Pocket color="#efe8df" label="Groceries" line="This week" amount={money(ex(9340, currency), currency)} x="33%" y="38%" r={-3} w={182} delay={0.3}>
                    <Stamp word="SORTED" line="AUTO" color="#2b3a8f" x="40%" y="60%" r={8} w={98} delay={0.75} />
                  </Pocket>
                </section>
              </>}

              {step === "problem" && <>
                <section className="pn pn-art pn-stamps" aria-hidden="true">
                  <Stamp word="OVERDUE" line="25 NOV" color="#a3242f" x="4%" y="38%" r={-10} w={132} delay={0.1} />
                  <Stamp word="DECLINED" round line="CARD ••3390" color="#6b2a7a" x="70%" y="34%" r={14} w={100} delay={0.2} />
                  <Stamp word="UNPAID" line="NOTICE" color="#2b3a8f" x="30%" y="8%" r={-6} w={120} delay={0.3} />
                  <Float name="receipt" x="22%" y="40%" size={68} r={-12} delay={0.15} />
                  <Float name="spiral-calendar" x="44%" y="30%" size={64} r={8} delay={0.25} />
                  <Float name="money-with-wings" x="62%" y="46%" size={60} r={-6} delay={0.35} />
                </section>
                <section className="pn pn-main">
                  <Heading eyebrow="Step 1 · Your money" title="What Gets in the Way?" sub="Pick any. Folio shapes itself around it." />
                  <div className="ob-tiles" role="group" aria-label="What gets in the way">
                    {PROBLEMS.map((p, i) => <Tile key={p.id} i={i} obj={p.obj} title={p.title} sub={p.sub} on={problems.includes(p.id)} onClick={() => toggle(p.id)} wide={i === PROBLEMS.length - 1} />)}
                  </div>
                  {cta("Continue", !problems.length)}
                </section>
              </>}

              {step === "missing" && <>
                <section className="pn pn-art pn-chart">
                  <SavingsChart monthly={monthly} ccy={currency}>
                    <label className="ob-spend">
                      <span>You spend about <b><Odometer text={money(spend, currency)} /></b> a month</span>
                      <select value={currency} onChange={(e) => pickCurrency(e.target.value)} aria-label="Currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
                      <input type="range" min={spendRange(currency).min} max={spendRange(currency).max} step={spendRange(currency).step} value={spend} onChange={(e) => setSpend(Number(e.target.value))} aria-label="Monthly spending" />
                    </label>
                  </SavingsChart>
                  <Float name="coin" x="80%" y="78%" size={50} r={14} delay={0.5} />
                </section>
                <section className="pn pn-main">
                  <Heading eyebrow="What you're missing" title={<><span className="ob-figure"><Odometer text={money(monthly * 12, currency)} /></span> a Year</>} sub="Example: 10% of what you spend, kept once you can see it." />
                  {cta("Show Me the Fix")}
                </section>
              </>}

              {step === "fix" && <Story p={list[fixAt]} n={fixAt + 1} of={list.length} ccy={currency} spend={spend} monthly={monthly}
                cta={cta(fixAt === list.length - 1 ? "Create My Account" : "Next Problem")} />}

              {step === "account" && <Account returning={returning} mode={mode} setMode={setMode} currency={currency} setCurrency={setCurrency} error={ERRORS[new URLSearchParams(hash.split("?")[1] ?? "").get("error") ?? ""] ?? ""} onDone={onDone} />}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}

/** One problem: their words, what it costs them, and Folio's fix, shown with their own numbers. */
function Story({ p, n, of, ccy, spend, monthly, cta }: { p: (typeof PROBLEMS)[number]; n: number; of: number; ccy: string; spend: number; monthly: number; cta: React.ReactNode }) {
  const step = ccy === "JPY" ? 1000 : ccy === "INR" ? 500 : 10;
  const budget = Math.max(step, Math.round((spend * 0.9) / step) * step), daily = Math.round(budget / 30);
  const plan: Record<ProblemId, { cost: string; fix: string; widget: React.ReactNode; stamp: [string, string, string] }> = {
    spending: { cost: `${money(spend, ccy)} a month you can't trace`, fix: "Every Purchase, Sorted", widget: <Purchases ccy={ccy} delay={0.3} />, stamp: ["SORTED", "AUTO", "#2b3a8f"] },
    bills: { cost: "Renewals you'd have cancelled", fix: "Warned Before Every Bill", widget: <BillNotice ccy={ccy} delay={0.3} />, stamp: ["REMINDED", "3 DAYS AHEAD", "#a3242f"] },
    spread: { cost: "No clear total of what you have", fix: "One Balance, Every Card", widget: <CardsCard ccy={ccy} delay={0.3} />, stamp: ["ALL IN ONE", "JPY · INR · USD", "#6b2a7a"] },
    overspend: { cost: "No warning until it's too late", fix: `${money(daily, ccy)} a Day Keeps You on Track`, widget: <BudgetCard ccy={ccy} delay={0.3} left={Math.round(budget * 0.77)} daily={daily} />, stamp: ["ON TRACK", "DAILY LIMIT", "#1f6b3a"] },
    saving: { cost: `${money(monthly, ccy)} a month you could keep`, fix: `${money(monthly, ccy)} Saved, First`, widget: <GoalCard ccy={ccy} delay={0.3} monthly={monthly} />, stamp: ["SAVED", "EVERY MONTH", "#1f6b3a"] },
  };
  const x = plan[p.id];
  return (
    <>
      <section className="pn pn-art pn-fix" aria-hidden="true">
        <Stamp word={x.stamp[0]} line={x.stamp[1]} color={x.stamp[2]} x="56%" y="72%" r={-8} w={130} delay={0.55} />
        <Float name={p.obj} x="6%" y="70%" size={72} r={-10} delay={0.1} />
        <div className="ob-widget">{x.widget}</div>
      </section>
      <section className="pn pn-main">
        <motion.div className="ob-problem" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.23, 1, 0.32, 1], delay: 0.06 }}>
          <Obj name={p.obj} size={30} />
          <span><small>Your problem{of > 1 ? ` · ${n} of ${of}` : ""}</small><b>{p.sub}</b></span>
        </motion.div>
        <motion.p className="ob-cost" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: 0.16 }}><i />Costing you: {x.cost}</motion.p>
        <Heading eyebrow="Folio's fix for you" title={x.fix} />
        {cta}
      </section>
    </>
  );
}

function BillNotice({ ccy, delay = 0 }: { ccy: string; delay?: number }) {
  return <Notice title="Netflix renews tomorrow" body={`${money(ex(1490, ccy), ccy)} on Sapphire Reserve`} delay={delay} when="9:41" />;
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

/** The account screen: Google first, email below it, sign in for people coming back. */
function Account({ returning, mode, setMode, currency, setCurrency, error: initialError, onDone }: { returning: boolean; mode: "register" | "login"; setMode: (m: "register" | "login") => void; currency: string; setCurrency: (c: string) => void; error: string; onDone: (u: User) => void }) {
  const [email, setEmail] = useState(returning || mode === "login");
  const [google, setGoogle] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState(initialError);
  const [busy, setBusy] = useState(false);
  const [done, setDone] = useState<User | null>(null);
  useEffect(() => { api("/auth/providers").then((r) => setGoogle(!!r.google)).catch(() => {}); }, []);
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

  if (done) return (
    <section className="pn pn-main pn-done" role="status">
      <motion.span initial={{ scale: 0.6, rotate: -20, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", visualDuration: 0.45, bounce: 0.4 }}><Obj name="check-mark-button" size={96} /></motion.span>
      <Heading eyebrow={mode === "login" ? "Signed in" : "Account created"} title={mode === "login" ? "Welcome Back" : `Welcome, ${done.name.split(" ")[0]}`} />
    </section>
  );

  return (
    <>
      <section className="pn pn-art pn-account" aria-hidden="true">
        <CardFan compact />
        <Stamp word="APPROVED" line="FOLIO" color="#1f6b3a" x="4%" y="62%" r={-12} w={124} delay={0.5} />
        <Float name="locked" x="76%" y="62%" size={54} r={10} delay={0.4} />
      </section>
      <section className="pn pn-main">
        <Heading eyebrow={mode === "register" ? "Almost there" : "Good to see you"} title={mode === "register" ? "Create Your Account" : "Welcome Back"} />
        <div className="ob-actions">
          {google && <button className="ob-cta google" onClick={() => { location.href = `/api/auth/google?currency=${encodeURIComponent(currency)}`; }}><span className="g"><GoogleG /></span>Continue with Google</button>}
          {!email && <button className={google ? "ob-ghost" : "ob-cta"} onClick={() => setEmail(true)}><Icon name="mail" />Continue with Email</button>}
        </div>
        <AnimatePresence initial={false}>
          {email && (
            <motion.form key="form" className="ob-form" onSubmit={submit} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}>
              {mode === "register" && <input className="ob-input" value={f.name} onChange={set("name")} placeholder="Your name" aria-label="Your name" autoComplete="name" required />}
              <input className="ob-input" type="email" value={f.email} onChange={set("email")} placeholder="Email" aria-label="Email" autoComplete="email" required />
              <input className="ob-input" type="password" value={f.password} onChange={set("password")} placeholder={mode === "register" ? "Password (10+ characters)" : "Password"} aria-label="Password"
                autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 10 : undefined} required />
              {mode === "register" && (
                <label className="ob-input ob-select"><span>Main currency</span>
                  <select value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
                </label>
              )}
              <button className={google ? "ob-ghost" : "ob-cta"} disabled={busy}>{busy ? "One moment…" : mode === "register" ? "Create Account" : "Sign In"}</button>
            </motion.form>
          )}
        </AnimatePresence>
        {error && <p className="ob-error" role="alert">{error}</p>}
        <button className="ob-link" onClick={() => { setMode(mode === "register" ? "login" : "register"); setEmail(true); setError(""); }}>
          {mode === "register" ? <>Already have an account? <b>Sign in</b></> : <>New to Folio? <b>Create an account</b></>}
        </button>
      </section>
    </>
  );
}
