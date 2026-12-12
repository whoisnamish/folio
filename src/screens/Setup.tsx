/**
 * First-run setup, after the account exists: one question per screen, in the same language as the
 * onboarding before it (a picture panel and a words panel on a black frame, answers as tiles with 3D
 * objects, one black button). Every answer is saved as it's given, so a reload resumes the step;
 * questions answered before sign-up are skipped.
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
import { BudgetCard, CardFan, Notice, STEP_MOTION, TopProgress, rowIn } from "../ui/Showcase.tsx";
import { Float, Heading, Obj, Stamp, Tile } from "../ui/Bento.tsx";

/** Round amounts without decimals: ₹25,000, ¥50,000. */
const whole = (minor: number, currency: string) => formatMoney(minor, currency).replace(/\.00(?!\d)/, "");

const STEPS = ["hello", "goals", "currency", "income", "budget", "cards", "import", "done"] as const;
type Step = (typeof STEPS)[number];

const GOALS = [
  { id: "spending", obj: "magnifying-glass-tilted-left", title: "Track spending", sub: "See where it all goes" },
  { id: "budget", obj: "bullseye", title: "Stick to a budget", sub: "Know what's left" },
  { id: "scholarship", obj: "graduation-cap", title: "Scholarship", sub: "Expected vs received" },
  { id: "investing", obj: "chart-increasing", title: "Investments", sub: "Live share prices" },
  { id: "saving", obj: "money-bag", title: "Save up", sub: "Put money aside first" },
];
const MONEY_IN = [
  { id: "scholarship", obj: "graduation-cap", title: "Scholarship", sub: "Paid in by month" },
  { id: "allowance", obj: "red-heart", title: "Family", sub: "Allowance from home" },
  { id: "part-time", obj: "hot-beverage", title: "Part-time job", sub: "Paid by the hour" },
  { id: "salary", obj: "briefcase", title: "Salary", sub: "Monthly pay" },
  { id: "none", obj: "hourglass-not-done", title: "Nothing regular yet", sub: "Add income any time" },
];
const MAIN_CURRENCIES: [string, string, string][] = [
  ["JPY", "Japanese yen", "yen-banknote"], ["INR", "Indian rupee", "coin"], ["USD", "US dollar", "dollar-banknote"],
  ["EUR", "Euro", "euro-banknote"], ["GBP", "British pound", "pound-banknote"], ["SGD", "Singapore dollar", "dollar-banknote"],
];
const BUDGETS: Record<string, number[]> = { JPY: [30000, 50000, 80000, 120000], INR: [10000, 25000, 50000, 100000] };
const BANKS = ["ICICI Bank", "Axis Bank", "HDFC Bank", "State Bank of India", "Kotak Mahindra Bank", "IDFC FIRST Bank", "Niyo", "Wise", "Revolut", "SMBC", "MUFG", "Mizuho", "Rakuten Bank", "Sony Bank", "PayPay Bank", "Japan Post Bank"];
const CARD_KINDS = [
  { id: "Credit Card", label: "Credit" },
  { id: "Debit Card", label: "Debit" },
  { id: "Forex Prepaid Card", label: "Prepaid" },
  { id: "bank", label: "Bank" },
];
const FOCUS: Record<string, string> = { spending: "Spending", budget: "Budget", scholarship: "Scholarship", investing: "Investing", saving: "Saving" };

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
      if (s !== "import") haptic("light");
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
  const shown = STEPS.length - 1;

  return (
    <MotionConfig reducedMotion="user">
      <div className={`ob setup-wl ${exit.leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label="Set up Folio" onAnimationEnd={exit.onAnimationEnd}>
        <TopProgress value={s === "done" ? 1 : (step + 1) / shown} label="Setup progress" />
        <div className="ob-stage">
          <nav className="ob-nav">
            {s !== "done" && !(step === 0 && mode === "first")
              ? <button className="ob-back" onClick={step === 0 ? () => finish({ tour: false, importNow: false }) : back} aria-label={step === 0 ? "Close" : "Back"}><Icon name={step === 0 ? "x" : "back"} /></button>
              : <span />}
            {s !== "done" ? <button className="ob-skip" onClick={() => finish({ tour: false, importNow: false })}>Skip</button> : <span />}
          </nav>
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div key={s} className={`ob-step is-${s}`} custom={dir} {...STEP_MOTION}>
              {s === "done" ? <Done first={first} goals={goals} currency={currency} budgetMinor={budget === "set" ? budgetValue : null} cards={cards}
                onTour={() => finish({ tour: true, importNow: !!importNow })} onStart={() => finish({ tour: false, importNow: !!importNow })} /> : <>
                <Art s={s} currency={currency} budgetMinor={budget === "set" ? budgetValue : null} />
                <section className="pn pn-main">
                  {s === "hello" && <Heading eyebrow="Setup · About a minute" title={`Let's Set Up Folio, ${first}`} sub="A few taps and it's yours." />}
                  {s === "goals" && <>
                    <Heading eyebrow={`Step ${step + 1} of ${shown}`} title="What Do You Want Help With?" />
                    <div className="ob-tiles" role="group" aria-label="Goals">{GOALS.map((g, i) => <Tile key={g.id} i={i} obj={g.obj} title={g.title} sub={g.sub} on={goals.includes(g.id)} onClick={() => toggle(goals, setGoals, g.id)} wide={i === GOALS.length - 1} />)}</div>
                  </>}
                  {s === "currency" && <>
                    <Heading eyebrow={`Step ${step + 1} of ${shown}`} title="Your Main Currency?" />
                    <div className="ob-tiles" role="group" aria-label="Main currency">
                      {MAIN_CURRENCIES.map(([c, name, obj], i) => <Tile key={c} i={i} obj={obj} title={c} sub={name} radio on={currency === c} onClick={pick(() => setCurrency(c))} />)}
                    </div>
                    <label className="ob-row"><Obj name="coin" size={34} /><span className="ob-row-t"><b>Something else</b></span>
                      <select value={MAIN_CURRENCIES.some(([c]) => c === currency) ? "" : currency} onChange={(e) => { if (e.target.value) { haptic("selection"); setCurrency(e.target.value); } }} aria-label="Another currency">
                        <option value="">Choose</option>{CURRENCIES.filter((c) => !MAIN_CURRENCIES.some(([m]) => m === c)).map((c) => <option key={c}>{c}</option>)}
                      </select>
                    </label>
                  </>}
                  {s === "income" && <>
                    <Heading eyebrow={`Step ${step + 1} of ${shown}`} title="How Does Money Come In?" />
                    <div className="ob-tiles" role="group" aria-label="Money in">{MONEY_IN.map((m, i) => <Tile key={m.id} i={i} obj={m.obj} title={m.title} sub={m.sub} on={incomes.includes(m.id)} onClick={() => toggle(incomes, setIncomes, m.id, "none")} wide={i === MONEY_IN.length - 1} />)}</div>
                  </>}
                  {s === "budget" && <>
                    <Heading eyebrow={`Step ${step + 1} of ${shown}`} title="Your Monthly Budget" sub={spendMinor ? `You spend about ${whole(spendMinor, currency)}.` : undefined} />
                    <Budget currency={currency} spendMinor={spendMinor} value={budgetValue} chosen={budget} onPick={(v) => { haptic("selection"); setBudget(v == null ? "skip" : "set"); setBudgetValue(v); }} />
                  </>}
                  {s === "cards" && <>
                    <Heading eyebrow={`Step ${step + 1} of ${shown}`} title="Add Your Cards" sub="Last 4 digits only. Never the full number." />
                    <Cards currency={currency} cards={cards} refresh={refresh} />
                  </>}
                  {s === "import" && <>
                    <Heading eyebrow={`Step ${step + 1} of ${shown}`} title="Import Bank Messages?" sub="Folio reads the amount, place and card." />
                    <div className="ob-rows" role="group" aria-label="Bank messages">
                      <Row i={0} obj="envelope-with-arrow" title="Paste them now" sub="The importer opens next" on={importNow === true} onClick={pick(() => setImportNow(true))} />
                      <Row i={1} obj="hourglass-not-done" title="Maybe later" sub="From Home, any time" on={importNow === false} onClick={pick(() => setImportNow(false))} />
                    </div>
                  </>}
                  <button className="ob-cta" disabled={!canContinue || busy} onClick={next}>
                    {s === "hello" ? "Let's Go" : s === "cards" && cards.length === 0 ? "Skip for Now" : "Continue"}
                  </button>
                </section>
              </>}
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}

const fromMinorFor = (minor: number, currency: string) => minor / 10 ** ((toMinor("1", currency) ?? 1).toString().length - 1);

/** Each step's picture: real cards, stamps, 3D objects, or a live preview of the answer. */
function Art({ s, currency, budgetMinor }: { s: Step; currency: string; budgetMinor: number | null }) {
  const unit = toMinor("1", currency) ?? 1;
  const art: Partial<Record<Step, React.ReactNode>> = {
    hello: <><CardFan /><Stamp word="WELCOME" line="FOLIO" color="#2b3a8f" x="4%" y="66%" r={-10} w={128} delay={0.4} /><Float name="sparkles" x="78%" y="66%" size={48} r={10} delay={0.5} /></>,
    goals: <><Float name="bullseye" x="12%" y="30%" size={70} r={-10} /><Float name="chart-increasing" x="40%" y="30%" size={74} r={6} delay={0.1} /><Float name="money-bag" x="70%" y="34%" size={66} r={12} delay={0.2} /><Stamp word="GOALS" line="YOURS" color="#6b2a7a" x="60%" y="58%" r={-8} w={110} delay={0.3} /></>,
    currency: <><Float name="yen-banknote" x="10%" y="32%" size={72} r={-14} /><Float name="dollar-banknote" x="38%" y="34%" size={76} r={8} delay={0.1} /><Float name="euro-banknote" x="70%" y="36%" size={68} r={14} delay={0.2} /><Stamp word="FX" round line="LIVE RATES" color="#2b3a8f" x="6%" y="54%" r={-12} w={96} delay={0.3} /></>,
    income: <><Float name="graduation-cap" x="10%" y="30%" size={74} r={-10} /><Float name="briefcase" x="44%" y="32%" size={70} r={6} delay={0.1} /><Float name="red-heart" x="74%" y="34%" size={58} r={12} delay={0.2} /><Stamp word="RECEIVED" line="MONEY IN" color="#1f6b3a" x="58%" y="60%" r={-8} w={124} delay={0.3} /></>,
    budget: <div className="ob-widget"><BudgetCard ccy={currency} delay={0.1} left={budgetMinor != null ? Math.round((budgetMinor / unit) * 0.77) : undefined} daily={budgetMinor != null ? Math.round(budgetMinor / unit / 30) : undefined} /></div>,
    cards: <><CardFan compact /><Stamp word="SECURE" line="LAST 4 ONLY" color="#1f6b3a" x="4%" y="64%" r={-12} w={116} delay={0.3} /></>,
    import: <div className="ob-widget ob-import"><Notice messages title="AXIS BANK" body={`${currency} ${currency === "JPY" ? "680" : "450"} spent on card XX3390 at STARBUCKS`} delay={0.15} when="now" /><motion.span className="ob-arrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ delay: 0.5 }}><Icon name="down" /></motion.span><Notice title="Spent at Starbucks" body="Card 3390 · Food & drink · sorted" delay={0.7} /></div>,
  };
  const small = s === "goals" || s === "currency" || s === "income";
  return <section className={`pn pn-art ${s === "budget" || s === "import" ? "pn-fix" : "pn-account"} ${small ? "pn-small" : ""}`} aria-hidden="true">{art[s]}</section>;
}

/** One answer in a list: 3D object, title and line, radio tick. */
function Row({ i, obj, title, sub, on, onClick }: { i: number; obj: string; title: string; sub?: string; on: boolean; onClick: () => void }) {
  return (
    <motion.button className={`ob-row ${on ? "on" : ""}`} aria-pressed={on} onClick={onClick} {...rowIn(i, 0.18)}>
      <Obj name={obj} size={36} />
      <span className="ob-row-t"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      <span className="ob-tick radio" aria-hidden="true" />
    </motion.button>
  );
}

/** Budget choices: suggested from what they said they spend (a little under it), or round presets. */
function Budget({ currency, spendMinor, value, chosen, onPick }: { currency: string; spendMinor: number | null; value: number | null; chosen: string; onPick: (minor: number | null) => void }) {
  const unit = toMinor("1", currency) ?? 1;
  const roundTo = (m: number) => { const st = (currency === "JPY" ? 5000 : currency === "INR" ? 1000 : 50) * unit; return Math.max(st, Math.round(m / st) * st); };
  const presets = spendMinor ? [...new Set([0.9, 0.8, 0.7].map((f) => roundTo(spendMinor * f)))] : (BUDGETS[currency] ?? [500, 1000, 2000, 3500]).map((v) => v * unit);
  const [custom, setCustom] = useState(value != null && !presets.includes(value) ? String(value / unit) : "");
  const names = spendMinor ? ["Gentle start", "Balanced", "Saving hard"] : [];
  const objs = ["seedling", "bullseye", "rocket", "gem-stone"];
  return (
    <div className="ob-rows" role="group" aria-label="Monthly budget">
      {presets.map((v, i) => <Row key={v} i={i} obj={objs[i] ?? "coin"} title={`${whole(v, currency)} a month`} sub={names[i]} on={chosen === "set" && value === v} onClick={() => { setCustom(""); onPick(v); }} />)}
      <motion.label className="ob-row" {...rowIn(presets.length, 0.18)}>
        <Obj name="pencil" size={36} /><span className="ob-row-t"><b>Another amount</b></span>
        <input inputMode="decimal" placeholder="Amount" value={custom} aria-label="Another amount"
          onChange={(e) => { const t = e.target.value.replace(/[^\d.]/g, ""); setCustom(t); const m = toMinor(t, currency); if (m && m > 0) onPick(m); }} />
      </motion.label>
      <Row i={presets.length + 1} obj="spiral-calendar" title="Decide later" on={chosen === "skip"} onClick={() => { setCustom(""); onPick(null); }} />
    </div>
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
    <div className="ob-rows">
      {cards.map((a) => (
        <div className="ob-row" key={a.id}>
          <span className={`pay-card ${a.theme} ob-mini`} />
          <span className="ob-row-t"><b>{a.bank ?? a.name}</b><small>{a.cardType ?? "Account"}{a.last4 ? ` · •••• ${a.last4}` : ""} · {a.currency}</small></span>
          <button className="ob-x" aria-label={`Remove ${a.name}`} onClick={() => remove(a)}><Icon name="x" /></button>
        </div>
      ))}
      <input className="ob-input" list="setup-banks" placeholder="Bank or issuer, e.g. HDFC Bank" value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value })} aria-label="Bank or issuer" />
      <datalist id="setup-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
      <div className="ob-seg" role="group" aria-label="Type">
        {CARD_KINDS.map((k) => <button key={k.id} aria-pressed={f.kind === k.id} onClick={() => { haptic("selection"); setF({ ...f, kind: k.id }); }}>{k.label}</button>)}
      </div>
      <div className="ob-pair">
        <input className="ob-input" inputMode="numeric" maxLength={4} placeholder={f.kind === "bank" ? "Last 4 (optional)" : "Last 4 digits"} value={f.last4}
          onChange={(e) => setF({ ...f, last4: e.target.value.replace(/\D/g, "").slice(0, 4) })} aria-label="Last four digits" />
        <label className="ob-input ob-select"><select value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })} aria-label="Card currency">{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></label>
      </div>
      {error && <p className="ob-error" role="alert">{error}</p>}
      <button className="ob-ghost" disabled={!ok || busy} onClick={add}><Icon name="plus" />Add {f.kind === "bank" ? "Account" : "Card"}</button>
    </div>
  );
}

/** The finish: a 3D check that lands, and what was set up, row by row. */
function Done({ first, goals, currency, budgetMinor, cards, onTour, onStart }: { first: string; goals: string[]; currency: string; budgetMinor: number | null; cards: Account[]; onTour: () => void; onStart: () => void }) {
  const rows: [string, string, string][] = [
    ["coin", "Currency", currency],
    ["bullseye", "Monthly budget", budgetMinor != null ? whole(budgetMinor, currency) : "Not yet"],
    ["credit-card", "Cards", cards.length ? `${cards.length} added` : "None yet"],
    ...(goals.length ? [["sparkles", "Focus", goals.map((g) => FOCUS[g]).filter(Boolean).slice(0, 3).join(", ")] as [string, string, string]] : []),
  ];
  return (
    <section className="pn pn-main pn-done">
      <motion.span initial={{ scale: 0.6, rotate: -20, opacity: 0 }} animate={{ scale: 1, rotate: 0, opacity: 1 }} transition={{ type: "spring", visualDuration: 0.45, bounce: 0.4 }}><Obj name="check-mark-button" size={92} /></motion.span>
      <Heading eyebrow="All set" title={`You're Ready, ${first}`} />
      <div className="ob-rows">
        {rows.map(([obj, k, v], i) => (
          <motion.div key={k} className="ob-row" {...rowIn(i, 0.4)}><Obj name={obj} size={32} /><span className="ob-row-t"><b>{k}</b></span><span className="val">{v}</span></motion.div>
        ))}
      </div>
      <div className="ob-actions">
        <button className="ob-cta" onClick={onTour}>Show Me Around</button>
        <button className="ob-ghost" onClick={onStart}>Start Using Folio</button>
      </div>
    </section>
  );
}
