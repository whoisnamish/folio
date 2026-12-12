/**
 * First-run setup, after the account exists: one question per screen, in the same quiet dark style as
 * the onboarding before it (title, a grouped list of answers, one white button). Every answer is saved
 * as it's given, so a reload resumes the step; questions answered before sign-up are skipped.
 *
 *   hello → goals → currency → money in → budget → cards → bank messages → done
 *
 * The answers personalise Folio: base currency, monthly budget (suggested from the spending they gave
 * before sign-up), their own cards, and which parts the tour covers.
 */
import { useEffect, useState } from "react";
import { AnimatePresence, MotionConfig, motion } from "motion/react";
import { api, type Account } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES, toMinor } from "../../shared/money.ts";
import { formatMoney } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { toast, useLeave } from "../ui/kit.tsx";
import { haptic } from "../ui/haptics.ts";
import { CardFan, Notice } from "../ui/Showcase.tsx";

/** Round amounts without decimals: ₹25,000, ¥50,000. */
const whole = (minor: number, currency: string) => formatMoney(minor, currency).replace(/\.00(?!\d)/, "");

const STEPS = ["hello", "goals", "currency", "income", "budget", "cards", "import", "done"] as const;
type Step = (typeof STEPS)[number];

const GOALS = [
  { id: "spending", icon: "pie", label: "See where my money goes" },
  { id: "budget", icon: "percent", label: "Stick to a monthly budget" },
  { id: "scholarship", icon: "cap", label: "Track a scholarship or allowance" },
  { id: "investing", icon: "trend", label: "Follow my investments" },
  { id: "saving", icon: "wallet", label: "Save up for something" },
];
const MONEY_IN = [
  { id: "scholarship", icon: "cap", label: "Scholarship" },
  { id: "allowance", icon: "heart", label: "Allowance from family" },
  { id: "part-time", icon: "cup", label: "Part-time job" },
  { id: "salary", icon: "card", label: "Salary" },
  { id: "none", icon: "dots", label: "Nothing regular yet" },
];
const MAIN_CURRENCIES: [string, string, string][] = [
  ["JPY", "¥", "Japanese yen"], ["INR", "₹", "Indian rupee"], ["USD", "$", "US dollar"],
  ["EUR", "€", "Euro"], ["GBP", "£", "British pound"], ["SGD", "S$", "Singapore dollar"],
];
const BUDGETS: Record<string, number[]> = { JPY: [30000, 50000, 80000, 120000], INR: [10000, 25000, 50000, 100000] };
const BANKS = ["ICICI Bank", "Axis Bank", "HDFC Bank", "State Bank of India", "Kotak Mahindra Bank", "IDFC FIRST Bank", "Niyo", "Wise", "Revolut", "SMBC", "MUFG", "Mizuho", "Rakuten Bank", "Sony Bank", "PayPay Bank", "Japan Post Bank"];
const CARD_KINDS = [
  { id: "Credit Card", label: "Credit" },
  { id: "Debit Card", label: "Debit" },
  { id: "Forex Prepaid Card", label: "Prepaid" },
  { id: "bank", label: "Bank" },
];

const COPY: Record<Exclude<Step, "done">, (first: string, spend: string | null) => [string, string]> = {
  hello: (n) => [`Let's set up Folio, ${n}`, "About a minute. Everything here can be changed later."],
  goals: () => ["What would you like help with?", "Choose as many as you like."],
  currency: () => ["Which currency do you spend in most?", "Budgets and totals use it. Other currencies convert at live rates."],
  income: () => ["How does money come in?", "Each source is kept apart, so you know what has actually arrived."],
  budget: (_n, spend) => ["Set a monthly budget", spend ? `You said you spend about ${spend} a month. A little under that is a good place to start.` : "Folio shows what's left and a daily limit as you spend."],
  cards: () => ["Add the cards you pay with", "Only the last four digits: that's how Folio matches your bank messages."],
  import: () => ["Bring in your bank messages?", "Paste a few bank SMS and Folio reads the amount, the place and the card."],
};

export function Setup({ mode, onFinish }: { mode: "first" | "replay"; onFinish: (o: { tour: boolean; importNow: boolean }) => void }) {
  const { user, setUser, accounts, refresh } = useApp();
  const first = user.name.split(" ")[0];
  const p = user.profile ?? {};
  const [step, setStep] = useState<number>(mode === "first" ? Math.min(p.setupStep ?? 0, STEPS.length - 2) : 0);
  const [dir, setDir] = useState(1);
  const [goals, setGoals] = useState<string[]>(p.goals ?? []);
  const [incomes, setIncomes] = useState<string[]>(p.incomes ?? []);
  const [currency, setCurrency] = useState(user.baseCurrency);
  const [budget, setBudget] = useState<string>(user.monthlyBudgetMinor != null ? "set" : "");
  const [budgetValue, setBudgetValue] = useState<number | null>(user.monthlyBudgetMinor);
  const [importNow, setImportNow] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const cards = accounts.filter((a) => a.kind === "card" || a.kind === "bank");
  const s = STEPS[step];
  const exit = useLeave();
  // Setup covers the app: hide what's underneath until it starts to leave.
  useEffect(() => {
    const root = document.documentElement;
    if (exit.leaving) root.classList.remove("setup-open"); else root.classList.add("setup-open");
    return () => root.classList.remove("setup-open");
  }, [exit.leaving]);
  const finish = (o: { tour: boolean; importNow: boolean }) => exit.leave(() => onFinish(o));

  const save = (body: object) => api("/me", { method: "PATCH", body }).then((r) => { setUser(r.user); return r; });
  const canContinue = s === "goals" ? goals.length > 0 : s === "income" ? incomes.length > 0 : s === "budget" ? budget !== "" : s === "import" ? importNow !== null : true;

  async function next() {
    if (!canContinue || busy) return;
    setBusy(true);
    try {
      const nextStep = step + 1;
      const profile = { setupStep: nextStep };
      if (s === "goals") await save({ profile: { ...profile, goals } });
      else if (s === "currency") await save({ baseCurrency: currency, profile });
      else if (s === "income") await save({ profile: { ...profile, incomes } });
      else if (s === "budget") await save({ monthlyBudget: budget === "skip" || budgetValue == null ? null : String(fromMinorFor(budgetValue, currency)), profile });
      else if (s === "import") { await save({ profile: { ...profile, setupDone: true } }); haptic("success"); }
      else if (mode === "first") await save({ profile });
      setDir(1); setStep(nextStep);
    } catch (e: any) { haptic("error"); toast(e.message); }
    finally { setBusy(false); }
  }
  function back() { if (step > 0) { setDir(-1); setStep(step - 1); } }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && !(e.target instanceof HTMLInputElement) && s !== "done") next(); };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  const toggle = (list: string[], set: (v: string[]) => void, id: string, exclusive?: string) => {
    haptic("selection");
    const on = list.includes(id);
    let v = on ? list.filter((x) => x !== id) : [...list.filter((x) => x !== exclusive || id === exclusive), id];
    if (id === exclusive && !on) v = [id];
    set(v);
  };
  const pick = (fn: () => void) => () => { haptic("selection"); fn(); };

  const spendMinor = p.spendMinor ?? null;
  const copy = s === "done" ? null : COPY[s](first, spendMinor ? whole(spendMinor, currency) : null);
  const shown = STEPS.length - 1;

  return (
    <MotionConfig reducedMotion="user">
      <div className={`wl setup-wl ${exit.leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label="Set up Folio" onAnimationEnd={exit.onAnimationEnd}>
        <header className="wl-top">
          {s !== "done" && !(step === 0 && mode === "first")
            ? <button className="wl-back" onClick={step === 0 ? () => finish({ tour: false, importNow: false }) : back} aria-label={step === 0 ? "Close" : "Back"}><Icon name={step === 0 ? "x" : "back"} /></button>
            : <span />}
          {s !== "done" ? <span className="wl-count" aria-hidden="true">{step + 1} of {shown}</span> : <span />}
          {s !== "done" ? <button className="wl-skip" onClick={() => finish({ tour: false, importNow: false })}>Skip</button> : <span />}
        </header>

        <main className="wl-stage">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.section key={s} className={`wl-step setup-step ${s}`} custom={dir}
              variants={{ in: (d: number) => ({ opacity: 0, x: 48 * d }), on: { opacity: 1, x: 0 }, out: (d: number) => ({ opacity: 0, x: -48 * d }) }}
              initial="in" animate="on" exit="out" transition={{ type: "spring", visualDuration: 0.36, bounce: 0 }}>
              {s === "done" ? <Done first={first} goals={goals} currency={currency} budgetMinor={budget === "set" ? budgetValue : null} cards={cards} /> : <>
                {s === "hello" && <div className="wl-hero"><CardFan /></div>}
                {s === "import" && (
                  <div className="wl-hero import">
                    <Notice messages title="AXIS BANK" body={`${currency} ${currency === "JPY" ? "680" : "450"} spent on card XX3390 at STARBUCKS`} delay={0.2} when="now" />
                    <motion.span className="wl-arrow" initial={{ opacity: 0, y: -6 }} animate={{ opacity: 1, y: 0 }} transition={{ delay: 0.6 }}><Icon name="down" /></motion.span>
                    <Notice title="Spent at Starbucks" body="Card 3390 · Food & drink · sorted" delay={0.8} />
                  </div>
                )}
                <div className={`wl-copy ${s === "hello" || s === "import" ? "" : "top"}`}>
                  <motion.h1 className="wl-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.08 }}>{copy![0]}</motion.h1>
                  <motion.p className="wl-sub" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.14 }}>{copy![1]}</motion.p>
                </div>

                {s === "goals" && <List label="What would you like help with?">{GOALS.map((g, i) => <Row key={g.id} i={i} icon={g.icon} label={g.label} on={goals.includes(g.id)} onClick={() => toggle(goals, setGoals, g.id)} />)}</List>}
                {s === "currency" && (
                  <List label="Main currency">
                    {MAIN_CURRENCIES.map(([c, sym, name], i) => <Row key={c} i={i} glyph={sym} label={name} sub={c} radio on={currency === c} onClick={pick(() => setCurrency(c))} />)}
                    <label className="wl-opt wl-other">
                      <span className="wl-opt-ic"><Icon name="globe" /></span>
                      <span className="wl-opt-l">Something else</span>
                      <select value={MAIN_CURRENCIES.some(([c]) => c === currency) ? "" : currency} onChange={(e) => { if (e.target.value) { haptic("selection"); setCurrency(e.target.value); } }} aria-label="Another currency">
                        <option value="">Choose</option>{CURRENCIES.filter((c) => !MAIN_CURRENCIES.some(([m]) => m === c)).map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </label>
                  </List>
                )}
                {s === "income" && <List label="How money comes in">{MONEY_IN.map((m, i) => <Row key={m.id} i={i} icon={m.icon} label={m.label} on={incomes.includes(m.id)} onClick={() => toggle(incomes, setIncomes, m.id, "none")} />)}</List>}
                {s === "budget" && <Budget currency={currency} spendMinor={spendMinor} value={budgetValue} chosen={budget} onPick={(v) => { haptic("selection"); setBudget(v == null ? "skip" : "set"); setBudgetValue(v); }} />}
                {s === "cards" && <Cards currency={currency} cards={cards} refresh={refresh} />}
                {s === "import" && (
                  <List label="Bank messages">
                    <Row i={0} icon="tray" label="Paste them now" sub="Folio opens the importer next" radio on={importNow === true} onClick={pick(() => setImportNow(true))} />
                    <Row i={1} icon="calendar" label="Maybe later" sub="Import from Home whenever you like" radio on={importNow === false} onClick={pick(() => setImportNow(false))} />
                  </List>
                )}
              </>}
            </motion.section>
          </AnimatePresence>
        </main>

        <footer className="wl-foot">
          {s === "done" ? (
            <>
              <button className="wl-cta" onClick={() => finish({ tour: true, importNow: !!importNow })}>Show me around</button>
              <button className="wl-link" onClick={() => finish({ tour: false, importNow: !!importNow })}>Start using Folio</button>
            </>
          ) : (
            <>
              <div className="wl-progress" aria-hidden="true"><motion.i animate={{ width: `${((step + 1) / shown) * 100}%` }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0 }} /></div>
              <button className="wl-cta" disabled={!canContinue || busy} onClick={next}>
                {s === "hello" ? "Let's go" : s === "cards" && cards.length === 0 ? "Skip for now" : "Continue"}
              </button>
            </>
          )}
        </footer>
      </div>
    </MotionConfig>
  );
}

const fromMinorFor = (minor: number, currency: string) => minor / 10 ** ((toMinor("1", currency) ?? 1).toString().length - 1);

function List({ label, children }: { label: string; children: React.ReactNode }) {
  return <div className="wl-list" role="group" aria-label={label}>{children}</div>;
}

/** One answer: an icon (or currency sign), its label, and a check (several) or radio (one). */
function Row({ i, icon, glyph, label, sub, on, onClick, radio }: { i: number; icon?: string; glyph?: string; label: string; sub?: string; on: boolean; onClick: () => void; radio?: boolean }) {
  return (
    <motion.button className={`wl-opt ${on ? "on" : ""} ${radio ? "radio" : ""}`} aria-pressed={on} onClick={onClick}
      initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.32, bounce: 0, delay: 0.1 + i * 0.045 }}>
      <span className="wl-opt-ic">{glyph ? <b>{glyph}</b> : <Icon name={icon!} />}</span>
      <span className="wl-opt-l">{label}{sub && <small>{sub}</small>}</span>
      <span className="wl-check" aria-hidden="true">{on && <motion.span initial={{ scale: 0.4 }} animate={{ scale: 1 }} transition={{ type: "spring", visualDuration: 0.25, bounce: 0.3 }}>{radio ? <i className="dot" /> : <Icon name="check" />}</motion.span>}</span>
    </motion.button>
  );
}

/** Budget choices: suggested from what they said they spend (a little under it), or round presets. */
function Budget({ currency, spendMinor, value, chosen, onPick }: { currency: string; spendMinor: number | null; value: number | null; chosen: string; onPick: (minor: number | null) => void }) {
  const unit = toMinor("1", currency) ?? 1;
  const roundTo = (m: number) => { const step = (currency === "JPY" ? 5000 : currency === "INR" ? 1000 : 50) * unit; return Math.max(step, Math.round(m / step) * step); };
  const presets = spendMinor
    ? [...new Set([0.9, 0.8, 0.7].map((f) => roundTo(spendMinor * f)))]
    : (BUDGETS[currency] ?? [500, 1000, 2000, 3500]).map((v) => v * unit);
  const [custom, setCustom] = useState(value != null && !presets.includes(value) ? String(value / unit) : "");
  const label = (i: number) => (spendMinor ? ["Gentle start", "Balanced", "Saving hard"][i] : undefined);
  return (
    <List label="Monthly budget">
      {presets.map((v, i) => <Row key={v} i={i} icon="percent" label={`${whole(v, currency)} a month`} sub={label(i)} radio on={chosen === "set" && value === v} onClick={() => { setCustom(""); onPick(v); }} />)}
      <label className="wl-opt wl-other">
        <span className="wl-opt-ic"><Icon name="pencil" /></span>
        <span className="wl-opt-l">Another amount</span>
        <input className="wl-inline num" inputMode="decimal" placeholder="Amount" value={custom}
          onChange={(e) => { const t = e.target.value.replace(/[^\d.]/g, ""); setCustom(t); const m = toMinor(t, currency); if (m && m > 0) onPick(m); }} />
      </label>
      <Row i={presets.length + 1} icon="calendar" label="Decide later" radio on={chosen === "skip"} onClick={() => { setCustom(""); onPick(null); }} />
    </List>
  );
}

function Cards({ currency, cards, refresh }: { currency: string; cards: Account[]; refresh: () => void }) {
  const [f, setF] = useState({ bank: "", kind: "Credit Card", last4: "", currency });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const ok = f.bank.trim().length > 1 && (f.kind === "bank" || /^\d{4}$/.test(f.last4));
  async function add() {
    if (!ok) return;
    setBusy(true); setError("");
    const bank = f.bank.trim(), isBank = f.kind === "bank";
    try {
      await api("/accounts", { body: { kind: isBank ? "bank" : "card", bank, cardType: isBank ? null : f.kind, name: isBank ? `${bank} account` : `${bank} ${f.kind}`, last4: f.last4 || null, currency: f.currency } });
      haptic("success"); refresh();
      setF({ ...f, bank: "", last4: "" });
    } catch (e: any) { haptic("error"); setError(e.message); }
    finally { setBusy(false); }
  }
  async function remove(a: Account) { await api(`/accounts/${a.id}`, { method: "DELETE" }).catch(() => {}); refresh(); }
  return (
    <div className="wl-cards">
      {cards.length > 0 && (
        <div className="wl-list">
          {cards.map((a) => (
            <div className="wl-opt static" key={a.id}>
              <span className={`pay-card ${a.theme} wl-mini`} />
              <span className="wl-opt-l">{a.bank ?? a.name}<small>{a.cardType ?? "Account"}{a.last4 ? ` · •••• ${a.last4}` : ""} · {a.currency}</small></span>
              <button className="wl-x" aria-label={`Remove ${a.name}`} onClick={() => remove(a)}><Icon name="x" /></button>
            </div>
          ))}
        </div>
      )}
      <div className="wl-form-card">
        <input className="wl-input" list="setup-banks" placeholder="Bank or issuer, e.g. HDFC Bank" value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value })} aria-label="Bank or issuer" />
        <datalist id="setup-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
        <div className="wl-seg" role="group" aria-label="Type">
          {CARD_KINDS.map((k) => <button key={k.id} aria-pressed={f.kind === k.id} onClick={() => { haptic("selection"); setF({ ...f, kind: k.id }); }}>{k.label}</button>)}
        </div>
        <div className="wl-pair">
          <input className="wl-input num" inputMode="numeric" maxLength={4} placeholder={f.kind === "bank" ? "Last 4 (optional)" : "Last 4 digits"} value={f.last4}
            onChange={(e) => setF({ ...f, last4: e.target.value.replace(/\D/g, "").slice(0, 4) })} aria-label="Last four digits" />
          <select className="wl-input" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} aria-label="Card currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select>
        </div>
        {error && <p className="wl-error" role="alert">{error}</p>}
        <button className="wl-ghost" disabled={!ok || busy} onClick={add}><Icon name="plus" />Add {f.kind === "bank" ? "account" : "card"}</button>
      </div>
      <p className="wl-note">Never the full number or CVV. Cards also appear by themselves when you import messages that mention them.</p>
    </div>
  );
}

const FOCUS: Record<string, string> = { spending: "Spending", budget: "Budget", scholarship: "Scholarship", investing: "Investing", saving: "Saving" };
/** The finish: a check that draws itself, and what was set up, row by row. */
function Done({ first, goals, currency, budgetMinor, cards }: { first: string; goals: string[]; currency: string; budgetMinor: number | null; cards: Account[] }) {
  const rows: [string, string, string][] = [
    ["globe", "Currency", currency],
    ["percent", "Monthly budget", budgetMinor != null ? whole(budgetMinor, currency) : "Not yet"],
    ["card", "Cards", cards.length ? `${cards.length} added` : "None yet"],
    ...(goals.length ? [["spark", "Focus", goals.map((g) => FOCUS[g]).filter(Boolean).slice(0, 3).join(", ")] as [string, string, string]] : []),
  ];
  return (
    <div className="wl-finish">
      <motion.svg width="76" height="76" viewBox="0 0 76 76" initial={{ scale: 0.8, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0.3 }} aria-hidden="true">
        <circle cx="38" cy="38" r="36" fill="rgba(74,222,128,.14)" />
        <motion.path d="M24 39 l10 10 l19 -21" fill="none" stroke="#4ade80" strokeWidth="4.5" strokeLinecap="round" strokeLinejoin="round" initial={{ pathLength: 0 }} animate={{ pathLength: 1 }} transition={{ duration: 0.4, delay: 0.2, ease: [0.23, 1, 0.32, 1] }} />
      </motion.svg>
      <motion.h1 className="wl-title center" initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0, delay: 0.25 }}>You're all set, {first}</motion.h1>
      <div className="wl-list summary">
        {rows.map(([icon, k, v], i) => (
          <motion.div key={k} className="wl-opt static" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.32, bounce: 0, delay: 0.4 + i * 0.06 }}>
            <span className="wl-opt-ic"><Icon name={icon} /></span><span className="wl-opt-l">{k}</span><span className="wl-val">{v}</span>
          </motion.div>
        ))}
      </div>
    </div>
  );
}
