import { Router, type Request, type Response, type NextFunction } from "express";
import { all, get, run, insert, now, tx } from "../db.js";
import { freshSession, HttpError, normal, parseProfile, PASS_MAX, publicUser, type Profile, type User } from "../auth.js";
import { ACCENTS } from "../../shared/accents.js";
import { suggestTheme } from "../../shared/cardThemes.js";
import { MAX_WATCH, SYMBOL_RE } from "../../shared/tradingview.js";
import { encrypt, randomToken, sha256, verifyPassword } from "../crypto.js";
import { TOTP_PREFIX } from "../services/groww.js";
import { CURRENCIES, convertMinor, toMinor } from "../../shared/money.js";
import { identifyMerchant, merchantKey } from "../../shared/merchants.js";
import { messagesFromFile, splitMessages } from "../../shared/sms.js";
import { categoryByKey, ensureWallet, fingerprint, findDuplicate, importMessages, previewMessages, resolveCategory, type IncomingSms } from "../services/ingest.js";
import { homeInsights } from "../services/insights.js";
import { liveRates } from "../services/fxlive.js";
import { afterTransactions, budgetCheck, testPush, vapidKeys } from "../services/notify.js";
import { NOTIFY_KINDS } from "../auth.js";
import { incomeSummary, monthComparison, monthSummary, rates, recurring, shiftMonth, spending, thisMonth, today, userRow } from "../services/summary.js";

export const h = (fn: (req: Request, res: Response) => unknown) => (req: Request, res: Response, next: NextFunction) =>
  Promise.resolve().then(() => fn(req, res)).catch(next);
export const bad = (msg: string): never => { throw new HttpError(400, msg); };
const ccy = (v: unknown) => (CURRENCIES.includes(String(v)) ? String(v) : bad("Unsupported currency."));
/** A real calendar date (no 30 February), from 2000 up to a year ahead. */
export const dateOk = (v: unknown) => {
  const s = String(v ?? "");
  const m = s.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const d = m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3])) : null;
  if (!m || !d || d.getUTCFullYear() !== +m[1] || d.getUTCMonth() !== +m[2] - 1 || d.getUTCDate() !== +m[3]) bad("Enter a valid date.");
  if (s < "2000-01-01") bad("Enter a date from 2000 onwards.");
  if (s > new Date(Date.now() + 366 * 864e5).toISOString().slice(0, 10)) bad("Enter a date within the next year.");
  return s;
};
const monthOf = (v: unknown) => (/^\d{4}-\d{2}$/.test(String(v ?? "")) ? String(v) : thisMonth());
const amount = (v: unknown, currency: string) => {
  // Only a number or a string: String([1]) would otherwise read an array as "1".
  if (typeof v !== "string" && typeof v !== "number") bad("Enter an amount greater than zero.");
  const m = toMinor(String(v), currency);
  if (m == null && /^\s*[\d,]{16,}(\.\d*)?\s*$/.test(String(v))) bad("That amount is too large.");
  return m != null && m > 0 ? m : bad("Enter an amount greater than zero.");
};
/** Text as typed, minus control characters (NUL, bidi overrides that reverse how text displays), trimmed and capped. */
export const text = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, " ").replace(/\s+/g, " ").trim().slice(0, max);
/** A row id from a URL or a body: digits only, so "abc" or "1 OR 1=1" is simply not found. */
export const idOf = (v: unknown): number => {
  const s = String(v ?? "");
  if (!/^\d{1,15}$/.test(s)) throw new HttpError(404, "Not found.");
  return Number(s);
};
/** Row must belong to the signed-in user; anything else is reported as missing. */
async function owned<T = any>(table: string, id: unknown, userId: number): Promise<T> {
  const row = await get<T>(`SELECT * FROM ${table} WHERE id = ? AND user_id = ?`, idOf(id), userId);
  if (!row) throw new HttpError(404, "Not found.");
  return row;
}

export const core = Router();
/** What setup can record: goals and ways money comes in. */
const GOALS = ["spending", "budget", "scholarship", "investing", "saving"];
const INCOMES = ["scholarship", "allowance", "part-time", "salary", "none"];
const PROBLEMS = ["spending", "bills", "spread", "overspend", "saving"];

// ---------- profile and settings ----------
core.get("/me", h(async (req, res) => res.json({ user: publicUser(req.user) })));
core.patch("/me", h(async (req, res) => {
  const u = req.user, b = req.body;
  const base = b.baseCurrency !== undefined ? ccy(b.baseCurrency) : u.base_currency;
  let budget = u.monthly_budget_minor;
  if (b.monthlyBudget !== undefined) budget = b.monthlyBudget === null || b.monthlyBudget === "" ? null : amount(b.monthlyBudget, base);
  const th = b.alertThreshold !== undefined ? Math.min(100, Math.max(50, Math.round(Number(b.alertThreshold)) || 80)) : u.alert_threshold;
  const name = b.name !== undefined ? text(b.name, 60) || bad("Enter your name.") : u.name;
  await run("UPDATE users SET name=?, base_currency=?, monthly_budget_minor=?, alert_threshold=? WHERE id=?", name, base, budget, th, u.id);
  if (b.notify && typeof b.notify === "object") {
    const cur = publicUser(u).notify as Record<string, boolean>;
    for (const k of NOTIFY_KINDS) if (typeof b.notify[k] === "boolean") cur[k] = b.notify[k];
    await run("UPDATE users SET notify=? WHERE id=?", JSON.stringify(cur), u.id);
  }
  if (b.marketSymbols !== undefined) {
    const list = Array.isArray(b.marketSymbols) ? [...new Set(b.marketSymbols.map((x: unknown) => String(x).trim().toUpperCase()))] as string[] : bad("Send a list of symbols.");
    if (list.length > MAX_WATCH) bad(`Watch up to ${MAX_WATCH} symbols.`);
    if (list.some((x) => !SYMBOL_RE.test(x))) bad("One of those isn't a valid TradingView symbol.");
    await run("UPDATE users SET market_symbols=? WHERE id=?", JSON.stringify(list), u.id);
  }
  if (b.accent !== undefined) {
    if (!ACCENTS.some((a) => a.key === b.accent)) bad("Unknown colour.");
    await run("UPDATE users SET accent=? WHERE id=?", b.accent, u.id);
  }
  // Setup answers merge into what's stored; only known keys and values are kept.
  let profile: Profile = parseProfile(u.profile);
  if (b.profile && typeof b.profile === "object") {
    const list = (v: unknown, allowed: string[]) => (Array.isArray(v) ? [...new Set(v.map(String))].filter((x) => allowed.includes(x)) : undefined);
    const p = b.profile;
    const goals = list(p.goals, GOALS), incomes = list(p.incomes, INCOMES), problems = list(p.problems, PROBLEMS);
    const spend = Number(p.spendMinor);
    profile = {
      ...profile,
      ...(goals ? { goals } : {}), ...(incomes ? { incomes } : {}), ...(problems ? { problems } : {}),
      ...(Number.isFinite(spend) && spend > 0 && spend < 1e13 ? { spendMinor: Math.round(spend) } : {}),
      ...(p.setupStep !== undefined ? { setupStep: Math.max(0, Math.min(20, Math.trunc(Number(p.setupStep)) || 0)) } : {}),
      ...(p.setupDone !== undefined ? { setupDone: !!p.setupDone } : {}),
      ...(p.gesturesSeen !== undefined ? { gesturesSeen: !!p.gesturesSeen } : {}),
    };
  }
  // onboarded:false asks for the first-run setup again the next time the app opens.
  if (b.onboarded === false) { profile = { ...profile, setupDone: false, setupStep: 0 }; await run("UPDATE users SET onboarded_at=NULL, tour_step=0 WHERE id=?", u.id); }
  if (b.profile || b.onboarded === false) await run("UPDATE users SET profile=? WHERE id=?", JSON.stringify(profile), u.id);
  if (b.onboarded === true && !u.onboarded_at) await run("UPDATE users SET onboarded_at=? WHERE id=?", now(), u.id);
  // Guided-tour progress, so a reload resumes at the same step.
  if (b.tourStep !== undefined) await run("UPDATE users SET tour_step=? WHERE id=?", Math.max(0, Math.min(10, Math.trunc(Number(b.tourStep)) || 0)), u.id);
  res.json({ user: publicUser(await userRow(u.id)) });
}));
core.put("/me/keys", h(async (req, res) => {
  for (const [field, col] of [["growwKey", "groww_key_enc"], ["growwSecret", "groww_secret_enc"]] as const) {
    const v = req.body[field];
    if (v === undefined) continue;
    // Keys never contain whitespace: drop spaces and line breaks a copy may carry, and a pasted "Bearer " prefix.
    let key = v === null ? null : String(v).replace(/^\s*Bearer\s+/i, "").replace(/\s+/g, "");
    // Browsers like to fill a saved login password into hidden key boxes. Catch that instead of saving it.
    if (key && await verifyPassword(key.replace(TOTP_PREFIX, ""), req.user.pass_hash).catch(() => false)) bad("That's your Folio password, not a key. Your browser probably filled it in. Clear the box and paste the value from Groww.");
    if (field === "growwSecret" && key?.startsWith(TOTP_PREFIX)) {
      const seed = key.slice(TOTP_PREFIX.length).toUpperCase().replace(/=+$/, "");
      if (!/^[A-Z2-7]{16,128}$/.test(seed)) bad("That doesn't look like a TOTP secret. It's the letters-and-digits code under the QR on Groww (A–Z and 2–7).");
      key = TOTP_PREFIX + seed;
    }
    // Groww API keys and access tokens are long signed tokens (often 500+ characters).
    if (key !== null && (key.replace(TOTP_PREFIX, "").length < 8 || key.length > 8000)) bad(key.length < 8 ? "That key looks too short. Paste the whole key." : "That key is longer than any Groww key. Check that only the key was pasted.");
    await run(`UPDATE users SET ${col} = ? WHERE id = ?`, key ? encrypt(key) : null, req.user.id);
  }
  res.json({ user: publicUser(await userRow(req.user.id)) });
}));
core.post("/me/ingest-token", h(async (req, res) => {
  const token = `folio_${randomToken(24)}`;
  await run("UPDATE users SET ingest_token_hash = ? WHERE id = ?", sha256(token), req.user.id);
  res.json({ token }); // shown once; only its hash is stored
}));
/** How the two automations are doing: how many transactions each has added, and the latest. */
core.get("/automation", h(async (req, res) => {
  const rows = await all<{ source: string; n: number; last: string | null }>(
    "SELECT source, COUNT(*) n, MAX(created_at) last FROM transactions WHERE user_id = ? AND source IN ('ingest','wallet') GROUP BY source", req.user.id);
  const of = (s: string) => { const r = rows.find((x) => x.source === s); return { count: r?.n ?? 0, last: r?.last ?? null }; };
  const review = await get<{ n: number }>("SELECT COUNT(*) n FROM transactions WHERE user_id = ? AND needs_review = 1", req.user.id);
  let last = null; try { last = req.user.ingest_last ? JSON.parse(req.user.ingest_last) : null; } catch { /* ignore */ }
  res.json({ hasToken: !!req.user.ingest_token_hash, sms: of("ingest"), wallet: of("wallet"), needsReview: review?.n ?? 0, last });
}));
core.delete("/me/ingest-token", h(async (req, res) => { await run("UPDATE users SET ingest_token_hash = NULL WHERE id = ?", req.user.id); res.json({ ok: true }); }));
core.delete("/me", h(async (req, res) => {
  // Deleting everything can't be undone, so a session alone isn't enough: the password again, or
  // (for accounts made with Google, which have no password of their own) a sign-in in the last ten minutes.
  const pw = typeof req.body?.password === "string" && req.body.password.length <= PASS_MAX ? req.body.password : "";
  const noPassword = req.user.pass_hash.startsWith("google$");
  if (pw) {
    if (!((await verifyPassword(normal(pw), req.user.pass_hash)) || (await verifyPassword(pw, req.user.pass_hash)))) throw new HttpError(403, "That password is incorrect.");
  } else if (!(noPassword && freshSession(req))) {
    throw new HttpError(403, noPassword ? "For your safety, sign in with Google again, then delete your account within 10 minutes." : "Enter your password to delete your account.");
  }
  await run("DELETE FROM users WHERE id = ?", req.user.id); // cascades to every table
  res.setHeader("Set-Cookie", "folio_session=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0");
  res.json({ ok: true });
}));
// ---------- emergency fund goal ----------
/**
 * One savings goal: an emergency fund (a buffer for a sudden flight home, a deposit, a lost job).
 * Stored on the user as JSON. What's saved is either an account's balance, followed automatically,
 * or an amount the person types. The suggested target is three months of their average spending.
 */
interface GoalStored { targetMinor: number; savedMinor: number; accountId: number | null; updatedAt: string }
const readGoal = (raw: string | null | undefined): GoalStored | null => {
  try { const g = raw ? JSON.parse(raw) : null; return g && Number.isFinite(g.targetMinor) ? g : null; } catch { return null; }
};
async function goalView(u: User) {
  const base = u.base_currency;
  // Average monthly spending over the last three full months (months with none still count, so a quiet month lowers it).
  const first = `${shiftMonth(thisMonth(), -3)}-01`, last = new Date(Date.parse(`${thisMonth()}-01T00:00:00Z`) - 864e5).toISOString().slice(0, 10);
  const avgMonthlyMinor = Math.round(Math.max(0, (await spending(u, first, last)).total) / 3);
  const suggestedMinor = avgMonthlyMinor * 3;
  const g = readGoal(u.emergency_goal);
  if (!g) return { goal: null, avgMonthlyMinor, suggestedMinor, currency: base };
  let saved = g.savedMinor, account: { id: number; name: string } | null = null, estimated = false;
  if (g.accountId) {
    const a = await get<{ id: number; name: string; balance_minor: number | null; currency: string }>("SELECT id, name, balance_minor, currency FROM accounts WHERE id = ? AND user_id = ?", g.accountId, u.id);
    if (a) {
      account = { id: a.id, name: a.name };
      const bal = Math.max(0, a.balance_minor ?? 0);
      if (a.currency === base) saved = bal;
      else {
        const own = (await rates(u))[a.currency];
        const rate = own ?? (await liveRates(base, [a.currency])).rates[a.currency];
        saved = rate ? (own ? convertMinor(bal, a.currency, base, own) : convertMinor(bal, a.currency, base, 1 / rate)) : 0;
        estimated = true;
      }
    }
  }
  return {
    goal: { targetMinor: g.targetMinor, savedMinor: saved, account, estimated, pct: g.targetMinor ? Math.round((saved / g.targetMinor) * 100) : 0,
      monthsCovered: avgMonthlyMinor ? Math.round((saved / avgMonthlyMinor) * 10) / 10 : null, updatedAt: g.updatedAt },
    avgMonthlyMinor, suggestedMinor, currency: base,
  };
}
core.get("/goal", h(async (req, res) => res.json(await goalView(req.user))));
core.put("/goal", h(async (req, res) => {
  const b = req.body ?? {}, base = req.user.base_currency;
  const targetMinor = amount(b.target, base);
  const accountId = b.accountId ? (await owned<{ id: number }>("accounts", b.accountId, req.user.id)).id : null;
  let savedMinor = 0;
  if (!accountId && b.saved !== undefined && b.saved !== null && b.saved !== "") {
    const m = typeof b.saved === "string" || typeof b.saved === "number" ? toMinor(String(b.saved), base) : null;
    if (m == null || m < 0) bad("Enter how much you've saved, or 0.");
    savedMinor = m!;
  }
  await run("UPDATE users SET emergency_goal = ? WHERE id = ?", JSON.stringify({ targetMinor, savedMinor, accountId, updatedAt: now() } satisfies GoalStored), req.user.id);
  res.json(await goalView((await userRow(req.user.id))!));
}));
core.delete("/goal", h(async (req, res) => { await run("UPDATE users SET emergency_goal = NULL WHERE id = ?", req.user.id); res.json(await goalView((await userRow(req.user.id))!)); }));

// ---------- plans: a budget for a date range (a trip, a month, a week) ----------
/**
 * A plan is an amount for a stretch of days, optionally limited to some wallets and categories or
 * leaving some out. "weekly" and "monthly" plans start again after each period, keeping the length.
 * Spending is the same as the monthly budget's: expenses less refunds, other currencies converted.
 */
const REPEATS = ["once", "weekly", "monthly"] as const;
const ids = (raw: string | null): number[] => { try { const v = raw ? JSON.parse(raw) : []; return Array.isArray(v) ? v.filter(Number.isInteger) : []; } catch { return []; } };
const dayMs = (d: string) => Date.parse(`${d}T00:00:00Z`);
const isoDay = (ms: number) => new Date(ms).toISOString().slice(0, 10);
function addPeriod(d: string, repeat: string, n: number) {
  if (repeat === "weekly") return isoDay(dayMs(d) + n * 7 * 864e5);
  const [y, m, day] = d.split("-").map(Number);
  const last = new Date(Date.UTC(y, m - 1 + n + 1, 0)).getUTCDate();
  return isoDay(Date.UTC(y, m - 1 + n, Math.min(day, last)));
}
/** The period that holds today; before the first one starts, the first; for a one-off, its own dates. */
function currentPeriod(p: any, now = today()) {
  if (p.repeat === "once" || now < p.start_date) return { from: p.start_date as string, to: p.end_date as string };
  const len = Math.round((dayMs(p.end_date) - dayMs(p.start_date)) / 864e5);
  let k = 0;
  while (k < 1000 && addPeriod(p.start_date, p.repeat, k + 1) <= now) k++;
  const from = addPeriod(p.start_date, p.repeat, k);
  return { from, to: isoDay(dayMs(from) + len * 864e5) };
}
async function planOut(u: User, p: any) {
  const accounts = ids(p.account_ids), cats = ids(p.category_ids), left = ids(p.excluded_ids);
  const { from, to } = currentPeriod(p);
  const s = await spending(u, from, to, (r) =>
    (!accounts.length || (r.account_id != null && accounts.includes(r.account_id))) &&
    (!cats.length || (r.category_id != null && cats.includes(r.category_id))) &&
    !(r.category_id != null && left.includes(r.category_id)));
  const now = today();
  const status = now < from ? "upcoming" : now > to ? "ended" : "active";
  const totalDays = Math.round((dayMs(to) - dayMs(from)) / 864e5) + 1;
  const daysLeft = status === "upcoming" ? totalDays : status === "ended" ? 0 : Math.round((dayMs(to) - dayMs(now)) / 864e5) + 1;
  const remaining = p.amount_minor - s.total;
  return {
    id: p.id, name: p.name, amountMinor: p.amount_minor, currency: u.base_currency, repeat: p.repeat,
    startDate: p.start_date, endDate: p.end_date, periodStart: from, periodEnd: to,
    accountIds: accounts, categoryIds: cats, excludedIds: left,
    spentMinor: s.total, remainingMinor: remaining, pct: p.amount_minor ? Math.round((s.total / p.amount_minor) * 100) : 0,
    estimated: s.estimated !== 0, status, totalDays, daysLeft,
    perDayMinor: daysLeft > 0 ? Math.max(0, Math.floor(remaining / daysLeft)) : null,
  };
}
async function planFields(req: Request) {
  const b = req.body ?? {}, uid = req.user.id;
  const name = text(b.name, 60) || bad("Give the plan a name.");
  const amountMinor = amount(b.amount, req.user.base_currency);
  const repeat = REPEATS.includes(b.repeat) ? b.repeat : "once";
  const start = dateOk(b.startDate), end = dateOk(b.endDate);
  if (end < start) bad("The plan has to end on or after the day it starts.");
  if (dayMs(end) - dayMs(start) > 366 * 864e5) bad("A plan can cover a year at most.");
  if (repeat === "weekly" && dayMs(end) - dayMs(start) >= 7 * 864e5) bad("A weekly plan can't be longer than a week.");
  if (repeat === "monthly" && end > addPeriod(start, "monthly", 1)) bad("A monthly plan can't be longer than a month.");
  const mine = async (table: string, v: unknown) => {
    const list = [...new Set((Array.isArray(v) ? v : []).map((x) => idOf(x)))].slice(0, 50);
    if (!list.length) return null;
    const have = new Set((await all<{ id: number }>(`SELECT id FROM ${table} WHERE user_id = ?`, uid)).map((r) => r.id));
    if (list.some((x) => !have.has(x))) throw new HttpError(404, "Not found.");
    return JSON.stringify(list);
  };
  const categoryIds = await mine("categories", b.categoryIds), excludedIds = await mine("categories", b.excludedIds);
  if (categoryIds && excludedIds && ids(categoryIds).some((x) => ids(excludedIds).includes(x))) bad("A category can't be both counted and left out.");
  return { name, amountMinor, repeat, start, end, accountIds: await mine("accounts", b.accountIds), categoryIds, excludedIds };
}
core.get("/plans", h(async (req, res) => {
  const rows = await all("SELECT * FROM plans WHERE user_id = ? ORDER BY start_date, id", req.user.id);
  res.json({ plans: await Promise.all(rows.map((p) => planOut(req.user, p))) });
}));
core.post("/plans", h(async (req, res) => {
  const f = await planFields(req);
  const n = await get<{ n: number }>("SELECT COUNT(*) n FROM plans WHERE user_id = ?", req.user.id);
  if ((n?.n ?? 0) >= 30) bad("You can keep up to 30 plans. Delete one you're done with first.");
  const id = await insert("INSERT INTO plans(user_id,name,amount_minor,repeat,start_date,end_date,account_ids,category_ids,excluded_ids,created_at) VALUES (?,?,?,?,?,?,?,?,?,?)",
    req.user.id, f.name, f.amountMinor, f.repeat, f.start, f.end, f.accountIds, f.categoryIds, f.excludedIds, now());
  res.status(201).json({ plan: await planOut(req.user, await get("SELECT * FROM plans WHERE id = ?", id)) });
}));
core.patch("/plans/:id", h(async (req, res) => {
  const p = await owned("plans", req.params.id, req.user.id);
  const f = await planFields(req);
  await run("UPDATE plans SET name=?, amount_minor=?, repeat=?, start_date=?, end_date=?, account_ids=?, category_ids=?, excluded_ids=? WHERE id=?",
    f.name, f.amountMinor, f.repeat, f.start, f.end, f.accountIds, f.categoryIds, f.excludedIds, p.id);
  res.json({ plan: await planOut(req.user, await get("SELECT * FROM plans WHERE id = ?", p.id)) });
}));
core.delete("/plans/:id", h(async (req, res) => {
  const p = await owned("plans", req.params.id, req.user.id);
  await run("DELETE FROM plans WHERE id = ?", p.id);
  res.json({ ok: true });
}));

core.get("/export", h(async (req, res) => {
  const id = req.user.id;
  const t = (name: string, cols = "*") => all(`SELECT ${cols} FROM ${name} WHERE user_id = ?`, id);
  res.setHeader("Content-Disposition", `attachment; filename="folio-export-${today()}.json"`);
  res.json({
    exportedAt: now(), user: publicUser(req.user), accounts: await t("accounts"), categories: await t("categories"), merchantRules: await t("merchant_rules"),
    transactions: await t("transactions"), fxRates: await t("fx_rates"), incomeSources: await t("income_sources"), incomePayments: await t("income_payments"), holdings: await t("holdings"), plans: await t("plans"),
  });
}));
core.post("/review", h(async (req, res) => {
  await run("UPDATE users SET last_reviewed_at = ? WHERE id = ?", now(), req.user.id);
  res.json({ user: publicUser(await userRow(req.user.id)) });
}));

// ---------- accounts ----------
const THEMES = ["icici-student", "axis-privilege", "graphite", "ember", "plum", "ocean", "mint", "sand"];
const accountOut = (a: any) => ({
  id: a.id, kind: a.kind, bank: a.bank, name: a.name, cardType: a.card_type, last4: a.last4, currency: a.currency,
  balanceMinor: a.balance_minor, balanceAsOf: a.balance_as_of, balanceSource: a.balance_source, theme: a.theme,
  cardLine: a.card_line ?? "auto", statementDay: a.statement_day ?? null, dueDay: a.due_day ?? null,
  // The later of the date you set and the last money added to the card (a top-up or transfer in).
  lastTopup: [a.last_topup, a.last_in].filter(Boolean).sort().pop() ?? null,
});
const ACCOUNT_SELECT = `SELECT a.*, (SELECT MAX(t.date) FROM transactions t WHERE t.user_id = a.user_id AND
  ((t.type = 'income' AND t.account_id = a.id) OR (t.type = 'transfer' AND t.transfer_account_id = a.id))) AS last_in
  FROM accounts a`;
export const listAccounts = async (userId: number) => (await all(`${ACCOUNT_SELECT} WHERE a.user_id = ? ORDER BY a.kind != 'card', a.id`, userId)).map(accountOut);
const oneAccount = async (id: number) => accountOut(await get(`${ACCOUNT_SELECT} WHERE a.id = ?`, id));
core.get("/accounts", h(async (req, res) => res.json({ accounts: await listAccounts(req.user.id) })));
function accountFields(b: any, prev?: any) {
  const kind = b.kind ?? prev?.kind ?? "card";
  if (!["card", "bank", "wallet", "cash"].includes(kind)) bad("Unknown account type.");
  const last4 = b.last4 !== undefined ? String(b.last4 ?? "").trim() || null : prev?.last4 ?? null;
  // Only the last four digits are ever accepted or stored.
  if (last4 && !/^\d{4}$/.test(last4)) bad("Enter only the last four digits of the card.");
  const name = b.name !== undefined ? text(b.name, 60) : prev?.name;
  if (!name) bad("Give the account a name.");
  return {
    kind, last4, name, bank: b.bank !== undefined ? text(b.bank, 40) || null : prev?.bank ?? null,
    cardType: b.cardType !== undefined ? text(b.cardType, 40) || null : prev?.card_type ?? null,
    currency: b.currency !== undefined ? ccy(b.currency) : prev?.currency ?? "JPY",
    theme: THEMES.includes(b.theme) ? b.theme : prev?.theme ?? null,
    cardLine: ["auto", "cycle", "topup", "updated"].includes(b.cardLine) ? b.cardLine : prev?.card_line ?? "auto",
    statementDay: b.statementDay !== undefined ? day(b.statementDay) : prev?.statement_day ?? null,
    dueDay: b.dueDay !== undefined ? day(b.dueDay) : prev?.due_day ?? null,
    lastTopup: b.lastTopup !== undefined ? (b.lastTopup ? dateOk(b.lastTopup) : null) : prev?.last_topup ?? null,
  };
}
/** A day of the month, 1–31, or none. */
function day(v: unknown): number | null {
  if (v === null || v === "") return null;
  const n = Math.trunc(Number(v));
  return n >= 1 && n <= 31 ? n : bad("Choose a day of the month between 1 and 31.");
}
core.post("/accounts", h(async (req, res) => {
  const f = accountFields(req.body);
  if (!f.theme) f.theme = suggestTheme(f.bank, f.cardType, (await get<{ n: number }>("SELECT COUNT(*) n FROM accounts WHERE user_id = ?", req.user.id))!.n);
  const id = await insert("INSERT INTO accounts(user_id,kind,bank,name,card_type,last4,currency,theme,card_line,statement_day,due_day,last_topup,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)",
    req.user.id, f.kind, f.bank, f.name, f.cardType, f.last4, f.currency, f.theme, f.cardLine, f.statementDay, f.dueDay, f.lastTopup, now());
  await setBalance(id, req.body.balance, f.currency);
  res.status(201).json({ account: await oneAccount(id) });
}));
async function setBalance(id: number, value: unknown, currency: string) {
  if (value === undefined) return;
  if (value === null || value === "") await run("UPDATE accounts SET balance_minor=NULL, balance_as_of=NULL, balance_source=NULL, balance_updated_at=? WHERE id=?", now(), id);
  else {
    const m = typeof value === "string" || typeof value === "number" ? toMinor(String(value), currency) : null;
    if (m == null) bad("Enter a valid balance.");
    await run("UPDATE accounts SET balance_minor=?, balance_as_of=?, balance_source='manual', balance_updated_at=? WHERE id=?", m, now(), now(), id);
  }
}
core.patch("/accounts/:id", h(async (req, res) => {
  const a = await owned("accounts", req.params.id, req.user.id);
  const f = accountFields(req.body, a);
  await run("UPDATE accounts SET kind=?, bank=?, name=?, card_type=?, last4=?, currency=?, theme=?, card_line=?, statement_day=?, due_day=?, last_topup=? WHERE id=?",
    f.kind, f.bank, f.name, f.cardType, f.last4, f.currency, f.theme, f.cardLine, f.statementDay, f.dueDay, f.lastTopup, a.id);
  await setBalance(a.id, req.body.balance, f.currency);
  res.json({ account: await oneAccount(a.id) });
}));
core.delete("/accounts/:id", h(async (req, res) => {
  const a = await owned("accounts", req.params.id, req.user.id);
  await run("DELETE FROM accounts WHERE id = ?", a.id);
  res.json({ ok: true });
}));

// ---------- categories and learned rules ----------
const catOut = (c: any) => ({ id: c.id, key: c.key, name: c.name, icon: c.icon, slot: c.slot, kind: c.kind, budgetMinor: c.budget_minor });
export const listCategories = async (userId: number) => (await all("SELECT * FROM categories WHERE user_id = ? ORDER BY kind, name", userId)).map(catOut);
core.get("/categories", h(async (req, res) => res.json({
  categories: await listCategories(req.user.id),
  rules: await all("SELECT r.id, r.merchant, r.merchant_key AS \"merchantKey\", c.name AS category FROM merchant_rules r JOIN categories c ON c.id = r.category_id WHERE r.user_id = ? ORDER BY r.merchant", req.user.id),
})));
async function catFields(req: Request, prev?: any) {
  const b = req.body;
  const name = b.name !== undefined ? text(b.name, 50) : prev?.name;
  if (!name) bad("Give the category a name.");
  const clash = await get<{ id: number }>("SELECT id FROM categories WHERE user_id = ? AND lower(name) = lower(?)", req.user.id, name);
  if (clash && clash.id !== prev?.id) bad("A category with this name already exists.");
  let budget = prev?.budget_minor ?? null;
  if (b.budget !== undefined) budget = b.budget === null || b.budget === "" ? null : amount(b.budget, req.user.base_currency);
  return { name, budget, icon: b.icon !== undefined ? String(b.icon).slice(0, 20) : prev?.icon ?? "dots", slot: b.slot !== undefined ? Math.min(8, Math.max(0, Number(b.slot) | 0)) : prev?.slot ?? 0 };
}
core.post("/categories", h(async (req, res) => {
  const f = await catFields(req);
  const id = await insert("INSERT INTO categories(user_id,name,icon,slot,kind,budget_minor) VALUES (?,?,?,?,'expense',?)", req.user.id, f.name, f.icon, f.slot, f.budget);
  res.status(201).json({ category: catOut(await get("SELECT * FROM categories WHERE id = ?", Number(id))) });
}));
core.patch("/categories/:id", h(async (req, res) => {
  const c = await owned("categories", req.params.id, req.user.id);
  const f = await catFields(req, c);
  await run("UPDATE categories SET name=?, icon=?, slot=?, budget_minor=? WHERE id=?", f.name, f.icon, f.slot, f.budget, c.id);
  res.json({ category: catOut(await get("SELECT * FROM categories WHERE id = ?", c.id)) });
}));
core.delete("/categories/:id", h(async (req, res) => {
  const c = await owned("categories", req.params.id, req.user.id);
  if (["uncategorised", "topup", "transfer", "cash"].includes(c.key)) bad("This category is needed by Folio and cannot be deleted.");
  const fallback = await get<{ id: number }>("SELECT id FROM categories WHERE user_id = ? AND key = 'uncategorised'", req.user.id);
  await tx(async () => {
    await run("UPDATE transactions SET category_id = ?, needs_review = 1 WHERE user_id = ? AND category_id = ?", fallback?.id ?? null, req.user.id, c.id);
    await run("DELETE FROM categories WHERE id = ?", c.id);
  });
  res.json({ ok: true });
}));
core.delete("/rules/:id", h(async (req, res) => { await run("DELETE FROM merchant_rules WHERE id = ? AND user_id = ?", idOf(req.params.id), req.user.id); res.json({ ok: true }); }));

// ---------- exchange rates (user-set; conversions using them are estimates) ----------
core.get("/fx", h(async (req, res) => res.json({
  base: req.user.base_currency,
  rates: await all("SELECT from_ccy AS currency, rate, updated_at AS \"updatedAt\" FROM fx_rates WHERE user_id = ? AND to_ccy = ?", req.user.id, req.user.base_currency),
})));
core.put("/fx/:currency", h(async (req, res) => {
  const from = ccy(req.params.currency);
  const rate = Number(req.body.rate);
  if (from === req.user.base_currency) bad("That is already your base currency.");
  if (!(rate > 0) || !isFinite(rate)) bad("Enter a rate greater than zero.");
  await run("INSERT INTO fx_rates(user_id,from_ccy,to_ccy,rate,updated_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,from_ccy,to_ccy) DO UPDATE SET rate=excluded.rate, updated_at=excluded.updated_at",
    req.user.id, from, req.user.base_currency, rate, now());
  res.json({ ok: true });
}));
core.delete("/fx/:currency", h(async (req, res) => { await run("DELETE FROM fx_rates WHERE user_id = ? AND from_ccy = ? AND to_ccy = ?", req.user.id, req.params.currency, req.user.base_currency); res.json({ ok: true }); }));

// ---------- transactions ----------
const TXN_SELECT = `
  SELECT t.*, c.key AS category_key, c.name AS category_name, c.icon AS category_icon, c.slot AS category_slot,
         a.name AS account_name, a.last4 AS account_last4, w.name AS transfer_name
  FROM transactions t
  LEFT JOIN categories c ON c.id = t.category_id
  LEFT JOIN accounts a ON a.id = t.account_id
  LEFT JOIN accounts w ON w.id = t.transfer_account_id`;
export function txnOut(t: any, user: User, recurringKeys: Set<string>) {
  return {
    id: t.id, type: t.type, amountMinor: t.amount_minor, currency: t.currency, date: t.date, time: t.time, tz: t.tz, dateInferred: !!t.date_inferred,
    merchant: t.merchant, rawDescriptor: t.raw_descriptor, categoryId: t.category_id, categoryKey: t.category_key, categoryName: t.category_name, categoryIcon: t.category_icon,
    categorySlot: t.category_slot, subcategory: t.subcategory, accountId: t.account_id, accountName: t.account_name, last4: t.account_last4,
    transferAccountId: t.transfer_account_id, transferName: t.transfer_name, paymentMethod: t.payment_method, note: t.note, source: t.source,
    needsReview: !!t.needs_review, createdAt: t.created_at, isNew: t.created_at > user.last_reviewed_at, recurring: recurringKeys.has(t.merchant_key),
    rawSms: t.raw_sms, incomeLinked: !!t.income_payment_id,
  };
}
export async function queryTransactions(user: User, q: Record<string, unknown>, limit = 500) {
  const where = ["t.user_id = ?"], p: (string | number)[] = [user.id];
  const add = (sql: string, v: string | number) => { where.push(sql); p.push(v); };
  if (q.q) { const s = `%${String(q.q).trim()}%`; where.push("(t.merchant ILIKE ? OR t.raw_descriptor ILIKE ? OR t.note ILIKE ? OR c.name ILIKE ? OR t.subcategory ILIKE ?)"); p.push(s, s, s, s, s); }
  if (q.type) add("t.type = ?", String(q.type));
  if (q.category) add("t.category_id = ?", Number(q.category));
  if (q.account) { where.push("(t.account_id = ? OR t.transfer_account_id = ?)"); p.push(Number(q.account), Number(q.account)); }
  if (q.from) add("t.date >= ?", String(q.from));
  if (q.to) add("t.date <= ?", String(q.to));
  if (q.month) add("t.date LIKE ?", `${q.month}-%`);
  if (q.review === "1") where.push("t.needs_review = 1");
  if (q.newOnly === "1") add("t.created_at > ?", user.last_reviewed_at);
  const keys = new Set((await recurring(user.id)).map((r) => r.merchantKey));
  return (await all(`${TXN_SELECT} WHERE ${where.join(" AND ")} ORDER BY t.date DESC, COALESCE(t.time,'') DESC, t.id DESC LIMIT ${Number(limit)}`, ...p)).map((t) => txnOut(t, user, keys));
}
core.get("/transactions", h(async (req, res) => res.json({ transactions: await queryTransactions(req.user, req.query as any) })));

async function txnFields(req: Request, prev?: any) {
  const b = req.body, uid = req.user.id;
  // A cash withdrawal moves money from the card into the Cash wallet; it is not spending.
  let cash = b.cashWithdrawal === true;
  if (cash) { b.type = "transfer"; if (!b.merchant && !prev?.merchant) b.merchant = "Cash withdrawal"; }
  let type = b.type ?? prev?.type ?? "expense";
  if (!["expense", "income", "refund", "transfer"].includes(type)) bad("Unknown transaction type.");
  const currency = b.currency !== undefined ? ccy(b.currency) : prev?.currency ?? req.user.base_currency;
  const amountMinor = b.amount !== undefined ? amount(b.amount, currency) : prev?.amount_minor ?? bad("Enter an amount.");
  const date = b.date !== undefined ? dateOk(b.date) : prev?.date ?? today();
  const time = b.time !== undefined ? (b.time ? (/^([01]\d|2[0-3]):[0-5]\d(:[0-5]\d)?$/.test(String(b.time)) ? String(b.time).padEnd(8, ":00").slice(0, 8) : bad("Enter a valid time.")) : null) : prev?.time ?? null;
  const merchantRaw = b.merchant !== undefined ? text(b.merchant, 80) : prev?.merchant;
  if (!merchantRaw) bad("Enter a merchant or description.");
  const ident = identifyMerchant(merchantRaw);
  // A new "expense" at an ATM ("Seven Bank ATM") is a withdrawal, as it would be from a bank message.
  if (!prev && !cash && type === "expense" && ident.wallet === "Cash" && b.categoryId === undefined) { cash = true; type = "transfer"; }
  const key = b.merchant !== undefined ? ident.key || merchantKey(merchantRaw) : prev.merchant_key;
  const accountId = b.accountId !== undefined ? (b.accountId ? (await owned("accounts", b.accountId, uid)).id : null) : prev?.account_id ?? null;
  const transferId = type === "transfer" ? (b.transferAccountId !== undefined ? (b.transferAccountId ? (await owned("accounts", b.transferAccountId, uid)).id : null) : prev?.transfer_account_id ?? null) : null;
  let categoryId: number | null = prev?.category_id ?? null, subcategory: string | null = prev?.subcategory ?? null;
  if (b.categoryId !== undefined) { categoryId = b.categoryId ? (await owned("categories", b.categoryId, uid)).id : null; if (categoryId !== prev?.category_id) subcategory = null; }
  else if (!prev) {
    if (type === "income") categoryId = null;
    else { const c = await resolveCategory(uid, key, type === "transfer" ? (ident.kind === "topup" ? "topup" : "transfer") : ident.category); categoryId = c.id; subcategory = c.learned ? null : ident.subcategory ?? null; }
  }
  if (b.subcategory !== undefined) subcategory = text(b.subcategory, 50) || null;
  let toId = transferId;
  if (cash) {
    categoryId = (await categoryByKey(uid, "cash")).id; subcategory = null;
    toId = (await ensureWallet(uid, "Cash", currency)).id;
  }
  const last4 = accountId ? (await get<{ last4: string | null }>("SELECT last4 FROM accounts WHERE id = ?", accountId))?.last4 : null;
  return {
    type, currency, amountMinor, date, time, merchant: b.merchant !== undefined && ident.known ? ident.name : merchantRaw, key, accountId, transferId: toId, categoryId, subcategory,
    note: b.note !== undefined ? text(b.note, 300) || null : prev?.note ?? null,
    fp: fingerprint({ last4, accountId, amountMinor, currency, date, merchantKey: key, type }),
  };
}
const oneTxn = async (id: number, user: User) => txnOut(await get(`${TXN_SELECT} WHERE t.id = ?`, id), user, new Set());

/** Adds one transaction for `user`; `source` says where it came from (typed in, Apple Wallet). */
export async function addTransaction(user: User, body: any, source: "manual" | "wallet", raw: string | null = null) {
  const f = await txnFields({ user, body } as unknown as Request);
  const dup = await findDuplicate(user.id, f.fp, f.time);
  if (dup && !body.force) return { duplicateOfId: dup.id };
  const t = now();
  const id = await insert(
    `INSERT INTO transactions(user_id,account_id,transfer_account_id,type,amount_minor,currency,date,time,merchant,merchant_key,category_id,subcategory,note,source,fingerprint,raw_sms,created_at,updated_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
    user.id, f.accountId, f.transferId, f.type, f.amountMinor, f.currency, f.date, f.time, f.merchant, f.key, f.categoryId, f.subcategory, f.note, source, f.fp, raw, t, t);
  const out = await oneTxn(id, user);
  // Tell every device on the account (and run the budget check) that something was added.
  await afterTransactions((await userRow(user.id))!, [{ merchant: out.merchant, merchantKey: f.key, amountMinor: f.amountMinor, currency: f.currency, type: f.type, date: f.date,
    bank: null, last4: out.last4 ?? null, category: out.categoryName ?? null, wallet: null }], source === "wallet").catch(() => {});
  return { transaction: out };
}
core.post("/transactions", h(async (req, res) => {
  const r = await addTransaction(req.user, req.body, "manual");
  if ("duplicateOfId" in r) return res.status(409).json({ error: "This looks like a transaction you already have.", duplicateOfId: r.duplicateOfId });
  res.status(201).json(r);
}));

const SYMBOLS: [RegExp, string][] = [[/¥|円|JP¥|\bJPY\b/i, "JPY"], [/₹|\bRs\.?|\bINR\b/i, "INR"], [/€|\bEUR\b/i, "EUR"], [/US\$|\bUSD\b/i, "USD"], [/\$/, "USD"]];
/**
 * What an Apple Wallet tap hands Shortcuts: the amount as the phone shows it ("¥1,200", "$12.30",
 * "1.234,50 €"), the merchant and the card's name. Matched to a card by its last four digits or name.
 */
const AMOUNT_RE = /(\+)?\s?(?:(?:JP¥|US\$|¥|\$|€|₹|Rs\.?|JPY|INR|USD|EUR)\s?\d[\d,]*(?:\.\d+)?|\d[\d,]*(?:\.\d+)?\s?(?:円|JPY|INR|USD|EUR|€))/i;
/**
 * A Wallet notification as text ("Axis Bank / Suica / ¥10"): the card's name, then the merchant,
 * then the amount. Money coming in ("+¥10 Credit, your new balance is ¥565") isn't a purchase.
 */
export function readWalletNotice(t: string, cards: string[] = []) {
  // Suica and PASMO add "Your new balance is ¥…" to purchases too: drop that sentence before reading.
  const lines = t.replace(/[^.\n]*(?:new balance|balance is|残高)[^.\n]*\.?/gi, " ")
    .split(/\r?\n|\s{2,}/).map((l) => l.trim()).filter(Boolean).slice(0, 8);
  const all = lines.join(" ");
  const m = all.match(AMOUNT_RE);
  if (!m) return null;
  // Money coming in: a "+" amount, a top-up, credit or refund. Not a purchase.
  if (m[1] || /\bcredit\b|\badded\b|top.?up|チャージ|refund|返金|received/i.test(all)) return { incoming: true as const };
  const amount = m[0].replace(/^\+/, "").trim();
  const rest = lines.map((l) => l.replace(AMOUNT_RE, "").replace(/\s+/g, " ").trim()).filter(Boolean);
  // With a card line and a merchant line, the card comes first.
  if (rest.length > 1) return { amount, card: rest[0], merchant: rest[1] };
  // All on one line ("Axis Bank Suica"): take off the card's name, or a bank's, from the front.
  const one = rest[0] ?? "";
  const lc = one.toLowerCase();
  const known = [...cards].sort((a, b) => b.length - a.length).find((c) => c && lc.startsWith(c.toLowerCase() + " "));
  const lead = known ?? one.match(/^(.*?\b(?:Bank|Card|カード|銀行))\s+\S/i)?.[1];
  if (lead) return { amount, card: lead, merchant: one.slice(lead.length).trim() };
  // Only the card's name and an amount ("Axis Bank / ¥494"): Wallet didn't say where. Don't take
  // the bank for the shop; leave the shop for the person to fill in.
  const isCard = cards.some((c) => c && c.toLowerCase() === lc) || /^(.*\b(bank|card|express|visa|mastercard|jcb)|.*(カード|銀行))$/i.test(one);
  if (isCard) return { amount, card: one, merchant: "" };
  return { amount, card: "", merchant: one };
}

export async function walletTransaction(user: User, b: any) {
  // From the "is tapped" trigger: amount, merchant and card. From a Wallet notification: only text.
  // A notification comes in parts (title, subtitle, body); join whichever the shortcut sends, in
  // that order, dropping repeats, so the shop line isn't lost when "text" holds only the title.
  const parts: string[] = [];
  for (const k of ["title", "subtitle", "body", "text"]) {
    const v = typeof b?.[k] === "string" ? b[k].trim() : "";
    for (const line of v.split(/\r?\n/).map((l: string) => l.trim()).filter(Boolean)) if (!parts.includes(line)) parts.push(line);
  }
  const rawText = parts.length ? parts.join("\n").slice(0, 500) : null;
  if (!String(b?.amount ?? "").trim() && rawText) {
    const owned = await all<{ name: string; bank: string | null }>("SELECT name, bank FROM accounts WHERE user_id = ? AND archived = 0", user.id);
    const names = owned.flatMap((a) => [a.name, a.bank ?? "", a.name.split(" ").slice(0, 2).join(" ")]);
    const n = readWalletNotice(rawText, names);
    if (n && "incoming" in n) return { ignored: "money in, not a purchase" as const };
    if (n) b = { ...b, amount: n.amount, merchant: String(b.merchant ?? "").trim() || n.merchant, card: String(b.card ?? "").trim() || n.card };
  }
  const raw = String(b?.amount || "").slice(0, 40);
  const card = text(b?.card, 80);
  const accounts = await all<{ id: number; name: string; last4: string | null; currency: string }>("SELECT id, name, last4, currency FROM accounts WHERE user_id = ? AND archived = 0", user.id);
  const digits = card.match(/(\d{4})\D*$/)?.[1];
  const lc = card.toLowerCase();
  const acct = (digits && accounts.find((a) => a.last4 === digits)) || (lc && accounts.find((a) => lc.includes(a.name.toLowerCase()) || a.name.toLowerCase().includes(lc))) || null;
  const currency = CURRENCIES.includes(String(b?.currency)) ? String(b.currency) : SYMBOLS.find(([re]) => re.test(raw))?.[1] ?? acct?.currency ?? user.base_currency;
  let num = raw.replace(/[^\d.,]/g, "");
  // "1.234,50" or "12,30": a comma followed by one or two digits at the end is the decimal point.
  if (/,\d{1,2}$/.test(num)) num = num.replace(/\./g, "").replace(",", ".");
  else num = num.replace(/,/g, "");
  const merchant = text(b?.merchant, 80) || "Apple Pay";
  const unknownShop = merchant === "Apple Pay";
  const body: any = { type: "expense", amount: num, currency, merchant, accountId: acct?.id ?? null };
  // Topping up Suica or PASMO from Wallet moves money onto that card; it isn't spending.
  const ident = identifyMerchant(merchant);
  if (ident.kind === "topup" && ident.wallet) { body.type = "transfer"; body.transferAccountId = (await ensureWallet(user.id, ident.wallet, currency)).id; }
  if (b?.date) { body.date = b.date; if (b?.time) body.time = String(b.time).slice(0, 8); }
  else {
    // The moment of the tap in the phone's own time zone (from its notification sign-up), else the home currency's.
    const sub = await get<{ tz: string | null }>("SELECT tz FROM push_subs WHERE user_id = ? AND tz IS NOT NULL ORDER BY created_at DESC LIMIT 1", user.id).catch(() => undefined);
    const zone = sub?.tz || ({ JPY: "Asia/Tokyo", INR: "Asia/Kolkata", USD: "America/New_York", EUR: "Europe/Berlin" } as Record<string, string>)[user.base_currency] || "UTC";
    try {
      const parts = Object.fromEntries(new Intl.DateTimeFormat("en-CA", { timeZone: zone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).formatToParts(new Date()).map((x) => [x.type, x.value]));
      body.date = `${parts.year}-${parts.month}-${parts.day}`; body.time = `${parts.hour}:${parts.minute}`;
    } catch { /* unknown zone: the server's date */ }
  }
  // No shop named: file it as uncategorised and flag it for a check, rather than guess.
  if (unknownShop && body.type === "expense") body.categoryId = (await categoryByKey(user.id, "uncategorised")).id;
  const r = await addTransaction(user, body, "wallet", rawText);
  if (unknownShop && "transaction" in r && r.transaction) await run("UPDATE transactions SET needs_review = 1 WHERE id = ?", r.transaction.id);
  return r;
}

core.patch("/transactions/:id", h(async (req, res) => {
  const prev = await owned("transactions", req.params.id, req.user.id);
  const f = await txnFields(req, prev);
  let learned = 0;
  await tx(async () => {
    await run(`UPDATE transactions SET account_id=?, transfer_account_id=?, type=?, amount_minor=?, currency=?, date=?, time=?, merchant=?, merchant_key=?, category_id=?, subcategory=?, note=?, fingerprint=?, needs_review=0, updated_at=? WHERE id=?`,
      f.accountId, f.transferId, f.type, f.amountMinor, f.currency, f.date, f.time, f.merchant, f.key, f.categoryId, f.subcategory, f.note, f.fp, now(), prev.id);
    // Learn from a category correction so the same merchant is filed correctly next time.
    // A one-off cash withdrawal says nothing about the merchant (an ATM inside a 7-Eleven), so it is never learned.
    if (f.categoryId && f.categoryId !== prev.category_id && req.body.learn !== false && !req.body.cashWithdrawal && f.key && f.type !== "income") {
      await run("INSERT INTO merchant_rules(user_id,merchant_key,merchant,category_id,created_at) VALUES (?,?,?,?,?) ON CONFLICT(user_id,merchant_key) DO UPDATE SET category_id=excluded.category_id, merchant=excluded.merchant",
        req.user.id, f.key, f.merchant, f.categoryId, now());
      if (req.body.applyToAll !== false)
        learned = (await run("UPDATE transactions SET category_id=?, subcategory=NULL, needs_review=0, updated_at=? WHERE user_id=? AND merchant_key=? AND id != ? AND type = ?",
          f.categoryId, now(), req.user.id, f.key, prev.id, f.type)).changes;
    }
  });
  res.json({ transaction: await oneTxn(prev.id, req.user), alsoUpdated: learned });
}));
core.delete("/transactions/:id", h(async (req, res) => {
  const t = await owned("transactions", req.params.id, req.user.id);
  await tx(async () => {
    if (t.income_payment_id) await run("DELETE FROM income_payments WHERE id = ? AND user_id = ?", t.income_payment_id, req.user.id);
    // Remember the message so re-importing the same SMS does not bring the transaction back.
    if (t.sms_hash) await run("INSERT INTO seen_sms(user_id, sms_hash, class, created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", req.user.id, t.sms_hash, "deleted", now());
    await run("DELETE FROM transactions WHERE id = ?", t.id);
  });
  res.json({ ok: true });
}));
/** Record a money-in transaction as received income from one of the user's sources. */
core.post("/transactions/:id/link-income", h(async (req, res) => {
  const t = await owned("transactions", req.params.id, req.user.id);
  if (t.type !== "income") bad("Only money-in transactions can be recorded as income.");
  if (t.income_payment_id) bad("This transaction is already recorded as income.");
  const s = await owned("income_sources", req.body.sourceId, req.user.id);
  if (s.currency !== t.currency) bad(`This source is in ${s.currency}; the transaction is in ${t.currency}.`);
  await tx(async () => {
    const pid = await insert("INSERT INTO income_payments(user_id,source_id,expected_date,expected_minor,received_minor,received_date,note,updated_at) VALUES (?,?,?,?,?,?,?,?)",
      req.user.id, s.id, t.date, t.amount_minor, t.amount_minor, t.date, "From bank message", now());
    await run("UPDATE transactions SET income_payment_id = ?, needs_review = 0 WHERE id = ?", pid, t.id);
  });
  res.json({ ok: true });
}));

// ---------- SMS import ----------
function incoming(body: any): IncomingSms[] {
  let msgs: IncomingSms[] = [];
  if (typeof body.file?.content === "string") msgs = messagesFromFile(String(body.file.name ?? ""), body.file.content);
  else if (Array.isArray(body.messages)) msgs = body.messages.map((m: any) => (typeof m === "string" ? { text: m } : { text: String(m.text ?? m.body ?? ""), date: m.date }));
  else if (typeof body.text === "string") msgs = splitMessages(body.text).map((text) => ({ text }));
  msgs = msgs.filter((m) => m.text.trim()).map((m) => ({ text: m.text.slice(0, 1000), date: /^\d{4}-\d{2}-\d{2}/.test(String(m.date ?? "")) ? String(m.date).slice(0, 10) : undefined }));
  if (!msgs.length) bad("No messages found.");
  if (msgs.length > 2000) bad("Import up to 2,000 messages at a time.");
  return msgs;
}
core.post("/sms/preview", h(async (req, res) => res.json({ items: await previewMessages(req.user.id, incoming(req.body)) })));
core.post("/sms/import", h(async (req, res) => {
  const r = await importMessages(req.user.id, incoming(req.body));
  await afterImport(req.user, r, false);
  res.json(r);
}));

/** New transactions from an import: notify (a summary for automatic imports) and check the budget. */
export async function afterImport(user: User, r: Awaited<ReturnType<typeof importMessages>>, automatic: boolean) {
  const fresh = r.items.filter((i) => i.status === "new").map((i) => ({
    merchant: i.parsed.merchant?.name ?? "Unknown merchant", merchantKey: i.parsed.merchant?.key, amountMinor: i.parsed.amountMinor!, currency: i.parsed.currency!, type: i.parsed.type!,
    date: i.parsed.date, bank: i.parsed.bank ?? null, last4: i.parsed.last4 ?? null, category: i.category ?? null, wallet: i.parsed.merchant?.wallet ?? null,
  }));
  if (fresh.length) await afterTransactions((await userRow(user.id))!, fresh, automatic).catch(() => {});
}

// ---------- push notifications ----------
core.get("/push/key", h(async (_req, res) => res.json({ publicKey: (await vapidKeys()).publicKey })));
core.post("/push/subscribe", h(async (req, res) => {
  const s = req.body?.subscription ?? req.body;
  const endpoint = String(s?.endpoint ?? ""), p256dh = String(s?.keys?.p256dh ?? ""), auth = String(s?.keys?.auth ?? "");
  if (!/^https:\/\/[^\s]{10,2000}$/.test(endpoint) || !p256dh || !auth) bad("That notification subscription isn't valid.");
  // One device belongs to one account: re-subscribing moves it.
  // The device's time zone, for quiet hours (an IANA name like "Asia/Tokyo"; anything else is ignored).
  const tz = typeof req.body?.tz === "string" && /^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){0,2}$/.test(req.body.tz) ? req.body.tz : null;
  await run(`INSERT INTO push_subs(user_id, endpoint, p256dh, auth, tz, created_at) VALUES (?,?,?,?,?,?)
             ON CONFLICT (endpoint) DO UPDATE SET user_id=excluded.user_id, p256dh=excluded.p256dh, auth=excluded.auth, tz=excluded.tz`, req.user.id, endpoint, p256dh, auth, tz, now());
  res.json({ ok: true, devices: (await get<{ n: number }>("SELECT COUNT(*) n FROM push_subs WHERE user_id = ?", req.user.id))!.n });
}));
core.post("/push/unsubscribe", h(async (req, res) => {
  await run("DELETE FROM push_subs WHERE user_id = ? AND endpoint = ?", req.user.id, String(req.body?.endpoint ?? ""));
  res.json({ ok: true });
}));
/** Sends a test to every device on the account and says, per device, what its push service answered. */
core.post("/push/test", h(async (req, res) => {
  const mine = typeof req.body?.endpoint === "string" ? req.body.endpoint : "";
  const devices = (await testPush(req.user)).map((d) => ({ service: d.service, since: d.since, thisDevice: !!mine && d.endpoint === mine, ...d.result }));
  res.json({ ok: devices.some((d) => d.ok), devices });
}));
export const ingestBody = incoming;

// ---------- home and budget ----------
core.get("/budget", h(async (req, res) => {
  const month = monthOf(req.query.month);
  res.json({ summary: await monthSummary(req.user, month), comparison: await monthComparison(req.user, month), recurring: await recurring(req.user.id) });
}));
core.get("/home", h(async (req, res) => {
  const u = req.user;
  const fresh = await queryTransactions(u, { newOnly: "1" }, 100);
  const totals = new Map<string, { currency: string; spentMinor: number; inMinor: number; movedMinor: number }>();
  for (const t of fresh) {
    const k = totals.get(t.currency) ?? { currency: t.currency, spentMinor: 0, inMinor: 0, movedMinor: 0 };
    if (t.type === "expense") k.spentMinor += t.amountMinor;
    else if (t.type === "refund") k.spentMinor -= t.amountMinor;
    else if (t.type === "income") k.inMinor += t.amountMinor;
    else k.movedMinor += t.amountMinor;
    totals.set(t.currency, k);
  }
  const summary = await monthSummary(u, thisMonth());
  const changes: { kind: string; text: string }[] = [];
  for (const a of await all<any>("SELECT * FROM accounts WHERE user_id = ? AND balance_updated_at > ? AND balance_minor IS NOT NULL", u.id, u.last_reviewed_at))
    changes.push({ kind: "balance", text: `${a.name}${a.last4 ? ` ••${a.last4}` : ""} balance updated|${a.balance_minor}|${a.currency}` });
  for (const al of summary.alerts) changes.push({ kind: al.level, text: al.text });
  const income = await incomeSummary(u);
  for (const s of income.sources) for (const p of s.payments) if (p.status === "overdue") changes.push({ kind: "overdue", text: `${s.name}: payment expected ${p.expectedDate} not yet received|${p.outstandingMinor}|${s.currency}` });
  const review = (await get<{ n: number }>("SELECT COUNT(*) n FROM transactions WHERE user_id = ? AND needs_review = 1", u.id))!.n;
  // Last seven days of spending, split by category colour, for the weekly activity tile.
  const fx = await rates(u), dayMs = 864e5, t0 = new Date(`${today()}T00:00:00Z`).getTime();
  const week = Array.from({ length: 7 }, (_, i) => ({ date: new Date(t0 - (6 - i) * dayMs).toISOString().slice(0, 10), total: 0, parts: [] as { slot: number; value: number }[] }));
  for (const r of await all<any>("SELECT t.date, t.type, t.amount_minor, t.currency, COALESCE(c.slot, 0) slot FROM transactions t LEFT JOIN categories c ON c.id = t.category_id WHERE t.user_id = ? AND t.date >= ? AND t.date <= ? AND t.type IN ('expense','refund')", u.id, week[0].date, week[6].date)) {
    const d = week.find((w) => w.date === r.date), rate = fx[r.currency];
    if (!d || rate == null) continue;
    const v = (r.type === "refund" ? -1 : 1) * (r.currency === u.base_currency ? r.amount_minor : convertMinor(r.amount_minor, r.currency, u.base_currency, rate));
    d.total += v;
    const part = d.parts.find((x) => x.slot === r.slot);
    if (part) part.value += v; else d.parts.push({ slot: r.slot, value: v });
  }
  // Thirty days of money in and out (base currency) for the dashboard's flow chart and stat tiles.
  const flow = Array.from({ length: 30 }, (_, i) => ({ date: new Date(t0 - (29 - i) * dayMs).toISOString().slice(0, 10), in: 0, out: 0 }));
  const accounts = await listAccounts(u.id);
  const ccys = [...new Set([...accounts.map((a: any) => a.currency), ...(await all<{ currency: string }>("SELECT DISTINCT currency FROM transactions WHERE user_id = ?", u.id)).map((r) => r.currency)])];
  const live = await liveRates(u.base_currency, ccys);
  // A user-set rate wins; otherwise the live reference rate (base → X, so X → base is its inverse).
  const toBase = (minor: number, ccy: string): number | null => {
    if (ccy === u.base_currency) return minor;
    const r = fx[ccy] ?? (live.rates[ccy] ? 1 / live.rates[ccy] : null);
    return r == null ? null : convertMinor(minor, ccy, u.base_currency, r);
  };
  for (const r of await all<any>("SELECT date, type, amount_minor, currency FROM transactions WHERE user_id = ? AND date >= ? AND date <= ? AND type IN ('expense','refund','income')", u.id, flow[0].date, flow[29].date)) {
    const d = flow.find((w) => w.date === r.date), v = toBase(r.amount_minor, r.currency);
    if (!d || v == null) continue;
    if (r.type === "income") d.in += v; else d.out += r.type === "refund" ? -v : v;
  }
  let balanceMinor = 0, counted = 0, skipped = 0;
  for (const a of accounts as any[]) {
    if (a.balanceMinor == null || a.kind === "card" && a.cardType === "credit") continue;
    const v = toBase(a.balanceMinor, a.currency);
    if (v == null) { skipped++; continue; }
    balanceMinor += v; counted++;
  }
  const balance = { minor: balanceMinor, currency: u.base_currency, counted, skipped, rateDate: live.date };
  const totalTxns = (await get<{ n: number }>("SELECT COUNT(*) n FROM transactions WHERE user_id = ?", u.id))!.n;
  const insights = await homeInsights(u, { today: today(), summary, fresh, income, totalTxns });
  res.json({
    user: publicUser(u), accounts, summary, week, insights, flow, balance,
    sinceLastVisit: { since: u.last_reviewed_at, count: fresh.length, totals: [...totals.values()], transactions: fresh, changes },
    recent: await queryTransactions(u, {}, 8), needsReview: review, incomeTotals: income.totals,
    // Each income source (scholarships first) with what has come in and the next payment still owed.
    income: income.sources.map((s: any) => ({ id: s.id, kind: s.kind, name: s.name, currency: s.currency, receivedMinor: s.receivedMinor, outstandingMinor: s.outstandingMinor, next: s.next }))
      .sort((a: any, b: any) => Number(b.kind === "scholarship") - Number(a.kind === "scholarship")),
  });
}));
