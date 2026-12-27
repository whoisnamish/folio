/**
 * Whose day it is. Months, weeks and "today" follow the person's own clock, not the server's: a phone
 * in Tokyo is already in tomorrow while the server (UTC) is still in today.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import { get, run } from "./db.js";

const here = new AsyncLocalStorage<string>();
const formatters = new Map<string, Intl.DateTimeFormat>();
function formatter(tz: string) {
  let f = formatters.get(tz);
  if (!f) {
    f = new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
    formatters.set(tz, f);
  }
  return f;
}
/** The time zone if it is a real one ("Asia/Tokyo"), or nothing. */
export function realZone(v: unknown): string | null {
  if (typeof v !== "string" || v.length > 60 || !/^[A-Za-z_]+(\/[A-Za-z0-9_+\-]+){0,2}$/.test(v)) return null;
  try { formatter(v); return v; } catch { return null; }
}
/** The date and time right now on the clock of whoever this work is for (the server's own when unknown). */
export function localNow(at = new Date()): { date: string; time: string } {
  const tz = here.getStore();
  if (!tz) {
    const p = (n: number) => String(n).padStart(2, "0");
    return { date: `${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}`, time: `${p(at.getHours())}:${p(at.getMinutes())}` };
  }
  const x = Object.fromEntries(formatter(tz).formatToParts(at).map((q) => [q.type, q.value]));
  return { date: `${x.year}-${x.month}-${x.day}`, time: `${x.hour}:${x.minute}` };
}
/** Runs `fn` on this clock. */
export const inZone = <T>(tz: string | null, fn: () => T): T => (tz ? here.run(tz, fn) : fn());

const HOME: Record<string, string> = { JPY: "Asia/Tokyo", INR: "Asia/Kolkata", USD: "America/New_York", EUR: "Europe/Berlin", GBP: "Europe/London" };
/** For work no phone is asking for (a shortcut, the morning run): the last zone the person's phone used, else their currency's. */
export async function asPerson<T>(u: { id: number; tz?: string | null; base_currency: string }, fn: () => Promise<T>): Promise<T> {
  const tz = realZone(u.tz) ?? realZone((await get<{ tz: string }>("SELECT tz FROM push_subs WHERE user_id = ? AND tz IS NOT NULL ORDER BY created_at DESC LIMIT 1", u.id))?.tz) ?? HOME[u.base_currency] ?? "UTC";
  return inZone(tz, fn);
}
/**
 * The moment of a tap. The last phone to open Folio may be a second one in another country, so when the
 * money spent belongs to a place where one of this person's phones lives, that phone's clock is used.
 */
export async function tapTime(userId: number, currency: string) {
  const there = HOME[currency];
  const lives = there && there !== here.getStore() && await get("SELECT 1 FROM push_subs WHERE user_id = ? AND tz = ?", userId, there);
  return lives ? here.run(there, () => localNow()) : localNow();
}
/** Remembers the zone a phone is in, for the work above. */
export async function rememberZone(u: { id: number; tz?: string | null }, tz: string | null) {
  if (tz && tz !== u.tz) await run("UPDATE users SET tz = ? WHERE id = ?", tz, u.id);
}
