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
import { BalancePill, BudgetCard, CardFan, CardsCard, GoalCard, Notice, Purchases, SavingsChart, ex, money } from "../ui/Showcase.tsx";

type Step = "welcome" | "problem" | "missing" | "fix" | "account";
const FLOW: Step[] = ["welcome", "problem", "missing", "fix", "account"];

export const PROBLEMS = [
  { id: "spending", icon: "question", label: "I don't know where it goes", missing: "Purchases you can't account for later", fix: "Every purchase sorted automatically" },
  { id: "bills", icon: "calendar", label: "Bills and renewals catch me out", missing: "Renewals that charge before you notice", fix: "Alerts before renewals and due dates" },
  { id: "spread", icon: "card", label: "It's spread across cards and currencies", missing: "Balances on cards you rarely check", fix: "Every card and currency in one balance" },
  { id: "overspend", icon: "percent", label: "I overspend before the month ends", missing: "A warning before the month runs out", fix: "A daily limit to stay on budget" },
  { id: "saving", icon: "wallet", label: "Saving never quite happens", missing: "Money set aside before it's spent", fix: "Savings set aside before spending" },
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

  useEffect(() => { if (problems.length) writeIntro({ problems, spend, currency }); }, [problems, spend, currency]);
  // The night sky shows through only on the last screen.
  useEffect(() => { document.documentElement.dataset.onboarding = step === "account" ? "sky" : "dark"; return () => { delete document.documentElement.dataset.onboarding; }; }, [step]);

  const go = (s: Step) => { const d = FLOW.indexOf(s) - at; setDir(d >= 0 ? 1 : -1); setStep(s); };
  const next = () => go(FLOW[Math.min(at + 1, FLOW.length - 1)]);
  const back = () => go(FLOW[Math.max(at - 1, 0)]);
  const toggle = (id: ProblemId) => { haptic("selection"); setProblems((p) => (p.includes(id) ? p.filter((x) => x !== id) : [...p, id])); };
  const pickCurrency = (c: string) => { setCurrency(c); setSpend(spendRange(c).start); };
  const chosen = PROBLEMS.filter((p) => problems.includes(p.id));
  const monthly = Math.round(spend * KEEP);

  return (
    <MotionConfig reducedMotion="user">
      <div className={`wl ${step === "account" ? "on-sky" : ""}`}>
        <header className="wl-top">
          {at > 0 && !(step === "account" && returning) ? <button className="wl-back" onClick={back} aria-label="Back"><Icon name="back" /></button> : <span />}
          {at > 0 && at < 4 && <span className="wl-count" aria-hidden="true">{at} of 3</span>}
          {step !== "account" ? <button className="wl-skip" onClick={() => go("account")}>Skip</button> : <span />}
        </header>

        <main className="wl-stage">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.section key={step} className={`wl-step ${step}`} custom={dir}
              variants={{ in: (d: number) => ({ opacity: 0, x: 48 * d }), on: { opacity: 1, x: 0 }, out: (d: number) => ({ opacity: 0, x: -48 * d }) }}
              initial="in" animate="on" exit="out" transition={{ type: "spring", visualDuration: 0.36, bounce: 0 }}>
              {step === "welcome" && <>
                <div className="wl-hero"><CardFan /><Notice title={`Spent ${money(ex(680, currency), currency)} at Starbucks`} body="Amex Platinum · Food & drink" delay={0.75} /><BalancePill ccy={currency} /></div>
                <Copy title="All your money. One clear picture." sub="Every card, account and currency, kept up to date from your bank messages." />
              </>}

              {step === "problem" && <>
                <Copy title="What gets in the way with money?" sub="Choose all that apply. Folio sets itself up around your answers." top />
                <div className="wl-list" role="group" aria-label="What gets in the way">
                  {PROBLEMS.map((p, i) => {
                    const on = problems.includes(p.id);
                    return (
                      <motion.button key={p.id} className={`wl-opt ${on ? "on" : ""}`} aria-pressed={on} onClick={() => toggle(p.id)}
                        initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.32, bounce: 0, delay: 0.1 + i * 0.05 }}>
                        <span className="wl-opt-ic"><Icon name={p.icon} /></span>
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
                    You could keep <span className="wl-figure"><Odometer text={money(monthly * 12, currency)} /></span> a year
                  </motion.h1>
                  <p className="wl-note">Example: a tenth of your spending, once you can see where it goes. Today it slips through here:</p>
                  <ul className="wl-missing">
                    {(chosen.length ? chosen : PROBLEMS.slice(0, 2)).slice(0, 3).map((p, i) => (
                      <motion.li key={p.id} initial={{ opacity: 0, x: -8 }} animate={{ opacity: 1, x: 0 }} transition={{ type: "spring", visualDuration: 0.32, bounce: 0, delay: 0.35 + i * 0.07 }}>
                        <span className="wl-minus" aria-hidden="true" />{p.missing}
                      </motion.li>
                    ))}
                  </ul>
                </div>
              </>}

              {step === "fix" && <>
                <div className="wl-hero stack">
                  {(chosen.length ? chosen : PROBLEMS.slice(0, 2)).slice(0, 3).map((p, i) => {
                    const W = { spending: Purchases, bills: BillNotice, spread: CardsCard, overspend: BudgetCard, saving: GoalCard }[p.id];
                    return <div key={p.id} className="wl-layer" style={{ zIndex: 3 - i }}><W ccy={currency} delay={0.1 + i * 0.14} compact /></div>;
                  })}
                </div>
                <div className="wl-copy">
                  <motion.h1 className="wl-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.1 }}>Set up around you</motion.h1>
                  <ul className="wl-fixes">
                    {(chosen.length ? chosen : PROBLEMS.slice(0, 2)).map((p, i) => (
                      <motion.li key={p.id} initial={{ opacity: 0, y: 6 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.32, bounce: 0, delay: 0.3 + i * 0.07 }}>
                        <span className="wl-tick" aria-hidden="true"><Icon name="check" /></span>{p.fix}
                      </motion.li>
                    ))}
                  </ul>
                </div>
              </>}

              {step === "account" && <Account returning={returning} currency={currency} setCurrency={setCurrency} error={ERRORS[new URLSearchParams(hash.split("?")[1] ?? "").get("error") ?? ""] ?? ""} onDone={onDone} />}
            </motion.section>
          </AnimatePresence>
        </main>

        {step !== "account" && (
          <footer className="wl-foot">
            <Dots at={at} />
            <button className="wl-cta" disabled={step === "problem" && !problems.length} onClick={next}>{step === "fix" ? "Create my account" : "Continue"}</button>
            {step === "welcome" ? <button className="wl-link" onClick={() => go("account")}>I already have an account</button> : <span className="wl-link-space" />}
          </footer>
        )}
      </div>
    </MotionConfig>
  );
}

function BillNotice({ ccy, delay = 0 }: { ccy: string; delay?: number; compact?: boolean }) {
  return <Notice title="Netflix renews tomorrow" body={`${money(ex(1490, ccy), ccy)} on Sapphire Reserve`} delay={delay} when="9:41" />;
}

function Copy({ title, sub, top }: { title: string; sub: string; top?: boolean }) {
  return (
    <div className={`wl-copy ${top ? "top" : ""}`}>
      <motion.h1 className="wl-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.1 }}>{title}</motion.h1>
      <motion.p className="wl-sub" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.18 }}>{sub}</motion.p>
    </div>
  );
}

function Dots({ at }: { at: number }) {
  return (
    <div className="wl-dots" role="progressbar" aria-valuemin={1} aria-valuemax={4} aria-valuenow={at + 1} aria-label={`Step ${at + 1} of 4`}>
      {[0, 1, 2, 3].map((i) => <motion.i key={i} animate={{ width: i === at ? 18 : 6, opacity: i === at ? 1 : 0.3 }} transition={{ type: "spring", visualDuration: 0.3, bounce: 0 }} />)}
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
        <p>{mode === "register" ? "Free, private to you, and set up from your answers." : "Sign in to pick up where you left off."}</p>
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
      <p className="wl-fine">Your records are stored under your account only. Folio never asks for card numbers or bank passwords.</p>
    </div>
  );
}
