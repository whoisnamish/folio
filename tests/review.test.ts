/** Things a review caught: parallel sign-in guesses, income counted twice, card numbers from Wallet,
 *  due days past the end of a month, a new row missing from the bell, old price moves. All made up. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "review-test";
let server: Server, base = "", n = 0;
before(async () => {
  const { setNse } = await import("../server/services/nse.js");
  const reply = (o: unknown) => ({ content: [{ type: "text", text: JSON.stringify(o) }] });
  setNse(async () => ({ listTools: async () => ({ tools: [{ name: "cm_get_stock_quote", inputSchema: { properties: { symbol: { type: "string" } }, required: ["symbol"] } }] }), close: async () => {},
    callTool: async (_n: string, a: any) => reply({ stock: { symbol: a.symbol, lastTradedPrice: 110, preClosePrice: 100, change: 10, perChange: 10, latestTimestamp: "2026-12-24 15:30:00" } }) }) as any);
  const { app } = await import("../server/app.js"); server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${(server.address() as any).port}/api`;
});
after(() => { server.close(); });
async function person(email: string, currency = "JPY") {
  const ip = `10.9.0.${++n}`; let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Tz": "Asia/Tokyo", "X-Forwarded-For": ip, Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
    return { status: r.status, body: (await r.json().catch(() => null)) as any };
  };
  const made = await call("POST", "/auth/register", { email, name: "Test", password: "correct horse battery", baseCurrency: currency });
  assert.equal(made.status, 201);
  return Object.assign(call, { id: made.body.user.id as number });
}
const day = (off = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Tokyo" }).format(new Date(Date.now() + off * 864e5));

test("guesses sent all at once count against the limit like guesses sent one by one", async () => {
  const { limit } = await import("../server/auth.js");
  const r = await Promise.allSettled(Array.from({ length: 30 }, () => limit("race", 5, 60_000)));
  assert.equal(r.filter((x) => x.status === "fulfilled").length, 5);
  for (let i = 0; i < 3; i++) await assert.rejects(limit("race", 5, 60_000), /Too many attempts/);
});

test("money in recorded as income is counted once, follows its edits and fills the instalment it was expected as", async () => {
  const P = await person("income@example.com");
  const source = (await P("POST", "/income/sources", { kind: "scholarship", name: "Grant", currency: "JPY", recurrence: "monthly", amount: "100000", firstDate: day(-2), occurrences: "3" })).body;
  const sid = source.id ?? (await P("GET", "/income")).body.sources[0].id;
  const t = (await P("POST", "/transactions", { type: "income", merchant: "Grant", amount: "100000", date: day() })).body.transaction;
  assert.equal((await P("POST", `/transactions/${t.id}/link-income`, { sourceId: sid })).status, 200);
  const src = async () => (await P("GET", "/income")).body.sources[0];
  let s = await src();
  assert.equal(s.payments.length, 3, "no fourth payment");
  assert.equal(s.receivedMinor, 100000);
  assert.equal(s.payments[0].status, "received");
  const month = async () => (await P("GET", "/overview?months=3")).body.months.at(-1).in;
  assert.equal(await month(), 100000);
  await P("PATCH", `/transactions/${t.id}`, { amount: "90000" });
  assert.equal((await src()).receivedMinor, 90000);
  assert.equal(await month(), 90000);
  await P("DELETE", `/transactions/${t.id}`);
  s = await src();
  assert.equal(s.payments.length, 3, "the instalment is still expected");
  assert.equal(s.receivedMinor, 0);
  // One with no instalment to match: its payment comes and goes with it, also when it stops being money in.
  const extra = (await P("POST", "/transactions", { type: "income", merchant: "Grant bonus", amount: "7000", date: day() })).body.transaction;
  await P("POST", `/transactions/${extra.id}/link-income`, { sourceId: sid });
  assert.equal((await src()).payments.length, 4);
  await P("PATCH", `/transactions/${extra.id}`, { type: "expense" });
  assert.equal((await src()).payments.length, 3);
  assert.equal(await month(), 0);
});

test("card numbers in what Wallet or a shortcut sends are masked before they are kept", async () => {
  const P = await person("mask@example.com"), { token } = (await P("POST", "/me/ingest-token", { kind: "wallet" })).body;
  const send = (b: object) => fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) });
  await send({ text: "Card 4111 1111 1111 1111\n¥900 Silver Mart" });
  const rows = (await P("GET", "/transactions")).body.transactions;
  assert.equal(rows.length, 1);
  assert.equal(JSON.stringify(rows).includes("4111 1111"), false, "stored message");
  await send({ text: "Declined 4111 1111 1111 1111 ¥900" });
  const { get } = await import("../server/db.js");
  const last = (await get<{ ingest_last: string }>("SELECT ingest_last FROM users WHERE id = ?", P.id))!.ingest_last;
  assert.equal(last.includes("4111 1111"), false, "last attempt");
});

test("a due day past the end of the month means its last day", async () => {
  const { nextDue } = await import("../server/services/summary.js") as any;
  const iso = (t: number) => new Date(t).toISOString().slice(0, 10);
  assert.equal(iso(nextDue(Date.parse("2026-11-28"), 31)), "2026-11-30");
  assert.equal(iso(nextDue(Date.parse("2027-01-31"), 30)), "2027-02-28");
  assert.equal(iso(nextDue(Date.parse("2026-12-26"), 5)), "2027-01-05");
});

test("the bell lists something just added even when it is dated long ago", async () => {
  const P = await person("bell@example.com");
  for (let i = 0; i < 45; i++) await P("POST", "/transactions", { merchant: `Shop ${i}`, amount: "100", date: day(-1) });
  await new Promise((r) => setTimeout(r, 10));
  await P("POST", "/review");
  await new Promise((r) => setTimeout(r, 10));
  await P("POST", "/transactions", { merchant: "Old receipt", amount: "300", date: day(-90) });
  const f = (await P("GET", "/notifications")).body;
  assert.equal(f.newCount, 1);
  assert.ok(f.recent.some((t: any) => t.merchant === "Old receipt" && t.isNew));
});

test("a share's move is told once, for the day it happened, not as today's on the days after", async () => {
  const P = await person("moves@example.com", "INR");
  await P("POST", "/holdings", { symbol: "INFY", name: "Infosys", quantity: "2", avgPrice: "100", currency: "INR" });
  const { dailyChecks, setPushSender } = await import("../server/services/notify.js") as any;
  const { get, run, all } = await import("../server/db.js");
  const sent: any[] = [];
  setPushSender(async (_s: any, payload: string) => { sent.push(JSON.parse(payload)); });
  await run("INSERT INTO push_subs(user_id, endpoint, p256dh, auth, created_at) VALUES (?,?,?,?,?)", P.id, "https://push.example.com/1", "k", "a", new Date().toISOString());
  const user = await get<any>("SELECT * FROM users WHERE id = ?", P.id);
  for (const d of ["2026-12-26", "2026-12-27", "2026-12-28"]) await dailyChecks(user, d);
  const keys = (await all<{ key: string }>("SELECT key FROM notify_log WHERE user_id = ? AND key LIKE 'move:%'", P.id)).map((r) => r.key);
  assert.deepEqual(keys, ["move:INFY:2026-12-24"]);
  setPushSender(null);
});

test("a credit card's statement walks back the amount owed, not money held", async () => {
  const { buildStatement, totalsByCurrency, buildAllStatements } = await import("../src/ui/statement.ts");
  const card = { id: 1, kind: "card", cardType: "Credit Card", currency: "JPY", balanceMinor: 12000 } as any;
  const bank = { id: 2, kind: "bank", cardType: null, currency: "JPY", balanceMinor: 50000 } as any;
  const t = (id: number, accountId: number, amountMinor: number, date: string) => ({ id, accountId, amountMinor, currency: "JPY", type: "expense", date, merchant: "Shop", time: null }) as any;
  const all = [t(1, 1, 2000, "2026-11-10"), t(2, 1, 500, "2026-12-02"), t(3, 2, 1000, "2026-11-11")];
  const s = buildStatement(card, all, "2026-11");
  assert.deepEqual([s.opening, s.closing, s.debit], [9500, 11500, 2000], "owed goes up as you spend");
  assert.equal(s.rows[0].balance, 11500);
  // Held minus owed in the total.
  assert.deepEqual(totalsByCurrency(buildAllStatements([card, bank], all, "2026-11"))[0][1], { credit: 0, debit: 3000, opening: 51000 - 9500, closing: 50000 - 11500 });
});
