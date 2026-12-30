/** Split with friends: who owes whom, sharing a payment out, paying back, and the link a friend opens. */
import { Router, type Request } from "express";
import { convertMinor } from "../../shared/money.js";
import { equalParts } from "../../shared/split.js";
import { HttpError, limit, type User } from "../auth.js";
import { all, get, insert, now, run, tx } from "../db.js";
import { liveRates } from "../services/fxlive.js";
import { money, notify } from "../services/notify.js";
import { addSplit, byLink, changeSplit, linkFor, removeSplit, shareNewOnes, type Part, type SplitIn } from "../services/splits.js";
import { rates, today } from "../services/summary.js";
import { amount, bad, ccy, dateOk, h, idOf, owned, text } from "./core.js";

export const friends = Router();
const MOST = 60, AT_ONCE = 20;

const friendOut = (f: any) => ({ id: f.id as number, name: f.name as string, slot: f.slot as number });
const partOut = (p: any) => ({ id: p.id as number, friendId: p.friend_id as number | null, name: p.name as string | null, slot: p.slot as number | null, minor: p.minor as number, paidMinor: p.paid_minor as number, claimed: !!p.claimed_at });
type PartOut = ReturnType<typeof partOut>;
const splitOut = (s: any, parts: PartOut[]) => ({
  id: s.id as number, txnId: s.txn_id as number | null, name: s.name as string, payerId: s.payer_id as number | null, totalMinor: s.total_minor as number, currency: s.currency as string, date: s.date as string,
  equal: !!s.equal, repeat: s.repeat as "once" | "monthly", icon: s.icon as string | null, categorySlot: s.category_slot as number | null, parts,
});
const SPLITS = "SELECT s.*, c.icon, c.slot category_slot FROM splits s LEFT JOIN transactions t ON t.id = s.txn_id LEFT JOIN categories c ON c.id = t.category_id WHERE s.user_id = ?";
async function splitsOf(userId: number, id?: number) {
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
const between = (s: SplitOut, friendId: number) => {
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

friends.get("/friends", h(async (req, res) => { await shareNewOnes(req.user.id); res.json(await friendsView(req.user)); }));
friends.post("/friends", h(async (req, res) => {
  const name = text(req.body?.name, 30) || bad("Enter your friend's name."), have = await all<any>("SELECT * FROM friends WHERE user_id = ?", req.user.id);
  const same = have.find((f) => f.name.toLowerCase() === name.toLowerCase());
  if (same && !same.archived) bad(`${same.name} is already here.`);
  if (same) { await run("UPDATE friends SET archived = 0, name = ? WHERE id = ?", name, same.id); return res.status(201).json({ friend: friendOut({ ...same, name }) }); }
  if (have.filter((f) => !f.archived).length >= MOST) bad(`You can keep up to ${MOST} friends.`);
  const slot = (have.length % 8) + 1, id = await insert("INSERT INTO friends(user_id,name,slot,created_at) VALUES (?,?,?,?)", req.user.id, name, slot, now());
  res.status(201).json({ friend: { id, name, slot } });
}));
friends.patch("/friends/:id", h(async (req, res) => {
  const f = await owned<any>("friends", req.params.id, req.user.id), name = text(req.body?.name, 30) || bad("Enter your friend's name.");
  if (await get("SELECT 1 FROM friends WHERE user_id = ? AND id != ? AND lower(name) = lower(?) AND archived = 0", req.user.id, f.id, name)) bad(`${name} is already here.`);
  await run("UPDATE friends SET name = ? WHERE id = ?", name, f.id);
  res.json({ friend: friendOut({ ...f, name }) });
}));
/** Someone with money still open can't just vanish; once square they leave the list, and old splits keep their name. */
friends.delete("/friends/:id", h(async (req, res) => {
  const f = await owned<any>("friends", req.params.id, req.user.id);
  if ((await splitsOf(req.user.id)).some((s) => between(s, f.id))) bad(`Settle up with ${f.name} first.`);
  await run("UPDATE friends SET archived = 1 WHERE id = ?", f.id);
  res.json({ ok: true });
}));

/** Reads a split as sent; `prev` is the one being changed. */
async function splitFields(req: Request, prev?: any): Promise<SplitIn> {
  const b = req.body ?? {}, uid = req.user.id, txnId = prev ? prev.txn_id : b.txnId != null ? idOf(b.txnId) : null;
  const t = txnId != null ? await owned<any>("transactions", txnId, uid) : null;
  if (t && t.type !== "expense") bad("Only something you paid for can be split.");
  if (t && !prev && await get("SELECT 1 FROM splits WHERE txn_id = ?", t.id)) bad("This payment is already split.");
  const currency = t ? t.currency : b.currency !== undefined ? ccy(b.currency) : prev?.currency ?? req.user.base_currency;
  const totalMinor: number = t ? t.amount_minor : b.total !== undefined ? amount(b.total, currency) : prev?.total_minor ?? bad("Enter an amount.");
  const name = t ? t.merchant : b.name !== undefined || !prev ? text(b.name, 60) || bad("Say what it was for.") : prev.name;
  const date = t ? t.date : b.date !== undefined ? dateOk(b.date) : prev?.date ?? today();
  // What's on your own card or in your own records was paid by you.
  const payerId = t ? null : b.payerId === undefined ? prev?.payer_id ?? null : b.payerId == null ? null : (await owned<any>("friends", b.payerId, uid)).id;
  const equal = b.equal !== undefined ? b.equal !== false : prev ? !!prev.equal : true;
  const repeat = t && b.repeat !== undefined ? (b.repeat === "monthly" ? "monthly" : "once") : prev?.repeat ?? "once";
  if (!Array.isArray(b.parts)) bad("Choose who shared it.");
  if (b.parts.length > AT_ONCE) bad(`Up to ${AT_ONCE} people can share one payment.`);
  const mine = new Set((await all<{ id: number }>("SELECT id FROM friends WHERE user_id = ?", uid)).map((f) => f.id));
  const who = (b.parts as any[]).map((p) => ({ friendId: p?.friendId == null ? null : idOf(p.friendId), amount: p?.amount }));
  if (who.some((p) => p.friendId != null && !mine.has(p.friendId))) throw new HttpError(404, "Not found.");
  if (new Set(who.map((p) => p.friendId)).size !== who.length) bad("Someone is in there twice.");
  if (!who.some((p) => p.friendId != null)) bad("Choose at least one friend.");
  if (payerId != null && !who.some((p) => p.friendId == null)) bad("You have to be part of what a friend paid for.");
  who.sort((x, y) => Number(x.friendId != null) - Number(y.friendId != null)); // you first, for the odd yen
  const even = equalParts(totalMinor, who.length);
  const parts: Part[] = who.map((p, i) => ({ friendId: p.friendId, minor: equal ? even[i] : /^\s*0*(\.0*)?\s*$/.test(String(p.amount ?? "")) ? 0 : amount(p.amount, currency) })).filter((p) => p.minor > 0);
  const sum = parts.reduce((n, p) => n + p.minor, 0);
  if (sum !== totalMinor) bad(sum < totalMinor ? `${money(totalMinor - sum, currency)} isn't shared out yet.` : `That's ${money(sum - totalMinor, currency)} too much.`);
  if (!parts.some((p) => p.friendId != null)) bad("Choose at least one friend.");
  if (payerId != null && !parts.some((p) => p.friendId == null)) bad("You have to be part of what a friend paid for.");
  return { txnId, name, merchantKey: t?.merchant_key ?? null, payerId, totalMinor, currency, date, equal, repeat, parts };
}
const one = async (userId: number, id: number) => (await splitsOf(userId, id))[0];
friends.get("/splits/:id", h(async (req, res) => { const s = await owned<any>("splits", req.params.id, req.user.id); res.json({ split: await one(req.user.id, s.id) }); }));
friends.post("/splits", h(async (req, res) => { const id = await addSplit(req.user.id, await splitFields(req)); res.status(201).json({ split: await one(req.user.id, id) }); }));
friends.patch("/splits/:id", h(async (req, res) => {
  const s = await owned<any>("splits", req.params.id, req.user.id);
  await changeSplit(s.id, await splitFields(req, s));
  res.json({ split: await one(req.user.id, s.id) });
}));
friends.delete("/splits/:id", h(async (req, res) => { await removeSplit(req.user.id, await owned<any>("splits", req.params.id, req.user.id)); res.json({ ok: true }); }));

// ---------- paying back ----------
type Was = { id: number; paidMinor: number; claimed: string | null }[];
const pay = (p: { id: number; paid_minor: number; claimed_at: string | null }, minor: number, was: Was) => { was.push({ id: p.id, paidMinor: p.paid_minor, claimed: p.claimed_at }); return run("UPDATE split_shares SET paid_minor = ?, claimed_at = NULL WHERE id = ?", minor, p.id); };
/** One part, paid in full or not at all. The answer says how it was, for Undo. */
friends.post("/splits/:id/parts/:part/paid", h(async (req, res) => {
  const s = await owned<any>("splits", req.params.id, req.user.id), p = await get<any>("SELECT * FROM split_shares WHERE id = ? AND split_id = ?", idOf(req.params.part), s.id);
  if (!p || (s.payer_id == null) !== (p.friend_id != null)) throw new HttpError(404, "Not found.");
  const was: Was = [];
  await pay(p, req.body?.paid === false ? 0 : p.minor, was);
  res.json({ split: await one(req.user.id, s.id), was });
}));
/**
 * Settling up with a friend in one currency. With no amount, or all of it, everything open either way is done.
 * Part of it goes to the oldest first.
 */
friends.post("/friends/:id/settle", h(async (req, res) => {
  const f = await owned<any>("friends", req.params.id, req.user.id), currency = ccy(req.body?.currency), was: Was = [];
  await tx(async () => {
    const open = await all<any>(`SELECT p.*, s.payer_id FROM split_shares p JOIN splits s ON s.id = p.split_id
      WHERE s.user_id = ? AND s.currency = ? AND p.paid_minor < p.minor AND ((s.payer_id IS NULL AND p.friend_id = ?) OR (s.payer_id = ? AND p.friend_id IS NULL)) ORDER BY s.date, s.id FOR UPDATE OF p`, req.user.id, currency, f.id, f.id);
    const net = open.reduce((n, p) => n + (p.payer_id == null ? 1 : -1) * (p.minor - p.paid_minor), 0);
    if (!open.length) bad(`You and ${f.name} are square.`);
    const sent = req.body?.amount, given = sent == null || sent === "" ? Math.abs(net) : amount(sent, currency);
    if (given > Math.abs(net)) bad(`Only ${money(Math.abs(net), currency)} is open.`);
    if (given === Math.abs(net)) { for (const p of open) await pay(p, p.minor, was); return; }
    let left = given;
    for (const p of open.filter((x) => (x.payer_id == null) === net > 0)) { if (!left) break; const n = Math.min(left, p.minor - p.paid_minor); left -= n; await pay(p, p.paid_minor + n, was); }
  });
  res.json({ was });
}));
/** Undo: puts back exactly what one of the two above changed. */
friends.post("/splits/undo", h(async (req, res) => {
  const was = (Array.isArray(req.body?.was) ? req.body.was : []).slice(0, 500);
  await tx(async () => {
    for (const w of was) {
      const paid = Number(w?.paidMinor), claimed = typeof w?.claimed === "string" && !Number.isNaN(Date.parse(w.claimed)) ? new Date(w.claimed).toISOString() : null;
      if (!Number.isInteger(paid) || paid < 0) bad("That can't be undone.");
      await run("UPDATE split_shares SET paid_minor = LEAST(minor, ?), claimed_at = ? WHERE id = ? AND split_id IN (SELECT id FROM splits WHERE user_id = ?)", paid, claimed, idOf(w.id), req.user.id);
    }
  });
  res.json({ ok: true });
}));

// ---------- the link ----------
friends.put("/pay-to", h(async (req, res) => { const v = text(req.body?.payTo, 120) || null; await run("UPDATE users SET pay_to = ? WHERE id = ?", v, req.user.id); res.json({ payTo: v }); }));
friends.post("/splits/:id/parts/:part/link", h(async (req, res) => {
  const s = await owned<any>("splits", req.params.id, req.user.id), p = await get<any>("SELECT * FROM split_shares WHERE id = ? AND split_id = ? AND friend_id IS NOT NULL", idOf(req.params.part), s.id);
  if (!p || s.payer_id != null) throw new HttpError(404, "Not found.");
  res.json({ path: `/s/${await linkFor(p)}` });
}));

/** What a friend sees, with no account: their own part and nothing about anyone else but the first name of who paid. */
export const share = Router();
const linked = async (req: Request) => {
  await limit(`share:${req.ip}`, 120, 600e3);
  const s = await byLink(String(req.params.token));
  if (!s) throw new HttpError(404, "This link doesn't work any more. Ask your friend for a new one.");
  return s;
};
const seen = (s: any) => ({ owner: s.owner.trim().split(/\s+/)[0], friend: s.friend, name: s.name, date: s.date, totalMinor: s.total_minor, people: s.people, currency: s.currency, minor: s.minor, leftMinor: s.minor - s.paid_minor, claimed: !!s.claimed_at, payTo: s.pay_to ?? null });
share.get("/share/:token", h(async (req, res) => res.json(seen(await linked(req)))));
share.post("/share/:token/paid", h(async (req, res) => {
  const s = await linked(req);
  if (s.paid_minor < s.minor && !s.claimed_at) {
    s.claimed_at = now();
    await run("UPDATE split_shares SET claimed_at = ? WHERE id = ?", s.claimed_at, s.id);
    const u = await get<User>("SELECT * FROM users WHERE id = ?", s.user_id);
    if (u) await notify(u, "transactions", `claim:${s.id}`, { title: `${s.friend} says they've paid`, body: `${money(s.minor - s.paid_minor, s.currency)} for ${s.name}. Check that it arrived.`, url: "/#friends" }).catch(() => {});
  }
  res.json(seen(s));
}));
