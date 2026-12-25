/**
 * Cash is the one balance Folio keeps itself: no bank reports it, so it goes down when cash is spent
 * and up when it is taken out. Cards and bank accounts follow the bank's messages instead.
 */
import { get, run } from "../db.js";
import { today } from "./summary.js";

export interface Moved { type: string; amount_minor: number; currency: string; date: string; account_id: number | null; transfer_account_id: number | null; created_at: string }

/** Counts a transaction in (`1`) or takes it back out (`-1`). What was there before the balance was typed is already in it. */
export async function moveCash(userId: number, t: Moved, dir: 1 | -1) {
  const change = async (accountId: number | null, amount: number) => {
    if (!accountId) return;
    const a = await get<{ balance_minor: number | null; balance_as_of: string | null }>(
      "SELECT balance_minor, balance_as_of FROM accounts WHERE id = ? AND user_id = ? AND kind = 'cash' AND currency = ?", accountId, userId, t.currency);
    if (!a) return;
    if (a.balance_minor == null) {
      // Cash nobody has counted yet: the first withdrawal starts it off.
      if (dir === 1 && amount > 0 && Date.parse(today()) - Date.parse(t.date) <= 2 * 864e5)
        await run("UPDATE accounts SET balance_minor = ?, balance_as_of = ?, balance_source = 'manual' WHERE id = ?", amount, t.created_at, accountId);
      return;
    }
    if (a.balance_as_of && (t.created_at < a.balance_as_of || Date.parse(t.date) < Date.parse(a.balance_as_of.slice(0, 10)) - 864e5)) return;
    await run("UPDATE accounts SET balance_minor = balance_minor + ? WHERE id = ?", dir * amount, accountId);
  };
  if (t.type === "transfer") { await change(t.account_id, -t.amount_minor); await change(t.transfer_account_id, t.amount_minor); }
  else await change(t.account_id, t.type === "expense" ? -t.amount_minor : t.amount_minor);
}
