/** Safe to spend: held, less card debt and bills to come, over the days until money comes in. All made up. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "safe-test";
let server: Server, base = "", n = 0;
before(async () => {
  const { app } = await import("../server/app.js"); server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  // One dollar is 100 rupees.
  (await import("../server/services/fxlive.ts")).setFxFetcher((async (url: string) => {
    const q = new URL(url).searchParams, b = q.get("base")!, E: Record<string, number> = { INR: 100, USD: 1 };
    return new Response(JSON.stringify({ base: b, date: "2026-12-01", rates: Object.fromEntries(q.get("symbols")!.split(",").filter((c) => E[c]).map((c) => [c, E[c] / E[b]])) }));
  }) as any);
});
after(() => { server.close(); });
const TZ = "Asia/Kolkata", day = (off = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date(Date.now() + off * 864e5));
/** The same day `m` months earlier than `off` days from now (never past the 28th, so every month has it). */
const back = (off: number, m: number) => { const d = new Date(`${day(off)}T00:00:00Z`); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m, Math.min(28, d.getUTCDate()))).toISOString().slice(0, 10); };
async function person() {
  const ip = `10.9.0.${++n}`; let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Tz": TZ, "X-Forwarded-For": ip, Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
    const b = (await r.json().catch(() => null)) as any; assert.ok(r.status < 300, `${path}: ${JSON.stringify(b)}`); return b;
  };
  await call("POST", "/auth/register", { email: `safe${n}@example.com`, name: "Test", password: "correct horse battery", baseCurrency: "INR" });
  const account = async (name: string, balance?: string, more = {}) => (await call("POST", "/accounts", { kind: "bank", name, currency: "INR", balance, ...more })).account.id as number;
  const spend = (merchant: string, amount: string, date: string, accountId?: number, more = {}) => call("POST", "/transactions", { merchant, amount, date, accountId, force: true, ...more });
  return { call, account, spend, safe: async () => (await call("GET", "/home")).safe };
}
const credit = { kind: "card", cardType: "Credit Card" };

test("nothing is called safe until a balance is known; card debt alone doesn't count as one", async () => {
  const P = await person(); assert.equal(await P.safe(), null);
  await P.account("Card", "9000", credit); assert.equal(await P.safe(), null);
  await P.account("Bank"); assert.equal(await P.safe(), null);
});

test("held, less card debt, over thirty days when no pay date is known", async () => {
  const P = await person(); await P.account("Bank", "40000"); await P.account("Card", "10000", credit); await P.account("Dollars", "10", { currency: "USD" });
  const s = await P.safe();
  assert.deepEqual([s.heldMinor, s.owedMinor, s.leftMinor, s.days, s.payday], [4100000, 1000000, 3100000, 30, null]);
  assert.equal(s.perDayMinor, 103300, "whole rupees, rounded down");
  await P.account("New card", undefined, credit);
  assert.deepEqual((await P.safe()).unknown.map((a: any) => [a.name, a.credit]), [["New card", true]], "a card with no figure is named, not guessed");
});

test("payments added after a balance move it, ones from before don't, and deleting puts it back", async () => {
  const P = await person(), bank = await P.account("Bank", "30000"), card = await P.account("Card", "2000", credit), cash = await P.account("Cash", "1000", { kind: "cash" });
  await P.spend("Dinner", "700", day(-1), bank); assert.equal((await P.safe()).heldMinor, 3100000, "already in the balance");
  const t = (await P.spend("Lunch", "500", day(), bank)).transaction; assert.equal((await P.safe()).heldMinor, 3050000);
  await P.spend("Tea", "100", day(), cash); assert.equal((await P.safe()).heldMinor, 3040000, "cash is counted once");
  await P.spend("Shirt", "900", day(), card); assert.equal((await P.safe()).owedMinor, 290000, "owed grows");
  await P.call("POST", "/transactions", { type: "transfer", merchant: "Card bill", amount: "2900", date: day(), accountId: bank, transferAccountId: card });
  let s = await P.safe(); assert.deepEqual([s.heldMinor, s.owedMinor, s.leftMinor], [2750000, 0, 2750000], "paying a card changes nothing overall");
  await P.call("DELETE", `/transactions/${t.id}`); s = await P.safe(); assert.equal(s.heldMinor, 2800000);
  await P.call("PATCH", `/accounts/${bank}`, { balance: "5000" }); assert.equal((await P.safe()).heldMinor, 590000, "a new balance starts again");
});

test("regular bills before payday come off, those after don't; one dated ahead does too", async () => {
  const P = await person(), bank = await P.account("Bank", "60000");
  await P.call("POST", "/income/sources", { kind: "other", name: "Salary", currency: "INR", recurrence: "monthly", amount: "50000", firstDate: day(10), occurrences: "3" });
  for (const m of [3, 2, 1]) { await P.spend("Rent", "15000", back(4, m), bank); await P.spend("Netflix", "649", back(18, m), bank); await P.spend("Swiggy", "300", back(4, m), bank); }
  await P.spend("Exam fee", "2000", day(6), bank);
  const s = await P.safe();
  assert.deepEqual(s.payday, { name: "Salary", date: day(10) }); assert.equal(s.days, 10);
  assert.ok(!s.bills.some((b: any) => /Swiggy/.test(b.name)), "food isn't a bill");
  const names = s.bills.map((b: any) => b.name);
  assert.ok(names.includes("Rent") && names.includes("Exam fee"), String(names));
  if (Number(day(18).slice(8)) <= 28) assert.ok(!names.includes("Netflix"), "due after payday");
  assert.equal(s.leftMinor, 6000000 - s.billsMinor);
});

test("pay that comes every month is found without being told; interest isn't payday", async () => {
  const P = await person(), bank = await P.account("Bank", "20000");
  for (const m of [3, 2, 1]) { await P.spend("Acme Ltd", "45000", back(9, m), bank, { type: "income" }); await P.spend("Interest", "40", back(3, m), bank, { type: "income" }); }
  const s = await P.safe(); assert.equal(s.payday?.name, "Acme"); assert.ok(s.payday.date > day());
});

test("debts and bills over what's held: nothing safe, and by how much", async () => {
  const P = await person(); await P.account("Bank", "5000"); await P.account("Card", "8000", credit);
  const s = await P.safe(); assert.deepEqual([s.perDayMinor, s.leftMinor], [0, -300000]);
});

test("a tighter budget wins, and an emergency fund in an account is left alone", async () => {
  const P = await person(), bank = await P.account("Bank", "900000"), savings = await P.account("Savings", "50000");
  await P.call("PUT", "/goal", { target: "30000", accountId: savings });
  let s = await P.safe(); assert.deepEqual([s.asideMinor, s.leftMinor, s.budgetHolds], [3000000, 92000000, false], "only up to its target");
  await P.call("PATCH", "/me", { monthlyBudget: "3100" }); await P.spend("Shoes", "100", day(), bank);
  s = await P.safe(); const d = Number(day().slice(8)), left = new Date(Date.UTC(Number(day().slice(0, 4)), Number(day().slice(5, 7)), 0)).getUTCDate() - d + 1;
  assert.equal(s.budgetHolds, true); assert.equal(s.perDayMinor, Math.floor(3000 / left) * 100);
  await P.spend("Coat", "5000", day(), bank); assert.equal((await P.safe()).perDayMinor, 0, "budget used up");
});

test("days ahead: each day takes a usual day and its bills, money coming in adds, and the first day not covered is named", async () => {
  const P = await person(), bank = await P.account("Bank", "30000");
  for (const m of [3, 2, 1]) await P.spend("Rent", "15000", back(4, m), bank);
  for (let i = 1; i <= 60; i++) await P.spend("Swiggy", "1000", day(-i), bank);
  await P.spend("Sofa", "40000", day(-9), bank); // one big thing doesn't make every day dear
  await P.call("POST", "/income/sources", { kind: "scholarship", name: "Scholarship", currency: "INR", recurrence: "monthly", amount: "50000", firstDate: day(20), occurrences: "3" });
  const s = await P.safe(), a = s.ahead, at = (o: number) => a.days.find((d: any) => d.date === day(o)).leftMinor;
  assert.equal(a.usualMinor, 100000);
  assert.equal(a.days[0].date, day()); assert.equal(a.days.length, 35); assert.equal(at(0), 2900000);
  const rent = a.events.find((e: any) => e.name === "Rent"), n = a.days.findIndex((d: any) => d.date === rent.date);
  assert.equal(rent.leftMinor, 3000000 - (n + 1) * 100000 - 1500000, "as the day ends, like the calendar");
  assert.equal(a.out, day(15)); assert.equal(a.tight, day(8), "under a usual week left"); assert.deepEqual(a.lowest, { date: day(19), minor: -500000 });
  assert.equal(at(20) - at(19), 4900000, "the scholarship comes in");
  assert.equal(3000000 - 20 * s.perDayMinor - 1500000 >= 0, true, "Safe to spend's number does last until then");
});

test("days ahead: money both planned and found from its habit counts once; card debt goes on its due day", async () => {
  const P = await person(), bank = await P.account("Bank", "20000"), due = Number(day(6).slice(8));
  await P.account("Card", "4000", { ...credit, statementDay: 1, dueDay: due });
  for (const m of [3, 2, 1]) await P.spend("Acme Ltd", "45000", back(9, m), bank, { type: "income" });
  assert.equal((await P.safe()).ahead.events.filter((e: any) => e.kind === "income").length >= 1, true);
  await P.call("POST", "/income/sources", { kind: "part-time", name: "My job", currency: "INR", recurrence: "monthly", amount: "45000", firstDate: day(9), occurrences: "3" });
  const a = (await P.safe()).ahead, soon = a.events.filter((e: any) => e.kind === "income" && e.date <= day(20));
  assert.deepEqual(soon.map((e: any) => e.name), ["My job"]);
  const card = a.events.find((e: any) => e.kind === "card"); assert.equal(card.date, day(6)); assert.equal(a.days[5].leftMinor - a.days[6].leftMinor, 400000);
});

test("days ahead: with few records only bills are counted, and nothing is called tight", async () => {
  const P = await person(), bank = await P.account("Bank", "9000"); await P.spend("Tea", "50", day(-2), bank); await P.spend("Exam fee", "2000", day(6), bank);
  const a = (await P.safe()).ahead; assert.deepEqual([a.usualMinor, a.out, a.tight, a.lowest.minor], [null, null, null, 700000]);
});
