import { useContext } from "react";
import type { Account } from "../api.ts";
import { Ctx } from "../ctx.ts";
import { fmtDate, formatMoney } from "../format.ts";
import { CardArt, Chip, isArtTheme } from "./CardArt.tsx";
import { CountUp } from "./motion.tsx";
import { LogoMark } from "./Logo.tsx";

const short = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const onDay = (y: number, m: number, day: number) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));

/** The billing cycle that contains `today`, closing on the statement day, and the payment due after it. */
export function billingCycle(statementDay: number, dueDay: number | null | undefined, today = new Date()) {
  const y = today.getFullYear(), m = today.getMonth();
  const thisClose = onDay(y, m, statementDay);
  const end = today.getDate() <= thisClose.getDate() ? thisClose : onDay(y, m + 1, statementDay);
  const start = onDay(end.getFullYear(), end.getMonth() - 1, statementDay);
  start.setDate(start.getDate() + 1);
  let due: Date | null = null;
  if (dueDay) { due = onDay(end.getFullYear(), end.getMonth(), dueDay); if (due <= end) due = onDay(end.getFullYear(), end.getMonth() + 1, dueDay); }
  return { start, end, due };
}

/** The line under a card's balance: billing cycle (credit), last top-up (prepaid), or when the balance was updated. */
export function cardLine(a: Account, today = new Date()): string {
  const has = a.balanceMinor != null;
  const prepaid = /prepaid|forex/i.test(a.cardType ?? "") || a.kind === "wallet";
  let mode = a.cardLine ?? "auto";
  if (mode === "auto") mode = a.statementDay ? "cycle" : prepaid && a.lastTopup ? "topup" : "updated";
  if (mode === "cycle") {
    if (!a.statementDay) return "Set a statement day to show the cycle";
    const c = billingCycle(a.statementDay, a.dueDay, today);
    return `Cycle ${short(c.start)} – ${short(c.end)}${c.due ? ` · Due ${short(c.due)}` : ""}`;
  }
  if (mode === "topup") return a.lastTopup ? `Last top-up ${fmtDate(a.lastTopup, { day: "numeric", month: "short" })}` : "No top-up recorded yet";
  return has && a.balanceAsOf
    ? `Updated ${fmtDate(a.balanceAsOf.slice(0, 10), { day: "numeric", month: "short" })} · ${a.balanceSource === "sms" ? "from bank message" : "entered by you"}`
    : "No balance reported yet";
}

/** Look for an account's card: the user's own card art, or a reference finish for everything else. */
const FINISH: Record<string, { label: string; dark: boolean }> = {
  graphite: { label: "Platinum", dark: true }, plum: { label: "Signature", dark: true }, ember: { label: "Copper", dark: true },
  ocean: { label: "Frost", dark: false }, mint: { label: "Mint", dark: false }, sand: { label: "Gold", dark: false },
};
const kindLabel = (a: Account) => a.cardType ?? (a.kind === "wallet" ? "Stored-value wallet" : a.kind === "cash" ? "Cash" : a.kind === "bank" ? "Bank account" : "Card");
const network = (a: Account) => /visa/i.test(a.cardType ?? "") ? "VISA" : /master/i.test(a.cardType ?? "") ? "mastercard" : /amex|american/i.test(a.cardType ?? "") ? "AMEX" : /rupay/i.test(a.cardType ?? "") ? "RuPay" : null;

/**
 * A payment card. Shows the last four digits only — never a full number or CVV.
 * `peek` keeps the face clean for stacked presentations; `masked` hides the balance line.
 */
export function WalletCard({ account, onClick, peek = false, masked = false, showBalance = false, mini = false }: { account: Account; onClick?: () => void; peek?: boolean; masked?: boolean; showBalance?: boolean; mini?: boolean }) {
  const a = account;
  const holder = useContext(Ctx)?.user?.name;
  const art = isArtTheme(a.theme);
  const f = FINISH[a.theme] ?? FINISH.graphite;
  const has = a.balanceMinor != null;
  const bal = has ? (masked ? "••••••" : formatMoney(a.balanceMinor!, a.currency)) : "No balance yet";
  const label = `${a.bank ?? a.name} ${kindLabel(a)}${a.last4 ? ` ending ${a.last4}` : ""}${has && !masked ? `, ${formatMoney(a.balanceMinor!, a.currency)}` : ""}`;
  // Thumbnails: no text that would crowd at a few dozen pixels; just the finish, chip and a mark.
  const miniFace = (
    <>
      {a.kind === "card" && <svg className="bc-chip mini" viewBox="0 0 124 92" aria-hidden="true"><Chip /></svg>}
      <span className="bc-minimark">{a.kind === "cash" ? <LogoMark size={14} mono /> : (a.bank ?? a.name).replace(/[^A-Za-z]/g, "").slice(0, 1).toUpperCase()}</span>
    </>
  );
  const face = art ? <CardArt theme={a.theme} holder={holder} /> : mini ? miniFace : (
    <>
      <div className="bc-top"><span className="bc-type">{kindLabel(a)}</span><span className="bc-bank">{a.kind === "cash" ? <LogoMark size={22} mono /> : (a.bank ?? a.name)}</span></div>
      {(a.kind === "card" || a.kind === "bank") && !peek && <svg className="bc-chip" viewBox="0 0 124 92" aria-hidden="true"><Chip /></svg>}
      <div className="bc-bot">
        <span className="bc-num">{a.last4 ? `•••• ${a.last4}` : a.name}</span>
        <span className="bc-net">{network(a) ?? a.currency}</span>
      </div>
    </>
  );
  const cls = `bcard ${art ? "art" : `pay-card ${a.theme} ${f.dark ? "dark" : "light"}`} ${peek ? "peek" : ""} ${mini ? "mini" : ""}`;
  const body = <>{face}{showBalance && <span className="bc-bal num">{has && !masked ? <CountUp id={`card-${a.id}`} value={a.balanceMinor!} format={(v) => formatMoney(Math.round(v), a.currency)} /> : bal}</span>}</>;
  return onClick
    ? <button type="button" className={cls} onClick={onClick} aria-label={label}>{body}</button>
    : <div className={cls} role="img" aria-label={label}>{body}</div>;
}
