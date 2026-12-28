/** The card used last and the bell. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "extras-test";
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

test("the add screen starts on the card used last", async () => {
  const A = await person("a@example.com"), B = await person("b@example.com");
  assert.deepEqual((await A("GET", "/quick")).body, { accountId: null });
  const card = (await A("POST", "/accounts", { kind: "card", bank: "Test Bank", name: "Card", currency: "JPY" })).body.account.id;
  await A("POST", "/transactions", { merchant: "Lawson", amount: "300", date: ago(1), accountId: card });
  assert.deepEqual((await A("GET", "/quick")).body, { accountId: card });
  assert.deepEqual((await B("GET", "/quick")).body, { accountId: null }, "nobody else's card");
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

test("an update is shown once to those who were here before it, and told about when it brings two new things", async () => {
  const { newsFor, RELEASES } = await import("../shared/releases.ts"), { updateNotice, setPushSender, setPushClock } = await import("../server/services/notify.ts"), { get, run } = await import("../server/db.ts");
  for (const r of RELEASES) assert.ok(r.id && Date.parse(r.at) && (r.features?.length ?? 0) + (r.lines?.length ?? 0) + r.fixes.length, "every update says something");
  assert.deepEqual(RELEASES.map((r) => r.id), [...RELEASES.map((r) => r.id)].sort().reverse(), "newest first");
  const f = (n: string) => ({ film: "paste" as const, title: n, line: n, brief: `do ${n}` });
  const list = [{ id: "2030-03-03", at: "2030-03-03T00:00:00Z", features: [], fixes: ["C works"] }, { id: "2030-03-02", at: "2030-03-02T00:00:00Z", features: [f("two"), f("three")], fixes: ["B works"] }, { id: "2030-03-01", at: "2030-03-01T00:00:00Z", features: [f("one")], fixes: ["A works"] }];
  assert.equal(newsFor("2030-04-01", undefined, list), null, "someone new has nothing to catch up on");
  assert.deepEqual(newsFor("2029-01-01", "2030-03-02", list), { id: "2030-03-03", features: [], lines: [], fixes: ["C works"] }, "fixes alone are told too");
  assert.deepEqual(newsFor("2029-01-01", "2030-03-01", list)?.fixes, ["C works", "B works"]);
  assert.equal(newsFor("2029-01-01", "2030-03-03", list), null);
  const words = [{ id: "2030-03-04", at: "2030-03-04T00:00:00Z", lines: ["D is here", "E is here"], fixes: [] }, ...list], all = newsFor("2029-01-01", undefined, words)!;
  assert.deepEqual([all.id, all.features.map((x) => x.title), all.lines, all.fixes], ["2030-03-04", ["two", "three", "one"], ["D is here", "E is here"], ["C works", "B works", "A works"]], "whoever missed several sees them all together");

  const N = await person("news@example.com"), row = async () => (await get<any>("SELECT * FROM users WHERE email = 'news@example.com'"))!;
  assert.equal((await N("GET", "/me")).body.user.news, null);
  await run("UPDATE users SET created_at = '2020-01-01T00:00:00.000Z' WHERE email = 'news@example.com'");
  assert.equal((await N("GET", "/me")).body.user.news.id, RELEASES[0].id);
  await N("POST", "/push/subscribe", { subscription: { endpoint: "https://web.push.apple.com/news", keys: { p256dh: "BAAA", auth: "xyz" } }, tz: "UTC" });
  const sent: any[] = [], noon = Date.parse("2030-03-04T12:00:00Z"); setPushSender(async (_s: any, p: string) => { sent.push(JSON.parse(p)); }); setPushClock(() => new Date(noon));
  try {
    assert.equal(await updateNotice(await row(), [list[2]], noon), 0, "one new thing isn't worth a notification");
    assert.equal(await updateNotice(await row(), list, noon + 30 * 864e5), 0, "nor is old news");
    assert.equal(await updateNotice(await row(), list, noon), 1);
    assert.equal(await updateNotice(await row(), list, noon), 0, "once");
    assert.equal(await updateNotice(await row(), words, noon), 1, "lines count as new things");
    assert.match(sent.pop().body, /^Now you can do two, do three and do one\. D is here\. E is here\. Also fixed/);
    assert.equal(sent.length, 1); assert.match(sent[0].title, /3 new things/); assert.match(sent[0].body, /do two, do three and do one.*Also fixed: c works; b works; a works/i); assert.equal(sent[0].kind, "updates");
  } finally { setPushSender(null); setPushClock(null); }
  assert.equal((await N("PATCH", "/me", { profile: { newsSeen: "9999" } })).body.user.news?.id, RELEASES[0].id, "only a real update can be seen");
  assert.equal((await N("PATCH", "/me", { profile: { newsSeen: RELEASES[0].id } })).body.user.news, null);
});

test("no class is named like an advert, or ad blockers hide it", async () => {
  const { readdirSync, readFileSync } = await import("node:fs"), src = new URL("../src/", import.meta.url);
  const files = (readdirSync(src, { recursive: true }) as string[]).filter((f) => /\.(css|tsx)$/.test(f));
  assert.ok(files.length > 50);
  for (const f of files) {
    const text = readFileSync(new URL(f.replaceAll("\\", "/"), src), "utf8");
    const names = f.endsWith(".css") ? [...text.matchAll(/\.([a-z][\w-]*)/gi)].map((m) => m[1]) : [...text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`)/g)].flatMap((m) => (m[1] ?? m[2]).split(/[^\w-]+/));
    assert.deepEqual(names.filter((n) => /^(ads?|advert\w*|banner|sponsor\w*|promo)(-|_|$)/i.test(n)), [], f);
  }
});
