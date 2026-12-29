/**
 * Bank SMS understanding. Pure functions, no I/O: classify a message, then extract
 * amount, currency, date, time, merchant, payment instrument, last four digits,
 * direction and any stated balance.
 */
import { toMinor } from "./money.js";
import { identifyMerchant, type MerchantMatch } from "./merchants.js";

export type SmsClass = "transaction" | "balance" | "otp" | "promo" | "failed" | "reminder" | "unknown";
export type TxnType = "expense" | "income" | "refund" | "transfer";

export interface ParsedSms {
  raw: string;
  class: SmsClass;
  /** Why a message was ignored, in plain words. */
  reason?: string;
  type?: TxnType;
  amountMinor?: number;
  currency?: string;
  date?: string; // YYYY-MM-DD as stated by the bank
  time?: string; // HH:MM:SS as stated by the bank
  tz?: string; // e.g. IST — the zone the bank stamped, not converted
  dateInferred?: boolean;
  bank?: string;
  instrument?: string; // "Forex Prepaid Card", "Card", "UPI", "Account"…
  last4?: string;
  paymentMethod?: string;
  rawMerchant?: string;
  merchant?: MerchantMatch;
  balanceMinor?: number;
  balanceCurrency?: string;
  /** 0–1: how many of the expected fields were found. */
  confidence?: number;
  /** The bank's own number for this payment: two payments never share one. */
  ref?: string;
  /** Every bank the message names; `bank` is the likeliest sender. */
  banks?: string[];
  /** A payment that failed and whose money came back. */
  reversed?: boolean;
  needsReview?: boolean;
  /** Read by the AI, or from a wording it read before (server/services/smart.ts). */
  smart?: boolean;
}

const CCY_WORD = "INR|JPY|USD|EUR|GBP|SGD|AED|AUD|CAD|CNY|KRW|THB|HKD|CHF|MYR|IDR|VND|NZD";
const SYMBOLS: Record<string, string> = { "₹": "INR", "¥": "JPY", "$": "USD", "€": "EUR", "£": "GBP", "रु": "INR", "रु.": "INR" };
const AMOUNT_RE = new RegExp(
  `(?:\\b(${CCY_WORD}|Rs[.:]?|INR[.:])|([₹¥$€£]|रु\\.?))\\s*([0-9][0-9,]*(?:\\.[0-9]{1,3})?)|\\b([0-9][0-9,]*(?:\\.[0-9]{1,3})?)\\s*((?:${CCY_WORD})\\b(?!\\s*\\d)|円)`,
  "gi",
);

const BANKS: [RegExp, string][] = [
  [/\bicici\b/i, "ICICI Bank"], [/\baxis\b/i, "Axis Bank"], [/\bhdfc\b/i, "HDFC Bank"],
  [/\b(sbi|state bank)\b/i, "State Bank of India"], [/\bkotak\b/i, "Kotak Mahindra Bank"],
  [/\bidfc\b/i, "IDFC FIRST Bank"], [/\byes bank\b/i, "YES Bank"], [/\bindusind\b/i, "IndusInd Bank"],
  [/\bhsbc\b/i, "HSBC"], [/\bciti\b/i, "Citi"], [/\b(amex|american express)\b/i, "American Express"],
  [/\bniyo\b/i, "Niyo"], [/\bwise\b/i, "Wise"], [/\brevolut\b/i, "Revolut"], [/\bpnb\b/i, "Punjab National Bank"],
  [/\b(bob|bank of baroda)\b/i, "Bank of Baroda"], [/\bcanara\b/i, "Canara Bank"], [/\bfederal bank\b/i, "Federal Bank"],
  [/\bunion bank\b/i, "Union Bank of India"], [/\b(boi|(?<!(?:state|union|central|reserve) )bank of india)\b/i, "Bank of India"],
  [/\bcentral bank\b/i, "Central Bank of India"], [/\b(iob|indian overseas)\b/i, "Indian Overseas Bank"], [/\bsouth indian bank\b/i, "South Indian Bank"],
  [/\b(?<!south )indian bank\b/i, "Indian Bank"], [/\bau (?:small finance )?bank\b/i, "AU Small Finance Bank"], [/\buco\b/i, "UCO Bank"], [/\bidbi\b/i, "IDBI Bank"], [/\bbandhan\b/i, "Bandhan Bank"],
  [/\brbl\b/i, "RBL Bank"], [/\bsmbc\b/i, "SMBC"], [/\bmufg\b/i, "MUFG"], [/\bmizuho\b/i, "Mizuho"],
];

const MONTHS: Record<string, number> = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

const pad = (n: number) => String(n).padStart(2, "0");
const year4 = (y: string) => (y.length === 2 ? 2000 + Number(y) : Number(y));
function validDate(y: number, m: number, d: number): string | null {
  if (m < 1 || m > 12 || d < 1 || d > 31) return null;
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCDate() === d ? `${y}-${pad(m)}-${pad(d)}` : null;
}

/** Indian and Japanese bank alerts are day-first; ISO dates are also accepted. */
export function findDate(text: string, near?: string): { date: string; index: number } | null {
  let m = text.match(/\b(\d{1,2})[-\s/]([A-Za-z]{3})[a-z]*[-\s/,]+(\d{4}|\d{2})\b/);
  if (m && MONTHS[m[2].toLowerCase()]) {
    const d = validDate(year4(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
    if (d) return { date: d, index: m.index! };
  }
  m = text.match(/\b(\d{1,2})([A-Za-z]{3})(\d{4}|\d{2})\b/); // 05Oct26
  if (m && MONTHS[m[2].toLowerCase()]) {
    const d = validDate(year4(m[3]), MONTHS[m[2].toLowerCase()], Number(m[1]));
    if (d) return { date: d, index: m.index! };
  }
  m = text.match(/\b([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})\b/); // Dec 12, 2026
  if (m && MONTHS[m[1].toLowerCase()]) {
    const d = validDate(Number(m[3]), MONTHS[m[1].toLowerCase()], Number(m[2]));
    if (d) return { date: d, index: m.index! };
  }
  m = text.match(/(?<!\d)(\d{4})[-/年:](\d{1,2})[-/月:](\d{1,2})(?!\d)/);
  if (m) {
    const d = validDate(Number(m[1]), Number(m[2]), Number(m[3]));
    if (d) return { date: d, index: m.index! };
  }
  m = text.match(/(?<!\d)(\d{1,2})月(\d{1,2})日/); // no year: the latest such day, seen from when it came
  if (m && near) {
    const y = Number(near.slice(0, 4)), d = validDate(y, Number(m[1]), Number(m[2]));
    if (d) return { date: d > near && Date.parse(d) - Date.parse(near) > 7 * 864e5 ? validDate(y - 1, Number(m[1]), Number(m[2])) ?? d : d, index: m.index! };
  }
  m = text.match(/\b(\d{1,2})[-/.](\d{1,2})[-/.](\d{4}|\d{2})\b/);
  if (m) {
    const d = validDate(year4(m[3]), Number(m[2]), Number(m[1]));
    if (d) return { date: d, index: m.index! };
  }
  return null;
}

function findTime(text: string): { time: string; tz?: string } | null {
  const m = text.match(/\b(\d{1,2}):(\d{2})(?::(\d{2}))?\s*(AM|PM)?\s*(IST|JST|UTC|GMT|SGT|HKT)?\b/i);
  if (!m) return null;
  let h = Number(m[1]);
  const ap = m[4]?.toUpperCase();
  if (ap === "PM" && h < 12) h += 12;
  if (ap === "AM" && h === 12) h = 0;
  if (h > 23 || Number(m[2]) > 59) return null;
  return { time: `${pad(h)}:${m[2]}:${m[3] ?? "00"}`, tz: m[5]?.toUpperCase() };
}

/** A card number is never kept whole: only its last four digits. */
export function maskCards(text: string): string {
  return text.replace(/(?<![\dXx*])\d(?:[ -]?\d){12,18}(?![\d])/g, (m) => {
    const d = m.replace(/\D/g, "");
    let sum = 0; for (let i = 0; i < d.length; i++) { let n = Number(d[d.length - 1 - i]); if (i % 2) { n *= 2; if (n > 9) n -= 9; } sum += n; }
    const grouped = /^\d{4}[ -]\d{4}[ -]\d{4}[ -]\d{1,7}$|^\d{4}[ -]\d{6}[ -]\d{5}$/.test(m);
    return grouped || sum % 10 === 0 ? "X".repeat(d.length - 4) + d.slice(-4) : m;
  });
}

interface Amount { minor: number; currency: string; index: number; end: number }
function findAmounts(text: string): Amount[] {
  const out: Amount[] = [];
  for (const m of text.matchAll(AMOUNT_RE)) {
    const word = m[1] ?? m[5];
    const currency = m[2] ? SYMBOLS[m[2]] : word === "円" ? "JPY" : /^(rs|inr)/i.test(word) ? "INR" : word.toUpperCase();
    const num = m[3] ?? m[4];
    // Skip things that only look like amounts: bare 4-digit card tails are handled elsewhere.
    const minor = toMinor(num.replace(/,$/, ""), currency);
    if (minor === null) continue;
    out.push({ minor, currency, index: m.index!, end: m.index! + m[0].length });
  }
  // State Bank's UPI alerts name no currency: "A/C X1234 debited by 120.0 on date 05Oct26".
  if (!out.length) {
    const m = text.match(/\b(?:debited|credited)\s+(?:by|with|for)\s+(\d[\d,]*(?:\.\d{1,2})?)\b/i);
    const minor = m && toMinor(m[1], "INR");
    if (m && minor) out.push({ minor, currency: "INR", index: m.index!, end: m.index! + m[0].length });
  }
  return out;
}

const OTP_RE = /\b(otp|one[\s-]?time\s*pass(word|code)|verification code|security code|passcode)\b|\bdo not share\b.*\b(code|otp)\b|\b(never|don'?t) share (this|the) (code|pin)\b|\buse \d{4,8} (to|for)\b|\b\d{4,8} is (the|your)\b.{0,30}\b(code|pin|password)\b|認証コード|認証番号|確認コード|ワンタイムパスワード|暗証番号|ओटीपी/i;
/** "Never share your OTP or CVV with anyone" closes many real alerts; it isn't a passcode unless it holds one. */
const SAFETY_LINE = /\b(?:never|do not|don'?t)\s+(?:ever\s+)?(?:share|disclose)\s+(?:your\s+)?(?:otp|cvv|pin|password)\b[^.\d]*(?:\.|$)/gi;
const FAILED_RE = /\b(declined|failed|unsuccessful|could not be processed|not processed|was not completed|has been blocked|is blocked|not (?:been )?(?:successful|completed|approved|authori[sz]ed)|could(?: not|n'?t) (?:be )?(?:process|complete|authori[sz]e|approve)(?:ed|d)?|unable to (?:process|complete)|(?:has been|was|is|been) (?:rejected|cancelled|canceled)|insufficient (?:funds|balance)|no money (?:was|has been) debited)\b|承認され(?:ません|なか)|ご?利用(?:いただけません|できません)|否決/i;
const BACK_RE = /\b(?:reversed|refunded|credited back|will be (?:reversed|refunded|credited))\b/i;
/** A cheque that came back: no money moved, unless the message says the sum was taken out again. */
const CHEQUE_BACK_RE = /\b(?:cheque|chq|check)\b.{0,120}\b(?:returned|bounced|dishonou?red)\b|\b(?:returned|bounced|dishonou?red)\s+(?:cheque|chq)\b/i;
const REMINDER_RE = /\b(is due|due on|due date|payment due|will be (auto[\s-]?)?(debited|deducted|charged)|minimum (amount )?due|bill (of|for).*generated|statement (is|for).*(ready|generated)|requested|received a (?:new )?(?:payment|money|collect) request)\b/i;
/** What hasn't happened yet: "will be debited on the 14th", "on approving, Rs 500 will be debited". */
const FUTURE_RE = /\bwill (?:also |now )?be (?:auto[\s-]?)?(?:debited|deducted|charged|credited)\b/gi;
/** Promises of money, not money: loans, prizes, games. */
const LURE_RE = /\b(?:can|could|may) be credited\b|\bclaim (?:now|it|your)\b|\bto claim\b|\b(?:lottery|lucky draw|jackpot|prize money)\b/i;
/** A card bill being paid: money moved between your own accounts. */
const CARD_PAID_RE = /\bpayment\b.{0,60}\breceived\b.{0,50}\bcard\b(?!\s+bill)/i;
const WALLET_ADD_RE = /\badded to (?:your |ur )?([A-Za-z ]{0,20}?wallet)\b/i;
const PROMO_RE = /\b(offer|cashback up to|discount|pre[\s-]?approved|apply now|limited period|t&c|t & c|click here|upgrade (now|to)|win|voucher|reward points? (worth|of)|emi (at|starting)|loan (of|up ?to)|get up ?to|congratulations|exclusive)\b|https?:\/\/|\bbit\.ly\b/i;
const DEBIT_RE = /\b(debited|spent|purchase|paid|payment of|withdrawn|withdrawal|has been made|txn of|transaction of|charged|deducted|used (for|at)|sent|transacted)\b|\bdr\.?\s+from\b|\bkat (?:gaya|gaye|gayi|liye)\b|डेबिट|\busing\s+(?:your\s+)?[\w\s.]{0,40}?\bcard\b/i;
const CREDIT_RE = /\b(credited|received|deposited|refund(ed)?|reversal|reversed|cashback (of|credited))\b|\badded to (?:your |ur )?[A-Za-z ]{0,20}wallet\b|\bjama (?:hua|hue|ho|kiya|kiye)\b|क्रेडिट|जमा/i;
/** Someone paid the person: "You have received a payment of", "Asha paid you", "Payment of Rs 999 received from Asha". */
const PAID_ME_RE = /\bpaid (?:to )?you\b|\byou(?:'ve| have)? received\b|^received (?:a )?payment of\b|\bpayment of\b.{0,30}\breceived from (?!you\b)|\breceived\b.{0,60}\bfor business\b/i;
/** A company thanking the person for paying it: money out. */
const PAID_THEM_RE = /\bwe(?:'ve| have)? received\b|\breceived (?:your|ur) payment\b|\byour payment\b|\breceived from you\b|\b(?:for|towards) your\b/i;
const REFUND_RE = /\b(refund(ed)?|reversal|reversed|chargeback)\b|返金|取消/i;
const JA_SPEND = /ご?利用(?:金額|日|先|のお知らせ|内容)|カード利用|お?支払い?(?:金額|先)|カードご利用|引き?落とし/;
const JA_IN = /入金|返金|取消/;
const REF_RE = /\b(?:ref(?:erence)?|refno|rrn|utr|txn|transaction)\s*(?:no|number|id)?\s*[.:#-]*\s*(?:is\s+)?([A-Z]{0,4}\d{6,})\b|\bUPI[:/](?:(?:P2[AMV]|DR|CR)\/)?(\d{6,})\b/i;
const BALANCE_RE = /\b(avl\.?|avbl\.?|available|current|closing|total|net)?(?:\s*\b|(?<=avl))bal(ance)?\b|उपलब्ध शेष/i;
/** Axis-style compact alert: "JPY 500 Axis Bank Card no. XX3390 03-10-26 17:03:00 IST UBER *TRIP". */
const COMPACT_RE = /card\s*no\.?\s*[Xx*]*\d{4}\s+\d{1,2}[-/]\d{1,2}[-/]\d{2,4}\s+\d{1,2}:\d{2}(?::\d{2})?\s*(?:[A-Z]{3})?\s+(.+)$/i;

function findLast4(whole: string): string | undefined {
  // "EMI for Loan XX7001 debited from A/c XX4321": the account, not the loan.
  const text = whole.replace(/\bloan\s*(?:a\/c|acct?|account)?\s*(?:no\.?\s*)?[Xx*]*\d{3,}/gi, " ");
  const amex = /\bamex|american express/i.test(text) && text.match(/[*Xx]\s?\d(\d{4})(?!\d)/); // Amex shows five
  if (amex) return amex[1];
  const m = text.match(/(?:[Xx*]{1,}[-\s]?|\bending(?:\s+(?:in|with))?\s+|\bcard\s*(?:no\.?\s*)?|\ba\/c\s*(?:no\.?\s*|\.{2,}\s*)?|下\s*4\s*[桁けた]+\s*[:：が]?\s*|末尾\s*[:：]?\s*)(\d{4})(?!\d)/i)
    ?? text.match(/\b(?:acct?|a\/c|account|card)\s*(?:no\.?\s*)?[Xx*]+(\d{3})\b/i); // ICICI shows three
  return m?.[1];
}

function findInstrument(text: string): string | undefined {
  if (/forex\s+prepaid\s+card/i.test(text)) return "Forex Prepaid Card";
  if (/credit\s+card/i.test(text)) return "Credit Card";
  if (/debit\s+card/i.test(text)) return "Debit Card";
  if (/prepaid\s+card/i.test(text)) return "Prepaid Card";
  if (/デビット/.test(text)) return "Debit Card";
  if (/\bcard\b|カード/i.test(text)) return "Card";
  if (/\b(upi|vpa)\b/i.test(text)) return "UPI";
  if (/\b(neft|imps|rtgs)\b/i.test(text)) return "Bank transfer";
  if (/\b(a\/c|acct?|account)\b/i.test(text)) return "Account";
  return undefined;
}

const STOP = String.raw`(?=\s+on\s+\d|\s+dated\b|\s+at\s+\d|\s*[;(]|\.(?:\s|$)|\s+\.|\s+via\b|\s+using\b|\s+(?:has|have|was|is|could)\b|\s+(?:on|from|with|to|in|into)\s+(?:your\s+)?(?:[\w.]+\s+){0,4}?(?:card|a\/c|acct?|account|wallet)\b|\s+successfully\b|\s+credited\b|\s+not you\b|\s+ref(?:no)?\b|\s+upi\b|\s+avl\b|\s+avbl\b|\s+available\b|\s+bal\b|\s+txn\b|\s+-\s+|$)`;
function cleanMerchant(s: string | undefined): string | undefined {
  if (!s) return undefined;
  let t = s.replace(/\s+/g, " ").replace(/^[\s:,-]+|[\s:,.-]+$/g, "").replace(/^UPI\s*Auto-?Pay\s+for\s+/i, "").replace(/^IND\*/i, "").trim();
  // A UPI address is a name with a bank behind it: "mohan.dairy@ybl" is Mohan Dairy. A bare phone number names nobody.
  const upi = t.match(/^([\w.-]+)@[a-z][\w.]*$/i);
  if (upi) { t = upi[1].replace(/[._-]+/g, " ").trim(); if (!/[a-z]{3}/i.test(t)) return undefined; }
  if (!t || t.length > 60) return undefined;
  if (/^(?:rs|inr|jpy|usd|eur|[₹¥$€£])[.:]?\s*(?:\d|$)/i.test(t)) return undefined; // an amount, not a shop
  if (/^(?:if|not)\b|^\d{6,}\b|^(?:upi|neft|imps|rtgs|mob bk|mobile banking|net ?banking)$/i.test(t)) return undefined;
  if (/^(your|ur|a\/c|acct?|account|card|bank|the bank|\d+$)/i.test(t)) return undefined;
  // "transacted at POS": the bank named the terminal, not the shop.
  if (/^(pos|pos txn|pos terminal|merchant|online|e-?com(merce)?)$/i.test(t)) return undefined;
  return t;
}

function findMerchant(text: string, isCredit: boolean): string | undefined {
  const compact = text.match(COMPACT_RE);
  if (compact) return cleanMerchant(compact[1].replace(/\b(avl|avbl|available)\b.*$/i, ""));
  const label = text.match(/(?:ご?利用先|ご?利用場所|利用店名|ご?利用店舗|加盟店名?|お?支払い?先|内容|摘要)\s*[:：]?\s*(.+?)(?=\s*[■◇◆●※【]|\s+・|・(?=ご?利用|金額|日時)|\s+(?:ご?利用|金額|日時|カード)|$)/);
  if (label) return cleanMerchant(label[1]);
  // "2026/12/22 12:10 ひまわり食堂 ¥950": what stands between the date and the amount.
  if (/[ぁ-んァ-ヶ一-龠]/.test(text)) {
    const line = text.match(/\d{4}[/年]\d{1,2}[/月]\d{1,2}日?(?:\s+\d{1,2}:\d{2})?\s+(\D.*?)\s+(?:[¥]\s*\d|JPY\s*\d|\d[\d,]*\s*円)/i);
    const m = cleanMerchant(line?.[1]); if (m) return m;
  }
  const payer = isCredit && text.match(/^(?:.*?[:.!]\s+)?([\p{L}][\p{L} .']{1,38}?)\s+(?:has\s+)?paid (?:to )?you\b/iu);
  if (payer) { const m = cleanMerchant(payer[1]); if (m) return m; }
  // "received from Asha for order 12": who paid, without what it was for.
  const sender = isCredit && text.match(/\breceived from\s+(?!a\/c|acct|account|your|ur)([\p{L}][\p{L} .']{0,38}?)\s+(?:for|towards)\b/iu);
  if (sender) { const m = cleanMerchant(sender[1]); if (m) return m; }
  const tries: RegExp[] = [
    /\bUPI\/(?:P2[AMV]|DR|CR)\/\d+\/(.+?)(?=\s+not you\b|\s+-\s|[/.;]|$)/i,
    /;\s*([^;]+?)\s+credited\b/i,
    /\b(?:NEFT|RTGS|IMPS)\s*Cr[-:]\s*[A-Z0-9]+-(.+?)(?=-|\.|$)/i,
    new RegExp(String.raw`\bon\s+\d{1,2}[-/ ]\w{2,9}[-/ ]\d{2,4}\s+(?:on|at)\s+(?!\d)(.+?)${STOP}`, "i"),
    /\s@\s*(?:UPI_)?([A-Z].*?)(?=\s+\d{1,2}[-/]|\s+(?:on|avl)\b|\.|$)/i,
    /\b(?:towards|for)\s+((?:(?!\b(?:towards|for|on)\b)[A-Za-z .])*?\bcharges?)\b/i,
    /\bfor (?:your )?((?:(?!\bfor\b)[\w .&-])+?) bill\b/i,
    new RegExp(String.raw`\bat\s+(?!\d)(.+?)${STOP}`, "i"),
    new RegExp(String.raw`\binfo[:\s-]+(.+?)(?=[.;]|$)`, "i"),
    isCredit
      ? new RegExp(String.raw`\b(?:from|by)\s+(?:vpa\s+)?(?!a\/c|acct|account|your|ur)(.+?)${STOP}`, "i")
      : new RegExp(String.raw`\b(?:to|towards|for)\s+(?:vpa\s+)?(?!a\/c|acct|account|your|ur)(.+?)${STOP}`, "i"),
  ];
  for (const re of tries) {
    for (const x of text.matchAll(new RegExp(re.source, "gi"))) { const m = cleanMerchant(x[1]); if (m) return m; }
  }
  return undefined;
}

/** What the rules can say of a message they don't understand as a whole: when, which card, which bank. */
export function facts(raw: string, near?: string) {
  const d = findDate(raw, near), t = findTime(raw), last4 = findLast4(raw), instrument = findInstrument(raw);
  const banks = BANKS.filter(([re]) => re.test(raw)).map(([, name]) => name), bank = banks[0] as string | undefined;
  return { date: d?.date ?? near, time: t?.time, tz: t?.tz, dateInferred: !d, last4, instrument, bank, banks, paymentMethod: [bank, instrument, last4 ? `••${last4}` : undefined].filter(Boolean).join(" ") || undefined };
}

export function normaliseSms(text: string): string {
  return text.replace(/\s+/g, " ").trim();
}

/**
 * @param fallbackDate date the message was received (YYYY-MM-DD), used only when the
 *   message states no date; the result is then flagged `dateInferred`.
 */
export function parseSms(input: string, fallbackDate?: string, reversal = false): ParsedSms {
  const kept = maskCards(normaliseSms(input));
  // Full-width digits and signs (１，２００円) read like ordinary ones; what's stored stays as it came.
  const raw = /[\u3000-\u30ff\u4e00-\u9fff\uff00-\uffef]/.test(kept) ? normaliseSms(kept.normalize("NFKC")) : kept;
  const out: ParsedSms = { raw: kept, class: "unknown" };
  if (!raw) return { ...out, reason: "Empty message" };

  if (OTP_RE.test(raw.replace(SAFETY_LINE, " "))) return { ...out, class: "otp", reason: "One-time passcode" };

  const amounts = findAmounts(raw);
  const balMatch = raw.match(BALANCE_RE);
  const balIndex = balMatch ? balMatch.index! : -1;
  const txnAmount = amounts.find((a) => balIndex < 0 || a.index < balIndex);
  const balAmount = balIndex >= 0 ? amounts.find((a) => a.index > balIndex) : undefined;

  // Banks sign at the end ("- Kotak Bank"); otherwise the first one named is the sender.
  const named = BANKS.map(([re, name]) => ({ name, at: raw.search(re) })).filter((b) => b.at >= 0).sort((a, b) => a.at - b.at);
  const signed = raw.match(/[-–]\s*([A-Za-z ]{2,30})\.?$/)?.[1];
  const bank = (signed && BANKS.find(([re]) => re.test(signed))?.[1]) || named[0]?.name;
  const banks = named.map((b) => b.name);
  const r = raw.match(REF_RE), ref = r ? r[1] ?? r[2] : undefined;
  const last4 = findLast4(raw);
  const instrument = findInstrument(raw);
  const compact = COMPACT_RE.test(raw);
  const hasDebit = DEBIT_RE.test(raw) || JA_SPEND.test(raw) || (/カード下\s*4/.test(raw) && !!findMerchant(raw, false));
  const hasCredit = CREDIT_RE.test(raw) || JA_IN.test(raw);

  // A charge for it may come in the same message; only "debited" said of the sum itself makes it money out.
  if (CHEQUE_BACK_RE.test(raw) && !/\bdebited\b/i.test(raw.replace(/\b(?:charges?|fees?|penalty)\b[^.]*/gi, " "))) return { ...out, class: "failed", reason: "Cheque returned unpaid" };

  // Failed, and the money came back: read as a return, for the case where the charge was already recorded.
  if (FAILED_RE.test(raw) && !reversal) return { ...(BACK_RE.test(raw) && txnAmount ? { reversed: true } : {}), ...out, class: "failed", reason: "Declined or failed transaction" };

  if (LURE_RE.test(raw) && !/\b(?:debited|spent)\b/i.test(raw)) return { ...out, class: "promo", reason: "Promotional message" };

  const looksLikeTxn = !!txnAmount && (hasDebit || hasCredit || compact);
  if (!looksLikeTxn) {
    if (balAmount && (last4 || bank) && !PROMO_RE.test(raw)) {
      return {
        ...out, class: "balance", reason: "Balance notification — no transaction",
        bank, banks, last4, instrument, balanceMinor: balAmount.minor, balanceCurrency: balAmount.currency,
        date: findDate(raw)?.date,
      };
    }
    if (REMINDER_RE.test(raw)) return { ...out, class: "reminder", reason: "Reminder or upcoming payment" };
    if (PROMO_RE.test(raw)) return { ...out, class: "promo", reason: "Promotional message" };
    return { ...out, reason: "No transaction found" };
  }
  if (REMINDER_RE.test(raw) && !/\b(debited|credited|spent|has been made)\b|\bdr\.?\s+from\b/i.test(raw.replace(FUTURE_RE, " "))) {
    return { ...out, class: "reminder", reason: "Reminder or upcoming payment" };
  }

  // "debited from your a/c … credited to X" is a debit; credit only when no debit wording.
  const paidMe = PAID_ME_RE.test(raw) && !PAID_THEM_RE.test(raw) && !/\bdebited\b/i.test(raw);
  const isCredit = reversal || paidMe || JA_IN.test(raw) || hasCredit && !/\bdebited\b/i.test(raw) && !(hasDebit && !REFUND_RE.test(raw) && !/\bcredited\b/i.test(raw));
  const rawMerchant = findMerchant(raw, isCredit);
  let merchant = rawMerchant ? identifyMerchant(rawMerchant) : undefined;
  // "withdrawn at ATM", "cash withdrawal of …": cash taken out, whatever the terminal is called.
  if (!isCredit && (/\b(cash\s+withdrawal|withdrawn|withdrawal|atm\s+wdl|cash\s+wdl)\b/i.test(raw) || /\bATM\b/.test(raw)) && merchant?.wallet !== "Cash")
    merchant = identifyMerchant("CASH WITHDRAWAL");

  let type: TxnType = isCredit ? (reversal || REFUND_RE.test(raw) ? "refund" : "income") : "expense";
  if (!isCredit && merchant && merchant.kind !== "expense") type = "transfer";
  const wallet = raw.match(WALLET_ADD_RE)?.[1];
  if (CARD_PAID_RE.test(raw) || (!isCredit && /\b(?:to|towards|for)\s+(?:your\s+)?(?:[\w&]+\s+){0,3}credit\s+card\b(?!\s+(?:cafe|shop|store))/i.test(raw) && !/\b(?:spent|used)\b/i.test(raw))) { merchant = identifyMerchant("CARD PAYMENT"); type = "transfer"; }
  else if (wallet && !/\bcashback\b/i.test(raw)) { merchant = { ...identifyMerchant("WALLET TOP UP"), name: wallet.trim() }; type = "transfer"; }
  else if (/\bupi lite\b.{0,20}\b(?:top-?\s?up|load|added)\b/i.test(raw)) { merchant = identifyMerchant("UPI LITE"); type = "transfer"; }
  if (!isCredit && /\b(self|own)\s+(a\/c|account|transfer)\b/i.test(raw)) type = "transfer";

  const d = findDate(raw, fallbackDate);
  const t = findTime(raw);
  const date = d?.date ?? fallbackDate;

  const found = [txnAmount, date && !(!d), merchant, last4, bank].filter(Boolean).length;
  const paymentMethod = [bank, instrument, last4 ? `••${last4}` : undefined].filter(Boolean).join(" ") || undefined;

  return {
    raw: kept, class: "transaction", type, ref, banks,
    amountMinor: txnAmount!.minor, currency: txnAmount!.currency,
    date, time: t?.time, tz: t?.tz, dateInferred: !d,
    bank, instrument, last4, paymentMethod,
    rawMerchant, merchant,
    balanceMinor: balAmount?.minor, balanceCurrency: balAmount?.currency,
    confidence: found / 5,
    needsReview: !merchant || !merchant.known || !d,
  };
}

/**
 * Split pasted text into messages. Blank lines separate messages; without them, each line that states an
 * amount starts a new message and lines without one continue the message above. Axis puts the merchant on
 * its own line ("… 21:02:52 IST at" / "SEVEN-ELEVE."), which must stay with its message.
 */
/** Lines that carry on the message above them (balances, limits, "not you?" footers), never start one. */
const CONTINUATION = /^(avl|avail|available|bal(ance)?\b|limit\b|credit limit|current (bal|avail|outstanding)|total (due|outstanding)|outstanding|min(imum)? (amt|amount) due|not you|if not (you|done)|call\b|sms\b|to (report|block|dispute)|dial\b|reply\b|block\b|t&c|[-\u2013(.,:;*])/i;
/** How bank alerts begin, so a new one is spotted even on a line without an amount ("Spent", "Dear Customer"). */
const OPENER = /^(spent|txn|transaction|dear|your (a\/c|account|card)|alert|debited|credited|payment of|withdrawn)\b/i;
export function splitMessages(text: string): string[] {
  const t = text.replace(/\r\n?/g, "\n").trim();
  if (!t) return [];
  // A Japanese card notice runs over many lines, often with blank ones between: a new one begins at its next date of use.
  if (/ご?利用(?:日|先|金額)|カードご利用/.test(t)) {
    const out: string[] = [], starts = /ご?利用日|カードご利用\s*[:：]/, japanese = /[ぁ-んァ-ヶ一-龠]/;
    // Another bank's message in the same paste, in English: a sentence about money, never a line of the notice (a shop's name, a link).
    const english = (l: string) => !/利用|[ぁ-ん]{3}/.test(l) && (l.match(/[A-Za-z]{2,}/g)?.length ?? 0) >= 5 && (findAmounts(l).length > 0 || OPENER.test(l) || /\bOTP\b|passcode/i.test(l))
      && /\b(debited|credited|spent|withdr\w+|transfer\w*|received|deposit\w*|sent|paid|payment|purchase|using|a\/c|account|card|otp|passcode)\b/i.test(l);
    let gap = false, inEnglish = false;
    for (const line of t.split("\n").map((l) => l.trim())) {
      if (!line) { gap = true; continue; }
      const cur = out[out.length - 1], en = english(line) && !CONTINUATION.test(line);
      const begins = cur === undefined
        || (en && (!inEnglish || gap || findAmounts(cur).length > 0))
        || (inEnglish && (gap || (japanese.test(line) && /利用|【|カード/.test(line))))
        || (starts.test(line) && starts.test(cur)) || (OPENER.test(line) && findAmounts(cur).length > 0);
      if (begins) { out.push(line); inEnglish = en; } else out[out.length - 1] += " " + line;
      gap = false;
    }
    return out.map(normaliseSms);
  }
  if (/\n\s*\n/.test(t)) return t.split(/\n\s*\n+/).map(normaliseSms).filter(Boolean);
  // No blank lines: one message may still span several lines (banks send multi-line SMS, and a later
  // line can carry its own amount, e.g. "Avl Limit: INR 1,52,345.67"). A line starts a new message only
  // when the current one already has its amount and the line opens a message: it has an amount of its
  // own, or starts like a bank alert ("Spent", "Dear…"), and doesn't read as a continuation.
  const out: string[] = [];
  for (const raw of t.split("\n")) {
    const line = raw.trim();
    if (!line) continue;
    const cur = out[out.length - 1];
    const starts = cur !== undefined && findAmounts(cur.slice(0, 1000)).length > 0 && !CONTINUATION.test(line) && (findAmounts(line).length > 0 || OPENER.test(line));
    if (cur === undefined || starts) out.push(line); else out[out.length - 1] += " " + line;
  }
  return out.map(normaliseSms).filter(Boolean);
}

/** Read messages from an "SMS Backup & Restore" XML export, a JSON array or plain text. */
export function messagesFromFile(name: string, content: string): { text: string; date?: string }[] {
  const lower = name.toLowerCase();
  if (lower.endsWith(".xml") || /^\s*<\?xml|<smses/.test(content)) {
    const out: { text: string; date?: string }[] = [];
    for (const m of content.matchAll(/<sms\b[^>]*>/g)) {
      const body = m[0].match(/\bbody="([^"]*)"/)?.[1];
      const ms = m[0].match(/\bdate="(\d+)"/)?.[1];
      if (!body) continue;
      const text = body.replace(/&#10;/g, " ").replace(/&amp;/g, "&").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, "<").replace(/&gt;/g, ">");
      out.push({ text, date: ms && Number(ms) > 0 && Number(ms) < 4e12 ? new Date(Number(ms)).toISOString().slice(0, 10) : undefined });
    }
    return out;
  }
  if (lower.endsWith(".json") || /^\s*[[{]/.test(content)) {
    try {
      const data = JSON.parse(content);
      const arr: unknown[] = Array.isArray(data) ? data : data.messages ?? [];
      return arr
        .map((x) => (typeof x === "string" ? { text: x } : { text: String((x as any).body ?? (x as any).text ?? ""), date: (x as any).date }))
        .filter((x) => x.text);
    } catch { /* fall through to plain text */ }
  }
  return splitMessages(content).map((text) => ({ text }));
}

export const SAMPLE_MESSAGES = [
  "JPY 4,779.00 has been made using your ICICI Bank Forex Prepaid Card XX4821 at NITORI on 03-Oct-2026. Current available balance on your Forex Prepaid Card is JPY 42,756.00.",
  "JPY 500 Axis Bank Card no. XX3390 03-10-26 17:03:00 IST UBER *TRIP",
  "JPY 421 Axis Bank Card no. XX3390 04-10-26 17:02:40 IST FAMILYMART",
  "JPY 4000 Axis Bank Card no. XX3390 05-10-26 20:06:37 IST MOBILE SUICA",
];
