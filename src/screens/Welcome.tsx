/**
 * Before an account: what gets in the way → what it's costing → Folio, set up around the answers →
 * create the account (Google or email). Always dark, one question or idea per screen, one white
 * button, and real pieces of the app rather than illustrations.
 *
 * The answers are kept on this device (folio-intro) and saved to the account right after sign-up
 * (App applies them), so the setup that follows skips what was already asked.
 */
import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { api, type User } from "../api.ts";
import { CURRENCIES, toMinor } from "../../shared/money.ts";
import { Icon } from "../ui/Icon.tsx";
import { LogoMark } from "../ui/Logo.tsx";
import { Odometer } from "../ui/parts.tsx";
import { haptic } from "../ui/haptics.ts";
import { BalancePill, BudgetCard, CardFan, CardsCard, GoalCard, Notice, Purchases, STEP_MOTION, SavingsChart, TopProgress, ex, money, rowIn } from "../ui/Showcase.tsx";

type Step = "welcome" | "problem" | "missing" | "fix" | "account";
const FLOW: Step[] = ["welcome", "problem", "missing", "fix", "account"];

export const PROBLEMS = [
  { id: "spending", icon: "pie", tint: "#0a84ff", label: "I don't know where it goes", missing: "Purchases you can't trace", fix: "Every purchase sorted" },
  { id: "bills", icon: "calendar", tint: "#ff9f0a", label: "Bills catch me out", missing: "Surprise renewals", fix: "Alerts before bills" },
  { id: "spread", icon: "card", tint: "#5e5ce6", label: "Too many cards and currencies", missing: "Balances you never check", fix: "One balance for everything" },
  { id: "overspend", icon: "warn", tint: "#ff453a", label: "I overspend", missing: "No warning before you overspend", fix: "A daily spending limit" },
  { id: "saving", icon: "wallet", tint: "#30d158", label: "I can't save", missing: "Nothing set aside", fix: "Savings set aside first" },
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
  const at = FLOW.indexOf(step);
  // The fix is told one problem at a time: your problem → what it costs you → Folio's fix for you.
  const [fixAt, setFixAt] = useState(0);
  const [fixDir, setFixDir] = useState(1);

  useEffect(() => { if (problems.length) writeIntro({ problems, spend, currency }); }, [problems, spend, currency]);
  // The night sky shows through only on the last screen.
  useEffect(() => { document.documentElement.dataset.onboarding = step === "account" ? "sky" : "dark"; return () => { delete document.documentElement.dataset.onboarding; }; }, [step]);

  const go = (s: Step) => { const d = FLOW.indexOf(s) - at; setDir(d >= 0 ? 1 : -1); setStep(s); };
  const next = () => {
    haptic("light");
    if (step === "fix" && fixAt < list.length - 1) { setFixDir(1); setFixAt(fixAt + 1); return; }
    if (step === "missing") setFixAt(0);
    go(FLOW[Math.min(at + 1, FLOW.length - 1)]);
  };
  const back = () => {
    if (step === "fix" && fixAt > 0) { setFixDir(-1); setFixAt(fixAt - 1); return; }
    if (step === "account") setFixAt(Math.max(0, list.length - 1));
    go(FLOW[Math.max(at - 1, 0)]);
  };
  const toggle = (id: ProblemId) => { haptic("selection"); setProblems((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };
  const pickCurrency = (c: string) => { setCurrency(c); setSpend(spendRange(c).start); };
  const chosen = PROBLEMS.filter((p) => problems.includes(p.id));
  const list = chosen.length ? chosen : PROBLEMS.slice(0, 2);
  const monthly = Math.round(spend * KEEP);
  // Progress counts each problem's screen: welcome, problem, cost, one per problem, account.
  const units = 4 + list.length;
  const done = step === "fix" ? 3 + fixAt + 1 : step === "account" ? units : at + 1;

  return (
    <MotionConfig reducedMotion="user">
      <div className={`wl ${step === "account" ? "on-sky" : ""}`}>
        <TopProgress value={returning && step === "account" ? 1 : done / units} label="Onboarding progress" />
        <header className="wl-top">
          {at > 0 && !(step === "account" && returning) ? <button className="wl-back" onClick={back} aria-label="Back"><Icon name="back" /></button> : <span />}
          <span />
          {step !== "account" ? <button className="wl-skip" onClick={() => go("account")}>Skip</button> : <span />}
        </header>

        <main className="wl-stage">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.section key={step} className={`wl-step ${step}`} custom={dir} {...STEP_MOTION}>
              {step === "welcome" && <>
                <div className="wl-hero"><CardFan /><Notice title={`Spent ${money(ex(680, currency), currency)} at Starbucks`} body="Amex Platinum · Food & drink" delay={0.75} /><BalancePill ccy={currency} /></div>
                <Copy title="All your money. One clear picture." />
              </>}

              {step === "problem" && <>
                <Copy title="What gets in the way?" sub="Pick any." top />
                <div className="wl-list" role="group" aria-label="What gets in the way">
                  {PROBLEMS.map((p, i) => {
                    const on = problems.includes(p.id);
                    return (
                      <motion.button key={p.id} className={`wl-opt ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggle(p.id)} {...rowIn(i, 0.2)}>
                        <motion.span className="wl-opt-ic tile" style={{ backgroundColor: p.tint }} animate={{ scale: on ? [1, 1.14, 1] : 1 }} transition={{ duration: 0.3, ease: [0.23, 1, 0.32, 1] }}><Icon name={p.icon} /></motion.span>
                        <span className="wl-opt-l">{p.label}</span>
                        <span className="wl-check" aria-hidden="true">{on && <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: "spring", visualDuration: 0.25, bounce: 0.3 }}><Icon name="check" /></motion.span>}</span>
                      </motion.button>
                    );
                  })}
                </div>
              </>}

              {step === "missing" && <>
                <div className="wl-hero chart">
                  <SavingsChart monthly={monthly} ccy={currency}>
                    <label className="wl-spend">
                      <span>You spend about <b><Odometer text={money(spend, currency)} /></b> a month</span>
                      <select value={currency} onChange={(e) => pickCurrency(e.target.value)} aria-label="Currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
                      <input type="range" min={spendRange(currency).min} max={spendRange(currency).max} step={spendRange(currency).step} value={spend} onChange={(e) => setSpend(Number(e.target.value))} aria-label="Monthly spending" />
                    </label>
                  </SavingsChart>
                </div>
                <div className="wl-copy">
                  <motion.h1 className="wl-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.1 }}>
                    You're missing <span className="wl-figure"><Odometer text={money(monthly * 12, currency)} /></span> a year
                  </motion.h1>
                  <p className="wl-note">Example: 10% of what you spend, kept once you can see it.</p>
                </div>
              </>}

              {step === "fix" && (
                <div className="fx-wrap">
                  <AnimatePresence mode="popLayout" initial={false} custom={fixDir}>
                    <motion.div key={list[fixAt].id} className="fx-story" custom={fixDir} {...STEP_MOTION}>
                      <Story p={list[fixAt]} n={fixAt + 1} of={list.length} ccy={currency} spend={spend} monthly={monthly} />
                    </motion.div>
                  </AnimatePresence>
                </div>
              )}

              {step === "account" && <Account returning={returning} currency={currency} setCurrency={setCurrency} error={ERRORS[new URLSearchParams(hash.split("?")[1] ?? "").get("error") ?? ""] ?? ""} onDone={onDone} />}
            </motion.section>
          </AnimatePresence>
        </main>

        {step !== "account" && (
          <footer className="wl-foot">
            <button className="wl-cta" disabled={step === "problem" && !problems.length} onClick={next}>{step === "fix" && fixAt === list.length - 1 ? "Create my account" : step === "fix" ? "Next problem" : "Continue"}</button>
            {step === "welcome" ? <button className="wl-link" onClick={() => go("account")}>I already have an account</button> : <span className="wl-link-space" />}
          </footer>
        )}
      </div>
    </MotionConfig>
  );
}

/** One problem's story: their words, what it costs them, and Folio's fix, built with their numbers. */
function Story({ p, n, of, ccy, spend, monthly }: { p: (typeof PROBLEMS)[number]; n: number; of: number; ccy: string; spend: number; monthly: number }) {
  const step = ccy === "JPY" ? 1000 : ccy === "INR" ? 500 : 10;
  const budget = Math.max(step, Math.round((spend * 0.9) / step) * step), daily = Math.round(budget / 30);
  const plan: Record<ProblemId, { cost: string; fix: string; widget: React.ReactNode }> = {
    spending: { cost: `${money(spend, ccy)} a month with no clear picture of where it goes`, fix: "Every purchase sorted the moment your bank texts", widget: <Purchases ccy={ccy} delay={0.75} compact /> },
    bills: { cost: "Renewals you'd cancel keep charging, unnoticed", fix: "A heads-up before every bill and renewal", widget: <BillNotice ccy={ccy} delay={0.75} /> },
    spread: { cost: "No single number for what you actually have", fix: "One live balance across every card and currency", widget: <CardsCard ccy={ccy} delay={0.75} /> },
    overspend: { cost: "You find out after the money's already gone", fix: `A ${money(budget, ccy)} budget, ${money(daily, ccy)} a day`, widget: <BudgetCard ccy={ccy} delay={0.75} left={Math.round(budget * 0.77)} daily={daily} /> },
    saving: { cost: `${money(monthly, ccy)} a month that could be saved, spent instead`, fix: `${money(monthly, ccy)} set aside first, every month`, widget: <GoalCard ccy={ccy} delay={0.75} monthly={monthly} /> },
  };
  const x = plan[p.id];
  return (
    <>
      <motion.div className="fx-block" {...rowIn(0, 0.08)}>
        <span className="fx-eye">Your problem{of > 1 ? ` · ${n} of ${of}` : ""}</span>
        <span className="fx-problem"><span className="wl-opt-ic tile" style={{ backgroundColor: p.tint }}><Icon name={p.icon} /></span>{p.label}</span>
      </motion.div>
      <motion.div className="fx-block" {...rowIn(1, 0.16)}>
        <span className="fx-eye red">What it costs you</span>
        <span className="fx-cost"><span className="wl-minus" aria-hidden="true" />{x.cost}</span>
      </motion.div>
      <motion.div className="fx-block fix" {...rowIn(2, 0.2)}>
        <span className="fx-eye green">Folio's fix for you</span>
        <h1 className="fx-title">{x.fix}</h1>
        <div className="fx-widget">{x.widget}</div>
      </motion.div>
    </>
  );
}

function BillNotice({ ccy, delay = 0 }: { ccy: string; delay?: number; compact?: boolean }) {
  return <Notice title="Netflix renews tomorrow" body={`${money(ex(1490, ccy), ccy)} on Sapphire Reserve`} delay={delay} when="9:41" />;
}

function Copy({ title, sub, top }: { title: string; sub?: string; top?: boolean }) {
  return (
    <div className={`wl-copy ${top ? "top" : ""}`}>
      <motion.h1 className="wl-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.1 }}>{title}</motion.h1>
      {sub && <motion.p className="wl-sub" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.18 }}>{sub}</motion.p>}
    </div>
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

/** The account screen: Google first, email below it, sign in for people coming back. */
function Account({ returning, currency, setCurrency, error: initialError, onDone }: { returning: boolean; currency: string; setCurrency: (c: string) => void; error: string; onDone: (u: User) => void }) {
  const [mode, setMode] = useState<"register" | "login">(returning ? "login" : "register");
  const [email, setEmail] = useState(returning);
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
      // The finish: a check that draws itself, a beat to see it, then into Folio.
      setTimeout(() => onDone(r.user), 900);
    } catch (err: any) { haptic("error"); setError(err.message); setBusy(false); }
  }

  if (done) return (
    <div className="wl-done" role="status">
      <motion.svg width="76" height="76" viewBox="0 0 76 76" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0.3 }}>
        <circle cx="38" cy="38" r="36" fill="rgba(255,255,255,.1)" />
        <motion.path d="M24 39 l10 10 l19 -21" fill="none" stroke="#fff" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, delay: 0.15, ease: [0.23, 1, 0.32, 1] }} />
      </motion.svg>
      <h1 className="wl-title center">{mode === "login" ? "Welcome back" : `Welcome, ${done.name.split(" ")[0]}`}</h1>
    </div>
  );

  return (
    <div className="wl-account">
      <motion.div className="wl-brand" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.45, bounce: 0 }}>
        <span className="wl-appicon"><LogoMark size={72} /></span>
        <h1>{mode === "register" ? "Create your Folio" : "Welcome back"}</h1>

      </motion.div>
      <motion.div className="wl-panel" initial={{ opacity: 0, y: 24, scale: 0.98 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ type: "spring", visualDuration: 0.5, bounce: 0, delay: 0.08 }}>
        {google && (
          <button className="wl-google" onClick={() => { location.href = `/api/auth/google?currency=${encodeURIComponent(currency)}`; }}>
            <GoogleG />Continue with Google
          </button>
        )}
        {!email && <button className="wl-ghost" onClick={() => setEmail(true)}><Icon name="mail" />Continue with email</button>}
        <AnimatePresence initial={false}>
          {email && (
            <motion.form key="form" className="wl-form" onSubmit={submit} initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: "auto" }} exit={{ opacity: 0, height: 0 }} transition={{ type: "spring", visualDuration: 0.35, bounce: 0 }}>
              {google && <div className="wl-or"><span>or with email</span></div>}
              {mode === "register" && <input className="wl-input" value={f.name} onChange={set("name")} placeholder="Your name" aria-label="Your name" autoComplete="name" required />}
              <input className="wl-input" type="email" value={f.email} onChange={set("email")} placeholder="Email" aria-label="Email" autoComplete="email" required />
              <input className="wl-input" type="password" value={f.password} onChange={set("password")} placeholder={mode === "register" ? "Password (10+ characters)" : "Password"} aria-label="Password"
                autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 10 : undefined} required />
              {mode === "register" && (
                <label className="wl-ccy"><span>Main currency</span>
                  <select value={currency} onChange={(e) => setCurrency(e.target.value)}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
                </label>
              )}
              <button className="wl-cta" disabled={busy}>{busy ? "One moment…" : mode === "register" ? "Create account" : "Sign in"}</button>
            </motion.form>
          )}
        </AnimatePresence>
        {error && <p className="wl-error" role="alert">{error}</p>}
      </motion.div>
      <button className="wl-link" onClick={() => { setMode(mode === "register" ? "login" : "register"); setEmail(true); setError(""); }}>
        {mode === "register" ? <>Already have an account? <b>Sign in</b></> : <>New to Folio? <b>Create an account</b></>}
      </button>
      <p className="wl-fine">Private to you. No card numbers or bank passwords, ever.</p>
    </div>
  );
}
