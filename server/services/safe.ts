/**
 * Safe to spend: what is held, less card debt and the bills still to come, shared out over the days until
 * money next comes in. Worked out from records each time and stored nowhere.
 *
 * It leans low on purpose: money that is late isn't counted, all of a card's debt is, and an emergency fund
 * kept in an account is left alone. Something it can't know (a card nobody gave a balance) is named, not guessed.
 */
import { all } from "../db.js";
import type { User } from "../auth.js";
import { decimals } from "../../shared/money.js";
import { localNow } from "../zone.js";
import { dayOfMonth, daysInMonth, recurring, today } from "./summary.js";

const DAY = 864e5, ms = (d: string) => Date.parse(`${d}T00:00:00Z`), iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** With no pay date known, a month ahead: every monthly bill falls in it once. */
const AHEAD = 30, FURTHEST = 184;

export interface SafeToSpend {
  currency: string;
  /** Per day, today included. Never below zero. */
  perDayMinor: number;
  /** For the whole stretch; below zero when debts and bills are more than what's held. */
  leftMinor: number;
  /** The first day not covered: the day money comes in, or thirty days on. */
  until: string; days: number;
  payday: { name: string; date: string } | null;
  heldMinor: number; owedMinor: number; billsMinor: number; asideMinor: number;
  bills: { name: string; date: string; minor: number }[];
  /** The month's budget allows less than the money does. */
  budgetHolds: boolean;
  /** Entries since a balance was last stated are in the figures. */
  moved: boolean;
  /** Accounts with no balance: not in the figures. */
  unknown: { id: number; name: string; credit: boolean }[];
  /** The balance stated longest ago, once it is over two weeks old. */
  oldest: { id: number; name: string; date: string } | null;
}

interface Acct { id: number; kind: string; name: string; cardType: string | null; currency: string; balanceMinor: number | null; balanceAsOf: string | null; balanceSource: string | null }
type ToBase = (minor: number, currency: string) => number | null;

export async function safeToSpend(u: User, accounts: Acct[], income: { sources: any[] }, budgetLeft: number | null, toBase: ToBase): Promise<SafeToSpend | null> {
  const known = accounts.filter((a) => a.balanceMinor != null && toBase(a.balanceMinor, a.currency) != null);
  const credit = (a: Acct) => /credit/i.test(a.cardType ?? "");
  if (!known.some((a) => !credit(a))) return null; // nothing held is known, so nothing can be called safe
  const day = today(), t0 = ms(day);

  // Each balance, carried on from when it was stated through what has been added since.
  const stated = new Map(known.map((a) => {
    const at = a.balanceAsOf ?? day, instant = at.endsWith("Z");
    return [a.id, { date: instant ? localNow(new Date(at)).date : at.slice(0, 10), time: !instant && at.length > 10 ? at.slice(11, 16) : null }];
  }));
  const from = [...stated.values()].reduce((m, s) => (s.date < m ? s.date : m), day);
  const [rows, spends, pays, ahead] = await Promise.all([
    all<any>(`SELECT t.type, t.amount_minor, t.currency, t.date, t.time, t.account_id, t.transfer_account_id,
      (t.created_at > a.balance_updated_at) AS after_from, (t.created_at > b.balance_updated_at) AS after_to
      FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN accounts b ON b.id = t.transfer_account_id
      WHERE t.user_id = ? AND t.date >= ? AND t.date <= ?`, u.id, from, day),
    recurring(u.id), recurring(u.id, "income"),
    all<any>("SELECT merchant, amount_minor, currency, date FROM transactions WHERE user_id = ? AND type = 'expense' AND date > ? ORDER BY date", u.id, day),
  ]);
  const since = new Map<number, number>();
  const move = (id: number | null, r: any, added: boolean, dir: number) => {
    const s = id == null ? undefined : stated.get(id), a = s && known.find((x) => x.id === id);
    if (!s || !a || a.kind === "cash") return; // cash is kept up as it's spent
    const later = r.date !== s.date ? r.date > s.date : s.time && r.time ? r.time > s.time : added;
    const v = later ? toBase(r.amount_minor, r.currency) : null;
    if (v) since.set(a.id, (since.get(a.id) ?? 0) + dir * v);
  };
  for (const r of rows) {
    move(r.account_id, r, !!r.after_from, r.type === "income" || r.type === "refund" ? 1 : -1);
    if (r.type === "transfer") move(r.transfer_account_id, r, !!r.after_to, 1);
  }

  const goal = (() => { try { return u.emergency_goal ? JSON.parse(u.emergency_goal) as { targetMinor: number; accountId: number | null } : null; } catch { return null; } })();
  let held = 0, owed = 0, aside = 0;
  for (const a of known) {
    const b = toBase(a.balanceMinor!, a.currency)!, m = since.get(a.id) ?? 0;
    // A credit card says what is owed; one entered as a minus has been paid too much, which isn't money to spend.
    if (credit(a)) { owed += Math.max(0, b - m); continue; }
    held += b + m;
    if (goal?.accountId === a.id) aside = Math.max(0, Math.min(b + m, goal.targetMinor));
  }

  // The day money comes in: what's planned under Income, or pay that has come at the same time each month.
  // Small regular sums (interest, a friend's share) aren't a payday beside a salary.
  const coming: { name: string; date: string; v: number }[] = [];
  for (const s of income.sources) for (const p of s.payments)
    if (p.outstandingMinor > 0 && p.receivedMinor === 0 && p.expectedDate > day) coming.push({ name: s.name, date: p.expectedDate, v: toBase(p.outstandingMinor, s.currency) ?? 0 });
  for (const r of pays) {
    if (ms(r.nextExpected) < t0 - 45 * DAY) continue; // stopped
    coming.push({ name: r.merchant, date: [...repeats(r, day)][0], v: toBase(r.amountMinor, r.currency) ?? 0 });
  }
  const most = Math.max(0, ...coming.map((c) => c.v));
  const next = coming.filter((c) => c.v >= most * 0.3 && ms(c.date) - t0 <= FURTHEST * DAY).sort((a, b) => a.date.localeCompare(b.date))[0];
  const until = next?.date ?? iso(t0 + AHEAD * DAY), days = Math.round((ms(until) - t0) / DAY);

  // Bills before then: regular ones (one that is a few days late is still to come) and anything already dated ahead.
  const bills: SafeToSpend["bills"] = [];
  const add = (name: string, date: string, minor: number, currency: string) => { const v = toBase(minor, currency); if (v) bills.push({ name, date, minor: v }); };
  for (const r of spends) {
    if (!r.bill || ms(r.nextExpected) < t0 - 7 * DAY) continue;
    if (r.nextExpected <= day) add(r.merchant, day, r.amountMinor, r.currency);
    for (const d of repeats(r, day)) { if (d >= until) break; add(r.merchant, d, r.amountMinor, r.currency); }
  }
  for (const r of ahead) if (r.date < until) add(r.merchant, r.date, r.amount_minor, r.currency);
  bills.sort((a, b) => a.date.localeCompare(b.date) || b.minor - a.minor);
  const billsMinor = bills.reduce((n, b) => n + b.minor, 0);

  const left = held - owed - billsMinor - aside;
  const unit = 10 ** decimals(u.base_currency), whole = (n: number) => Math.max(0, Math.floor(n / unit) * unit); // no paise: it's an estimate
  const byMoney = whole(left / days);
  // A budget is a promise to spend less than one could: the lower of the two is the number.
  const monthEnd = `${day.slice(0, 7)}-${String(daysInMonth(day.slice(0, 7))).padStart(2, "0")}`;
  const monthBills = bills.filter((b) => b.date <= monthEnd).reduce((n, b) => n + b.minor, 0);
  const byBudget = budgetLeft == null ? Infinity : whole((budgetLeft - monthBills) / (Math.round((ms(monthEnd) - t0) / DAY) + 1));

  const old = known.filter((a) => a.kind !== "cash").map((a) => ({ id: a.id, name: a.name, date: stated.get(a.id)!.date })).sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    currency: u.base_currency, perDayMinor: Math.min(byMoney, byBudget), leftMinor: left, until, days, payday: next ? { name: next.name, date: next.date } : null,
    heldMinor: held, owedMinor: owed, billsMinor, asideMinor: aside, bills, budgetHolds: byBudget < byMoney, moved: since.size > 0,
    unknown: accounts.filter((a) => !known.includes(a)).map((a) => ({ id: a.id, name: a.name, credit: credit(a) })),
    oldest: old && t0 - ms(old.date) > 14 * DAY ? old : null,
  };
}

/** The days after `day` on which something regular falls next, for as long as anyone asks. */
function* repeats(r: { cadence: string; nextExpected: string }, day: string): Generator<string> {
  const [y, m, d] = r.nextExpected.split("-").map(Number);
  for (let i = 0; i < 120; i++) {
    const on = iso(r.cadence === "weekly" ? ms(r.nextExpected) + i * 7 * DAY : dayOfMonth(y, m - 1 + i, d));
    if (on > day) yield on;
  }
  yield iso(ms(day) + FURTHEST * 2 * DAY);
}
