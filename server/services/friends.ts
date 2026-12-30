/** Who owes whom, worked out from the splits each time: for the Friends page, Home's line and the answers of routes/friends.ts. */
import { convertMinor } from "../../shared/money.js";
import type { User } from "../auth.js";
import { all, get } from "../db.js";
import { liveRates } from "./fxlive.js";
import { rates } from "./summary.js";

export const friendOut = (f: any) => ({ id: f.id as number, name: f.name as string, slot: f.slot as number });
const partOut = (p: any) => ({ id: p.id as number, friendId: p.friend_id as number | null, name: p.name as string | null, slot: p.slot as number | null, minor: p.minor as number, paidMinor: p.paid_minor as number, claimed: !!p.claimed_at });
type PartOut = ReturnType<typeof partOut>;
export const splitOut = (s: any, parts: PartOut[]) => ({
  id: s.id as number, txnId: s.txn_id as number | null, name: s.name as string, payerId: s.payer_id as number | null, totalMinor: s.total_minor as number, currency: s.currency as string, date: s.date as string,
  equal: !!s.equal, repeat: s.repeat as "once" | "monthly", last4: s.last4 as string | null, icon: s.icon as string | null, categorySlot: s.category_slot as number | null, parts,
});
const SPLITS = "SELECT s.*, c.icon, c.slot category_slot, a.last4 FROM splits s LEFT JOIN transactions t ON t.id = s.txn_id LEFT JOIN accounts a ON a.id = t.account_id LEFT JOIN categories c ON c.id = t.category_id WHERE s.user_id = ?";
export async function splitsOf(userId: number, id?: number) {
  const [rows, parts] = await Promise.all([
    all<any>(`${SPLITS} ${id ? "AND s.id = ?" : ""} ORDER BY s.date DESC, s.id DESC`, userId, ...(id ? [id] : [])),
    all<any>(`SELECT p.*, f.name, f.slot FROM split_shares p JOIN splits s ON s.id = p.split_id LEFT JOIN friends f ON f.id = p.friend_id WHERE s.user_id = ? ${id ? "AND s.id = ?" : ""} ORDER BY p.friend_id IS NOT NULL, p.id`, userId, ...(id ? [id] : [])),
  ]);
  const by = new Map<number, PartOut[]>();
  for (const p of parts) { const g = by.get(p.split_id); if (g) g.push(partOut(p)); else by.set(p.split_id, [partOut(p)]); }
  return rows.map((s) => splitOut(s, by.get(s.id) ?? []));
}
type SplitOut = ReturnType<typeof splitOut>;
/** What is still open in a split between you and one friend: above zero is owed to you. */
export const between = (s: SplitOut, friendId: number) => {
  const p = s.payerId == null ? s.parts.find((x) => x.friendId === friendId) : s.payerId === friendId ? s.parts.find((x) => x.friendId == null) : undefined;
  return p ? (s.payerId == null ? 1 : -1) * (p.minor - p.paidMinor) : 0;
};

/** Everyone, what is open between you in each currency, and about what that is in your own. */
export async function friendsView(u: User) {
  const [people, splits] = await Promise.all([all<any>("SELECT * FROM friends WHERE user_id = ? AND archived = 0 ORDER BY id", u.id), splitsOf(u.id)]);
  const base = u.base_currency, fx = await rates(u), need = [...new Set(splits.map((s) => s.currency))].filter((c) => fx[c] == null);
  if (need.length) { const live = await liveRates(base, need); for (const c of need) if (live.rates[c]) fx[c] = 1 / live.rates[c]; }
  const toBase = (n: number, c: string) => (c === base ? n : fx[c] == null ? null : Math.sign(n) * convertMinor(Math.abs(n), c, base, fx[c]));
  let owedMinor = 0, oweMinor = 0, lentMinor = 0, backMinor = 0, estimated = false, unconverted = false;
  const list = people.map((f) => {
    const open = new Map<string, number>(), mine = splits.filter((s) => s.payerId === f.id || (s.payerId == null && s.parts.some((p) => p.friendId === f.id)));
    let partMinor = 0, paidMinor = 0, claimed = false;
    for (const s of mine) {
      const n = between(s, f.id); if (n) open.set(s.currency, (open.get(s.currency) ?? 0) + n);
      const p = s.payerId == null ? s.parts.find((x) => x.friendId === f.id) : undefined;
      // The ring is about what isn't finished: a dinner settled last spring doesn't fill it.
      if (p) { claimed ||= p.claimed && p.paidMinor < p.minor; if (p.paidMinor < p.minor) { partMinor += toBase(p.minor, s.currency) ?? 0; paidMinor += toBase(p.paidMinor, s.currency) ?? 0; } }
    }
    const net = [...open].filter(([, n]) => n).map(([currency, minor]) => ({ currency, minor }));
    let netMinor = 0;
    for (const n of net) { const v = toBase(n.minor, n.currency); if (v == null) { unconverted = true; continue; } if (n.currency !== base) estimated = true; netMinor += v; }
    if (netMinor > 0) owedMinor += netMinor; else oweMinor -= netMinor;
    lentMinor += partMinor; backMinor += paidMinor;
    return { ...friendOut(f), net, netMinor, partMinor, paidMinor, claimed, last: mine[0]?.date ?? null };
  });
  return { currency: base, owedMinor, oweMinor, lentMinor, backMinor, estimated, unconverted, friends: list, splits: splits.slice(0, 200), payTo: u.pay_to ?? null };
}
/** One line for Home: nothing when everyone is square. */
export async function friendsLine(u: User) {
  if (!(await get("SELECT 1 FROM splits WHERE user_id = ? LIMIT 1", u.id))) return null;
  const v = await friendsView(u), open = v.friends.filter((f) => f.net.length);
  if (!open.length) return null;
  return { currency: v.currency, owedMinor: v.owedMinor, oweMinor: v.oweMinor, claimed: open.some((f) => f.claimed), friends: open.sort((a, b) => Math.abs(b.netMinor) - Math.abs(a.netMinor)).slice(0, 4).map((f) => ({ id: f.id, name: f.name, slot: f.slot, owes: f.netMinor > 0 })) };
}
