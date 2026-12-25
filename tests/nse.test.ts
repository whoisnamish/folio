/** The NSE connection, against a pretend NSE: what's refused, what's cached, and what happens when it's down. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "nse-test";
let server: Server, base = "", cookie = "", calls: string[] = [], down = false, atOnce = 0, most = 0;
const obj = (properties: any, required: string[] = []) => ({ type: "object", properties, required, additionalProperties: false });
const TOOLS: Record<string, any[]> = {
  live: [{ name: "cm_get_stock_quote", inputSchema: obj({ symbol: { type: "string" } }, ["symbol"]) }, { name: "nse_get_gainers", inputSchema: obj({ limit: { type: "integer" } }, ["limit"]) }],
  history: [{ name: "force_gc", inputSchema: obj({}) }, { name: "get_stock_history", inputSchema: obj({ symbol: { type: "string" }, months: { type: "integer" }, endDate: { type: "string" } }, ["symbol", "months", "endDate"]) }, { name: "get_bulk_quote", inputSchema: obj({ symbols: { type: "array", items: { type: "string" } } }, ["symbols"]) }],
};
const reply = (o: unknown) => ({ content: [{ type: "text", text: JSON.stringify(o) }] });
let price = 100;
before(async () => {
  const { setNse } = await import("../server/services/nse.js");
  setNse(async (s) => { if (down) throw new Error("offline"); return {
    listTools: async () => ({ tools: TOOLS[s] }), close: async () => {},
    callTool: async (name: string, a: any) => {
      if (down) throw new Error("offline");
      calls.push(name); most = Math.max(most, ++atOnce); await new Promise((r) => setTimeout(r, 30)); atOnce--;
      if (a.symbol === "ZZZZ") return reply({ error: "Symbol 'ZZZZ' not found" });
      if (name === "cm_get_stock_quote") return reply({ stock: { symbol: a.symbol, lastTradedPrice: price, preClosePrice: 95, change: 5, perChange: 5.26, fiftyTwoWeekHigh: 120, fiftyTwoWeekLow: 80, volume: 10, latestTimestamp: "2026-12-24 16:00:28" } });
      if (name === "get_stock_history") return a.endDate === "today" ? reply({ data: [{ date: "2026-12-23", close: 95 }, { date: "2026-12-24", close: 100 }], next_end_date: "2026-09-24" }) : reply({ error: "Symbol not found" });
      return reply({ ok: 1 });
    } }; });
  const { app } = await import("../server/app.js"); server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  const r = await fetch(`${base}/auth/register`, { method: "POST", headers: { "Content-Type": "application/json", "X-Folio": "1" }, body: JSON.stringify({ email: "n@example.com", name: "N", password: "correct horse battery" }) });
  cookie = r.headers.get("set-cookie")!.split(";")[0];
});
after(() => { server.close(); });
const get = async (p: string, c = cookie) => { const r = await fetch(base + p, { headers: { Cookie: c } }); return { status: r.status, body: await r.json() as any }; };
const post = async (p: string, b: unknown) => { const r = await fetch(base + p, { method: "POST", headers: { "Content-Type": "application/json", "X-Folio": "1", Cookie: cookie }, body: JSON.stringify(b) }); return { status: r.status, body: await r.json() as any }; };
const call = (server: unknown, tool: unknown, args?: unknown) => post("/nse/call", { server, tool, args });

test("tools: both servers, without the maintenance one, and only when signed in", async () => {
  assert.equal((await get("/nse/tools", "")).status, 401);
  assert.deepEqual((await get("/nse/tools")).body.tools.map((t: any) => t.name), ["cm_get_stock_quote", "nse_get_gainers", "get_stock_history", "get_bulk_quote"]);
});
test("refused before anything reaches NSE: other servers, links, unknown tools, wrong inputs", async () => {
  calls = [];
  for (const [s, t, a, code] of [["https://evil.example/mcp", "x", {}, 400], ["constructor", "x", {}, 400], ["history", "force_gc", {}, 404], ["live", "nope", {}, 404], ["live", "cm_get_stock_quote", {}, 400], ["live", "cm_get_stock_quote", { symbol: 5 }, 400],
    ["live", "cm_get_stock_quote", { symbol: "TCS", extra: 1 }, 400], ["live", "nse_get_gainers", { limit: "ten" }, 400], ["live", "nse_get_gainers", [1], 400], ["history", "get_bulk_quote", { symbols: Array(60).fill("A") }, 400]] as const)
    assert.equal((await call(s, t, a)).status, code, `${s} ${t} ${JSON.stringify(a).slice(0, 40)}`);
  assert.deepEqual(calls, []);
});
test("a bad symbol is a clear error, not an empty price", async () => {
  const r = await call("live", "cm_get_stock_quote", { symbol: "ZZZZ" });
  assert.equal(r.status, 422); assert.match(r.body.error, /ZZZZ.*not found/);
});
test("a holding NSE has never heard of is refused, and prices can be typed with commas", async () => {
  const bad = await post("/holdings", { symbol: "ZZZZ", name: "Nobody", quantity: 1, avgPrice: 10, currency: "INR" });
  assert.equal(bad.status, 400); assert.match(bad.body.error, /no share called ZZZZ/);
  assert.equal((await post("/holdings", { symbol: "COMMA", name: "Comma", quantity: "1,000", avgPrice: "1,25,000.50", currency: "USD" })).status, 201);
  const h = (await get("/portfolio")).body.holdings.find((x: any) => x.symbol === "COMMA");
  assert.deepEqual([h.quantity, h.avgPrice], [1000, 125000.5]);
  assert.equal((await post("/holdings", { symbol: "BLANK", name: "Blank", quantity: " ", avgPrice: "1", currency: "USD" })).status, 400);
  const { run } = await import("../server/db.js"); await run("DELETE FROM holdings WHERE symbol = 'COMMA'");
});
test("answers are shared for a minute, and at most three calls run at once", async () => {
  calls = []; most = 0;
  await Promise.all([1, 2, 3].map(() => call("live", "cm_get_stock_quote", { symbol: "TCS" })));
  await call("live", "cm_get_stock_quote", { symbol: "TCS" });
  assert.equal(calls.length, 1);
  await Promise.all("ABCDEFGH".split("").map((s) => call("live", "cm_get_stock_quote", { symbol: s })));
  assert.equal(calls.length, 9); assert.ok(most <= 3, `${most} at once`);
});
test("prices rest while the market is closed", async () => {
  const { marketOpen } = await import("../server/services/nse.js");
  const at = (t: string) => marketOpen(Date.parse(`${t}+05:30`));
  assert.deepEqual([at("2026-12-24T10:00"), at("2026-12-24T17:00"), at("2026-12-26T11:00")], [true, false, false]);
});
test("when NSE is down: the last good answer with its time, or a plain error", async () => {
  const { run } = await import("../server/db.js");
  const old = new Date(Date.now() - 3600e3).toISOString();
  await run("UPDATE market_cache SET fetched_at = ? WHERE key LIKE 'nse:live:%'", old);
  down = true;
  const r = await call("live", "cm_get_stock_quote", { symbol: "TCS" });
  assert.equal(r.status, 200); assert.equal(r.body.stale, true); assert.equal(r.body.fetchedAt, old);
  assert.equal((await call("live", "cm_get_stock_quote", { symbol: "NEVERSEEN" })).status, 502);
  down = false;
});
test("shares are priced, BSE symbols by their NSE price; history stops at the listing date", async () => {
  assert.equal((await post("/holdings", { symbol: "RELIANCE", name: "Reliance", quantity: 2, avgPrice: 90, currency: "INR" })).status < 300, true);
  await post("/holdings", { symbol: "LT.BSE", name: "Larsen & Toubro", quantity: 1, avgPrice: 10, currency: "INR" });
  const p = (await get("/portfolio?range=3M")).body, h = p.holdings.find((x: any) => x.symbol === "RELIANCE");
  assert.equal(h.price, 100); assert.equal(h.gain, 20); assert.equal(h.priceDate, "2026-12-24T10:30:28.000Z", "NSE's own time");
  assert.equal(p.holdings.find((x: any) => x.symbol !== "RELIANCE").price, 100);
  assert.equal((await get("/nse/stock/RELIANCE?range=1Y")).body.points.length, 2);
  assert.equal((await get("/nse/stock/ZZZZ")).status, 422);
});
