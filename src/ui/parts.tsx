/** Small shared pieces of the reference look: amounts, flags, square sparklines, transaction rows. */
import { useMemo } from "react";
import type { Txn } from "../api.ts";
import { MASK, amountsHidden, fmtShort, formatMoney, slotColor } from "../format.ts";
import { decimals, fromMinor } from "../../shared/money.ts";
import { api } from "../api.ts";
import { Icon } from "./Icon.tsx";
import { useHidden, useLoad } from "./kit.tsx";
import { MerchantLogo } from "./MerchantLogo.tsx";
import { useApp } from "../ctx.ts";
import { SwipeRow } from "./SwipeRow.tsx";
import { canFile, deleteTxn, openCategory, openRowMenu } from "./txnActions.tsx";

export { MASK };

/** "$1,240.00" with the decimals greyed, as in the reference. `sign` prefixes +/−. */
export function Amt({ minor, ccy, hide = false, sign, className = "", roll }: { minor: number; ccy: string; hide?: boolean; sign?: "+" | "−"; className?: string; roll?: boolean }) {
  if (hide || amountsHidden()) return <span className={`amt ${className}`}>{MASK}</span>;
  const s = formatMoney(Math.abs(minor), ccy);
  if (roll) return <span className={`amt ${className}`}>{sign}<Odometer text={s} /></span>;
  // Only a real fractional part is greyed (¥77,618 has none; $579.02 does).
  const dp = decimals(ccy);
  const m = dp ? s.match(new RegExp(`^(.*?)([.,]\\d{${dp}})(\\D*)$`)) : null;
  return (
    <span className={`amt ${className}`}>
      {sign}{m ? <>{m[1]}<span className="dec">{m[2]}</span>{m[3]}</> : s}
    </span>
  );
}

/** Convert minor units between currencies at `rate` (1 from = rate to). */
export const convMinor = (minor: number, from: string, to: string, rate: number) => Math.round(fromMinor(minor, from) * rate * 10 ** decimals(to));

/** Live reference rates from a base currency, with the previous day's for a daily change. */
export function useRates(base: string) {
  const { data } = useLoad(() => api(`/fx/live?base=${base}&to=INR,USD,JPY,EUR,GBP&change=1`), [base]);
  return data as { base: string; date: string; rates: Record<string, number>; previous?: Record<string, number>; stale: boolean } | undefined;
}

const CURRENCY_NAMES: Record<string, string> = { JPY: "Japanese Yen", INR: "Indian Rupee", USD: "US Dollar", EUR: "Euro", GBP: "British Pound", SGD: "Singapore Dollar", AED: "UAE Dirham", AUD: "Australian Dollar", CAD: "Canadian Dollar", CNY: "Chinese Yuan", KRW: "Korean Won", THB: "Thai Baht", HKD: "Hong Kong Dollar", CHF: "Swiss Franc" };
export const currencyName = (c: string) => CURRENCY_NAMES[c] ?? c;

/** Round flag for a currency (drawn, not emoji, so it looks the same everywhere). */
export function Flag({ ccy, size }: { ccy: string; size?: number }) {
  const style = size ? { width: size, height: size } : undefined;
  const body = (() => {
    switch (ccy) {
      case "JPY": return <><rect width="40" height="40" fill="#fff" /><circle cx="20" cy="20" r="9" fill="#bc002d" /></>;
      case "INR": return <><rect width="40" height="14" fill="#ff9933" /><rect y="13.3" width="40" height="13.4" fill="#fff" /><rect y="26.7" width="40" height="13.3" fill="#138808" /><circle cx="20" cy="20" r="4.6" fill="none" stroke="#000080" strokeWidth="1.2" /><circle cx="20" cy="20" r="1" fill="#000080" /></>;
      case "USD": return <><rect width="40" height="40" fill="#fff" />{[0, 2, 4, 6, 8, 10, 12].map((i) => <rect key={i} y={i * 3.08} width="40" height="3.08" fill="#b22234" />)}<rect width="19" height="21.5" fill="#3c3b6e" />{Array.from({ length: 12 }, (_, i) => <circle key={i} cx={3 + (i % 4) * 4.4} cy={3.5 + Math.floor(i / 4) * 6} r="0.9" fill="#fff" />)}</>;
      case "EUR": return <><rect width="40" height="40" fill="#003399" />{Array.from({ length: 12 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return <circle key={i} cx={20 + Math.cos(a) * 10} cy={20 + Math.sin(a) * 10} r="1.4" fill="#ffcc00" />; })}</>;
      case "GBP": return <><rect width="40" height="40" fill="#012169" /><path d="M0 0L40 40M40 0L0 40" stroke="#fff" strokeWidth="7" /><path d="M0 0L40 40M40 0L0 40" stroke="#c8102e" strokeWidth="2.5" /><path d="M20 0v40M0 20h40" stroke="#fff" strokeWidth="11" /><path d="M20 0v40M0 20h40" stroke="#c8102e" strokeWidth="6" /></>;
      default: return <><rect width="40" height="40" fill="#dfe9ee" /><text x="20" y="25" textAnchor="middle" fontSize="12" fontWeight="700" fill="#17221f" fontFamily="var(--font)">{ccy}</text></>;
    }
  })();
  return <span className="flag" style={style} aria-hidden="true"><svg viewBox="0 0 40 40" preserveAspectRatio="xMidYMid slice">{body}</svg></span>;
}

/** Stepped square sparkline (stat tiles): one column per value, lit squares scale with it. */
export function Squares({ values, rows = 6, tone = "green" }: { values: number[]; rows?: number; tone?: "green" | "red" }) {
  const cols = useMemo(() => {
    const max = Math.max(1e-9, ...values.map((v) => Math.abs(v)));
    return values.map((v) => (v ? Math.max(1, Math.round((Math.abs(v) / max) * rows)) : 0));
  }, [values, rows]);
  const shade = (j: number, n: number) => {
    const f = n > 1 ? j / (n - 1) : 1; // lower squares lighter, top darker
    return tone === "red" ? (f > 0.75 ? "r4" : f > 0.45 ? "r3" : f > 0.2 ? "r2" : "r1") : (f > 0.8 ? "g5" : f > 0.55 ? "g4" : f > 0.3 ? "g3" : f > 0.12 ? "g2" : "g1");
  };
  return (
    <span className="squares" aria-hidden="true">
      {cols.map((n, i) => <span key={i}>{Array.from({ length: n }, (_, j) => <i key={j} className={shade(j, rows)} />)}</span>)}
    </span>
  );
}

/** Percentage badge (green up, red down). */
export function Delta({ pct, invert = false }: { pct: number | null | undefined; invert?: boolean }) {
  if (pct == null || !isFinite(pct)) return null;
  const good = invert ? pct <= 0 : pct >= 0;
  return <span className={`delta ${good ? "" : "neg"}`}>{pct >= 0 ? "+" : "−"}{Math.abs(pct).toFixed(1)}%</span>;
}

export function txnIcon(t: Txn) {
  if (t.type === "income") return "user";
  if (t.type === "refund") return "undo";
  if (t.type === "transfer") return "swap";
  return t.categoryIcon ?? "question";
}

/** A transaction row in the reference style: icon, merchant, account · date, amount, category. */
/** The transaction just saved, so its row can arrive with a moment of its own (peak-end). */
const added = { id: 0, at: 0 };
export function markAdded(id: number) { added.id = id; added.at = Date.now(); }
const justAdded = (id: number) => added.id === id && Date.now() - added.at < 6000;

/** A transaction's picture: the shop's logo, else the category's icon in its colour, else a shop. Never a question mark. */
export function TxnMark({ t, className = "ic", children }: { t: Txn; className?: string; children?: React.ReactNode }) {
  const ride = t.merchant === "Bus" ? "bus" : t.merchant === "Train" ? "train" : null, known = t.categoryKey && t.categoryKey !== "uncategorised";
  const tint = t.type === "income" || t.type === "refund" ? "var(--positive)" : ride ? "#3d8bff" : slotColor(t.categorySlot);
  return <MerchantLogo merchant={t.merchant} className={className} fallback={<span className={`${className} mark`} style={{ ["--tint" as any]: tint }}>{ride || t.type !== "expense" || known ? <Icon name={ride ?? txnIcon(t)} /> : t.merchant === "Expense" ? <Icon name="wallet" /> : <Icon name="shop" />}{children}</span>}>{children}</MerchantLogo>;
}

/** Tap opens it; swipe left deletes, swipe right changes the category, press and hold shows every action. `still` is a plain copy. */
export function TxRow({ t, onClick, hide = false, still = false, bare = false, own = false }: { t: Txn; onClick: () => void; hide?: boolean; still?: boolean; /** Under a heading that already says the day: only what, where and how much. */ bare?: boolean; /** On its own card's page, which needn't be said again: what kind it was instead. */ own?: boolean }) {
  const { openTxn, refresh } = useApp();
  if (useHidden(t.id) && !still) return null;
  const inflow = t.type === "income" || t.type === "refund";
  const where = t.type === "transfer" ? "Transfer" : t.last4 && (!t.accountName || /card/i.test(t.accountName)) ? `Card ${t.last4}` : t.accountName ?? t.paymentMethod ?? (t.source === "wallet" ? "Apple Pay" : "Cash");
  const ride = t.rawDescriptor && t.rawDescriptor.includes("→") ? t.rawDescriptor : null; // "Kita → Minami"
  const what = t.needsReview ? "Needs review" : t.type === "income" ? "Income" : t.type === "transfer" ? (t.transferName ? `To ${t.transferName}` : "Moved") : (t.categoryName ?? "Uncategorised").split(" / ")[0];
  const row = (
    <button type="button" className={`tx${justAdded(t.id) ? " tx-arrive" : ""}`} onClick={onClick}>
      <TxnMark t={t}>{!bare && t.isNew && <i className="new" aria-label="New" />}</TxnMark>
      <span className="t"><b>{t.merchant}</b><small>{!bare && `${fmtShort(t.date)} · `}{ride ?? (own && t.type !== "transfer" ? what : where)}</small></span>
      <span className="a">
        <b className={inflow ? "in" : ""}><Amt minor={t.amountMinor} ccy={t.currency} hide={hide} sign={inflow ? "+" : bare || t.type === "transfer" ? undefined : "−"} /></b>
        {(!bare || (t.needsReview && !own) || t.type === "transfer") && <small className={t.needsReview ? "pending" : ""}>{what}</small>}
      </span>
    </button>
  );
  if (still) return row;
  return (
    <SwipeRow left={{ label: "Delete", icon: "trash", run: () => deleteTxn(t, refresh) }}
      right={canFile(t) ? { label: "Category", icon: "grid", run: () => openCategory(t) } : { label: "Edit", icon: "pencil", run: () => openTxn(t, { edit: true }) }}
      onHold={(r) => openRowMenu(t, r, hide)}>{row}</SwipeRow>
  );
}

/**
 * Digits that roll like an odometer when the number changes (each digit is a 0–9 column that slides).
 * Columns are keyed from the right, so 9,999 → 10,000 rolls each place instead of re-mounting.
 * The first render doesn't animate; the text is read out whole for screen readers.
 */
export function Odometer({ text }: { text: string }) {
  const chars = [...text];
  return (
    <span className="odo-wrap" role="img" aria-label={text}>
      {chars.map((ch, i) => {
        const key = chars.length - i;
        if (!/\d/.test(ch)) return <span key={`c${key}`} aria-hidden="true">{ch}</span>;
        return (
          <span key={`d${key}`} className="odo" aria-hidden="true">
            <span className="odo-col" style={{ transform: `translateY(${-Number(ch) * 10}%)` }}>
              {"0123456789".split("").map((d) => <span key={d}>{d}</span>)}
            </span>
            <span className="odo-sizer">{ch}</span>
          </span>
        );
      })}
    </span>
  );
}
