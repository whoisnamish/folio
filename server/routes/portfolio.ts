import { Router } from "express";
import { all, get, run, now } from "../db.js";
import { h, bad, idOf } from "./core.js";
import { rates } from "../services/summary.js";
import { HttpError, type User } from "../auth.js";
import { CURRENCIES } from "../../shared/money.js";
import { nseHistory, nseQuote } from "../services/nse.js";
import { liveRates, previousRates } from "../services/fxlive.js";

export const portfolio = Router();
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export interface HoldingView {
  id: number; symbol: string; name: string; quantity: number; avgPrice: number; currency: string; cost: number; plan: string | null;
  price: number | null; priceDate: string | null; previousClose: number | null; dayChange: number | null; dayChangePct: number | null;
  value: number | null; gain: number | null; gainPct: number | null; stale: boolean; error: string | null; allocationPct: number | null; line?: number[];
}

const RANGES = ["1W", "1M", "3M", "1Y"] as const;
type Range = (typeof RANGES)[number];
const MONTHS: Record<Range, number> = { "1W": 1, "1M": 1, "3M": 3, "1Y": 12 };
/** "LT.BSE", "BSE:LT", "LT.NS" → "LT": the big companies trade on both exchanges under one symbol, and NSE's price is used. */
export const nseSymbol = (s: string) => s.toUpperCase().replace(/^(NSE|BSE)[:_]|\.(NS|NSE|BO|BSE)$/g, "");

/**
 * Portfolio maths. Prices come from NSE, in rupees, a few minutes behind; anything that isn't an Indian
 * share counts at cost and is never valued by guesswork.
 */
export async function portfolioView(user: User, range: Range = "1M", quick = false) {
  const rows = await all<any>("SELECT * FROM holdings WHERE user_id = ? ORDER BY symbol", user.id);
  const holdings: HoldingView[] = [];
  const histories = new Map<string, { t: number; close: number }[]>();
  let fetchedAt: string | null = null, updating = false;
  const priceOne = async (r: any): Promise<HoldingView> => {
    const v: HoldingView = {
      id: r.id, symbol: r.symbol, name: r.name, quantity: r.quantity, avgPrice: r.avg_price, currency: r.currency, cost: round(r.quantity * r.avg_price), plan: r.plan ?? null,
      price: null, priceDate: null, previousClose: null, dayChange: null, dayChangePct: null, value: null, gain: null, gainPct: null, stale: false, error: null, allocationPct: null,
    };
    if (r.currency !== "INR") { v.error = "Only Indian shares are priced."; return v; }
    const symbol = nseSymbol(r.symbol);
    try {
      const past = nseHistory(symbol, MONTHS[range], quick).catch(() => []); // asked for alongside the price
      const q = await nseQuote(symbol, quick);
      if (q.updating) updating = true;
      v.price = q.data.last; v.stale = q.stale; v.priceDate = q.fetchedAt;
      if (!fetchedAt || q.fetchedAt < fetchedAt) fetchedAt = q.fetchedAt;
      v.value = round(r.quantity * v.price); v.gain = round(v.value - v.cost); v.gainPct = v.cost ? round((v.gain / v.cost) * 100) : null;
      if (q.data.prevClose != null) { v.previousClose = q.data.prevClose; v.dayChange = round(r.quantity * (q.data.dayChange ?? 0)); v.dayChangePct = q.data.dayChangePct != null ? round(q.data.dayChangePct) : null; }
      const pts = await past; if (pts.length > 1) histories.set(r.symbol, range === "1W" ? pts.slice(-6) : pts);
    } catch (e: any) { v.error = e?.message ?? "Price unavailable."; }
    return v;
  };
  holdings.push(...await Promise.all(rows.map(priceOne)));
  // A small line for each share: its closes over the range, thinned out.
  for (const x of holdings) { const pts = histories.get(x.symbol); if (pts) { const n = Math.min(24, pts.length); x.line = Array.from({ length: n }, (_, i) => pts[Math.round((i / (n - 1)) * (pts.length - 1))].close); } }
  // Totals are per currency: values in different currencies are not added together.
  const totals = [...new Set(holdings.map((x) => x.currency))].map((currency) => {
    const hs = holdings.filter((x) => x.currency === currency), priced = hs.filter((x) => x.value != null);
    const value = round(priced.reduce((a, x) => a + x.value!, 0)), pricedCost = round(priced.reduce((a, x) => a + x.cost, 0));
    const day = round(priced.reduce((a, x) => a + (x.dayChange ?? 0), 0));
    for (const x of priced) x.allocationPct = value ? round((x.value! / value) * 100, 1) : null;
    // Value over time for the holdings as they stand today (not a record of past trades): each point
    // takes every holding's latest close at or before that moment.
    const charted = priced.filter((x) => histories.get(x.symbol)?.length);
    const times = [...new Set(charted.flatMap((x) => histories.get(x.symbol)!.map((p) => p.t)))].sort((a, b) => a - b);
    const start = charted.length ? Math.max(...charted.map((x) => histories.get(x.symbol)![0].t)) : 0;
    const history = times.filter((t) => t >= start).map((t) => ({
      t, value: round(charted.reduce((a, x) => { const h = histories.get(x.symbol)!; let c = h[0].close; for (const p of h) { if (p.t > t) break; c = p.close; } return a + x.quantity * c; }, 0)),
    }));
    return {
      currency, value: priced.length ? value : null, cost: round(hs.reduce((a, x) => a + x.cost, 0)), gain: priced.length ? round(value - pricedCost) : null,
      gainPct: priced.length && pricedCost ? round(((value - pricedCost) / pricedCost) * 100) : null,
      dayChange: priced.length ? day : null, dayChangePct: priced.length && value - day ? round((day / (value - day)) * 100) : null,
      pricedCount: priced.length, count: hs.length, history, chartedCount: charted.length,
    };
  });
  const priced = holdings.filter((x) => x.value != null);
  const by = (f: (x: HoldingView) => number | null, dir: 1 | -1) => [...priced].filter((x) => (f(x) ?? 0) * dir > 0).sort((a, b) => dir * ((f(b) ?? 0) - (f(a) ?? 0))).slice(0, 3)
    .map((x) => ({ symbol: x.symbol, name: x.name, currency: x.currency, dayChange: x.dayChange, dayChangePct: x.dayChangePct, gain: x.gain, gainPct: x.gainPct }));
  return {
    holdings, totals, fetchedAt, range, updating,
    contributors: { dayUp: by((x) => x.dayChange, 1), dayDown: by((x) => x.dayChange, -1), totalUp: by((x) => x.gain, 1), totalDown: by((x) => x.gain, -1) },
    movers: priced.filter((x) => Math.abs(x.dayChangePct ?? 0) >= 3).map((x) => ({ symbol: x.symbol, name: x.name, dayChangePct: x.dayChangePct })),
  };
}

const rangeOf = (q: unknown): Range => { const r = String(q ?? "").toUpperCase() as Range; return RANGES.includes(r) ? r : "1M"; };

portfolio.get("/portfolio", h(async (req, res) => res.json(await portfolioView(req.user, rangeOf(req.query.range), req.query.quick === "1"))));

/** Live exchange rates for showing a balance in another currency. */
portfolio.get("/fx/live", h(async (req, res) => {
  const base = String(req.query.base ?? req.user.base_currency).toUpperCase();
  const to = String(req.query.to ?? "INR,USD,JPY").split(",").filter((x) => CURRENCIES.includes(x.toUpperCase()));
  if (!CURRENCIES.includes(base)) bad("Unsupported currency.");
  const latest = await liveRates(base, to);
  // The person's own rate wins here too, as it does in their budget.
  if (base === req.user.base_currency) {
    const own = await rates(req.user);
    latest.rates = { ...latest.rates, ...Object.fromEntries(to.filter((c) => own[c] && c !== base).map((c) => [c, 1 / own[c]])) };
  }
  // ?change=1 adds the previous reference day's rates, for a daily % change.
  res.json(req.query.change === "1" ? { ...latest, previous: await previousRates(base, to, latest.date) } : latest);
}));

/** "1,250" and "1,25,000" are how people write prices. */
const typed = (v: unknown) => Number(String(v ?? "").replace(/[,\s₹$]/g, "") || NaN);
function holdingFields(b: any, prev?: any) {
  const symbol = b.symbol !== undefined ? String(b.symbol).trim().toUpperCase() : prev?.symbol;
  if (!/^[A-Z0-9:&.\-]{1,24}$/.test(symbol ?? "")) bad("Enter a valid NSE symbol, for example RELIANCE.");
  const quantity = b.quantity !== undefined ? typed(b.quantity) : prev?.quantity;
  if (b.avgPrice !== undefined && !String(b.avgPrice ?? "").trim()) bad("Enter your average purchase price.");
  const avgPrice = b.avgPrice !== undefined ? typed(b.avgPrice) : prev?.avg_price;
  if (!(quantity > 0) || !isFinite(quantity)) bad("Enter a quantity greater than zero.");
  if (!(avgPrice >= 0) || !isFinite(avgPrice)) bad("Enter your average purchase price.");
  if (quantity > 1e9 || avgPrice > 1e9) bad("That number is too large.");
  const name = b.name !== undefined ? String(b.name).trim().slice(0, 80) : prev?.name;
  if (!name) bad("Enter the company name.");
  const currency = b.currency !== undefined ? String(b.currency).toUpperCase() : prev?.currency;
  if (!CURRENCIES.includes(currency)) bad("Unsupported currency.");
  const plan = b.plan !== undefined ? String(b.plan ?? "").trim().slice(0, 60) || null : prev?.plan ?? null;
  return { symbol, quantity, avgPrice, name, currency, plan };
}
/** RELIANCE, NSE:RELIANCE and RELIANCE.NS are one company. */
async function notTwice(userId: number, f: { symbol: string; currency: string }, except = 0) {
  const same = (s: string, c: string) => (c === "INR" ? nseSymbol(s) : s);
  const rows = await all<{ id: number; symbol: string; currency: string }>("SELECT id, symbol, currency FROM holdings WHERE user_id = ? AND id != ?", userId, except);
  if (rows.some((r) => r.symbol === f.symbol || (r.currency === f.currency && same(r.symbol, r.currency) === same(f.symbol, f.currency)))) bad("You already have this holding. Edit it instead.");
}
/** Refuses a symbol NSE says it doesn't have. If NSE can't be reached, the holding is still saved. */
async function onNse(f: { symbol: string; currency: string }) {
  if (f.currency !== "INR") return;
  const symbol = nseSymbol(f.symbol);
  const wait = new Promise<null>((r) => setTimeout(() => r(null), 4000).unref?.());
  const said = await Promise.race([nseQuote(symbol).then(() => null, (e) => e), wait]);
  if (said instanceof HttpError && (said.status === 404 || (said.status === 422 && /not found/i.test(said.message)))) bad(`NSE has no share called ${symbol}. Check the symbol.`);
}
portfolio.post("/holdings", h(async (req, res) => {
  const f = holdingFields(req.body);
  await notTwice(req.user.id, f); await onNse(f);
  await run("INSERT INTO holdings(user_id,symbol,name,quantity,avg_price,currency,plan,created_at) VALUES (?,?,?,?,?,?,?,?)", req.user.id, f.symbol, f.name, f.quantity, f.avgPrice, f.currency, f.plan, now());
  res.status(201).json({ ok: true });
}));
portfolio.patch("/holdings/:id", h(async (req, res) => {
  const prev = await get<any>("SELECT * FROM holdings WHERE id = ? AND user_id = ?", idOf(req.params.id), req.user.id);
  if (!prev) throw new HttpError(404, "Not found.");
  const f = holdingFields(req.body, prev);
  await notTwice(req.user.id, f, prev.id);
  if (f.symbol !== prev.symbol) await onNse(f);
  await run("UPDATE holdings SET symbol=?, name=?, quantity=?, avg_price=?, currency=?, plan=? WHERE id=?", f.symbol, f.name, f.quantity, f.avgPrice, f.currency, f.plan, prev.id);
  res.json({ ok: true });
}));
portfolio.delete("/holdings/:id", h(async (req, res) => { await run("DELETE FROM holdings WHERE id = ? AND user_id = ?", idOf(req.params.id), req.user.id); res.json({ ok: true }); }));
