import type { Account, Txn } from "../api.ts";

/** How a transaction moves this account's money (minor units, account currency): spending is negative. */
export function effect(t: Txn, id: number): number {
  const left = !t.accountCurrency || t.accountCurrency === t.currency ? t.amountMinor : t.accountMinor ?? 0;
  if (t.type === "transfer" && t.transferAccountId === id) return !t.transferCurrency || t.transferCurrency === t.currency ? t.amountMinor : t.transferMinor ?? 0;
  if (t.accountId !== id) return 0;
  return t.type === "income" || t.type === "refund" ? left : -left;
}
/** A credit card's balance is what's owed ("You owe"), so spending raises it. One typed in as a minus already counts as money held. */
export const balanceSign = (a: Pick<Account, "cardType" | "balanceMinor">) => (/credit/i.test(a.cardType ?? "") && (a.balanceMinor ?? 0) >= 0 ? -1 : 1);

export const lastDay = (m: string) => `${m}-${String(new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate()).padStart(2, "0")}`;

export interface StatementRow { id: number; date: string; desc: string; category: string | null; credit: number; debit: number; balance: number | null; /** What was charged, when that was in other money. */ abroad: { minor: number; currency: string } | null; /** Moved between two of your own accounts in the same money. */ internal: boolean }
export interface Statement {
  account: Account; month: string; from: string; to: string;
  rows: StatementRow[]; opening: number | null; closing: number | null; credit: number; debit: number;
}

/**
 * One account's statement for a month, oldest first with a running balance. The balance is walked
 * back from the account's current balance through every later transaction, so it is only shown when
 * the account has a known balance.
 */
export function buildStatement(a: Account, all: Txn[], month: string): Statement {
  const end = lastDay(month);
  const mine = all.filter((t) => t.accountId === a.id || t.transferAccountId === a.id);
  const inMonth = mine.filter((t) => t.date >= `${month}-01` && t.date <= end)
    .sort((x, y) => x.date.localeCompare(y.date) || (x.time ?? "").localeCompare(y.time ?? "") || x.id - y.id);
  const after = mine.filter((t) => t.date > end);
  const way = balanceSign(a);
  const closing = a.balanceMinor == null ? null : a.balanceMinor - way * after.reduce((s, t) => s + effect(t, a.id), 0);
  const net = inMonth.reduce((s, t) => s + effect(t, a.id), 0);
  const opening = closing == null ? null : closing - way * net;
  let run = opening;
  const rows = inMonth.map((t) => {
    const e = effect(t, a.id);
    if (run != null) run += way * e;
    const desc = t.type === "transfer" ? (t.transferAccountId === a.id ? `Transfer from ${t.accountName ?? "account"}` : `Transfer to ${t.transferName ?? "account"}`) : t.merchant;
    return { id: t.id, date: t.date, desc, category: t.type === "transfer" ? null : t.categoryName, credit: Math.max(0, e), debit: Math.max(0, -e), balance: run,
      abroad: t.currency === a.currency ? null : { minor: t.amountMinor, currency: t.currency }, internal: t.type === "transfer" && !!t.accountId && !!t.transferAccountId && t.accountCurrency === t.transferCurrency };
  }).filter((r) => r.credit || r.debit);
  return {
    account: a, month, from: `${month}-01`, to: end, rows, opening, closing,
    credit: rows.reduce((s, r) => s + r.credit, 0), debit: rows.reduce((s, r) => s + r.debit, 0),
  };
}

/** A barcode-looking stripe pattern unique to the statement (decorative; it encodes nothing). */
export function barcode(seed: string, bars = 64): number[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const out: number[] = [];
  for (let i = 0; i < bars; i++) { h = Math.imul(h ^ (h >>> 15), 2246822507); out.push(1 + ((h >>> 0) % 3)); }
  return out;
}

export interface AllRow extends StatementRow { account: Account }
export interface AllStatement { month: string; from: string; to: string; parts: Statement[]; rows: AllRow[] }
/** Every account's statement for the month together: per-account summaries, then one dated list. */
export function buildAllStatements(accounts: Account[], all: Txn[], month: string): AllStatement {
  const parts = accounts.map((a) => buildStatement(a, all, month));
  const rows = parts.flatMap((p) => p.rows.map((r) => ({ ...r, account: p.account })))
    .sort((x, y) => x.date.localeCompare(y.date) || x.id - y.id);
  return { month, from: `${month}-01`, to: lastDay(month), parts, rows };
}
/** How many transactions a list holds: a transfer shows on both accounts but happened once. */
export const countOnce = (rows: StatementRow[]) => new Set(rows.map((r) => r.id)).size;
/** Totals per currency (accounts in different currencies are never added together). Money moved between your own accounts is neither in nor out. */
export function totalsByCurrency(s: AllStatement) {
  const by = new Map<string, { credit: number; debit: number; opening: number | null; closing: number | null }>();
  for (const p of s.parts) {
    const c = p.account.currency, t = by.get(c) ?? { credit: 0, debit: 0, opening: 0, closing: 0 };
    for (const r of p.rows) if (!r.internal) { t.credit += r.credit; t.debit += r.debit; }
    const way = balanceSign(p.account); // owed comes off the total, it isn't added to it
    t.opening = t.opening == null || p.opening == null ? null : t.opening + way * p.opening;
    t.closing = t.closing == null || p.closing == null ? null : t.closing + way * p.closing;
    by.set(c, t);
  }
  return [...by];
}
