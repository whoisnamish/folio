/**
 * Live reference rates from the European Central Bank via Frankfurter (api.frankfurter.dev),
 * cached for six hours. Used to show a balance converted into another currency; the figure is
 * always labelled as converted. Stored amounts are never changed.
 */
import { get, run, now } from "../db.js";

export interface LiveRates { base: string; date: string; rates: Record<string, number>; fetchedAt: string; stale: boolean }
const TTL = 6 * 3600e3;

/** Where rates come from: the real service, or a stand-in set by tests. */
let fetcher: typeof fetch = (...a) => fetch(...a);
/** Tests: answer rate requests with `fn` (null restores the real service). Clears remembered failures. */
export function setFxFetcher(fn: typeof fetch | null) { fetcher = fn ?? ((...a) => fetch(...a)); failedAt.clear(); inflight.clear(); }
/** Requests in flight, shared by everyone asking for the same rates at once. */
const inflight = new Map<string, Promise<{ base: string; date: string; rates: Record<string, number> } | null>>();
/** When a fetch last failed, per key: for two minutes nobody waits on the service again. */
const failedAt = new Map<string, number>();
const FAIL_HOLD = 120e3;
/** With no cached rates at all, how long a request may wait for them. */
const COLD_WAIT = 3000;

function fetchRates(key: string, base: string, want: string[]) {
  let p = inflight.get(key);
  if (!p) {
    p = (async () => {
      try {
        const res = await fetcher(`https://api.frankfurter.dev/v1/latest?${new URLSearchParams({ base, symbols: want.join(",") })}`, { signal: AbortSignal.timeout(15000) });
        if (!res.ok) throw new Error(String(res.status));
        const d: any = await res.json();
        const payload = { base, date: String(d.date ?? ""), rates: d.rates ?? {} };
        await run("INSERT INTO market_cache(key,payload,fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at", key, JSON.stringify(payload), now());
        failedAt.delete(key);
        return payload;
      } catch { failedAt.set(key, Date.now()); return null; }
      finally { inflight.delete(key); }
    })();
    inflight.set(key, p);
  }
  return p;
}

/**
 * Rates for converting into `base`. Never makes a screen wait on the rate service for long: fresh
 * cached rates come straight back; older cached rates come back at once (marked stale) while new
 * ones are fetched in the background; with nothing cached it waits at most three seconds, and after
 * a failure it doesn't try again for two minutes.
 */
export async function liveRates(base: string, symbols: string[]): Promise<LiveRates> {
  base = base.toUpperCase();
  const want = [...new Set(symbols.map((s) => s.toUpperCase()).filter((s) => /^[A-Z]{3}$/.test(s) && s !== base))].sort();
  if (!want.length) return { base, date: "", rates: {}, fetchedAt: now(), stale: false };
  const key = `fx:${base}:${want.join(",")}`;
  const row = await get<{ payload: string; fetched_at: string }>("SELECT payload, fetched_at FROM market_cache WHERE key = ?", key);
  if (row && Date.now() - Date.parse(row.fetched_at) < TTL) return { ...JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: false };
  const recentFail = Date.now() - (failedAt.get(key) ?? 0) < FAIL_HOLD;
  if (row) {
    if (!recentFail) void fetchRates(key, base, want);
    return { ...JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: true };
  }
  if (recentFail) return { base, date: "", rates: {}, fetchedAt: now(), stale: true };
  const got = await Promise.race([fetchRates(key, base, want), new Promise<null>((r) => setTimeout(() => r(null), COLD_WAIT))]);
  return got ? { ...got, fetchedAt: now(), stale: false } : { base, date: "", rates: {}, fetchedAt: now(), stale: true };
}

/** The previous ECB reference day's rates, so the app can show today's change (cached like the latest). */
export async function previousRates(base: string, symbols: string[], latestDate: string): Promise<Record<string, number>> {
  if (!latestDate) return {};
  const d = new Date(`${latestDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
  return ratesOn(base, symbols, d.toISOString().slice(0, 10));
}

/**
 * ECB reference rates (base → X) on a past day; the ECB publishes on working days, and Frankfurter
 * answers a weekend or holiday with the last working day before it. Past rates never change, so
 * they're cached for good. Waits at most three seconds; {} when unavailable.
 */
export async function ratesOn(base: string, symbols: string[], day: string): Promise<Record<string, number>> {
  base = base.toUpperCase();
  const want = [...new Set(symbols.map((s) => s.toUpperCase()).filter((s) => /^[A-Z]{3}$/.test(s) && s !== base))].sort();
  if (!want.length || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return {};
  const key = `fx:${base}:${want.join(",")}:${day}`;
  const row = await get<{ payload: string }>("SELECT payload FROM market_cache WHERE key = ?", key);
  if (row) return JSON.parse(row.payload);
  try {
    const res = await fetcher(`https://api.frankfurter.dev/v1/${day}?${new URLSearchParams({ base, symbols: want.join(",") })}`, { signal: AbortSignal.timeout(3000) });
    if (!res.ok) return {};
    const r = (await res.json() as any).rates ?? {};
    await run("INSERT INTO market_cache(key,payload,fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at", key, JSON.stringify(r), now());
    return r;
  } catch { return {}; }
}
