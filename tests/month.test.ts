/** The month's card: only for a month that is over, and only what Folio really knows. All made up. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "month-test";
let server: Server, base = "", n = 0;
before(async () => { const { app } = await import("../server/app.js"); server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${(server.address() as any).port}/api`; });
after(() => { server.close(); });
const TZ = "Asia/Tokyo", now = new Intl.DateTimeFormat("en-CA", { timeZone: TZ }).format(new Date()).slice(0, 7);
const month = (by: number) => new Date(Date.UTC(Number(now.slice(0, 4)), Number(now.slice(5)) - 1 + by, 1)).toISOString().slice(0, 7);
async function person() {
  const ip = `10.9.1.${++n}`; let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Tz": TZ, "X-Forwarded-For": ip, Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
    const b = (await r.json().catch(() => null)) as any; assert.ok(r.status < 300, `${path}: ${JSON.stringify(b)}`); return b;
  };
  await call("POST", "/auth/register", { email: `month${n}@example.com`, name: "Test", password: "correct horse battery", baseCurrency: "JPY" });
  const add = (merchant: string, amount: number, date: string, more = {}) => call("POST", "/transactions", { merchant, amount: String(amount), currency: "JPY", date, force: true, ...more });
  return { call, add, card: async (m = month(-1)) => (await call("GET", `/month-end?month=${m}`)).monthEnd };
}

test("an account with nothing last month gets no card, nor does a month that isn't over", async () => {
  const P = await person(); assert.equal(await P.card(), null);
  await P.add("Lawson", 500, `${now}-01`); assert.equal(await P.card(), null); assert.equal(await P.card(now), null);
});

test("without a budget, income or a habit, only what was spent is said", async () => {
  const P = await person(); await P.add("Lawson", 500, `${month(-1)}-10`);
  const c = await P.card();
  assert.deepEqual([c.spentMinor, c.beforeMinor, c.leftMinor, c.place, c.keptMinor], [500, null, null, null, null]);
});

test("everything known: the month before, the budget, the most visited place and what was kept", async () => {
  const P = await person(), m = month(-1), b = month(-2);
  await P.call("PATCH", "/me", { monthlyBudget: "10000" });
  await P.add("Aeon", 9000, `${b}-03`);
  for (const d of ["02", "09", "16"]) await P.add("Starbucks", 600, `${m}-${d}`);
  for (const d of ["03", "04"]) await P.add("Aeon", 2500, `${m}-${d}`);
  await P.add("Work", 20000, `${m}-25`, { type: "income" });
  const c = await P.card();
  assert.deepEqual([c.month, c.spentMinor, c.beforeMinor, c.leftMinor, c.keptMinor, c.about], [m, 6800, 9000, 3200, 13200, false]);
  assert.deepEqual(c.place, { name: "Starbucks", visits: 3, spentMinor: 1800 });
  assert.ok(c.top.spentMinor > 0 && c.top.name);
});

test("a month before that was only partly recorded isn't compared with, and overspending is below zero", async () => {
  const P = await person(); await P.call("PATCH", "/me", { monthlyBudget: "1000" });
  await P.add("Aeon", 300, `${month(-2)}-20`); await P.add("Aeon", 1500, `${month(-1)}-05`);
  const c = await P.card(); assert.equal(c.beforeMinor, null); assert.equal(c.leftMinor, -500);
});
