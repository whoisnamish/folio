/**
 * First-run setup, after the account exists, in the same language as the onboarding before it.
 * Every answer is saved as it's given, so a reload resumes the step; questions already answered
 * before sign-up are skipped (only questions whose answers change Folio are asked).
 *
 *   hello → goals → currency → money in → budget → cards → first bank text → your plan
 *
 * The activation moment is inside setup: they paste one real bank text and watch Folio sort it.
 * It ends with a result, not "you're all set": their daily limit or yearly savings, and the plan
 * built from their answers.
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
import { Notice, STEP_MOTION } from "../ui/Showcase.tsx";
import { Chip, Obj, StickerBoard, Title, TopBar, Wallet, type Sticker } from "../ui/Bento.tsx";
import { Select, Slider, TextInput } from "../ui/controls.tsx";
import { Odometer } from "../ui/parts.tsx";
import { WalletCard } from "../ui/WalletCard.tsx";
import { cap } from "./intro.ts";
import { SAMPLE_MESSAGES } from "../../shared/sms.ts";
import { enablePush, pushState } from "../ui/push.ts";

/** Round amounts without decimals: ₹25,000, ¥50,000. */
const whole = (minor: number, currency: string) => formatMoney(minor, currency).replace(/\.00(?!\d)/, "");

const STEPS = ["hello", "goals", "currency", "income", "budget", "cards", "first", "plan"] as const;
type Step = (typeof STEPS)[number];

const GOALS = [
  { id: "spending", obj: "search", tint: "#3d8bff", label: "Track spending", sticker: "See it all", x: 6, y: 10, r: -6 },
  { id: "budget", obj: "target", tint: "#ff4747", label: "Stick to a budget", sticker: "On budget", x: 46, y: 30, r: 7 },
  { id: "scholarship", obj: "cap", tint: "#a35cff", label: "Scholarship", sticker: "Scholarship", x: 8, y: 58, r: 5 },
  { id: "investing", obj: "trend", tint: "#1fbf6a", label: "Investments", sticker: "Growing", x: 44, y: 6, r: -5 },
  { id: "saving", obj: "moneybag", tint: "#ff8a1f", label: "Save up", sticker: "Saving up", x: 40, y: 62, r: -8 },
];
const MONEY_IN = [
  { id: "scholarship", obj: "cap", tint: "#a35cff", label: "Scholarship", sticker: "Scholarship", x: 6, y: 10, r: -6 },
  { id: "allowance", obj: "heart", tint: "#ff4f9a", label: "Family", sticker: "From home", x: 46, y: 30, r: 7 },
  { id: "part-time", obj: "coffee", tint: "#ff8a1f", label: "Part-time job", sticker: "Part-time", x: 8, y: 58, r: 5 },
  { id: "salary", obj: "briefcase", tint: "#3d8bff", label: "Salary", sticker: "Payday", x: 44, y: 6, r: -5 },
  { id: "none", obj: "hourglass", tint: "#636366", label: "Nothing regular", sticker: "Not yet", x: 40, y: 62, r: -8 },
];
const MAIN_CURRENCIES: [string, string, string][] = [
  ["JPY", "yen", "#ff8a1f"], ["INR", "rupee", "#ffb800"], ["USD", "dollar", "#1fbf6a"],
  ["EUR", "euro", "#3d8bff"], ["GBP", "pound", "#a35cff"], ["SGD", "dollar", "#ff4f9a"],
];
const BUDGETS: Record<string, number[]> = { JPY: [30000, 50000, 80000, 120000], INR: [10000, 25000, 50000, 100000] };
const BANKS = ["ICICI Bank", "Axis Bank", "HDFC Bank", "State Bank of India", "Kotak Mahindra Bank", "IDFC FIRST Bank", "Niyo", "Wise", "Revolut", "SMBC", "MUFG", "Mizuho", "Rakuten Bank", "Sony Bank", "PayPay Bank", "Japan Post Bank"];
const CARD_KINDS = [{ id: "Credit Card", label: "Credit" }, { id: "Debit Card", label: "Debit" }, { id: "Forex Prepaid Card", label: "Prepaid" }, { id: "bank", label: "Bank" }, { id: "cash", label: "Cash" }];
/** Folio's own card finishes, chosen like a colour for a new card. */
const FINISHES: [string, string, string][] = [["graphite", "Platinum", "#3a4a48"], ["ocean", "Frost", "#8fb2c6"], ["mint", "Mint", "#5cc48c"], ["ember", "Copper", "#b8622f"], ["plum", "Signature", "#6a2f55"], ["sand", "Gold", "#d4ac4e"]];
const ALERT_FOR: Record<string, string> = { spending: "every expense", bills: "bills before they're due", overspend: "budget warnings", spread: "low balances", saving: "your weekly recap" };
const stickersFrom = <T extends { id: string; obj: string; tint: string; sticker: string; x: number; y: number; r: number }>(list: T[], on: string[]): Sticker[] =>
  list.filter((g) => on.includes(g.id)).map((g) => ({ id: g.id, obj: g.obj, text: g.sticker, tint: g.tint, x: g.x, y: g.y, r: g.r }));
export function Setup({ mode, onFinish }: { mode: "first" | "replay"; onFinish: (o: { tour: boolean; importNow: boolean }) => void }) {
  const { user, setUser, accounts, refresh } = useApp();
  const first = cap(user.name.split(" ")[0]);
  const p = user.profile ?? {};
  const [step, setStep] = useState<number>(mode === "first" ? Math.min(p.setupStep ?? 0, STEPS.length - 2) : 0);
  const [dir, setDir] = useState(1);
  const [goals, setGoals] = useState<string[]>(p.goals ?? []);
  const [incomes, setIncomes] = useState<string[]>(p.incomes ?? []);
  const [currency, setCurrency] = useState(user.baseCurrency);
  const [budget, setBudget] = useState<string>(user.monthlyBudgetMinor != null ? "set" : "");
  const [budgetValue, setBudgetValue] = useState<number | null>(user.monthlyBudgetMinor);
  // The activation moment: their first real bank text, sorted, inside setup.
  const [sms, setSms] = useState("");
  const [preview, setPreview] = useState<any[] | null>(null);
  const [firstTxn, setFirstTxn] = useState<{ merchant: string; category: string; amount: string } | null>(null);
  const example = sms === SAMPLE_MESSAGES[0]; // shown sorted, never saved
  const fresh = (preview ?? []).filter((i) => i.status === "new");
  useEffect(() => {
    if (STEPS[step] !== "first") return;
    if (!sms.trim()) { setPreview(null); return; }
    const t = setTimeout(() => api("/sms/preview", { body: { text: sms } }).then((r) => setPreview(r.items)).catch(() => setPreview(null)), 300);
    return () => clearTimeout(t);
  }, [sms, step]);
  const [busy, setBusy] = useState(false);
  const cards = accounts.filter((a) => a.kind === "card" || a.kind === "bank" || a.kind === "cash");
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
  const canContinue = s === "goals" ? goals.length > 0 : s === "income" ? incomes.length > 0 : s === "budget" ? budget !== "" : true;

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
      else if (s === "first") {
        if (fresh.length && !example) {
          await api("/sms/import", { body: { text: sms } });
          const t = fresh[0].parsed;
          setFirstTxn({ merchant: t.merchant?.name ?? "Your purchase", category: (fresh[0].category ?? "Sorted").split(" / ")[0], amount: formatMoney(t.amountMinor, t.currency) });
          refresh();
        }
        await save({ profile: { ...profile, setupDone: true } }); haptic("success");
      }
      else if (mode === "first") await save({ profile });
      if (s !== "first") haptic("light");
      setDir(1); setStep(nextStep);
    } catch (e: any) { haptic("error"); toast(e.message); }
    finally { setBusy(false); }
  }
  function back() { if (step > 0) { setDir(-1); setStep(step - 1); } }

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Enter" && !(e.target instanceof HTMLInputElement) && !(e.target instanceof HTMLTextAreaElement) && s !== "plan") next(); };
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

  const unit = toMinor("1", currency) ?? 1;
  const budgetSet = budget === "set" ? budgetValue : null;
  return (
    <MotionConfig reducedMotion="user">
      <div className={`ob setup-wl ${s === "plan" ? "finish" : ""} ${exit.leaving ? "leaving" : ""}`} role="dialog" aria-modal="true" aria-label="Set up Folio" onAnimationEnd={exit.onAnimationEnd}>
        <TopBar n={shown} at={Math.min(step, shown - 1)} part={s === "plan" ? 1 : 1}
          onBack={s !== "plan" && !(step === 0 && mode === "first") ? (step === 0 ? () => finish({ tour: false, importNow: false }) : back) : undefined}
          onSkip={s !== "plan" ? () => finish({ tour: false, importNow: false }) : undefined} />
        <div className="ob-stage">
          <AnimatePresence mode="popLayout" initial={false} custom={dir}>
            <motion.div key={s} className={`ob-step is-${s}`} custom={dir} {...STEP_MOTION}>
              {s === "hello" && <>
                <div className="ob-hero"><Wallet total={currency} chip="About a minute" /></div>
                <Title lead="Let's set up" rest={`your Folio, ${first}.`} sub="A few taps, and only questions that change what you'll see." />
              </>}
              {s === "goals" && <>
                <Title lead="What do you" rest="want help with?" />
                <div className="ob-hero"><StickerBoard items={stickersFrom(GOALS, goals)} empty="Your goals land here" /></div>
                <div className="ob-chips">{GOALS.map((g, i) => <Chip key={g.id} i={i} obj={g.obj} tint={g.tint} label={g.label} on={goals.includes(g.id)} onClick={() => toggle(goals, setGoals, g.id)} />)}</div>
              </>}
              {s === "currency" && <>
                <Title lead="Which currency" rest="do you spend in?" sub="Totals and budgets use it. Others convert at live rates." />
                <div className="ob-hero"><motion.span key={currency} initial={{ scale: 0.6, rotate: -16, opacity: 0 }} animate={{ scale: 1, rotate: -6, opacity: 1 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0.45 }}><Obj name={(MAIN_CURRENCIES.find(([c]) => c === currency) ?? ["", "coins"])[1]} size={150} /></motion.span></div>
                <div className="ob-chips">
                  {MAIN_CURRENCIES.map(([c, obj, tint], i) => <Chip key={c} i={i} obj={obj} tint={tint} label={c} on={currency === c} onClick={pick(() => setCurrency(c))} />)}
                  <Select className="ob-more" label="Another currency" value={MAIN_CURRENCIES.some(([c]) => c === currency) ? "" : currency} onChange={(e) => { if (e.target.value) { haptic("selection"); setCurrency(e.target.value); } }}>
                    <option value="">Other</option>{CURRENCIES.filter((c) => !MAIN_CURRENCIES.some(([m]) => m === c)).map((c) => <option key={c}>{c}</option>)}
                  </Select>
                </div>
              </>}
              {s === "income" && <>
                <Title lead="How does money" rest="come in?" sub="Each source is kept apart, so you know what's actually arrived." />
                <div className="ob-hero"><StickerBoard items={stickersFrom(MONEY_IN, incomes)} empty="Your income lands here" /></div>
                <div className="ob-chips">{MONEY_IN.map((m, i) => <Chip key={m.id} i={i} obj={m.obj} tint={m.tint} label={m.label} on={incomes.includes(m.id)} onClick={() => toggle(incomes, setIncomes, m.id, "none")} />)}</div>
              </>}
              {s === "budget" && <Budget currency={currency} spendMinor={spendMinor} value={budgetValue} chosen={budget} onPick={(v) => { setBudget(v == null ? "skip" : "set"); setBudgetValue(v); }} />}
              {s === "cards" && <Cards currency={currency} cards={cards} refresh={refresh} name={user.name} />}
              {s === "first" && <>
                <Title lead="Paste your" rest="first bank text." sub="Copy any card alert from Messages. Folio sorts it the second it lands." />
                <textarea className="ob-input" value={sms} onChange={(e) => setSms(e.target.value)} placeholder="e.g. JPY 680 spent on card XX3390 at STARBUCKS" aria-label="Bank message" />
                {!sms && <button className="ob-link" style={{ justifySelf: "start" }} onClick={() => setSms(SAMPLE_MESSAGES[0])}>No text handy? <b>Use an example</b></button>}
                <div className="ob-hero">
                  <AnimatePresence mode="popLayout">
                    {fresh.length ? (
                      <motion.div key="sorted" className="sc-card" initial={{ opacity: 0, y: 16, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0 }} transition={{ type: "spring", visualDuration: 0.4, bounce: 0.25 }}>
                        <div className="sc-head"><span>Sorted</span><small>{example ? "Example, not saved" : `${fresh.length} new`}</small></div>
                        {fresh.slice(0, 3).map((it, i) => (
                          <div key={i} className="sc-tx"><span className="sc-ic"><Icon name="check" /></span>
                            <span className="sc-grow"><b>{it.parsed.merchant?.name ?? "Purchase"}</b><small>{(it.category ?? "").split(" / ")[0]}{it.account ? ` · ${it.account}` : ""}</small></span>
                            <b className="sc-num">−{formatMoney(it.parsed.amountMinor, it.parsed.currency)}</b></div>
                        ))}
                      </motion.div>
                    ) : (
                      <motion.div key="how" className="ob-widget ob-import" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }}>
                        <Notice messages title="AXIS BANK" body={`${currency} ${currency === "JPY" ? "680" : "450"} spent on card XX3390 at STARBUCKS`} delay={0.15} when="now" />
                        <span className="ob-arrow"><Icon name="down" /></span>
                        <Notice title="Spent at Starbucks" body="Card 3390 · Food & drink · sorted" delay={0.5} />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>
              </>}
              {s === "plan" && <Plan first={first} currency={currency} budgetMinor={budgetSet} spendMinor={spendMinor} problems={p.problems ?? []} goals={goals} cards={cards.length} firstTxn={firstTxn} />}

              <div className="ob-foot ob-foot-in">
                {s === "plan" ? <>
                  <button className="ob-cta green" onClick={() => finish({ tour: false, importNow: false })}>Open my Folio</button>
                  <button className="ob-link" onClick={() => finish({ tour: true, importNow: false })}>Show me around first</button>
                </> : s === "budget" && budget === "" ? (
                  <button className="ob-alt" onClick={() => { setBudget("skip"); setBudgetValue(null); }}>Decide later</button>
                ) : (
                  <button className="ob-cta" disabled={!canContinue || busy} onClick={next}>
                    {s === "hello" ? "Let's go" : s === "cards" ? (cards.length ? "Continue" : "Skip for now") : s === "first" ? (example ? "Continue" : fresh.length ? `Sort ${fresh.length === 1 ? "it" : `all ${fresh.length}`}` : "I'll do this later") : s === "budget" ? (budgetSet ? `Lock in ${whole(budgetSet, currency)}` : "Continue") : "Continue"}
                  </button>
                )}
              </div>
            </motion.div>
          </AnimatePresence>
        </div>
      </div>
    </MotionConfig>
  );
}

const fromMinorFor = (minor: number, currency: string) => minor / 10 ** ((toMinor("1", currency) ?? 1).toString().length - 1);

/** Budget: a big number, a fader, and three suggestions just under what they said they spend. */
function Budget({ currency, spendMinor, value, chosen, onPick }: { currency: string; spendMinor: number | null; value: number | null; chosen: string; onPick: (minor: number | null) => void }) {
  const unit = toMinor("1", currency) ?? 1;
  const st = (currency === "JPY" ? 5000 : currency === "INR" ? 1000 : 50) * unit;
  const roundTo = (m: number) => Math.max(st, Math.round(m / st) * st);
  const presets = spendMinor ? [...new Set([0.9, 0.8, 0.7].map((f) => roundTo(spendMinor * f)))] : (BUDGETS[currency] ?? [500, 1000, 2000, 3500]).map((v) => v * unit).slice(1);
  const names = ["Gentle start", "Balanced", "Saving hard"];
  const min = roundTo((spendMinor ?? presets[0]) * 0.4), max = roundTo((spendMinor ?? presets[presets.length - 1]) * 1.3);
  const v = chosen === "set" && value != null ? value : null;
  const days = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const tens = currency === "JPY" || currency === "INR" ? 10 : 1;
  return <>
    <Title lead="Set your" rest="monthly budget." sub={spendMinor ? `You said you spend about ${whole(spendMinor, currency)}. Start a little under it.` : "Folio shows what's left and a daily limit as you spend."} />
    <motion.div className="ob-amount" initial={{ opacity: 0, scale: 0.96 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.35, delay: 0.1 }}>
      <b>{v != null ? <Odometer text={whole(v, currency)} /> : "—"}</b>
      <small>{v != null ? <>about <b style={{ display: "inline", font: "inherit", color: "#fff" }}><Odometer text={whole(Math.round(v / days / unit / tens) * tens * unit, currency)} /></b> a day</> : chosen === "skip" ? "You can set one any time in Plan" : "Pick one or slide"}</small>
    </motion.div>
    <div className="ob-range"><Slider label="Monthly budget" min={min} max={max} step={st} value={v ?? presets[1] ?? presets[0]} onChange={onPick} /></div>
    <div className="ob-chips">
      {presets.map((p, i) => <Chip key={p} i={i} obj={["plant", "target", "rocket"][i] ?? "coins"} tint={["#1fbf6a", "#3d8bff", "#a35cff"][i] ?? "#636366"} label={spendMinor ? `${names[i]} · ${whole(p, currency)}` : whole(p, currency)} on={v === p} onClick={() => { haptic("selection"); onPick(p); }} />)}
    </div>
    <div className="ob-hero" style={{ minHeight: 0 }} />
  </>;
}

/** Cards: a Folio card that shows the bank and last four as they're typed, in the finish they pick. */
function Cards({ currency, cards, refresh, name }: { currency: string; cards: Account[]; refresh: () => void; name: string }) {
  const [f, setF] = useState({ bank: "", kind: "Credit Card", last4: "", cash: "", currency, theme: "graphite" });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const isBank = f.kind === "bank", isCash = f.kind === "cash";
  const ok = isCash ? !f.cash || Number(f.cash) >= 0 : f.bank.trim().length > 1 && (isBank || /^\d{4}$/.test(f.last4));
  const draft = { id: 0, kind: isCash ? "cash" : isBank ? "bank" : "card", bank: isCash ? null : f.bank || "Your bank", name: isCash ? "Cash" : f.bank || "Your card", cardType: isBank || isCash ? null : f.kind, last4: isCash ? null : f.last4 || "0000", currency: f.currency, theme: f.theme, balanceMinor: null } as unknown as Account;
  async function add() {
    if (!ok) return;
    setBusy(true); setError("");
    const bank = f.bank.trim();
    try {
      await api("/accounts", { body: isCash ? { kind: "cash", name: "Cash", currency: f.currency, theme: f.theme, ...(f.cash ? { balance: f.cash } : {}) } : { kind: isBank ? "bank" : "card", bank, cardType: isBank ? null : f.kind, name: isBank ? `${bank} account` : `${bank} ${f.kind}`, last4: f.last4 || null, currency: f.currency, theme: f.theme } });
      haptic("success"); refresh();
      setF({ ...f, bank: "", last4: "", cash: "" });
    } catch (e: any) { haptic("error"); setError(e.message); }
    finally { setBusy(false); }
  }
  async function remove(a: Account) { await api(`/accounts/${a.id}`, { method: "DELETE" }).catch(() => {}); refresh(); }
  return <>
    <Title lead="Add your" rest="cards." sub="Only the last four digits: that's how Folio matches your bank texts." />
    <div className="ob-hero" style={{ minHeight: 150 }}>
      <motion.div className="ob-engrave" key={f.theme} initial={{ rotateY: -18, scale: 0.96 }} animate={{ rotateY: 0, scale: 1 }} transition={{ type: "spring", visualDuration: 0.45, bounce: 0.25 }}>
        <WalletCard account={draft} />
      </motion.div>
    </div>
    {!isCash && <TextInput className="ob-gi" list="setup-banks" placeholder="Bank, e.g. Axis Bank" value={f.bank} onChange={(e) => setF({ ...f, bank: e.target.value })} aria-label="Bank or issuer" />}
    <datalist id="setup-banks">{BANKS.map((b) => <option key={b} value={b} />)}</datalist>
    <div className="ob-pair">
      {isCash ? <TextInput className="ob-gi" inputMode="decimal" placeholder="How much you have" value={f.cash} onChange={(e) => setF({ ...f, cash: e.target.value.replace(/[^\d.]/g, "") })} aria-label="Cash you have" />
      : <TextInput className="ob-gi" inputMode="numeric" maxLength={4} placeholder={isBank ? "Last 4 (optional)" : "Last 4 digits"} value={f.last4} onChange={(e) => setF({ ...f, last4: e.target.value.replace(/\D/g, "").slice(0, 4) })} aria-label="Last four digits" />}
      <Select label="Card currency" value={f.currency} onChange={(e) => setF({ ...f, currency: e.target.value })}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</Select>
    </div>
    <div className="ob-dots" role="group" aria-label="Type">{CARD_KINDS.map((k) => <button key={k.id} className={`ob-dot ${f.kind === k.id ? "on" : ""}`} aria-pressed={f.kind === k.id} onClick={() => { haptic("selection"); setF({ ...f, kind: k.id }); }}>{k.label}</button>)}</div>
    <div className="ob-dots" role="group" aria-label="Finish">{FINISHES.map(([id, label, c]) => <button key={id} className={`ob-dot ${f.theme === id ? "on" : ""}`} aria-pressed={f.theme === id} onClick={() => { haptic("selection"); setF({ ...f, theme: id }); }}><i style={{ background: c }} />{label}</button>)}</div>
    {error && <p className="ob-error" role="alert">{error}</p>}
    <button className="ob-alt" disabled={!ok || busy} onClick={add}><Icon name="plus" />Add {isCash ? "cash" : isBank ? "account" : "card"}</button>
    {cards.length > 0 && <div className="ob-added">{cards.map((a) => (
      <div key={a.id}><Obj name="card" size={24} /><span>{a.bank ?? a.name}{a.last4 ? ` ••${a.last4}` : ""}</span><small>{a.currency}</small><button aria-label={`Remove ${a.name}`} onClick={() => remove(a)}><Icon name="x" /></button></div>
    ))}</div>}
    <span className="ob-fine" style={{ textAlign: "left" }}>{name ? `Shown as ${name}'s card. ` : ""}Never the full number or CVV.</span>
  </>;
}

/**
 * The finish is a result, not "you're all set": a figure that matters to them (their daily limit,
 * or what they could keep this year) on a metal plate, and the plan their answers built.
 */
function Plan({ first, currency, budgetMinor, spendMinor, problems, goals, cards, firstTxn }: { first: string; currency: string; budgetMinor: number | null; spendMinor: number | null; problems: string[]; goals: string[]; cards: number; firstTxn: { merchant: string; category: string; amount: string } | null }) {
  const unit = toMinor("1", currency) ?? 1;
  const days = new Date(new Date().getFullYear(), new Date().getMonth() + 1, 0).getDate();
  const tens = currency === "JPY" || currency === "INR" ? 10 : 1;
  const daily = budgetMinor != null ? Math.round(budgetMinor / days / unit / tens) * tens * unit : null;
  const keep = spendMinor ? Math.round((spendMinor * 0.1 * 12) / unit / 1000) * 1000 * unit || Math.round(spendMinor * 1.2) : null;
  const big = daily != null ? whole(daily, currency) : keep != null ? whole(keep, currency) : currency;
  const plate = daily != null ? "A day, on budget" : keep != null ? "To keep this year" : "Ready";
  const alerts = [...new Set((problems.length ? problems : ["spending"]).map((x) => ALERT_FOR[x]).filter(Boolean))].slice(0, 2);
  const [push, setPush] = useState<string | null>(null);
  useEffect(() => { pushState().then(setPush).catch(() => setPush("unsupported")); }, []);
  const rows: [string, string, string][] = [
    ...(budgetMinor != null ? [["target", "Monthly budget", `${whole(budgetMinor, currency)} · ${whole(daily!, currency)} a day`] as [string, string, string]] : []),
    ...(keep != null ? [["plant", "On track to keep", `${whole(keep, currency)} this year`] as [string, string, string]] : []),
    ["bell", "Alerts on", alerts.join(" and ").replace(/^./, (c) => c.toUpperCase())],
    ...(firstTxn ? [["receipt", "First expense, sorted", `${firstTxn.merchant} · ${firstTxn.category} · ${firstTxn.amount}`] as [string, string, string]] : []),
    ["card", "Cards", cards ? `${cards} added` : "Add them from Home"],
  ];
  void goals;
  return <>
    <div className="ob-medal">
      <motion.b initial={{ scale: 0.7, opacity: 0, y: 20 }} animate={{ scale: 1, opacity: 1, y: 0 }} transition={{ type: "spring", visualDuration: 0.55, bounce: 0.35, delay: 0.1 }}><Odometer text={big} /></motion.b>
      <motion.span className="ob-plate" initial={{ opacity: 0, y: 14, rotate: -14 }} animate={{ opacity: 1, y: 0, rotate: -4 }} transition={{ type: "spring", visualDuration: 0.5, bounce: 0.4, delay: 0.35 }}>{plate}</motion.span>
    </div>
    <Title center lead="You're in," rest={`${first}.`} sub="Here's the plan your answers built." />
    <div className="ob-plan">
      {rows.map(([obj, k, v], i) => (
        <motion.div key={k} initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, ease: [0.23, 1, 0.32, 1], delay: 0.5 + i * 0.08 }}>
          <Obj name={obj} size={30} /><span className="k"><b>{k}</b><small>{v}</small></span>
        </motion.div>
      ))}
      {push === "off" && (
        <motion.div initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.32, delay: 0.5 + rows.length * 0.08 }}>
          <button onClick={() => enablePush().then((st) => { setPush(st); if (st === "on") haptic("success"); }).catch(() => {})}>
            <Obj name="phone" size={30} /><span className="k"><b>Turn on notifications</b><small>Hear the moment money moves</small></span><Icon name="chevron" />
          </button>
        </motion.div>
      )}
    </div>
  </>;
}
