/** Budget and spending maths. Everything here is derived from stored records only. */
import { liveRates } from "./fxlive.js";
import { all, get } from "../db.js";
import type { User } from "../auth.js";
import { convertMinor } from "../../shared/money.js";
import { localNow } from "../zone.js";

/** Today where the person is (see zone.ts). */
export const today = () => localNow().date;
export const thisMonth = () => today().slice(0, 7);
export const daysInMonth = (month: string) => new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0).getDate();
/** Day `day` of a month (UTC ms); a month that is shorter ends on its last day. */
export const dayOfMonth = (year: number, month: number, day: number) => Date.UTC(year, month, Math.min(day, new Date(Date.UTC(year, month + 1, 0)).getUTCDate()));
/** The next time a bill due on `day` of the month falls, on or after `from` (UTC ms of a date). */
export function nextDue(from: number, day: number) {
  const d = new Date(from), y = d.getUTCFullYear(), m = d.getUTCMonth(), due = dayOfMonth(y, m, day);
  return due >= from ? due : dayOfMonth(y, m + 1, day);
}
export function shiftMonth(month: string, by: number) {
  const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5, 7)) - 1 + by, 1);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

export async function rates(user: User): Promise<Record<string, number>> {
  const out: Record<string, number> = { [user.base_currency]: 1 };
  for (const r of await all<{ from_ccy: string; rate: number }>("SELECT from_ccy, rate FROM fx_rates WHERE user_id = ? AND to_ccy = ?", user.id, user.base_currency)) out[r.from_ccy] = r.rate;
  return out;
}

export interface SpendRow { id: number; type: string; amount_minor: number; currency: string; date: string; merchant: string; merchant_key: string; category_id: number | null; account_id: number | null }

/**
 * Spending for a date range in the base currency; of a payment shared with friends, only your own part. Refunds reduce spending; transfers and money-in
 * are excluded. Amounts in another currency are converted with the person's own rate when they set
 * one, otherwise with the live ECB reference rate; either way they count as an estimate. Only a
 * currency with no rate at all (the rate service unreachable and nothing cached) is left out.
 */
export async function spending(user: User, from: string, to: string, keep?: (r: SpendRow) => boolean) {
  const fx = await rates(user);
  const all_ = await all<SpendRow>(
    "SELECT id,type,amount_minor - shared_minor AS amount_minor,currency,date,merchant,merchant_key,category_id,account_id FROM transactions WHERE user_id = ? AND date >= ? AND date <= ? AND type IN ('expense','refund')",
    user.id, from, to);
  const rows = keep ? all_.filter(keep) : all_;
  const missing = [...new Set(rows.map((r) => r.currency))].filter((c) => fx[c] == null);
  if (missing.length) {
    // Live rates are base → X; spending needs X → base, the inverse.
    const live = await liveRates(user.base_currency, missing);
    for (const c of missing) if (live.rates[c]) fx[c] = 1 / live.rates[c];
  }
  let total = 0, estimated = 0, count = 0;
  const byCategory = new Map<number | null, number>();
  const byDay = new Map<string, number>();
  /** Each day's biggest payment, compared in the base currency. */
  const topOfDay = new Map<string, { id: number; v: number }>();
  const byMerchant = new Map<string, { name: string; key: string; total: number; count: number; last: string; categoryId: number | null }>();
  const unconverted = new Map<string, { minor: number; count: number }>();
  for (const r of rows) {
    const sign = r.type === "refund" ? -1 : 1;
    const rate = fx[r.currency];
    if (rate == null) {
      const u = unconverted.get(r.currency) ?? { minor: 0, count: 0 };
      u.minor += sign * r.amount_minor; u.count++;
      unconverted.set(r.currency, u);
      continue;
    }
    const v = sign * (r.currency === user.base_currency ? r.amount_minor : convertMinor(r.amount_minor, r.currency, user.base_currency, rate));
    if (r.currency !== user.base_currency) estimated += v;
    total += v; count++;
    byCategory.set(r.category_id, (byCategory.get(r.category_id) ?? 0) + v);
    byDay.set(r.date, (byDay.get(r.date) ?? 0) + v);
    if (r.type === "expense" && v > (topOfDay.get(r.date)?.v ?? 0)) topOfDay.set(r.date, { id: r.id, v });
    const m = byMerchant.get(r.merchant_key) ?? { name: r.merchant, key: r.merchant_key, total: 0, count: 0, last: r.date, categoryId: r.category_id };
    m.total += v; if (r.type === "expense") m.count++;
    if (r.date >= m.last) { m.last = r.date; m.categoryId = r.category_id ?? m.categoryId; }
    byMerchant.set(r.merchant_key, m);
  }
  return {
    total, estimated, count, byCategory, byDay, topOfDay,
    merchants: [...byMerchant.values()].filter((m) => m.total > 0).sort((a, b) => b.total - a.total),
    unconverted: [...unconverted].map(([currency, v]) => ({ currency, ...v })),
  };
}

/** Money that arrived in a month, in the base currency: every payment in, and income marked as received that has no payment of its own. */
export async function monthIncome(user: User, month: string) {
  const like = `${month}-%`;
  const rows = await all<{ n: number; c: string }>(
    `SELECT amount_minor n, currency c FROM transactions WHERE user_id = ? AND type = 'income' AND date LIKE ?
     UNION ALL SELECT p.received_minor n, s.currency c FROM income_payments p JOIN income_sources s ON s.id = p.source_id
     WHERE p.user_id = ? AND p.received_minor > 0 AND p.received_date LIKE ? AND NOT EXISTS (SELECT 1 FROM transactions t WHERE t.income_payment_id = p.id)`, user.id, like, user.id, like);
  const fx = await rates(user), missing = [...new Set(rows.map((r) => r.c))].filter((c) => fx[c] == null);
  if (missing.length) { const live = await liveRates(user.base_currency, missing); for (const c of missing) if (live.rates[c]) fx[c] = 1 / live.rates[c]; }
  return rows.reduce((sum, r) => sum + (r.c === user.base_currency ? Number(r.n) : fx[r.c] == null ? 0 : convertMinor(Number(r.n), r.c, user.base_currency, fx[r.c])), 0);
}

export async function monthSummary(user: User, month: string) {
  const dim = daysInMonth(month);
  const s = await spending(user, `${month}-01`, `${month}-${String(dim).padStart(2, "0")}`);
  const cur = thisMonth();
  const elapsed = month < cur ? dim : month === cur ? Number(today().slice(8)) : 0;
  const budget = user.monthly_budget_minor;
  const cats = await all<any>("SELECT id,key,name,icon,slot,kind,budget_minor FROM categories WHERE user_id = ? AND kind = 'expense'", user.id);
  const categories = cats
    .map((c) => {
      const spent = s.byCategory.get(c.id) ?? 0;
      return { id: c.id, name: c.name, icon: c.icon, slot: c.slot, spent, budget: c.budget_minor as number | null, pct: c.budget_minor ? Math.round((spent / c.budget_minor) * 100) : null };
    })
    .filter((c) => c.spent !== 0 || c.budget != null)
    .sort((a, b) => b.spent - a.spent);
  const orphan = s.byCategory.get(null);
  if (orphan) categories.push({ id: 0, name: "No category", icon: "question", slot: 0, spent: orphan, budget: null, pct: null });

  const transfers = await all<{ currency: string; total: number; n: number }>(
    "SELECT currency, SUM(amount_minor) total, COUNT(*) n FROM transactions WHERE user_id = ? AND type = 'transfer' AND date LIKE ? GROUP BY currency", user.id, `${month}-%`);

  const th = user.alert_threshold;
  const alerts: { level: "warning" | "over"; scope: string; text: string }[] = [];
  const check = (scope: string, spent: number, limit: number | null) => {
    if (!limit) return;
    const pct = Math.round((spent / limit) * 100);
    const shown = pct > 999 ? "over 999%" : `${pct}%`;
    const whole = scope === "Monthly budget";
    if (spent > limit) alerts.push({ level: "over", scope, text: whole ? `You've gone over your monthly budget (${shown} used)` : `${scope} is over its budget (${shown} used)` });
    else if (pct >= th) alerts.push({ level: "warning", scope, text: whole ? `You've used ${shown} of your monthly budget` : `${scope} has used ${shown} of its budget` });
  };
  check("Monthly budget", s.total, budget);
  for (const c of categories) check(c.name, c.spent, c.budget);

  // Rent, bills and fees come once a month: the month-end estimate counts them once and carries on only the rest.
  const once = cats.filter((c) => ["housing", "bills", "education"].includes(c.key)).reduce((n, c) => n + Math.max(0, s.byCategory.get(c.id) ?? 0), 0);

  const daily: { date: string; spent: number; cumulative: number; top: number | null }[] = [];
  let run = 0;
  for (let d = 1; d <= dim; d++) {
    const date = `${month}-${String(d).padStart(2, "0")}`;
    const v = s.byDay.get(date) ?? 0;
    run += v;
    daily.push({ date, spent: v, cumulative: run, top: s.topOfDay.get(date)?.id ?? null });
  }

  return {
    month, currency: user.base_currency, spent: s.total, count: s.count, estimatedPortion: s.estimated,
    budget, remaining: budget != null ? budget - s.total : null, pctUsed: budget ? Math.round((s.total / budget) * 100) : null,
    daysElapsed: elapsed, daysInMonth: dim, dailyAverage: elapsed ? Math.round(s.total / elapsed) : 0,
    /** What is already paid once, plus the rest at the same daily pace — an estimate, labelled as such in the UI. */
    projected: month === cur && elapsed ? Math.round(once + ((s.total - once) / elapsed) * dim) : null,
    categories, merchants: s.merchants.slice(0, 8), daily, unconverted: s.unconverted, transfers, alerts,
  };
}

export async function monthComparison(user: User, endMonth: string, n = 6) {
  return Promise.all(Array.from({ length: n }, async (_, i) => {
    const m = shiftMonth(endMonth, i - n + 1);
    const s = await spending(user, `${m}-01`, `${m}-31`);
    return { month: m, spent: s.total, count: s.count };
  }));
}

/** Merchants charged at a steady monthly or weekly rhythm (3+ times, similar amounts). An inference. */
export const BILLS = ["housing", "bills", "subscriptions", "education"];
/** Rent, bills and subscriptions expected within `days`, going by the months before. */
export const billsDue = async (userId: number, day: string, days: number) =>
  (await recurring(userId)).filter((r) => r.bill && r.nextExpected >= day && Date.parse(r.nextExpected) - Date.parse(day) <= days * 864e5);

export async function recurring(userId: number, type: "expense" | "income" = "expense") {
  const rows = await all<{ merchant: string; merchant_key: string; date: string; amount_minor: number; currency: string; cat: string | null }>(
    "SELECT t.merchant, t.merchant_key, t.date, t.amount_minor, t.currency, c.key cat FROM transactions t LEFT JOIN categories c ON c.id = t.category_id WHERE t.user_id = ? AND t.type = ? ORDER BY t.date", userId, type);
  const groups = new Map<string, typeof rows>();
  for (const r of rows) { const k = r.merchant_key + "|" + r.currency, g = groups.get(k); if (g) g.push(r); else groups.set(k, [r]); }
  const out: { merchant: string; merchantKey: string; cadence: "monthly" | "weekly"; amountMinor: number; currency: string; lastDate: string; nextExpected: string; occurrences: number; bill: boolean; cat: string | null }[] = [];
  for (const g of groups.values()) {
    if (g.length < 3) continue;
    const gaps = g.slice(1).map((r, i) => (Date.parse(r.date) - Date.parse(g[i].date)) / 864e5);
    const cadence = gaps.every((x) => x >= 26 && x <= 35) ? "monthly" : gaps.every((x) => x >= 6 && x <= 8) ? "weekly" : null;
    if (!cadence) continue;
    const sorted = g.map((r) => r.amount_minor).sort((a, b) => a - b);
    const median = sorted[Math.floor(sorted.length / 2)];
    const last = g[g.length - 1], bill = type === "expense" && cadence === "monthly" && BILLS.includes(last.cat ?? "");
    // A bill changes with the season and a subscription with its price; anything else has to stay about the same.
    if (!sorted.every((a) => Math.abs(a - median) <= median * (bill || type === "income" ? 0.6 : 0.1))) continue;
    const [y, mo, dd] = last.date.split("-").map(Number);
    const next = new Date(cadence === "monthly" ? dayOfMonth(y, mo, Math.max(dd, ...g.slice(-3).map((r) => Number(r.date.slice(8))))) : Date.parse(last.date) + 7 * 864e5).toISOString().slice(0, 10);
    out.push({ merchant: last.merchant, merchantKey: last.merchant_key, cadence, amountMinor: bill || type === "income" ? last.amount_minor : median, currency: last.currency, lastDate: last.date, nextExpected: next, occurrences: g.length, bill, cat: last.cat });
  }
  return out;
}

export async function incomeSummary(user: User) {
  const sources = await all<any>("SELECT * FROM income_sources WHERE user_id = ? ORDER BY kind = 'scholarship' DESC, name", user.id);
  const payments = await all<any>("SELECT * FROM income_payments WHERE user_id = ? ORDER BY COALESCE(expected_date, received_date)", user.id);
  const t = today();
  const list = sources.map((s) => {
    const ps = payments.filter((p) => p.source_id === s.id).map((p) => ({
      id: p.id, expectedDate: p.expected_date, expectedMinor: p.expected_minor, receivedMinor: p.received_minor, receivedDate: p.received_date, note: p.note,
      outstandingMinor: Math.max(0, p.expected_minor - p.received_minor),
      status: p.received_minor >= p.expected_minor && p.received_minor > 0 ? "received" : p.received_minor > 0 ? "partial" : p.expected_date && p.expected_date < t ? "overdue" : "expected",
    }));
    const sum = (f: (p: (typeof ps)[number]) => number) => ps.reduce((a, p) => a + f(p), 0);
    return {
      id: s.id, kind: s.kind, name: s.name, currency: s.currency, recurrence: s.recurrence, amountMinor: s.amount_minor, notes: s.notes, payments: ps,
      expectedMinor: sum((p) => p.expectedMinor), receivedMinor: sum((p) => p.receivedMinor), outstandingMinor: sum((p) => p.outstandingMinor),
      next: ps.find((p) => p.outstandingMinor > 0) ?? null,
    };
  });
  // Totals are kept per currency and per kind: scholarship money never mixes with other income.
  const totals: Record<string, { currency: string; scholarshipReceived: number; scholarshipOutstanding: number; otherReceived: number; otherOutstanding: number }> = {};
  for (const s of list) {
    const k = (totals[s.currency] ??= { currency: s.currency, scholarshipReceived: 0, scholarshipOutstanding: 0, otherReceived: 0, otherOutstanding: 0 });
    if (s.kind === "scholarship") { k.scholarshipReceived += s.receivedMinor; k.scholarshipOutstanding += s.outstandingMinor; }
    else { k.otherReceived += s.receivedMinor; k.otherOutstanding += s.outstandingMinor; }
  }
  return { sources: list, totals: Object.values(totals) };
}

export async function userRow(id: number) { return (await get<User>("SELECT * FROM users WHERE id = ?", id))!; }
