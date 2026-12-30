/** A friend, wherever they show up: their letter on their own matte colour, and the message that asks them to pay. */
import "../split.css";
import { formatMoney as write } from "../../shared/money.ts";
import { api } from "../api.ts";
import { friendColour } from "../coin/colours.ts";
import { useApp } from "../ctx.ts";
import { fmtShort, formatMoney, initial, MASK, todayIso } from "../format.ts";
import { Icon } from "./Icon.tsx";
import { toast } from "./kit.tsx";

export function FriendMark({ name, slot, className = "" }: { name: string; slot: number | null; className?: string }) {
  return <span className={`fr-mark ${className}`} style={{ ["--c" as string]: friendColour(slot) }} aria-hidden="true">{initial(name)}</span>;
}

export interface Part { id: number; friendId: number | null; name: string | null; slot: number | null; minor: number; paidMinor: number; claimed: boolean }
export interface SplitOut { id: number; txnId: number | null; name: string; payerId: number | null; totalMinor: number; currency: string; date: string; equal: boolean; repeat: "once" | "monthly"; last4: string | null; icon: string | null; categorySlot: number | null; parts: Part[] }
export interface FriendRow { id: number; name: string; slot: number; net: { currency: string; minor: number }[]; netMinor: number; claimed: boolean; last: string | null }
export interface FriendsData { currency: string; owedMinor: number; oweMinor: number; estimated: boolean; unconverted: boolean; friends: FriendRow[]; splits: SplitOut[]; payTo: string | null }

/** Amounts as they are, also with "Hide amounts" on: a message to a friend can't say ¥••••. Whole amounts drop their ".00". */
export const real = (minor: number, ccy: string) => write(minor, ccy).replace(/\.0+(?=\D*$)/, "");
export const leftOf = (p: Part) => p.minor - p.paidMinor;

/** The link for one part. It's asked for before the tap that sends it: a phone only opens its share sheet straight from a tap. */
const links = new Map<number, Promise<string>>();
export function linkOf(split: number, part: number) {
  let l = links.get(part);
  if (!l) { l = api<{ path: string }>(`/splits/${split}/parts/${part}/link`, { method: "POST" }).then((r) => `${location.origin}${r.path}`); l.catch(() => links.delete(part)); links.set(part, l); }
  return l;
}
export const words = (s: SplitOut, p: Part) => {
  const day = s.date === todayIso() ? "today" : `on ${fmtShort(s.date)}`, some = p.paidMinor > 0;
  return `Hi ${p.name}, ${s.name} ${day} came to ${real(s.totalMinor, s.currency)}. ${some ? `${real(leftOf(p), s.currency)} of your part is still open.` : `Your part is ${real(leftOf(p), s.currency)}.`}`;
};
/** Hands the message to the phone's share sheet, or copies it. False when they changed their mind. */
export async function send(text: string, name: string): Promise<boolean> {
  if (navigator.share && matchMedia("(pointer: coarse)").matches) try { await navigator.share({ text }); return true; } catch (e: any) { if (e?.name === "AbortError") return false; }
  try { await navigator.clipboard.writeText(text); toast(`Copied. Paste it to ${name}.`); return true; } catch { toast("Couldn't copy the message. Try again."); return false; }
}

export interface OwedLine { currency: string; owedMinor: number; oweMinor: number; claimed: boolean; friends: { id: number; name: string; slot: number; owes: boolean }[] }
const list = (n: string[]) => (n.length < 3 ? n.join(" and ") : `${n[0]}, ${n[1]} and ${n.length - 2} more`);
/** Home's line about friends, and the way in: what is open, or what it's for while nothing is. */
export function FriendsLine({ of: o, hide, className = "" }: { of: OwedLine | null; hide: boolean; className?: string }) {
  const { go } = useApp();
  if (!o) return <button className={`fr-line rise d2 ${className}`} onClick={() => go("friends")}><span className="fr-ic"><Icon name="users" /></span><span><b>Split with friends</b><small>Share a dinner, or the rent</small></span><Icon name="chevron" /></button>;
  const m = (n: number) => (hide ? MASK : formatMoney(n, o.currency)), owe = o.friends.filter((f) => f.owes), to = o.friends.filter((f) => !f.owes), mine = owe.length > 0;
  const people = mine ? owe : to;
  return (
    <button className={`fr-line rise d2 ${className}`} onClick={() => go("friends")}>
      <span className="fr-marks">{people.slice(0, 3).map((f) => <FriendMark key={f.id} name={f.name} slot={f.slot} />)}</span>
      <span><b className="num">{mine ? `${m(o.owedMinor)} to come back` : `You owe ${m(o.oweMinor)}`}</b>
        <small>{o.claimed ? "Someone says they've paid" : mine ? `${list(owe.map((f) => f.name))} ${owe.length === 1 ? "owes" : "owe"} you${o.oweMinor > 0 ? `, you owe ${m(o.oweMinor)}` : ""}` : `To ${list(to.map((f) => f.name))}`}</small></span>
      <Icon name="chevron" />
    </button>
  );
}
