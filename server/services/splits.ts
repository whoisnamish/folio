/**
 * Payments shared with friends. A split belongs to one person's Folio: friends are names there, not accounts.
 * Each part keeps what has been paid of it, so who owes whom is always worked out from the parts and stored nowhere.
 * The friends' part of a payment is also kept on the payment (transactions.shared_minor): a budget counts only your own.
 */
import { all, get, insert, now, run, tx } from "../db.js";
import { decrypt, encrypt, randomToken, sha256 } from "../crypto.js";
import { carryParts } from "../../shared/split.js";

export interface Part { friendId: number | null; minor: number; paid?: number }
export interface SplitIn { txnId: number | null; name: string; merchantKey: string | null; payerId: number | null; totalMinor: number; currency: string; date: string; equal: boolean; repeat: "once" | "monthly"; parts: Part[] }

/** Keeps the payment's own count of what friends will pay in step with its split. */
const mark = (txnId: number) => run(
  "UPDATE transactions SET shared_minor = COALESCE((SELECT SUM(p.minor) FROM split_shares p JOIN splits s ON s.id = p.split_id WHERE s.txn_id = transactions.id AND p.friend_id IS NOT NULL), 0) WHERE id = ?", txnId);

async function putParts(splitId: number, parts: Part[]) {
  const had = await all<{ id: number; friend_id: number | null }>("SELECT id, friend_id FROM split_shares WHERE split_id = ?", splitId);
  for (const h of had) if (!parts.some((p) => p.friendId === h.friend_id)) await run("DELETE FROM split_shares WHERE id = ?", h.id);
  for (const p of parts) {
    const h = had.find((x) => x.friend_id === p.friendId);
    // What someone has paid stays paid, but never more than their part.
    if (h) await run("UPDATE split_shares SET minor = ?, paid_minor = LEAST(paid_minor, ?) WHERE id = ?", p.minor, p.minor, h.id);
    else await run("INSERT INTO split_shares(split_id, friend_id, minor, paid_minor) VALUES (?,?,?,?)", splitId, p.friendId, p.minor, p.paid ?? 0);
  }
}

export const addSplit = (userId: number, s: SplitIn) => tx(async () => {
  const id = await insert("INSERT INTO splits(user_id,txn_id,name,merchant_key,payer_id,total_minor,currency,date,equal,repeat,created_at) VALUES (?,?,?,?,?,?,?,?,?,?,?)",
    userId, s.txnId, s.name, s.merchantKey, s.payerId, s.totalMinor, s.currency, s.date, s.equal ? 1 : 0, s.repeat, now());
  await putParts(id, s.parts);
  if (s.txnId) await mark(s.txnId);
  return id;
});

export const changeSplit = (id: number, s: SplitIn) => tx(async () => {
  const was = await get<{ payer_id: number | null }>("SELECT payer_id FROM splits WHERE id = ?", id);
  await run("UPDATE splits SET name=?, payer_id=?, total_minor=?, currency=?, date=?, equal=?, repeat=? WHERE id=?", s.name, s.payerId, s.totalMinor, s.currency, s.date, s.equal ? 1 : 0, s.repeat, id);
  if (was && was.payer_id !== s.payerId) await run("UPDATE split_shares SET paid_minor = 0, claimed_at = NULL WHERE split_id = ?", id); // someone else is owed now
  await putParts(id, s.parts);
  if (s.txnId) await mark(s.txnId);
});

export const removeSplit = (userId: number, s: { id: number; txn_id: number | null; merchant_key: string | null; repeat: string }) => tx(async () => {
  await run("DELETE FROM splits WHERE id = ? AND user_id = ?", s.id, userId);
  // Rent that isn't shared any more: the months before stay split, the ones to come aren't.
  if (s.repeat === "monthly" && s.merchant_key) await run("UPDATE splits SET repeat = 'once' WHERE user_id = ? AND merchant_key = ?", userId, s.merchant_key);
  if (s.txn_id) await mark(s.txn_id);
});

/** The payment behind a split was changed: its parts follow. One that isn't spending any more isn't shared either. */
export async function followTxn(userId: number, t: { id: number; type: string; amount: number; currency: string; date: string; name: string; key: string }) {
  const s = await get<any>("SELECT * FROM splits WHERE user_id = ? AND txn_id = ?", userId, t.id);
  if (!s) return;
  if (t.type !== "expense") return removeSplit(userId, { ...s, repeat: "once" });
  await run("UPDATE splits SET date = ?, name = ?, merchant_key = ?, currency = ?, total_minor = ? WHERE id = ?", t.date, t.name, t.key, t.currency, t.amount, s.id);
  if (s.total_minor !== t.amount) {
    const parts = await all<any>("SELECT friend_id, minor FROM split_shares WHERE split_id = ? ORDER BY friend_id IS NOT NULL, id", s.id);
    const next = carryParts(parts.map((p) => ({ friend: p.friend_id != null, minor: p.minor })), t.amount, !!s.equal);
    await putParts(s.id, parts.map((p, i) => ({ friendId: p.friend_id, minor: next[i] })));
  }
  await mark(t.id);
}

/** "Every month": a new payment to the same place is shared as the last one was. A second one within three weeks is something else. */
export async function shareNewOnes(userId: number) {
  const rows = await all<any>(
    `SELECT DISTINCT ON (t.id) t.id, t.merchant, t.merchant_key, t.amount_minor, t.currency, t.date, s.id split_id, s.equal, s.date was
       FROM splits s JOIN transactions t ON t.user_id = s.user_id AND t.merchant_key = s.merchant_key AND t.currency = s.currency AND t.type = 'expense' AND t.date > s.date
      WHERE s.user_id = ? AND s.repeat = 'monthly' AND s.payer_id IS NULL AND NOT EXISTS (SELECT 1 FROM splits x WHERE x.txn_id = t.id)
      ORDER BY t.id, s.date DESC`, userId);
  const last = new Map<string, string>();
  for (const r of rows.sort((a, b) => a.date.localeCompare(b.date))) {
    const k = `${r.merchant_key}|${r.currency}`;
    if (Date.parse(r.date) - Date.parse(last.get(k) ?? r.was) < 21 * 864e5) continue;
    last.set(k, r.date);
    const parts = await all<any>("SELECT p.friend_id, p.minor FROM split_shares p LEFT JOIN friends f ON f.id = p.friend_id WHERE p.split_id = ? AND COALESCE(f.archived, 0) = 0 ORDER BY p.friend_id IS NOT NULL, p.id", r.split_id);
    if (!parts.some((p) => p.friend_id != null)) continue;
    const next = carryParts(parts.map((p) => ({ friend: p.friend_id != null, minor: p.minor })), r.amount_minor, !!r.equal);
    await addSplit(userId, { txnId: r.id, name: r.merchant, merchantKey: r.merchant_key, payerId: null, totalMinor: r.amount_minor, currency: r.currency, date: r.date, equal: !!r.equal, repeat: "monthly",
      parts: parts.map((p, i) => ({ friendId: p.friend_id, minor: next[i] })) });
  }
}

// ---------- the link a friend opens ----------
/** Found by its fingerprint, and kept readable only to the server, so the same link can be sent again. */
export async function linkFor(share: { id: number; link_enc: string | null }) {
  const had = decrypt(share.link_enc);
  if (had) return had;
  const token = randomToken(18);
  await run("UPDATE split_shares SET link_hash = ?, link_enc = ? WHERE id = ?", sha256(token), encrypt(token), share.id);
  return token;
}
export const byLink = async (token: string) => (/^[\w-]{24}$/.test(token) ? get<any>(
  `SELECT p.id, p.minor, p.paid_minor, p.claimed_at, f.name friend, f.slot, s.id split_id, s.name, s.date, s.total_minor, s.currency, s.user_id, u.name owner, u.pay_to,
     (SELECT COUNT(*) FROM split_shares x WHERE x.split_id = s.id) people
     FROM split_shares p JOIN splits s ON s.id = p.split_id JOIN friends f ON f.id = p.friend_id JOIN users u ON u.id = s.user_id
    WHERE p.link_hash = ? AND s.payer_id IS NULL`, sha256(token)) : undefined);
