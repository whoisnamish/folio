/**
 * What a till receipt says, from its lines of text: the shop, what was paid, when, and how. Only rules, no AI.
 * The receipt's own sums are used as a check: what was handed over less the change, or the subtotal and the tax, must come to the
 * total. When nothing confirms it, `sure` is false and the other amounts are offered (`others`).
 */
import { findDate, maskCards } from "./sms.js";
import { CURRENCIES, decimals, toMinor } from "./money.js";
import { identifyMerchant } from "./merchants.js";

export interface Receipt {
  amount?: string; currency: string; sure: boolean; others: string[];
  shop?: string; date?: string; time?: string; paid?: "cash" | "card"; last4?: string;
  /** What kind of place it is: from the shop when Folio knows it, else from what was bought. */
  category?: string;
  /** What confirms the total, when it was cash. */
  proof?: { paid: string; change: string };
  /** Which line of the receipt each thing was found on. */
  at: { shop?: number; date?: number; amount?: number };
}

const TOTAL = /合\s*計|総\s*額|お?支払(?:い)?(?:合計|金額|額)|ご?請求(?:金)?額|お買(?:い)?上(?:げ)?(?:合計|金額|額|計)|領収(?:金)?額|\btotal\b|\bnet (?:amount|amt|payable)\b|\bamount (?:due|payable|paid)\b|\bbill (?:amount|amt)\b|\bto pay\b|\bbalance due\b/i;
const BEST = /総\s*合\s*計|お?支払|ご?請求|領収|grand|net|payable|to pay|amount due|amount paid|balance due/i;
const PART = /小\s*計|税|対象|点数|値引|割引|ポイント|\bsub\s*-?\s*total|\btax|gst\b|\bvat\b|\bqty\b|\bitems?\b|\bsav(?:ed|ings?)\b|\bdiscount|\bpoints?\b|\bquantity\b/i;
const GIVEN = /お?預(?:か)?り|現\s*金|\bcash\b|\btendered\b|\breceived\b/i, BACK = /お?釣り?|おつり|\bchange\b/i;
const WAY = /クレジット|カード|電子マネー|交通系|PayPay|QUICPay|Suica|\b(?:visa|master ?card|amex|jcb|rupay|debit|credit|upi|card|g ?pay|phonepe|paytm)\b/i;
const SUB = /小\s*計|\bsub\s*-?\s*total/i, TAX = /消費税|外税|\btax\b|gst\b|\bvat\b|\bround|\btip\b|\bservice\b/i, INCLUDED = /内\s*(?:消費)?税|税込|\bincl/i;
const JA = /[ぁ-んァ-ヶ一-龠]/;
/** Amounts in a line: not times, dates, percentages, telephone numbers, counts ("3点") or unit prices ("@380"). */
const SUM = /(?<![\d.,:/\-@#%*xX×]|[A-Za-z]\d*|@\s)(?:[¥₹$€£]|Rs\.?)?\s?(\d{1,3}(?:,\d{2,3})+(?:\.\d{1,2})?|\d+(?:\.\d{1,2})?)(?!\d|[.,:/\-]\d|\s?(?:%|点|個|名|円引|時|分|年|月|日|ml|g\b|kg\b|[xX×]\s?\d))/g;
const sums = (s: string) => [...s.replace(/\*(?=\d)/g, " ").matchAll(SUM)].map((m) => m[1]);
const alone = (s: string) => /^[^\p{L}]*$/u.test(s) && sums(s).length === 1;

/** Written the same way whichever keyboard, printer or reader it went through. */
const CODE = new RegExp(`(?<![A-Za-z])(${CURRENCIES.join("|")})(?=\\d)`, "g");
const plain = (s: string) => s.normalize("NFKC").replace(CODE, "$1 ").replace(/[≠₸⊔](?=\s?\d)/g, "₹").replace(/\\(?=\s?\d)/g, "¥").replace(/\s{2}[A-Za-z](?=\d[\d,]*\.\d{2}$)/, "  ₹")
  .replace(/(\d),\s(?=\d{3}(?!\d))/g, "$1,").replace(/(\d{4}[/.\-]\d{1,2}[/.\-]\d{2})(?=\d{1,2}:\d{2})/g, "$1 ").replace(/(日)(?=\d)/g, "$1 ").trim();

const NOT_SHOP = /領\s*収|レシート|明細|お買上|毎度|ありがとう|いらっしゃい|登録番号|取引|伝票|担当|責|レジ(?!ェ)|\breceipt\b|\binvoice\b|\bwelcome\b|\bthank|\bbill\b|\bgst|\bfssai\b|\bcin\b|\btin\b|\bdate\b|\btime\b|\btable\b|\border\b|\btoken\b|\bcashier\b|\bcopy\b|\bduplicate\b|\boriginal\b|\bcustomer\b|\bph(?:one)?\b|\btel\b|\bmob|電話|https?:|www\.|@/i;
const PLACE = /[都道府県].*[市区町村]|[市区町村].*\d|丁目|番地|〒|\b(?:road|rd|street|st|avenue|ave|nagar|floor|sector|marg|lane|highway|opp|near)\b.*|\b\d{6}\b/i;
const junk = (s: string) => s.replace(/[^\p{L}]/gu, "").length < 2 || NOT_SHOP.test(s) || !!findDate(s) || /\d{2,4}-\d{2,4}-\d{3,4}/.test(s);

export function parseReceipt(read: string[], near: string, base = "JPY", mine: string[] = []): Receipt {
  const L = read.map(plain), all = L.join("\n");
  const currency = currencyOf(all, base, mine), minor = (s: string) => toMinor(s, currency) ?? 0;
  const ok = (s: string) => minor(s) > 0 && (decimals(currency) > 0 || !s.includes("."));
  /** The sum that belongs to a line: its own last one, or the one that slipped onto the line below or above. */
  const of = (i: number) => sums(L[i]).filter(ok).pop() ?? (L[i + 1] && alone(L[i + 1]) ? sums(L[i + 1]).filter(ok)[0] : undefined) ?? (i && alone(L[i - 1]) ? sums(L[i - 1]).filter(ok)[0] : undefined);
  const where = (re: RegExp, not?: RegExp) => L.map((s, i) => (re.test(s) && !(not && not.test(s)) ? of(i) : undefined)).filter((x): x is string => !!x);

  const totals = L.flatMap((s, i) => { if (!TOTAL.test(s) || PART.test(s.replace(/\(?税込\)?|incl\S*(?: of)?(?: all)? tax\S*/gi, "")) || BACK.test(s)) return []; const v = of(i); return v ? [{ v, best: BEST.test(s) }] : []; });
  const given = where(GIVEN, BACK).map(minor), back = where(BACK).map(minor), sub = where(SUB).map(minor), tax = where(TAX, INCLUDED).filter((_, i) => i < 8).map(minor);
  /** The same sum on the line that says how it was paid: "UPI 3,043.00". */
  const paidBy = L.flatMap((s, i) => (WAY.test(s) && !TOTAL.test(s) ? [of(i)] : [])).filter((x): x is string => !!x).map(minor);
  const left = new Set(given.flatMap((g) => back.map((b) => g - b)).filter((n) => n > 0));
  const whole = sub.length ? sub.reduce((a, b) => a + b, 0) + tax.reduce((a, b) => a + b, 0) : 0;
  const near1 = (n: number) => !!whole && Math.abs(whole - n) <= 10 ** decimals(currency), fits = (v: string) => left.has(minor(v)) || near1(minor(v)) || sub.includes(minor(v)) || given.includes(minor(v)) || paidBy.includes(minor(v));

  // "Received" couldn't be read, but a sum on the paper is another one plus the change.
  if (!left.size) for (const b of back) for (const v of new Set(L.flatMap(sums).filter(ok).map(minor))) if (v !== b && L.flatMap(sums).some((x) => minor(x) === v + b)) left.add(v);

  const rank = (t: { v: string; best: boolean }) => (left.has(minor(t.v)) ? 8 : 0) + (near1(minor(t.v)) ? 4 : 0) + (t.best ? 2 : 0) + (given.includes(minor(t.v)) ? 1 : 0);
  const top = [...totals].sort((a, b) => rank(b) - rank(a) || minor(b.v) - minor(a.v))[0]?.v;
  const listed = [...new Set(L.filter((s) => !PLACE.test(s) && !/\d{2,4}-\d{2,4}-\d{3,4}|\bno\b|番号|gstin|fssai|\btel\b|電話/i.test(s) && !findDate(s)).flatMap(sums).filter(ok))];
  // No line says "total": what was handed over less the change, if that is on the paper; else the largest sum marked as money.
  const guess = top ?? listed.find((v) => left.has(minor(v))) ?? listed.filter((v) => !given.includes(minor(v)) || given.length < 2).sort((a, b) => minor(b) - minor(a)).find((v) => new RegExp(`(?:[¥₹$€£]|Rs\\.?)\\s?${v.replace(/\./g, "\\.")}|${v}\\s?円`).test(all));
  const g = given.find((x) => back.some((b) => x - b === minor(guess ?? ""))), sums1 = (n: number) => L.flatMap(sums).find((v) => minor(v) === n)!;
  const strip = (v: string) => v.replace(/,/g, "");
  const amount = guess && strip(guess);
  const others = listed.filter((v) => minor(v) !== minor(guess ?? "")).sort((a, b) => minor(b) - minor(a)).map(strip);

  const shop = shopOf(L), time = when(all, near, currency), holds = (s: string) => sums(s).some((v) => minor(v) === minor(guess!));
  // The line that says "total", when its amount stands on it; else wherever that amount is.
  const line = (f: (s: string) => boolean) => { const i = L.findIndex(f); return i < 0 ? undefined : i; };
  const amountAt = guess ? line((s) => TOTAL.test(s) && !PART.test(s) && holds(s)) ?? line(holds) : undefined, shopAt = shop.line;
  const dateAt = time.date ? line((s) => when(s, near, currency).date === time.date) : undefined;
  delete shop.line;
  return {
    amount, currency, sure: !!top && fits(top), others: [...new Set(others)].slice(0, 6),
    ...(g ? { proof: { paid: strip(sums1(g)), change: strip(sums1(g - minor(guess!))) } } : {}),
    at: { ...(shopAt !== undefined ? { shop: shopAt } : {}), ...(dateAt !== undefined ? { date: dateAt } : {}), ...(amountAt !== undefined ? { amount: amountAt } : {}) },
    ...shop, ...time, ...payment(all, given.length > 0 && back.length > 0),
  };
}

function currencyOf(all: string, base: string, mine: string[]): string {
  if (/¥|円/.test(all)) return JA.test(all) || !/[\u4e00-\u9fff]/.test(all) ? "JPY" : "CNY";
  if (/₹|\bRs\b|\bINR\b|GSTIN|\b[CS]GST\b|\bFSSAI\b/i.test(all)) return "INR";
  const said = CURRENCIES.find((c) => new RegExp(`\\b${c}\\b`).test(all)); if (said) return said;
  if (/€/.test(all)) return "EUR"; if (/£/.test(all)) return "GBP"; if (/₩|원/.test(all)) return "KRW"; if (/฿/.test(all)) return "THB";
  // A dollar sign is whichever dollar this person has.
  if (/\$/.test(all)) return [base, ...mine].find((c) => ["USD", "SGD", "AUD", "CAD", "HKD"].includes(c)) ?? "USD";
  return /[ぁ-んァ-ヶ]/.test(all) ? "JPY" : base;
}

function shopOf(L: string[]): Pick<Receipt, "shop" | "category"> & { line?: number } {
  const head = L.slice(0, 8);
  for (const s of head) { if (NOT_SHOP.test(s) && !JA.test(s)) continue; const m = identifyMerchant(s); if (m.known && m.match === "exact" && !junk(m.name)) return { shop: m.name, category: m.category, line: L.indexOf(s) }; }
  const line = head.find((s) => !junk(s) && !PLACE.test(s) && !sums(s).length) ?? head.find((s) => !junk(s) && !PLACE.test(s));
  if (!line) return {};
  // Two columns on one line are two things; a long run is a slogan.
  const shop = line.split(/\s{2,}/)[0].replace(/^[^\p{L}\p{N}]+|[^\p{L}\p{N}).!]+$/gu, "").slice(0, 60).trim();
  const own = identifyMerchant(shop); if (own.known) return { shop, category: own.category, line: L.indexOf(line) };
  const kinds = L.filter((s) => !NOT_SHOP.test(s) && !PLACE.test(s)).map((s) => identifyMerchant(s.replace(/[\d¥₹$€£.,*×@]+/g, " ").trim() || "-")).filter((m) => m.known && m.kind === "expense" && !m.match);
  return { shop, line: L.indexOf(line), ...(kinds[0] ? { category: kinds[0].category } : {}) };
}

const pad = (n: number) => String(n).padStart(2, "0");
const real = (y: number, m: number, d: number) => { const t = new Date(Date.UTC(y, m - 1, d)); return m >= 1 && m <= 12 && t.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : undefined; };
function when(all: string, near: string, currency: string): Pick<Receipt, "date" | "time"> {
  const year = Number(near.slice(0, 4)), late = new Date(Date.parse(near) + 864e5).toISOString().slice(0, 10), early = `${year - 2}${near.slice(4)}`;
  const fine = (d?: string | null) => (d && d <= late && d >= early ? d : undefined);
  const tries: (string | undefined)[] = [];
  let m = all.match(/(?:令和|\bR)\s?(\d{1,2})\s?[年.\/-]\s?(\d{1,2})\s?[月.\/-]\s?(\d{1,2})/); if (m) tries.push(real(2018 + +m[1], +m[2], +m[3]));
  m = all.match(/(?<!\d)(\d{4}|\d{2})\s?[年.\/-]\s?(\d{1,2})\s?[月.\/-]\s?(\d{1,2})(?!\d)/); if (m && (m[1].length === 4 || currency === "JPY")) tries.push(real(m[1].length === 4 ? +m[1] : 2000 + +m[1], +m[2], +m[3]));
  m = all.match(/(?<!\d)(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{4}|\d{2})(?!\d)/);
  if (m) { const y = m[3].length === 4 ? +m[3] : 2000 + +m[3], day = real(y, +m[2], +m[1]), us = real(y, +m[1], +m[2]); tries.push(...(currency === "USD" ? [us, day] : [day, us])); }
  tries.push(findDate(all, near)?.date);
  const date = tries.map(fine).find(Boolean), t = all.match(/(?<!\d|\d:)([01]?\d|2[0-3])\s?[:時]\s?([0-5]\d)(?:[:分]\s?[0-5]\d)?\s*([AaPp])?/);
  const h = t && (t[3] ? (+t[1] % 12) + (/p/i.test(t[3]) ? 12 : 0) : +t[1]);
  return { ...(date ? { date } : {}), ...(date && t && h !== null ? { time: `${pad(h!)}:${t[2]}` } : {}) };
}

function payment(all: string, change: boolean): Pick<Receipt, "paid" | "last4"> {
  const last4 = maskCards(all).match(/(?:[*xX•●＊]{2,}[\s-]?|\bending(?: in)? )(\d{4})(?!\d)/)?.[1];
  if (last4) return { paid: "card", last4 };
  if (WAY.test(all) && !change) return { paid: "card" };
  return change || /現\s*金|\bcash\b/i.test(all) ? { paid: "cash" } : {};
}
