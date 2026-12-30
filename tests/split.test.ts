/** Split with friends: the sums, the budget, paying back, rent every month, and the link. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { carryParts, equalParts, payWay } from "../shared/split.ts";
import { Shares, stepFor } from "../src/coin/shares.ts";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "split-test";
let server: Server, base = "", n = 0;
before(async () => { const { app } = await import("../server/app.js"); server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${(server.address() as any).port}/api`; });
after(() => { server.close(); });
async function person(email?: string) {
  const ip = `10.11.0.${++n}`; let cookie = "";
  const call = async (method: string, path: string, body?: unknown) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Forwarded-For": ip, Cookie: cookie }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get("set-cookie"); if (c) cookie = c.split(";")[0];
    return { status: r.status, body: (await r.json().catch(() => null)) as any };
  };
  if (email) assert.equal((await call("POST", "/auth/register", { email, name: "Test Person", password: "correct horse battery", baseCurrency: "JPY" })).status, 201);
  return call;
}
type Call = Awaited<ReturnType<typeof person>>;
const today = () => new Date().toISOString().slice(0, 10), ago = (d: number) => new Date(Date.now() - d * 864e5).toISOString().slice(0, 10);
const friend = async (A: Call, name: string) => (await A("POST", "/friends", { name })).body.friend.id as number;
const paid = async (A: Call, merchant: string, amount: string, date = today()) => (await A("POST", "/transactions", { merchant, amount, date, force: true })).body.transaction.id as number;
const who = (v: any, name: string) => v.friends.find((f: any) => f.name === name);
const spent = async (A: Call, date = today()) => (await A("GET", `/budget?month=${date.slice(0, 7)}`)).body.summary.spent;

test("parts always add up", () => {
  assert.deepEqual(equalParts(1000, 3), [334, 333, 333]); assert.deepEqual(equalParts(2, 3), [1, 1, 0]); assert.deepEqual(equalParts(5, 0), []);
  assert.deepEqual(carryParts([{ friend: false, minor: 60 }, { friend: true, minor: 40 }], 110, false), [70, 40], "a friend's agreed amount stays");
  const less = carryParts([{ friend: false, minor: 10 }, { friend: true, minor: 90 }], 50, false);
  assert.deepEqual(less, [5, 45]);
});

test("sharing on the coin: joining, sliding, typing and leaving never lose a yen", () => {
  assert.equal(stepFor(12600), 50); assert.equal(stepFor(90), 1); assert.equal(stepFor(8000000), 20000);
  const people = [0, 1, 2, 3].map((id) => ({ id, amt: 0 })), [me, a, b, c] = people, S = new Shares<(typeof people)[0]>(12601), sum = () => S.inn.reduce((n, p) => n + p.amt, 0);
  S.join(me); S.join(a); S.join(b); assert.deepEqual(S.inn.map((p) => p.amt), [4201, 4200, 4200]); assert.equal(S.custom, false);
  S.pair(a, b, 6137); assert.equal(a.amt, 6150); assert.equal(b.amt, 2250); assert.equal(S.custom, true);
  assert.equal(S.pair(a, b, 4230), true, "half and half is easy to find"); assert.equal(S.custom, false);
  S.type(a, 5000); assert.equal(a.amt, 5000); assert.equal(sum(), 12601);
  S.join(c); assert.equal(sum(), 12601); assert.ok(c.amt > 0);
  S.type(b, 99999); assert.equal(b.amt, 12601); assert.equal(sum(), 12601); S.type(b, 1); assert.equal(sum(), 12601);
  S.leave(b); assert.equal(sum(), 12601); S.leave(c); S.leave(a); assert.deepEqual(S.inn.map((p) => p.amt), [12601]); assert.equal(S.custom, false);
  for (let i = 0; i < 400; i++) { const p = people[1 + (i % 3)], q = S.inn[(i * 7) % S.inn.length]; if (i % 5 === 0 && S.has(p)) S.leave(p); else if (!S.has(p)) S.join(p, i % (S.inn.length + 1)); else if (i % 2 && q !== p) S.pair(p, q, (i * 977) % 12601); else S.type(p, (i * 613) % 13000); assert.equal(sum(), 12601, `step ${i}`); assert.ok(S.inn.every((x) => x.amt >= 0 && Number.isInteger(x.amt)), `step ${i}`); }
});

test("what's written under 'How friends pay you' becomes something to tap or copy", () => {
  assert.equal(payWay("  ", "4200", "JPY", "Test"), null);
  assert.deepEqual(payWay("PayPay: test-id", "4200", "JPY", "Test"), { kind: "note", text: "PayPay: test-id" });
  assert.deepEqual(payWay("https://www.example.com/me", "42", "USD", "Test"), { kind: "link", text: "https://www.example.com/me", url: "https://www.example.com/me", to: "example.com" });
  assert.equal(payWay("UPI: test.person@okbank", "42.50", "INR", "Test P")!.url, "upi://pay?pa=test.person%40okbank&pn=Test%20P&am=42.50&cu=INR");
  assert.equal(payWay("test@example.com", "42", "INR", "T")!.kind, "note", "an email address isn't a UPI ID"); assert.equal(payWay("javascript:alert(1)", "1", "INR", "T")!.kind, "note");
});

test("a dinner: only your own part counts as spending, and paying back closes it", async () => {
  const A = await person("a@split.test"), aarav = await friend(A, "Aarav"), mei = await friend(A, "Mei");
  assert.equal((await A("POST", "/friends", { name: "aarav" })).status, 400, "one of each name");
  const t = await paid(A, "Torikizoku", "10000");
  assert.equal(await spent(A), 10000);
  const s = (await A("POST", "/splits", { txnId: t, parts: [{ friendId: null }, { friendId: aarav }, { friendId: mei }] })).body.split;
  assert.deepEqual(s.parts.map((p: any) => p.minor), [3334, 3333, 3333]);
  assert.equal(await spent(A), 3334);
  assert.equal((await A("POST", "/splits", { txnId: t, parts: [{ friendId: null }, { friendId: mei }] })).status, 400, "once is enough");
  const row = (await A("GET", "/transactions")).body.transactions[0]; assert.equal(row.splitId, s.id); assert.equal(row.sharedMinor, 6666); assert.equal(row.amountMinor, 10000, "the bank still says all of it");
  let v = (await A("GET", "/friends")).body; assert.equal(v.owedMinor, 6666); assert.equal(who(v, "Mei").netMinor, 3333);
  assert.equal((await A("DELETE", `/friends/${mei}`)).status, 400, "not while money is open");
  // Part of it, then the rest, then undone.
  await A("POST", `/friends/${mei}/settle`, { currency: "JPY", amount: "1000" });
  v = (await A("GET", "/friends")).body; assert.equal(who(v, "Mei").netMinor, 2333); assert.equal(who(v, "Mei").paidMinor, 1000);
  assert.equal((await A("POST", `/friends/${mei}/settle`, { currency: "JPY", amount: "9999" })).status, 400);
  const was = (await A("POST", `/friends/${mei}/settle`, { currency: "JPY" })).body.was;
  assert.equal(who((await A("GET", "/friends")).body, "Mei").netMinor, 0);
  await A("POST", "/splits/undo", { was });
  assert.equal(who((await A("GET", "/friends")).body, "Mei").netMinor, 2333);
  await A("POST", `/splits/${s.id}/parts/${s.parts[2].id}/paid`, {});
  assert.equal((await A("DELETE", `/friends/${mei}`)).status, 200);
  assert.equal(await spent(A), 3334, "being paid back changes no spending");
});

test("shares of your own choosing have to add up", async () => {
  const A = await person("b@split.test"), f = await friend(A, "Sara"), t = await paid(A, "Uniqlo", "5000");
  const send = (mine: string, hers: string) => A("POST", "/splits", { txnId: t, equal: false, parts: [{ friendId: null, amount: mine }, { friendId: f, amount: hers }] });
  assert.match((await send("1000", "3000")).body.error, /¥1,000 isn't shared out yet/); assert.match((await send("3000", "3000")).body.error, /¥1,000 too much/);
  assert.equal((await send("0", "5000")).status, 201, "all of it was theirs"); assert.equal(await spent(A), 0);
  // A corrected amount follows; a payment that goes takes its split along.
  await A("PATCH", `/transactions/${t}`, { amount: "6000" });
  assert.equal((await A("GET", "/friends")).body.owedMinor, 6000);
  await A("DELETE", `/transactions/${t}`);
  const v = (await A("GET", "/friends")).body; assert.equal(v.owedMinor, 0); assert.equal(v.splits.length, 0);
});

test("a friend paid: you owe, and what you each owe is taken off the other", async () => {
  const A = await person("c@split.test"), y = await friend(A, "Yuki");
  assert.equal((await A("POST", "/splits", { name: "Cinema", total: "3600", payerId: y, parts: [{ friendId: y }] })).status, 400, "you have to be in it");
  await A("POST", "/splits", { name: "Cinema", total: "3600", payerId: y, parts: [{ friendId: null }, { friendId: y }] });
  let v = (await A("GET", "/friends")).body; assert.equal(v.oweMinor, 1800); assert.equal(who(v, "Yuki").netMinor, -1800);
  const t = await paid(A, "Lawson", "1000"); await A("POST", "/splits", { txnId: t, parts: [{ friendId: null }, { friendId: y }] });
  v = (await A("GET", "/friends")).body; assert.equal(who(v, "Yuki").netMinor, -1300); assert.equal(v.owedMinor, 0);
  await A("POST", `/friends/${y}/settle`, { currency: "JPY" });
  assert.deepEqual(who((await A("GET", "/friends")).body, "Yuki").net, []);
});

test("rent every month is shared as it arrives, once, until it's stopped", async () => {
  const A = await person("d@split.test"), f = await friend(A, "Sara");
  const t = await paid(A, "Sakura House", "96000", ago(62));
  const s = (await A("POST", "/splits", { txnId: t, repeat: "monthly", parts: [{ friendId: null }, { friendId: f }] })).body.split;
  await paid(A, "Sakura House", "500", ago(60));
  await paid(A, "Sakura House", "98000", ago(31));
  let v = (await A("GET", "/friends")).body;
  assert.equal(v.splits.length, 2, "not the small one two days later"); assert.equal(who(v, "Sara").netMinor, 48000 + 49000);
  await A("DELETE", `/splits/${v.splits[0].id}`);
  await paid(A, "Sakura House", "98000", ago(1));
  v = (await A("GET", "/friends")).body; assert.deepEqual(v.splits.map((x: any) => x.id), [s.id]);
});

test("the link shows one part, takes 'I've paid', and nobody else's Folio is reachable", async () => {
  const A = await person("e@split.test"), B = await person("f@split.test"), out = await person(), f = await friend(A, "Aarav"), t = await paid(A, "Torikizoku", "4000");
  const s = (await A("POST", "/splits", { txnId: t, parts: [{ friendId: null }, { friendId: f }] })).body.split, part = s.parts[1].id;
  await A("PUT", "/pay-to", { payTo: "PayPay: test-id" });
  const path = (await A("POST", `/splits/${s.id}/parts/${part}/link`)).body.path;
  assert.equal((await A("POST", `/splits/${s.id}/parts/${part}/link`)).body.path, path, "the same link again");
  const seen = (await out("GET", `/share/${path.slice(3)}`)).body;
  assert.deepEqual(seen, { owner: "Test", friend: "Aarav", slot: 1, name: "Torikizoku", date: today(), totalMinor: 4000, people: 2, currency: "JPY", minor: 2000, leftMinor: 2000, claimed: false, payTo: "PayPay: test-id" });
  assert.equal((await out("GET", "/share/AAAAAAAAAAAAAAAAAAAAAAAA")).status, 404);
  assert.equal((await out("POST", `/share/${path.slice(3)}/paid`, {})).body.claimed, true);
  const v = (await A("GET", "/friends")).body; assert.equal(who(v, "Aarav").claimed, true); assert.equal(who(v, "Aarav").netMinor, 2000, "still yours to confirm");
  assert.equal((await out("GET", "/friends")).status, 401);
  for (const [m, p, b] of [["GET", `/splits/${s.id}`], ["DELETE", `/splits/${s.id}`], ["PATCH", `/friends/${f}`, { name: "X" }], ["POST", `/friends/${f}/settle`, { currency: "JPY" }], ["POST", `/splits/${s.id}/parts/${part}/link`], ["POST", "/splits", { txnId: t, parts: [{ friendId: null }] }], ["POST", "/splits", { name: "x", total: "10", parts: [{ friendId: null }, { friendId: f }] }]] as const)
    assert.equal((await B(m, p, b)).status, 404, `${m} ${p}`);
  await B("POST", "/splits/undo", { was: [{ id: part, paidMinor: 2000 }] });
  assert.equal(who((await A("GET", "/friends")).body, "Aarav").netMinor, 2000, "nobody else's undo");
  await A("DELETE", `/splits/${s.id}`);
  assert.equal((await out("GET", `/share/${path.slice(3)}`)).status, 404); assert.equal(await spent(A), 4000);
});
