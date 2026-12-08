/**
 * Market data from the Groww Trade API (https://groww.in/trade-api/docs), cached in the database.
 *
 * Credentials: the owner's key lives in the server environment (GROWW_API_KEY + GROWW_API_SECRET,
 * or a ready GROWW_ACCESS_TOKEN) and is used only for the account whose email is GROWW_OWNER_EMAIL.
 * Everyone else adds their own key and secret in Settings; those are stored encrypted per user.
 *
 * Groww access tokens expire every day at 06:00 IST and a key + secret needs that day's approval on
 * the Groww Cloud API keys page, so when a token can't be made the last saved prices are shown and
 * marked stale. Nothing here is ever synthesised.
 */
import { createHash, createHmac, randomUUID } from "node:crypto";
import { get, run, now } from "../db.js";
import { decrypt } from "../crypto.js";
import type { User } from "../auth.js";

export class MarketError extends Error { constructor(message: string, public code: "no_key" | "auth" | "rate_limit" | "not_found" | "network") { super(message); } }

const BASE = "https://api.groww.in/v1";
/** Headers Groww's official client sends with every request (growwapi 1.5.0). */
const growwHeaders = (bearer: string) => ({
  Authorization: `Bearer ${bearer}`, Accept: "application/json", "Content-Type": "application/json",
  "x-request-id": randomUUID(), "x-api-version": "1.0", "x-client-id": "growwapi",
});
/** Groww's reason, from any of the error shapes it uses (never echoes a key). */
const growwReason = (data: any) => String(data?.error?.displayMessage ?? data?.error?.errorMessage?.message ?? data?.error?.errorMessage ?? data?.error?.message ?? data?.errorMessage?.message ?? data?.message ?? "")
  .replace(/[A-Za-z0-9_.-]{24,}/g, "…").slice(0, 200);
const HOUR = 3600e3;

export interface GrowwCreds { kind: "owner" | "user"; apiKey?: string; secret?: string; totpSeed?: string; token?: string; id: string }

/** Saved secrets that start with this are a TOTP seed (Groww's "TOTP" key type), not an approval secret. */
export const TOTP_PREFIX = "totp:";

/** RFC 6238 code (SHA-1, 30 s, 6 digits) from a base32 seed, as an authenticator app shows it. */
export function totpCode(seed: string, at = Date.now()): string {
  const clean = seed.toUpperCase().replace(/[^A-Z2-7]/g, "");
  let bits = "";
  for (const ch of clean) bits += "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(ch).toString(2).padStart(5, "0");
  const key = Buffer.from((bits.match(/.{8}/g) ?? []).map((b) => parseInt(b, 2)));
  const counter = Buffer.alloc(8); counter.writeBigUInt64BE(BigInt(Math.floor(at / 30000)));
  const h = createHmac("sha1", key).update(counter).digest();
  const o = h[h.length - 1] & 15;
  return String((h.readUInt32BE(o) & 0x7fffffff) % 1e6).padStart(6, "0");
}

/** Which Groww credentials (if any) this user may use. The owner's env key never applies to anyone else. */
export function credsFor(user: User): GrowwCreds | null {
  const owner = (process.env.GROWW_OWNER_EMAIL ?? "").trim().toLowerCase();
  if (owner && user.email.toLowerCase() === owner) {
    const token = process.env.GROWW_ACCESS_TOKEN?.trim(), apiKey = process.env.GROWW_API_KEY?.trim(), secret = process.env.GROWW_API_SECRET?.trim();
    if (token || (apiKey && secret)) return { kind: "owner", token, apiKey, secret, id: `owner:${user.id}` };
  }
  const apiKey = decrypt(user.groww_key_enc ?? null), secret = decrypt(user.groww_secret_enc ?? null);
  if (apiKey && secret?.startsWith(TOTP_PREFIX)) return { kind: "user", apiKey, totpSeed: secret.slice(TOTP_PREFIX.length), id: `user:${user.id}` };
  if (apiKey && secret) return { kind: "user", apiKey, secret, id: `user:${user.id}` };
  if (apiKey && !secret) return { kind: "user", token: apiKey, id: `user:${user.id}` }; // a pasted access token
  return null;
}

const tokens = new Map<string, { token: string; until: number }>();
/** Next 06:00 IST (00:30 UTC), when Groww expires every access token. */
function nextExpiry() {
  const d = new Date(); d.setUTCHours(0, 30, 0, 0);
  if (d.getTime() <= Date.now()) d.setUTCDate(d.getUTCDate() + 1);
  return d.getTime();
}

async function accessToken(c: GrowwCreds): Promise<string> {
  if (c.token) return c.token;
  const hit = tokens.get(c.id);
  if (hit && hit.until > Date.now() + 60e3) return hit.token;
  // Exactly as Groww's own client: checksum = sha256(secret + timestamp), timestamp sent as a number.
  // TOTP keys send the current 6-digit code instead and need no daily approval.
  const timestamp = Math.floor(Date.now() / 1000);
  const body = c.totpSeed ? { key_type: "totp", totp: totpCode(c.totpSeed) }
    : { key_type: "approval", checksum: createHash("sha256").update(c.secret! + String(timestamp)).digest("hex"), timestamp };
  let res: Response;
  try {
    res = await fetch(`${BASE}/token/api/access`, {
      method: "POST", signal: AbortSignal.timeout(15000), headers: growwHeaders(c.apiKey!),
      body: JSON.stringify(body),
    });
  } catch { throw new MarketError("Could not reach Groww.", "network"); }
  const data: any = await res.json().catch(() => null);
  const token = data?.token ?? data?.payload?.token ?? data?.response?.token;
  if (!res.ok || !token) {
    const why = growwReason(data);
    throw new MarketError(`Groww didn't issue a token (HTTP ${res.status}${why ? `: ${why}` : ""}). ${/approv/i.test(why) ? "" : (c.totpSeed ? "Check that the TOTP key and its TOTP secret come from the same key on Groww." : "Check the key and secret come from the same key, and approve today's access on the Groww Cloud API keys page.")}`.trim(), "auth");
  }
  data.token = token;
  const exp = Date.parse(data.expiry ?? "");
  tokens.set(c.id, { token: data.token, until: isFinite(exp) ? Math.min(exp, nextExpiry()) : nextExpiry() });
  return data.token;
}

async function call(c: GrowwCreds, path: string, params: Record<string, string>): Promise<any> {
  const token = await accessToken(c);
  let res: Response;
  try {
    res = await fetch(`${BASE}${path}?${new URLSearchParams(params)}`, {
      signal: AbortSignal.timeout(15000),
      headers: growwHeaders(token),
    });
  } catch { throw new MarketError("Could not reach Groww.", "network"); }
  if (res.status === 401 || res.status === 403) { tokens.delete(c.id); const why = growwReason(await res.clone().json().catch(() => null)); throw new MarketError(`Groww refused the request (HTTP ${res.status}${why ? `: ${why}` : ""}). The access token may have expired (they expire daily at 06:00 IST) or today's access isn't approved.`, "auth"); }
  if (res.status === 429) throw new MarketError("Groww's rate limit was reached. Showing the last saved prices.", "rate_limit");
  const data: any = await res.json().catch(() => null);
  if (!res.ok || data?.status !== "SUCCESS") {
    if (res.status === 400 || res.status === 404) throw new MarketError("Groww doesn't recognise this symbol.", "not_found");
    throw new MarketError(`Groww returned ${res.status}.`, "network");
  }
  return data.payload;
}

interface Cached<T> { data: T; fetchedAt: string; stale: boolean }
async function cached<T>(key: string, ttl: number, load: () => Promise<T>, force = false): Promise<Cached<T>> {
  const row = await get<{ payload: string; fetched_at: string }>("SELECT payload, fetched_at FROM market_cache WHERE key = ?", key);
  if (row && !force && Date.now() - Date.parse(row.fetched_at) < ttl) return { data: JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: false };
  try {
    const data = await load();
    await run("INSERT INTO market_cache(key,payload,fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at", key, JSON.stringify(data), now());
    return { data, fetchedAt: now(), stale: false };
  } catch (e) {
    if (row && !(e instanceof MarketError && e.code === "not_found")) return { data: JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: true };
    throw e;
  }
}

/** "NSE:RELIANCE" or "RELIANCE" → exchange + trading symbol. */
export function splitSymbol(symbol: string) {
  const m = symbol.toUpperCase().match(/^(NSE|BSE)[:_](.+)$/);
  return m ? { exchange: m[1], trading: m[2] } : { exchange: "NSE", trading: symbol.toUpperCase().replace(/\.(NS|NSE|BO|BSE)$/, "") };
}

export interface GrowwHolding { symbol: string; isin: string; quantity: number; avgPrice: number }
/** The user's demat holdings as Groww reports them. */
export async function holdings(c: GrowwCreds): Promise<GrowwHolding[]> {
  const p = await call(c, "/holdings/user", {});
  return (p?.holdings ?? []).filter((h: any) => Number(h.quantity) > 0)
    .map((h: any) => ({ symbol: String(h.trading_symbol).toUpperCase(), isin: String(h.isin ?? ""), quantity: Number(h.quantity), avgPrice: Number(h.average_price) }));
}

export interface Quote { last: number; dayChange: number | null; dayChangePct: number | null; prevClose: number | null; high52: number | null; low52: number | null; marketCap: number | null; volume: number | null; time: number | null }
/** Live quote, cached for two minutes. */
export function quote(c: GrowwCreds, symbol: string, force = false) {
  const { exchange, trading } = splitSymbol(symbol);
  return cached<Quote>(`groww:quote:${exchange}:${trading}`, 2 * 60e3, async () => {
    const q = await call(c, "/live-data/quote", { exchange, segment: "CASH", trading_symbol: trading });
    const last = Number(q?.last_price);
    if (!isFinite(last) || last <= 0) throw new MarketError("No price for this symbol.", "not_found");
    const dc = q.day_change != null ? Number(q.day_change) : null;
    return {
      last, dayChange: dc, dayChangePct: q.day_change_perc != null ? Number(q.day_change_perc) : null, prevClose: dc != null ? last - dc : null,
      high52: q.week_52_high ?? null, low52: q.week_52_low ?? null, marketCap: q.market_cap ?? null, volume: q.volume ?? null, time: q.last_trade_time ?? null,
    };
  }, force);
}

export type Range = "1D" | "1W" | "1M" | "3M" | "1Y" | "ALL";
const RANGES: Record<Range, { span: number; interval: number; ttl: number }> = {
  "1D": { span: 1, interval: 5, ttl: 5 * 60e3 },
  "1W": { span: 7, interval: 60, ttl: 30 * 60e3 },
  "1M": { span: 31, interval: 1440, ttl: 6 * HOUR },
  "3M": { span: 92, interval: 1440, ttl: 6 * HOUR },
  "1Y": { span: 366, interval: 1440, ttl: 12 * HOUR },
  "ALL": { span: 1075, interval: 10080, ttl: 24 * HOUR },
};
export const isRange = (r: unknown): r is Range => typeof r === "string" && r in RANGES;

export interface Candle { t: number; close: number }
/** Closing prices over a range. 1D reaches back to the last trading session. */
export function candles(c: GrowwCreds, symbol: string, range: Range, force = false) {
  const { exchange, trading } = splitSymbol(symbol);
  const cfg = RANGES[range];
  return cached<Candle[]>(`groww:candles:${exchange}:${trading}:${range}`, cfg.ttl, async () => {
    const end = Math.floor(Date.now() / 1000);
    // 1D asks for four days so a weekend or holiday still returns the last session, then keeps only that day.
    const start = end - (range === "1D" ? 4 : cfg.span) * 86400;
    const p = await call(c, "/historical/candle/range", { exchange, segment: "CASH", trading_symbol: trading, start_time: String(start), end_time: String(end), interval_in_minutes: String(cfg.interval) });
    let pts: Candle[] = (p?.candles ?? []).map((k: any[]) => ({ t: Number(k[0]), close: Number(k[4]) })).filter((k: Candle) => isFinite(k.t) && isFinite(k.close));
    pts.sort((a, b) => a.t - b.t);
    if (range === "1D" && pts.length) {
      const day = (t: number) => new Date((t + 19800) * 1000).toISOString().slice(0, 10); // IST date
      const last = day(pts[pts.length - 1].t);
      pts = pts.filter((k) => day(k.t) === last);
    }
    if (!pts.length) throw new MarketError("No price history for this symbol.", "not_found");
    return pts;
  }, force);
}
