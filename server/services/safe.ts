/**
 * Safe to spend: what is held, less card debt and the bills still to come, shared out over the days until
 * money next comes in. Worked out from records each time and stored nowhere.
 *
 * It leans low on purpose: money that is late isn't counted, all of a card's debt is, and an emergency fund
 * kept in an account is left alone. Something it can't know (a card nobody gave a balance) is named, not guessed.
 */
import { all } from "../db.js";
import type { User } from "../auth.js";
import { identifyMerchant } from "../../shared/merchants.js";
import { decimals } from "../../shared/money.js";
import { localNow } from "../zone.js";
import { BILLS, dayOfMonth, daysInMonth, recurring, today } from "./summary.js";

const DAY = 864e5, ms = (d: string) => Date.parse(`${d}T00:00:00Z`), iso = (t: number) => new Date(t).toISOString().slice(0, 10);
/** With no pay date known, a month ahead: every monthly bill falls in it once. */
const AHEAD = 30, FURTHEST = 184;
/** Days ahead looks five weeks on, or as far as the next pay. A usual day is learned from the last eight weeks. */
const LOOK = 35, WEEKS = 8;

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
  ahead: DaysAhead;
  /** Accounts with no balance: not in the figures. */
  unknown: { id: number; name: string; credit: boolean }[];
  /** The balance stated longest ago, once it is over two weeks old. */
  oldest: { id: number; name: string; date: string } | null;
}

/** What is coming, and what would be left after each day if every day went like a usual one. */
export interface DaysAhead {
  /** What a usual day costs besides bills; null with under two weeks of records, when only bills are counted. */
  usualMinor: number | null;
  /** Today first. `leftMinor` is what's left as the day ends; below zero it isn't covered. */
  days: { date: string; leftMinor: number }[];
  /** `key` is the bill's category ("phone" for a phone's), or the kind of income. */
  events: { kind: "bill" | "card" | "income"; key: string | null; name: string; date: string; minor: number; leftMinor: number }[];
  /** The first day that isn't covered. */
  out: string | null;
  /** The first day with less than a usual week left. */
  tight: string | null;
  /** The least there will be, up to the day before money comes in. */
  lowest: { date: string; minor: number };
}

interface Acct { id: number; kind: string; name: string; cardType: string | null; currency: string; balanceMinor: number | null; balanceAsOf: string | null; balanceSource: string | null; dueDay?: number | null }
type Due = SafeToSpend["bills"][number] & { key: string | null };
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
  const first = iso(t0 - WEEKS * 7 * DAY);
  const [rows, spends, pays, ahead, past, began] = await Promise.all([
    all<any>(`SELECT t.type, t.amount_minor, t.currency, t.date, t.time, t.account_id, t.transfer_account_id,
      (t.created_at > a.balance_updated_at) AS after_from, (t.created_at > b.balance_updated_at) AS after_to
      FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN accounts b ON b.id = t.transfer_account_id
      WHERE t.user_id = ? AND t.date >= ? AND t.date <= ?`, u.id, from, day),
    recurring(u.id), recurring(u.id, "income"),
    all<any>("SELECT t.merchant, t.amount_minor, t.currency, t.date, c.key cat FROM transactions t LEFT JOIN categories c ON c.id = t.category_id WHERE t.user_id = ? AND t.type = 'expense' AND t.date > ? ORDER BY t.date", u.id, day),
    all<any>(`SELECT t.type, t.amount_minor, t.currency, t.date, t.merchant_key, c.key cat FROM transactions t LEFT JOIN categories c ON c.id = t.category_id
      WHERE t.user_id = ? AND t.type IN ('expense','refund') AND t.date >= ? AND t.date <= ?`, u.id, first, day),
    all<any>("SELECT MIN(date) d FROM transactions WHERE user_id = ? AND type = 'expense'", u.id),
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
  const debts: { name: string; date: string; v: number }[] = [];
  for (const a of known) {
    const b = toBase(a.balanceMinor!, a.currency)!, m = since.get(a.id) ?? 0;
    // A credit card says what is owed; one entered as a minus has been paid too much, which isn't money to spend.
    if (credit(a)) { const v = Math.max(0, b - m); owed += v; if (v) debts.push({ name: a.name, date: a.dueDay ? nextDay(a.dueDay, day) : day, v }); continue; }
    held += b + m;
    if (goal?.accountId === a.id) aside = Math.max(0, Math.min(b + m, goal.targetMinor));
  }

  // The day money comes in: what's planned under Income, or pay that has come at the same time each month.
  // Small regular sums (interest, a friend's share) aren't a payday beside a salary.
  const coming: { name: string; date: string; v: number; planned: boolean; key: string | null }[] = [];
  for (const s of income.sources) for (const p of s.payments)
    if (p.outstandingMinor > 0 && p.receivedMinor === 0 && p.expectedDate > day) coming.push({ name: s.name, date: p.expectedDate, v: toBase(p.outstandingMinor, s.currency) ?? 0, planned: true, key: s.kind });
  for (const r of pays) {
    if (ms(r.nextExpected) < t0 - 45 * DAY) continue; // stopped
    coming.push({ name: r.merchant, date: [...repeats(r, day)][0], v: toBase(r.amountMinor, r.currency) ?? 0, planned: false, key: null });
  }
  const most = Math.max(0, ...coming.map((c) => c.v));
  const next = coming.filter((c) => c.v >= most * 0.3 && ms(c.date) - t0 <= FURTHEST * DAY).sort((a, b) => a.date.localeCompare(b.date))[0];
  const until = next?.date ?? iso(t0 + AHEAD * DAY), days = Math.round((ms(until) - t0) / DAY);

  // Bills: regular ones (one that is a few days late is still to come) and anything already dated ahead. Those before then come off.
  const end = iso(t0 + Math.max(LOOK, days) * DAY), due: Due[] = [];
  const add = (r: { merchant: string; cat: string | null; currency: string }, date: string, minor: number) => { const v = toBase(minor, r.currency); if (v) due.push({ name: r.merchant, date, minor: v, key: identifyMerchant(r.merchant).subcategory === "Phone" ? "phone" : r.cat }); };
  for (const r of spends) {
    if (!r.bill || ms(r.nextExpected) < t0 - 7 * DAY) continue;
    if (r.nextExpected <= day) add(r, day, r.amountMinor);
    for (const d of repeats(r, day)) { if (d >= end) break; add(r, d, r.amountMinor); }
  }
  for (const r of ahead) if (r.date < end) add(r, r.date, r.amount_minor);
  due.sort((a, b) => a.date.localeCompare(b.date) || b.minor - a.minor);
  const bills = due.filter((b) => b.date < until).map(({ name, date, minor }) => ({ name, date, minor }));
  const billsMinor = bills.reduce((n, b) => n + b.minor, 0);

  const left = held - owed - billsMinor - aside;
  const unit = 10 ** decimals(u.base_currency), whole = (n: number) => Math.max(0, Math.floor(n / unit) * unit); // no paise: it's an estimate
  const byMoney = whole(left / days);
  // A budget is a promise to spend less than one could: the lower of the two is the number.
  const monthEnd = `${day.slice(0, 7)}-${String(daysInMonth(day.slice(0, 7))).padStart(2, "0")}`;
  const monthBills = bills.filter((b) => b.date <= monthEnd).reduce((n, b) => n + b.minor, 0);
  const byBudget = budgetLeft == null ? Infinity : whole((budgetLeft - monthBills) / (Math.round((ms(monthEnd) - t0) / DAY) + 1));

  // Everything that comes in up to the end. Pay found from its habit is left out when the same money is already planned under Income.
  const money = coming.filter((c) => c.planned && c.date < end);
  for (const r of pays) {
    if (ms(r.nextExpected) < t0 - 45 * DAY) continue;
    const v = toBase(r.amountMinor, r.currency) ?? 0;
    for (const d of repeats(r, day)) {
      if (d >= end) break;
      if (!coming.some((c) => c.planned && Math.abs(ms(c.date) - ms(d)) <= 7 * DAY && Math.abs(c.v - v) <= Math.max(c.v, v) * 0.3)) money.push({ name: r.merchant, date: d, v, planned: false, key: null });
    }
  }
  const everyday = past.filter((r) => !BILLS.includes(r.cat ?? "") && !spends.some((s) => s.bill && s.merchantKey === r.merchant_key));
  const spent = (r: any) => (r.type === "refund" ? -1 : 1) * (toBase(r.amount_minor, r.currency) ?? 0);
  const usual = usualDay(everyday.map((r) => ({ ago: Math.round((t0 - ms(r.date)) / DAY), v: spent(r) })), began[0]?.d ? Math.round((t0 - ms(began[0].d)) / DAY) : 0);
  const already = Math.max(0, everyday.filter((r) => r.date === day).reduce((n, r) => n + spent(r), 0));

  const old = known.filter((a) => a.kind !== "cash").map((a) => ({ id: a.id, name: a.name, date: stated.get(a.id)!.date })).sort((a, b) => a.date.localeCompare(b.date))[0];
  return {
    currency: u.base_currency, perDayMinor: Math.min(byMoney, byBudget), leftMinor: left, until, days, payday: next ? { name: next.name, date: next.date } : null,
    heldMinor: held, owedMinor: owed, billsMinor, asideMinor: aside, bills, budgetHolds: byBudget < byMoney, moved: since.size > 0,
    ahead: walk({ day, until: end, stop: next ? until : null, start: held - aside, usual, already, debts, bills: due, money }),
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

/** The next time a day of the month comes round, today included. */
function nextDay(d: number, day: string) {
  const [y, m] = day.split("-").map(Number), on = iso(dayOfMonth(y, m - 1, d));
  return on >= day ? on : iso(dayOfMonth(y, m, d));
}

/** What a usual day costs: the middle one of the past weeks, so one big purchase doesn't make every day look dear. */
function usualDay(spent: { ago: number; v: number }[], known: number): number | null {
  const n = Math.min(WEEKS, Math.floor(known / 7));
  if (n < 2) return null;
  const weeks = Array(n).fill(0) as number[];
  for (const { ago, v } of spent) { const w = Math.floor((ago - 1) / 7); if (ago > 0 && w < n) weeks[w] += v; } // today isn't over
  weeks.sort((a, b) => a - b);
  return Math.max(0, Math.round((weeks[Math.floor((n - 1) / 2)] + weeks[Math.ceil((n - 1) / 2)]) / 14));
}

/** Goes through the days one by one: a usual day's spending, what comes in, then what is due. */
function walk(o: { day: string; until: string; stop: string | null; start: number; usual: number | null; already: number; debts: { name: string; date: string; v: number }[]; bills: Due[]; money: { name: string; date: string; v: number; key: string | null }[] }): DaysAhead {
  const rank = { income: 0, card: 1, bill: 2 };
  const events = [
    ...o.money.filter((x) => x.v > 0).map((x) => ({ kind: "income" as const, key: x.key, name: x.name, date: x.date, minor: x.v, leftMinor: 0 })),
    ...o.debts.map((x) => ({ kind: "card" as const, key: null, name: x.name, date: x.date, minor: x.v, leftMinor: 0 })),
    ...o.bills.map((x) => ({ kind: "bill" as const, key: x.key, name: x.name, date: x.date, minor: x.minor, leftMinor: 0 })),
  ].filter((e) => e.date < o.until).sort((a, b) => a.date.localeCompare(b.date) || rank[a.kind] - rank[b.kind] || b.minor - a.minor);
  const days: DaysAhead["days"] = [], usual = o.usual ?? 0;
  let left = o.start, i = 0, out: string | null = null, tight: string | null = null, lowest: DaysAhead["lowest"] | null = null;
  for (let t = ms(o.day); t < ms(o.until); t += DAY) {
    const date = iso(t);
    left -= t === ms(o.day) ? Math.max(0, usual - o.already) : usual; // first, so the day's last bill leaves what the day does
    for (; i < events.length && events[i].date === date; i++) { left += events[i].kind === "income" ? events[i].minor : -events[i].minor; events[i].leftMinor = left; }
    days.push({ date, leftMinor: left });
    if (left < 0) out ??= date; else if (left < usual * 7) tight ??= date;
    if ((!o.stop || date < o.stop) && (!lowest || left < lowest.minor)) lowest = { date, minor: left };
  }
  return { usualMinor: o.usual, days, events, out, tight, lowest: lowest! };
}
