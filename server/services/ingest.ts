/** Turns parsed SMS into records: duplicate checks, category learning, account and balance updates. */
import { all, get, run, insert, now, tx, reads } from "../db.js";
import { sha256 } from "../crypto.js";
import { parseSms, normaliseSms, type ParsedSms } from "../../shared/sms.js";
import { merchantKey } from "../../shared/merchants.js";
import { DEFAULT_CATEGORIES } from "../../shared/categories.js";
import { today } from "./summary.js";
import { shareNewOnes } from "./splits.js";
import { moveCash } from "./cash.js";
import { smartReads, type Smart } from "./smart.js";
import { DEFAULT_THEME } from "../../shared/cardThemes.js";

export interface IncomingSms { text: string; date?: string }
export type ItemStatus = "new" | "duplicate" | "ignored" | "balance";
export interface PreviewItem {
  status: ItemStatus; reason?: string; parsed: ParsedSms;
  /** The message belongs to an entry typed in by hand, and is kept with it. */
  typed?: boolean;
  /** Folio doesn't know this wording; asking the AI could settle it. */
  open?: boolean;
  category?: string; account?: string; duplicateOfId?: number; transactionId?: number; balanceUpdated?: boolean;
}

export const smsHash = (text: string) => sha256(normaliseSms(text).toLowerCase());

export function fingerprint(t: { last4?: string | null; accountId?: number | null; amountMinor: number; currency: string; date: string; merchantKey: string; type: string }) {
  return [t.last4 ?? `acct${t.accountId ?? ""}`, t.amountMinor, t.currency, t.date, t.merchantKey, t.type].join("|");
}

/**
 * Same fingerprint is a duplicate unless the two can be told apart: different times (two coffees on one
 * day), or different balances left afterwards. ICICI's alerts carry no time, but each states the card
 * balance after the purchase — two ¥302 7-Eleven purchases on one day leave two different balances.
 */
export async function findDuplicate(userId: number, fp: string, time: string | null | undefined, excludeId?: number, balanceMinor?: number, ref?: string, loaded?: { id: number; time: string | null; raw_sms: string | null }[]) {
  const rows = loaded ?? await all<{ id: number; time: string | null; raw_sms: string | null }>("SELECT id, time, raw_sms FROM transactions WHERE user_id = ? AND fingerprint = ?", userId, fp);
  return rows.find((r) => {
    if (r.id === excludeId) return false;
    if (r.time && time && r.time !== time) return false;
    const other = r.raw_sms ? parseSms(r.raw_sms) : undefined, otherBalance = other?.balanceMinor;
    if (ref && other?.ref && ref !== other.ref) return false; // the bank numbered them apart
    if (balanceMinor != null && otherBalance != null && otherBalance !== balanceMinor) return false;
    return true;
  });
}

export async function categoryByKey(userId: number, key: string): Promise<{ id: number; name: string }> {
  let c = await get<{ id: number; name: string }>("SELECT id, name FROM categories WHERE user_id = ? AND key = ?", userId, key);
  // A built-in category added after this account was created (e.g. Cash withdrawal): add it now.
  const def = DEFAULT_CATEGORIES.find((d) => d.key === key);
  if (!c && def && key !== "uncategorised") {
    const id = await insert("INSERT INTO categories(user_id,key,name,icon,slot,kind) VALUES (?,?,?,?,?,?)", userId, def.key, def.name, def.icon, def.slot, def.kind);
    return { id, name: def.name };
  }
  if (!c && key !== "uncategorised") return categoryByKey(userId, "uncategorised");
  if (!c) {
    const id = await insert("INSERT INTO categories(user_id,key,name,icon,slot,kind) VALUES (?,?,?,?,?,?)", userId, "uncategorised", "Uncategorised", "question", 0, "expense");
    c = { id, name: "Uncategorised" };
  }
  return c;
}

/** A correction the user made earlier beats the built-in dictionary. */
export async function resolveCategory(userId: number, key: string, fallbackKey: string) {
  const learned = await get<{ id: number; name: string }>(
    "SELECT c.id, c.name FROM merchant_rules r JOIN categories c ON c.id = r.category_id WHERE r.user_id = ? AND r.merchant_key = ?", userId, key);
  return learned ? { ...learned, learned: true } : { ...(await categoryByKey(userId, fallbackKey)), learned: false };
}

async function findAccount(userId: number, p: ParsedSms) {
  if (!p.last4) return undefined;
  const rows = (await all<any>("SELECT * FROM accounts WHERE user_id = ? AND last4 IS NOT NULL", userId)).filter((r) => r.last4 === p.last4 || (p.last4!.length === 3 && String(r.last4).endsWith(p.last4!)));
  // "ICICI" typed by hand is still ICICI Bank. Another bank's card with the same digits is not a match.
  const same = (a: string, b: string) => { const x = a.toLowerCase(), y = b.toLowerCase(), f = (s: string) => s.split(" ")[0]; return x === y || (f(x) === f(y) && !/^(state|bank|yes)$/.test(f(x))) || (y === "state bank of india" && x === "sbi"); };
  const names = p.bank ? [p.bank, ...(p.banks ?? [])] : [];
  for (const n of names) { const hit = rows.find((r) => r.bank && same(String(r.bank), n)); if (hit) return hit; }
  return p.bank ? rows.find((r) => !r.bank) : rows[0];
}
async function ensureAccount(userId: number, p: ParsedSms) {
  const found = await findAccount(userId, p);
  if (found || !p.last4) return found;
  const isCard = /card/i.test(p.instrument ?? "");
  const name = [p.bank, isCard ? p.instrument : "Account"].filter(Boolean).join(" ");
  const id = await insert("INSERT INTO accounts(user_id,kind,bank,name,card_type,last4,currency,theme,created_at) VALUES (?,?,?,?,?,?,?,?,?)",
    userId, isCard ? "card" : "bank", p.bank ?? null, name, isCard ? p.instrument! : null, p.last4, p.currency ?? p.balanceCurrency ?? "JPY",
    DEFAULT_THEME, now());
  return await get<any>("SELECT * FROM accounts WHERE id = ?", id);
}
export async function ensureWallet(userId: number, name: string, currency: string) {
  // Yen and dollars don't share a wallet: each currency of cash is kept, and counted, on its own.
  const all_ = await all<any>("SELECT * FROM accounts WHERE user_id = ? AND kind IN ('wallet','cash') AND (name = ? OR name = ?) ORDER BY id", userId, name, `${name} ${currency}`);
  const w = all_.find((a) => a.currency === currency) ?? (name === "Cash" ? (await get<any>("SELECT * FROM accounts WHERE user_id = ? AND kind = 'cash' AND currency = ? AND archived = 0 ORDER BY id LIMIT 1", userId, currency)) : all_[0]);
  if (w) return w;
  if (all_.length) name = `${name} ${currency}`;
  const id = await insert("INSERT INTO accounts(user_id,kind,name,currency,theme,created_at) VALUES (?,?,?,?,?,?)",
    userId, name.startsWith("Cash") ? "cash" : "wallet", name, currency, DEFAULT_THEME, now());
  return await get<any>("SELECT * FROM accounts WHERE id = ?", id);
}

/** Balances come only from what the bank stated, and never move back in time. */
async function applyBalance(account: any, p: ParsedSms): Promise<boolean> {
  if (!account || p.balanceMinor == null) return false;
  const asOf = p.date ? (p.time ? `${p.date}T${p.time}` : p.date) : today();
  if (account.balance_as_of && asOf.slice(0, 10) < String(account.balance_as_of).slice(0, 10)) return false;
  await run("UPDATE accounts SET balance_minor = ?, currency = ?, balance_as_of = ?, balance_source = 'sms', balance_updated_at = ? WHERE id = ?",
    p.balanceMinor, p.balanceCurrency ?? account.currency, asOf, now(), account.id);
  return true;
}

/** For a preview (nothing is written): the person's message hashes and fingerprints, read once for the whole paste. */
/**
 * A message about something already typed in by hand: same amount, day (or the one beside it) and account, with a word of
 * the name in common. Two shops that happen to cost the same on one day share no word, so both are kept.
 */
async function findTyped(userId: number, p: ParsedSms, accountId: number | undefined, used: Set<string>) {
  const words = (s: string) => s.toUpperCase().split(/[^\p{L}\p{N}]+/u).filter((x) => x.length > 2);
  const said = new Set([...words(p.merchant?.name ?? ""), ...words(p.rawMerchant ?? "")]);
  const day = (n: number) => new Date(Date.parse(p.date!) + n * 864e5).toISOString().slice(0, 10);
  const rows = await all<{ id: number; merchant: string; date: string }>(
    "SELECT id, merchant, date FROM transactions WHERE user_id = ? AND source = 'manual' AND sms_hash IS NULL AND type = ? AND amount_minor = ? AND currency = ? AND date BETWEEN ? AND ? AND (account_id IS NULL OR ?::bigint IS NULL OR account_id = ?) ORDER BY id",
    userId, p.type!, p.amountMinor!, p.currency!, day(-1), day(1), accountId ?? null, accountId ?? null);
  return rows.filter((r) => !used.has(`typed:${r.id}`) && words(r.merchant).some((x) => said.has(x))).sort((a, b) => Number(b.date === p.date) - Number(a.date === p.date))[0];
}
interface Known { hashes: Set<string>; fps: Map<string, any[]> }
async function evaluate(userId: number, msg: IncomingSms, batchSeen: Set<string>, known?: Known, smart?: Smart): Promise<PreviewItem & { hash: string; fp?: string }> {
  let p = parseSms(msg.text, msg.date ?? today());
  const hash = smsHash(msg.text);
  if (p.reversed) {
    // It failed after it was taken. If that charge is in Folio, the return goes in beside it; if not, there is nothing to undo.
    const back = parseSms(msg.text, msg.date ?? today(), true);
    const acct = await findAccount(userId, back);
    if (back.amountMinor && await get("SELECT 1 FROM transactions WHERE user_id = ? AND type = 'expense' AND amount_minor = ? AND currency = ? AND (?::bigint IS NULL OR account_id = ?) AND date BETWEEN ? AND ?",
      userId, back.amountMinor, back.currency!, acct?.id ?? null, acct?.id ?? null, new Date(Date.parse(back.date!) - 14 * 864e5).toISOString().slice(0, 10), back.date!)) p = back;
  }
  p = smart?.reads.get(hash) ?? p;
  if (p.class !== "transaction" && p.class !== "balance") return { status: "ignored", reason: p.reason, parsed: p, hash, ...(smart?.open.has(hash) ? { open: true } : {}) };

  const account = await findAccount(userId, p);
  const accountLabel = account?.name ?? p.paymentMethod;
  if (batchSeen.has(hash) || (known ? known.hashes.has(hash) : await get("SELECT 1 FROM transactions WHERE user_id = ? AND sms_hash = ?", userId, hash) || await get("SELECT 1 FROM seen_sms WHERE user_id = ? AND sms_hash = ?", userId, hash)))
    return { status: "duplicate", reason: "This message was already imported", parsed: p, hash, account: accountLabel };
  if (p.class === "balance") return { status: "balance", reason: p.reason, parsed: p, hash, account: accountLabel };

  const key = p.merchant?.key ?? merchantKey(p.rawMerchant ?? "");
  const fp = fingerprint({ last4: p.last4, accountId: account?.id, amountMinor: p.amountMinor!, currency: p.currency!, date: p.date!, merchantKey: key, type: p.type! });
  const dup = batchSeen.has(batchKey(fp, p)) ? { id: -1 } : await findDuplicate(userId, fp, p.time, undefined, p.balanceMinor, p.ref, known ? known.fps.get(fp) ?? [] : undefined);
  const cat = p.type === "income" ? undefined : await resolveCategory(userId, key, p.merchant?.category ?? "uncategorised");
  const category = cat ? (p.merchant?.subcategory && !cat.learned ? `${cat.name} / ${p.merchant.subcategory}` : cat.name) : "Money in";
  if (dup) return { status: "duplicate", reason: "Matches a transaction already recorded", parsed: p, hash, fp, category, account: accountLabel, duplicateOfId: dup.id > 0 ? dup.id : undefined };
  const typed = await findTyped(userId, p, account?.id, batchSeen);
  if (typed) { batchSeen.add(`typed:${typed.id}`); return { status: "duplicate", reason: "You already added this by hand", parsed: p, hash, fp, category, account: accountLabel, duplicateOfId: typed.id, typed: true }; }
  return { status: "new", parsed: p, hash, fp, category, account: accountLabel };
}

/** Identity of a purchase within one paste: same fingerprint, time and balance afterwards. */
const batchKey = (fp: string, p: ParsedSms) => `${fp}|${p.time ?? ""}|${p.balanceMinor ?? ""}|${p.ref ?? ""}`;

export async function previewMessages(userId: number, msgs: IncomingSms[], mayAsk = false): Promise<PreviewItem[]> {
  const smart = await smartReads(userId, msgs, mayAsk);
  return reads.run(new Map(), async () => {
    const [hashRows, fpRows] = await Promise.all([
      all<{ h: string }>("SELECT sms_hash h FROM transactions WHERE user_id = ? AND sms_hash IS NOT NULL UNION ALL SELECT sms_hash FROM seen_sms WHERE user_id = ?", userId, userId),
      all<any>("SELECT id, time, raw_sms, fingerprint FROM transactions WHERE user_id = ?", userId),
    ]);
    const known: Known = { hashes: new Set(hashRows.map((r) => r.h)), fps: new Map() };
    for (const r of fpRows) { const l = known.fps.get(r.fingerprint); if (l) l.push(r); else known.fps.set(r.fingerprint, [r]); }
    const seen = new Set<string>();
    const out: PreviewItem[] = [];
    for (const m of msgs) {
      const { hash, fp, ...item } = await evaluate(userId, m, seen, known, smart);
      seen.add(hash);
      if (fp && item.status === "new") seen.add(batchKey(fp, item.parsed));
      out.push(item);
    }
    return out;
  });
}

export async function importMessages(userId: number, msgs: IncomingSms[], source: "sms" | "ingest" = "sms") {
  const smart = await smartReads(userId, msgs, true); // may wait for the model, so not inside the transaction below
  return await tx(async () => {
    const seen = new Set<string>();
    const items: PreviewItem[] = [];
    for (const m of msgs) {
      const { hash, fp, ...item } = await evaluate(userId, m, seen, undefined, smart);
      seen.add(hash);
      const p = item.parsed;
      if (item.status === "balance") {
        item.balanceUpdated = await applyBalance(await ensureAccount(userId, p), p);
        await run("INSERT INTO seen_sms(user_id, sms_hash, class, created_at) VALUES (?,?,?,?) ON CONFLICT DO NOTHING", userId, hash, "balance", now());
      } else if (item.typed) {
        await run("UPDATE transactions SET sms_hash = ?, raw_sms = ?, updated_at = ? WHERE id = ? AND user_id = ?", hash, p.raw, now(), item.duplicateOfId!, userId);
        item.balanceUpdated = await applyBalance(await ensureAccount(userId, p), p);
      } else if (item.status === "new") {
        seen.add(batchKey(fp!, p));
        const account = await ensureAccount(userId, p);
        const key = p.merchant?.key ?? merchantKey(p.rawMerchant ?? "");
        const cat = p.type === "income" ? undefined : await resolveCategory(userId, key, p.merchant?.category ?? "uncategorised");
        const wallet = p.type === "transfer" && p.merchant?.wallet ? await ensureWallet(userId, p.merchant.wallet, p.currency!) : undefined;
        const t = now();
        item.transactionId = await insert(
          `INSERT INTO transactions(user_id,account_id,transfer_account_id,type,amount_minor,currency,date,time,tz,date_inferred,merchant,merchant_key,
             raw_descriptor,category_id,subcategory,payment_method,source,sms_hash,fingerprint,raw_sms,needs_review,created_at,updated_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
          userId, account?.id ?? null, wallet?.id ?? null, p.type!, p.amountMinor!, p.currency!, p.date!, p.time ?? null, p.tz ?? null, p.dateInferred ? 1 : 0,
          p.merchant?.name ?? "Unknown merchant", key, p.rawMerchant ?? null, cat?.id ?? null, cat?.learned ? null : p.merchant?.subcategory ?? null,
          p.paymentMethod ?? null, source, hash, fp!, p.raw, p.needsReview && !cat?.learned ? 1 : 0, t, t);
        await moveCash(userId, { type: p.type!, amount_minor: p.amountMinor!, currency: p.currency!, date: p.date!, account_id: account?.id ?? null, transfer_account_id: wallet?.id ?? null, created_at: t }, 1);
        item.balanceUpdated = await applyBalance(account, p);
        item.account = account?.name ?? item.account;
      }
      items.push(item);
    }
    if (items.some((i) => i.status === "new")) await shareNewOnes(userId);
    const recategorised = await rematchUncategorised(userId);
    const count = (s: ItemStatus) => items.filter((i) => i.status === s).length;
    return { items, imported: count("new"), duplicates: count("duplicate"), ignored: count("ignored"), balances: count("balance"), recategorised };
  });
}

/**
 * Re-read earlier bank-message transactions that were left uncategorised, with the current parser and
 * merchant dictionary (e.g. "SEVEN" from before hyphenated names were understood is now 7-Eleven).
 * Only touches rows still uncategorised and never corrected by the user; returns how many it fixed.
 */
export async function rematchUncategorised(userId: number): Promise<number> {
  const rows = await all<any>(
    `SELECT t.id, t.raw_sms, t.account_id, t.type FROM transactions t JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ? AND c.key = 'uncategorised' AND t.raw_sms IS NOT NULL AND t.needs_review = 1`, userId);
  let fixed = 0;
  for (const row of rows) {
    const p = parseSms(row.raw_sms);
    if (p.class !== "transaction" || !p.merchant?.known || p.type !== row.type) continue;
    const cat = await resolveCategory(userId, p.merchant.key, p.merchant.category);
    const fp = fingerprint({ last4: p.last4, accountId: row.account_id, amountMinor: p.amountMinor!, currency: p.currency!, date: p.date!, merchantKey: p.merchant.key, type: p.type! });
    await run("UPDATE transactions SET merchant=?, merchant_key=?, raw_descriptor=?, category_id=?, subcategory=?, fingerprint=?, needs_review=0, updated_at=? WHERE id=? AND user_id=?",
      p.merchant.name, p.merchant.key, p.rawMerchant ?? null, cat.id, cat.learned ? null : p.merchant.subcategory ?? null, fp, now(), row.id, userId);
    fixed++;
  }
  return fixed;
}
