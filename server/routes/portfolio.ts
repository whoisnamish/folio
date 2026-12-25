import { Router } from "express";
import { all, get, run, insert, now } from "../db.js";
import { h, bad, idOf } from "./core.js";
import { HttpError, type User } from "../auth.js";
import { CURRENCIES } from "../../shared/money.js";
import { candles, credsFor, holdings as growwHoldings, isRange, MarketError, quote, type Range } from "../services/groww.js";
import { nseHistory, nseQuote } from "../services/nse.js";
import { liveRates, previousRates } from "../services/fxlive.js";

export const portfolio = Router();
const round = (n: number, d = 2) => Math.round(n * 10 ** d) / 10 ** d;

export interface HoldingView {
  id: number; symbol: string; name: string; quantity: number; avgPrice: number; currency: string; cost: number; plan: string | null;
  price: number | null; priceDate: string | null; previousClose: number | null; dayChange: number | null; dayChangePct: number | null;
  value: number | null; gain: number | null; gainPct: number | null; stale: boolean; error: string | null; allocationPct: number | null;
}

/**
 * Portfolio maths. Prices come from Groww (NSE/BSE, rupees), so only INR holdings are priced; anything
 * else counts at cost and is never valued by guesswork.
 */
export async function portfolioView(user: User, force = false, range: Range = "1M") {
  const creds = credsFor(user);
  const rows = await all<any>("SELECT * FROM holdings WHERE user_id = ? ORDER BY symbol", user.id);
  const holdings: HoldingView[] = [];
  const histories = new Map<string, { t: number; close: number }[]>();
  let notice: string | null = null;
  let fetchedAt: string | null = null;
  const priceOne = async (r: any): Promise<HoldingView> => {
    const v: HoldingView = {
      id: r.id, symbol: r.symbol, name: r.name, quantity: r.quantity, avgPrice: r.avg_price, currency: r.currency, cost: round(r.quantity * r.avg_price), plan: r.plan ?? null,
      price: null, priceDate: null, previousClose: null, dayChange: null, dayChangePct: null, value: null, gain: null, gainPct: null, stale: false, error: null, allocationPct: null,
    };
    if (creds && r.currency === "INR") {
      try {
        const q = await quote(creds, r.symbol, force);
        v.price = q.data.last; v.stale = q.stale; v.priceDate = q.fetchedAt;
        if (!fetchedAt || q.fetchedAt < fetchedAt) fetchedAt = q.fetchedAt;
        if (q.stale) notice = "Some prices could not be refreshed; showing the last saved values.";
        v.value = round(r.quantity * v.price);
        v.gain = round(v.value - v.cost);
        v.gainPct = v.cost ? round((v.gain / v.cost) * 100) : null;
        if (q.data.prevClose != null) { v.previousClose = q.data.prevClose; v.dayChange = round(r.quantity * (q.data.dayChange ?? 0)); v.dayChangePct = q.data.dayChangePct != null ? round(q.data.dayChangePct) : null; }
        try { histories.set(r.symbol, (await candles(creds, r.symbol, range, force)).data); } catch { /* the chart simply leaves this holding out */ }
      } catch (e) {
        v.error = e instanceof MarketError ? e.message : "Price unavailable.";
        if (e instanceof MarketError && e.code !== "not_found") notice = e.message;
      }
    } else if (r.currency !== "INR") v.error = "Only Indian shares are priced.";
    else if (/^BSE[:_]|\.(BO|BSE)$/i.test(r.symbol)) v.error = "BSE prices need a Groww key.";
    else {
      // No Groww key: NSE's public data, a few minutes behind.
      const symbol = String(r.symbol).toUpperCase().replace(/^NSE[:_]|\.(NS|NSE)$/g, "");
      try {
        const months = { "1W": 1, "1M": 1, "3M": 3, "1Y": 12 }[range as string];
        const past = months ? nseHistory(symbol, months).catch(() => []) : null; // asked for alongside the price
        const q = await nseQuote(symbol);
        v.price = q.data.last; v.stale = q.stale; v.priceDate = q.fetchedAt;
        if (!fetchedAt || q.fetchedAt < fetchedAt) fetchedAt = q.fetchedAt;
        v.value = round(r.quantity * v.price); v.gain = round(v.value - v.cost); v.gainPct = v.cost ? round((v.gain / v.cost) * 100) : null;
        if (q.data.prevClose != null) { v.previousClose = q.data.prevClose; v.dayChange = round(r.quantity * (q.data.dayChange ?? 0)); v.dayChangePct = q.data.dayChangePct != null ? round(q.data.dayChangePct) : null; }
        if (past) { const pts = await past; if (pts.length > 1) histories.set(r.symbol, range === "1W" ? pts.slice(-6) : pts); }
      } catch (e: any) { v.error = e?.message ?? "Price unavailable."; }
    }
    return v;
  };
  // Groww one at a time, as its limits prefer; NSE is already held to three at once.
  if (creds) for (const r of rows) holdings.push(await priceOne(r)); else holdings.push(...await Promise.all(rows.map(priceOne)));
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
    holdings, totals, notice, hasKey: !!creds, source: creds?.kind ?? (rows.length ? "nse" : null), fetchedAt, range,
    contributors: { dayUp: by((x) => x.dayChange, 1), dayDown: by((x) => x.dayChange, -1), totalUp: by((x) => x.gain, 1), totalDown: by((x) => x.gain, -1) },
    movers: priced.filter((x) => Math.abs(x.dayChangePct ?? 0) >= 3).map((x) => ({ symbol: x.symbol, name: x.name, dayChangePct: x.dayChangePct })),
  };
}

const needCreds = (user: User) => credsFor(user) ?? (() => { throw new HttpError(400, "Connect Groww in Settings first."); })();
const marketFail = (e: unknown): never => { throw e instanceof MarketError ? new HttpError(e.code === "rate_limit" ? 429 : e.code === "not_found" ? 404 : 502, e.message) : e; };
const rangeOf = (q: unknown): Range => (isRange(String(q ?? "").toUpperCase()) ? (String(q).toUpperCase() as Range) : "1M");

portfolio.get("/portfolio", h(async (req, res) => res.json(await portfolioView(req.user, req.query.refresh === "1", rangeOf(req.query.range)))));

/** One stock: live quote, price history for the range, and the user's position in it if any. */
portfolio.get("/portfolio/stock/:symbol", h(async (req, res) => {
  const symbol = String(req.params.symbol).toUpperCase();
  if (!/^[A-Z0-9:&.\-]{1,24}$/.test(symbol)) bad("Enter a valid symbol.");
  const c = needCreds(req.user), range = rangeOf(req.query.range);
  // ?refresh=1 asks Groww for the price right now instead of the copy cached for up to two minutes.
  const q = await quote(c, symbol, req.query.refresh === "1").catch(marketFail);
  const k = await candles(c, symbol, range).catch(() => null);
  const holding = await get<any>("SELECT id, quantity, avg_price AS \"avgPrice\", name FROM holdings WHERE user_id = ? AND symbol = ?", req.user.id, symbol);
  res.json({ symbol, quote: q.data, stale: q.stale, fetchedAt: q.fetchedAt, range, points: k?.data ?? [], holding: holding ?? null });
}));

/** Pull the demat holdings from Groww: new symbols are added, ones imported before are updated. */
portfolio.post("/portfolio/sync", h(async (req, res) => {
  const c = needCreds(req.user);
  const list = await growwHoldings(c).catch(marketFail);
  let added = 0, updated = 0;
  for (const g of list) {
    const prev = await get<any>("SELECT id FROM holdings WHERE user_id = ? AND symbol = ?", req.user.id, g.symbol);
    if (prev) { await run("UPDATE holdings SET quantity=?, avg_price=?, source='groww' WHERE id=?", g.quantity, g.avgPrice, prev.id); updated++; }
    else { await run("INSERT INTO holdings(user_id,symbol,name,quantity,avg_price,currency,plan,created_at,source) VALUES (?,?,?,?,?,?,?,?,?)", req.user.id, g.symbol, g.symbol, g.quantity, g.avgPrice, "INR", null, now(), "groww"); added++; }
  }
  res.json({ added, updated, total: list.length });
}));

/** Check the saved Groww credentials end to end and say exactly what failed (the key itself is never returned). */
portfolio.post("/portfolio/test", h(async (req, res) => {
  const c = credsFor(req.user);
  if (!c) return res.json({ ok: false, source: null, error: "No Groww key is saved for this account. Add one below, or set GROWW_API_KEY and GROWW_API_SECRET (or GROWW_ACCESS_TOKEN) with GROWW_OWNER_EMAIL in the server's environment." });
  try {
    const list = await growwHoldings(c);
    res.json({ ok: true, source: c.kind, holdings: list.length });
  } catch (e) {
    // Shapes only (lengths and kind), never the values, so a wrong paste can be spotted.
    const check = c.kind === "user" ? { mode: c.totpSeed ? "totp" : c.secret ? "approval" : "token", keyLength: (c.apiKey ?? c.token ?? "").length, secretLength: (c.secret ?? c.totpSeed ?? "").length, keyIsJwt: /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(c.apiKey ?? c.token ?? "") } : undefined;
    res.json({ ok: false, source: c.kind, check, error: e instanceof MarketError ? e.message : "Unexpected error talking to Groww." });
  }
}));

/** Live exchange rates for showing a balance in another currency. */
portfolio.get("/fx/live", h(async (req, res) => {
  const base = String(req.query.base ?? req.user.base_currency).toUpperCase();
  const to = String(req.query.to ?? "INR,USD,JPY").split(",").filter((x) => CURRENCIES.includes(x.toUpperCase()));
  if (!CURRENCIES.includes(base)) bad("Unsupported currency.");
  const latest = await liveRates(base, to);
  // ?change=1 adds the previous reference day's rates, for a daily % change.
  res.json(req.query.change === "1" ? { ...latest, previous: await previousRates(base, to, latest.date) } : latest);
}));

function holdingFields(b: any, prev?: any) {
  const symbol = b.symbol !== undefined ? String(b.symbol).trim().toUpperCase() : prev?.symbol;
  if (!/^[A-Z0-9:&.\-]{1,24}$/.test(symbol ?? "")) bad("Enter a valid NSE symbol, for example RELIANCE.");
  const quantity = b.quantity !== undefined ? Number(b.quantity) : prev?.quantity;
  const avgPrice = b.avgPrice !== undefined ? Number(b.avgPrice) : prev?.avg_price;
  if (!(quantity > 0) || !isFinite(quantity)) bad("Enter a quantity greater than zero.");
  if (!(avgPrice >= 0) || !isFinite(avgPrice)) bad("Enter your average purchase price.");
  const name = b.name !== undefined ? String(b.name).trim().slice(0, 80) : prev?.name;
  if (!name) bad("Enter the company name.");
  const currency = b.currency !== undefined ? String(b.currency).toUpperCase() : prev?.currency;
  if (!CURRENCIES.includes(currency)) bad("Unsupported currency.");
  const plan = b.plan !== undefined ? String(b.plan ?? "").trim().slice(0, 60) || null : prev?.plan ?? null;
  return { symbol, quantity, avgPrice, name, currency, plan };
}
portfolio.post("/holdings", h(async (req, res) => {
  const f = holdingFields(req.body);
  if (await get("SELECT 1 FROM holdings WHERE user_id = ? AND symbol = ?", req.user.id, f.symbol)) bad("You already have this holding. Edit it instead.");
  await run("INSERT INTO holdings(user_id,symbol,name,quantity,avg_price,currency,plan,created_at) VALUES (?,?,?,?,?,?,?,?)", req.user.id, f.symbol, f.name, f.quantity, f.avgPrice, f.currency, f.plan, now());
  res.status(201).json({ ok: true });
}));
portfolio.patch("/holdings/:id", h(async (req, res) => {
  const prev = await get<any>("SELECT * FROM holdings WHERE id = ? AND user_id = ?", idOf(req.params.id), req.user.id);
  if (!prev) throw new HttpError(404, "Not found.");
  const f = holdingFields(req.body, prev);
  await run("UPDATE holdings SET symbol=?, name=?, quantity=?, avg_price=?, currency=?, plan=? WHERE id=?", f.symbol, f.name, f.quantity, f.avgPrice, f.currency, f.plan, prev.id);
  res.json({ ok: true });
}));
portfolio.delete("/holdings/:id", h(async (req, res) => { await run("DELETE FROM holdings WHERE id = ? AND user_id = ?", idOf(req.params.id), req.user.id); res.json({ ok: true }); }));
