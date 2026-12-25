/** One-tap repeats, the bell and the anonymous tap counts. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "extras-test"; process.env.FOLIO_OWNER_EMAIL = "Owner@example.com";
let server: Server, base = "", n = 0;
before(async () => { const { app } = await import("../server/app.js"); server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${(server.address() as any).port}/api`; });
after(() => { server.close(); });
async function person(email: string) {
  const ip = `10.9.0.${++n}`; let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Forwarded-For": ip, Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
    return { status: r.status, body: (await r.json().catch(() => null)) as any };
  };
  assert.equal((await call("POST", "/auth/register", { email, name: "Test", password: "correct horse battery", baseCurrency: "JPY" })).status, 201);
  return call;
}
const today = () => new Date().toISOString().slice(0, 10), ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);

test("repeats: most-used shops first with the last price, and the last card", async () => {
  const A = await person("a@example.com"), B = await person("b@example.com");
  assert.deepEqual((await A("GET", "/quick")).body, { accountId: null, repeats: [] });
  const card = (await A("POST", "/accounts", { kind: "card", bank: "Test Bank", name: "Card", currency: "JPY" })).body.account.id;
  for (const [merchant, amount, d] of [["Lawson", "300", 9], ["Lawson", "412", 1], ["Uniqlo", "2980", 2], ["Old Shop", "50", 90]] as const) await A("POST", "/transactions", { merchant, amount, date: ago(d), accountId: card });
  await A("POST", "/transactions", { merchant: "Expense", amount: "70", date: today() }); // saved without a shop: nothing to repeat
  const q = (await A("GET", "/quick")).body;
  assert.equal(q.accountId, card);
  assert.deepEqual(q.repeats.map((r: any) => [r.merchant, r.amountMinor]), [["Lawson", 412], ["Uniqlo", 2980]], "latest price; nothing older than 60 days");
  assert.deepEqual((await B("GET", "/quick")).body.repeats, [], "nobody else's shops");
});

test("the bell: over budget, things to check, late income, a card due soon; new until reviewed", async () => {
  const C = await person("c@example.com");
  assert.deepEqual((await C("GET", "/notifications")).body, { alerts: [], recent: [], newCount: 0 });
  await C("PATCH", "/me", { monthlyBudget: "1000" });
  const due = new Date(Date.now() + 2 * 864e5).getUTCDate();
  await C("POST", "/accounts", { kind: "card", bank: "Axis Bank", name: "Card", currency: "JPY", dueDay: due });
  await C("POST", "/transactions", { merchant: "Uniqlo", amount: "1500", date: today() });
  const src = (await C("POST", "/income/sources", { kind: "part-time", name: "Shop job", currency: "JPY", amount: "50000", recurrence: "none", expectedDate: ago(3), firstDate: ago(3) })).body;
  let r = (await C("GET", "/notifications")).body;
  assert.equal(r.alerts[0].title, "¥500 over budget"); assert.equal(r.alerts[0].tone, "over");
  assert.ok(r.alerts.some((a: any) => /Axis bill due/.test(a.title)), JSON.stringify(r.alerts));
  assert.ok(src.id ?? src.source?.id, JSON.stringify(src));
  await C("POST", "/income/payments", { sourceId: src.id ?? src.source.id, expectedDate: ago(3), expected: "50000" });
  r = (await C("GET", "/notifications")).body;
  assert.ok(r.alerts.some((a: any) => /Still waiting on Shop job/.test(a.title)), JSON.stringify(r.alerts));
  assert.equal(r.newCount, 1); assert.equal(r.recent[0].merchant, "Uniqlo");
  await C("POST", "/review");
  r = (await C("GET", "/notifications")).body;
  assert.equal(r.newCount, 0); assert.equal(r.recent.length, 1, "still listed, no longer new");
});

test("tap counts: added up, junk refused, no way to tell who, and only the owner can read them", async () => {
  const D = await person("d@example.com"), O = await person("owner@example.com");
  const tap = { screen: "home", layer: "page", el: "tx", x: 3, y: 10 };
  assert.equal((await D("POST", "/taps", { device: "phone", taps: [tap, tap, { ...tap, el: "Lawson ¥412" }, { ...tap, screen: "secret" }, { ...tap, x: 99 }, { ...tap, y: -1 }, null] })).status, 200);
  await O("POST", "/taps", { device: "phone", taps: [tap] });
  assert.equal((await D("GET", "/taps")).status, 404);
  const r = (await O("GET", "/taps?device=phone")).body;
  assert.deepEqual(r.spots, [{ screen: "home", layer: "page", x: 3, y: 10, n: 3 }]);
  assert.deepEqual(r.controls, [{ screen: "home", layer: "page", el: "tx", n: 3 }]);
  const { all } = await import("../server/db.js");
  assert.deepEqual(Object.keys((await all("SELECT * FROM tap_counts"))[0] as object).sort(), ["day", "device", "el", "gx", "gy", "layer", "n", "screen"]);
  assert.equal((await D("POST", "/taps", {})).status, 400);
});
