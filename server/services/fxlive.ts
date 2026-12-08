/**
 * Live reference rates from the European Central Bank via Frankfurter (api.frankfurter.dev),
 * cached for six hours. Used to show a balance converted into another currency; the figure is
 * always labelled as converted. Stored amounts are never changed.
 */
import { get, run, now } from "../db.js";

export interface LiveRates { base: string; date: string; rates: Record<string, number>; fetchedAt: string; stale: boolean }
const TTL = 6 * 3600e3;

export async function liveRates(base: string, symbols: string[]): Promise<LiveRates> {
  base = base.toUpperCase();
  const want = [...new Set(symbols.map((s) => s.toUpperCase()).filter((s) => /^[A-Z]{3}$/.test(s) && s !== base))].sort();
  const key = `fx:${base}:${want.join(",")}`;
  const row = await get<{ payload: string; fetched_at: string }>("SELECT payload, fetched_at FROM market_cache WHERE key = ?", key);
  if (row && Date.now() - Date.parse(row.fetched_at) < TTL) return { ...JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: false };
  try {
    if (!want.length) return { base, date: "", rates: {}, fetchedAt: now(), stale: false };
    const res = await fetch(`https://api.frankfurter.dev/v1/latest?${new URLSearchParams({ base, symbols: want.join(",") })}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) throw new Error(String(res.status));
    const d: any = await res.json();
    const payload = { base, date: String(d.date ?? ""), rates: d.rates ?? {} };
    await run("INSERT INTO market_cache(key,payload,fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at", key, JSON.stringify(payload), now());
    return { ...payload, fetchedAt: now(), stale: false };
  } catch {
    if (row) return { ...JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: true };
    return { base, date: "", rates: {}, fetchedAt: now(), stale: true };
  }
}

/** The previous ECB reference day's rates, so the app can show today's change (cached like the latest). */
export async function previousRates(base: string, symbols: string[], latestDate: string): Promise<Record<string, number>> {
  if (!latestDate) return {};
  const d = new Date(`${latestDate}T00:00:00Z`); d.setUTCDate(d.getUTCDate() - 1);
  const day = d.toISOString().slice(0, 10);
  const want = [...new Set(symbols.map((s) => s.toUpperCase()).filter((s) => /^[A-Z]{3}$/.test(s) && s !== base))].sort();
  const key = `fx:${base}:${want.join(",")}:${day}`;
  const row = await get<{ payload: string }>("SELECT payload FROM market_cache WHERE key = ?", key);
  if (row) return JSON.parse(row.payload);
  try {
    const res = await fetch(`https://api.frankfurter.dev/v1/${day}?${new URLSearchParams({ base, symbols: want.join(",") })}`, { signal: AbortSignal.timeout(10000) });
    if (!res.ok) return {};
    const r = (await res.json() as any).rates ?? {};
    await run("INSERT INTO market_cache(key,payload,fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at", key, JSON.stringify(r), now());
    return r;
  } catch { return {}; }
}
