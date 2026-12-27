import { formatMoney as write } from "../shared/money.ts";

export const MASK = "••••••";
// "Hide amounts" covers every amount in the app, so it is decided here, where they are written.
const readVeil = () => { try { return localStorage.getItem("folio-hide") === "1"; } catch { return false; } };
let veil = typeof window !== "undefined" && readVeil();
if (typeof window !== "undefined") addEventListener("folio:pref", (e) => { if ((e as CustomEvent).detail === "folio-hide") veil = readVeil(); });
export const amountsHidden = () => veil;
export const formatMoney = (minor: number, currency: string) => (veil ? MASK : write(minor, currency));
export const symbolOf = (currency: string) => write(0, currency).replace(/[\d.,\s]+/, "");
/** A sentence from the server, with the amounts in it covered. */
export const veilText = (s: string) => (veil ? s.replace(/(?:[A-Z]{0,3}[¥₹$€£₩฿₫₱]|\b[A-Z]{3}\s)\s?[\d.,]*\d/g, "••••") : s);

const parse = (d: string) => new Date(d.length === 10 ? `${d}T00:00:00` : d);
// Building a formatter is slow and using one is fast, so each is built once.
const dates = new Map<string, Intl.DateTimeFormat>(), monies = new Map<string, Intl.NumberFormat>();
const dateFmt = (o: Intl.DateTimeFormatOptions) => { const k = JSON.stringify(o); let f = dates.get(k); if (!f) dates.set(k, (f = new Intl.DateTimeFormat("en-GB", o))); return f; };
const moneyFmt = (currency: string) => { let f = monies.get(currency); if (!f) monies.set(currency, (f = new Intl.NumberFormat(currency === "INR" ? "en-IN" : "en-US", { style: "currency", currency, currencyDisplay: "narrowSymbol", minimumFractionDigits: 2, maximumFractionDigits: 2 }))); return f; };
export const fmtDate = (d: string, opts: Intl.DateTimeFormatOptions = { day: "numeric", month: "short", year: "numeric" }) => dateFmt(opts).format(parse(d));
export const fmtShort = (d: string) => fmtDate(d, { day: "numeric", month: "short" });
export const fmtMonth = (m: string) => dateFmt({ month: "long", year: "numeric" }).format(parse(`${m}-01`));
export const fmtMonthShort = (m: string) => dateFmt({ month: "short" }).format(parse(`${m}-01`));
export function todayIso() { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; }
export function dayLabel(d: string) {
  const t = todayIso();
  if (d === t) return "Today";
  const y = new Date(); y.setDate(y.getDate() - 1);
  if (d === `${y.getFullYear()}-${String(y.getMonth() + 1).padStart(2, "0")}-${String(y.getDate()).padStart(2, "0")}`) return "Yesterday";
  if (d > t) return `Upcoming · ${fmtDate(d, { day: "numeric", month: "short", year: d.slice(0, 4) === t.slice(0, 4) ? undefined : "numeric" })}`;
  return fmtDate(d, { weekday: "short", day: "numeric", month: "short", year: d.slice(0, 4) === t.slice(0, 4) ? undefined : "numeric" });
}
export function relTime(iso: string) {
  const mins = Math.round((Date.now() - Date.parse(iso)) / 60000);
  if (mins < 1) return "just now";
  if (mins < 60) return `${mins} min ago`;
  if (mins < 60 * 24) return `${Math.round(mins / 60)} h ago`;
  if (mins < 60 * 24 * 7) return `${Math.round(mins / 1440)} d ago`;
  return fmtDate(iso);
}
export const shiftMonth = (m: string, by: number) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
export const slotColor = (slot: number | null | undefined) => `var(--s${slot ?? 0})`;
/** Market amounts with two decimals and the currency's symbol: ₹1,23,456.00 (Indian grouping), ¥4,207.50, $12.30. */
export const plain = (n: number, currency: string) => {
  try {
    return moneyFmt(currency).format(n);
  } catch { return `${currency} ${n.toFixed(2)}`; }
};
export const signed = (n: number, currency: string) => `${n < 0 ? "−" : "+"}${plain(Math.abs(n), currency)}`;
export const pct = (n: number | null) => (n == null ? "—" : `${n < 0 ? "−" : "+"}${Math.abs(n).toFixed(2)}%`);
/** A share of a budget, whole percent; absurd overspends read "999%+" instead of "548743%". */
export const usedPct = (n: number | null | undefined) => (n == null ? "—" : n > 999 ? "999%+" : `${Math.round(n)}%`);
/** A name's first letter for an avatar: a whole character, so a name starting with an emoji or an accent isn't cut in half. */
export const initial = (name: string) => (Array.from(name.trim().normalize("NFC"))[0] ?? "?").toUpperCase();

/** How much smaller a big number must be drawn so a long one still fits on one line. */
export const fit = (text: string, room = 11) => Math.min(1, room / Math.max(room, text.length));
