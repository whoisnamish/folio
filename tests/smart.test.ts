import { test, before, after, beforeEach } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { learnShape, matchShape } from "../shared/shapes.ts";

process.env.FOLIO_DB = ":memory:";
process.env.FOLIO_SECRET = "test-secret";
process.env.AI_GATEWAY_API_KEY = "test-key";

// The model is played by a script: these tests are about what Folio sends, what it believes and what it remembers.
let server: Server, base = "", answer: any = null, sent: any[] = [];
const real = globalThis.fetch;
globalThis.fetch = (async (url: any, init: any) => {
  if (!String(url).startsWith("https://ai-gateway.vercel.sh/")) return real(url, init);
  sent.push(JSON.parse(init.body));
  if (answer === "down") return new Response("{}", { status: 503 });
  return new Response(JSON.stringify({ choices: [{ message: { content: typeof answer === "string" ? answer : JSON.stringify(answer) } }] }), { status: 200 });
}) as typeof fetch;
before(async () => {
  const { app } = await import("../server/app.ts");
  await new Promise<void>((r) => { server = app.listen(0, r); });
  base = `http://localhost:${(server.address() as any).port}/api`;
});
after(() => server.close());
beforeEach(() => { sent = []; answer = null; });

let n = 0;
async function person(on = true) {
  let cookie = ""; const ip = `10.1.0.${n + 1}`;
  const go = async (method: string, path: string, body?: unknown) => {
    const res = await real(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", Cookie: cookie, "X-Forwarded-For": ip }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie"); if (set) cookie = set.split(";")[0];
    return { status: res.status, body: (await res.json()) as any };
  };
  await go("POST", "/auth/register", { email: `s${++n}@example.com`, name: "S", password: "correct horse battery" });
  if (on) assert.equal((await go("PATCH", "/me", { smart: true })).body.user.smart, true);
  return go;
}
const NEW = "Kartu Anda 5521 dipakai belanja USD 12.50 di WARUNG TEST pada 03-12-2026, sisa saldo USD 80.00";
const NEXT = "Kartu Anda 5521 dipakai belanja USD 7.25 di KEDAI CONTOH pada 09-12-2026, sisa saldo USD 72.75";
const READ = { kind: "spent", amount: "12.50", currency: "USD", shop: "WARUNG TEST", balance: "80.00", category: "food" };

test("it is off until the person turns it on, and nothing is sent before", async () => {
  const p = await person(false); answer = READ;
  const r = (await p("POST", "/sms/import", { text: NEW })).body;
  assert.equal(r.imported, 0); assert.equal(sent.length, 0);
});
test("a new kind of message is read, filed and marked for a check; the next one needs no AI", async () => {
  const p = await person(); answer = READ;
  const pre = (await p("POST", "/sms/preview", { text: NEW })).body.items[0];
  assert.deepEqual([pre.status, pre.open, sent.length], ["ignored", true, 0], "typing alone sends nothing");
  const full = (await p("POST", "/sms/preview", { text: NEW, read: true })).body.items[0];
  assert.deepEqual([full.status, full.parsed.amountMinor, full.parsed.smart], ["new", 1250, true]);
  assert.equal((await p("POST", "/sms/import", { text: NEW })).body.imported, 1);
  assert.equal(sent.length, 1, "the import uses the answer it already has");
  assert.equal(sent[0].providerOptions.gateway.zeroDataRetention, true); assert.deepEqual(sent[0].providerOptions.gateway.only, ["vertex", "baseten", "modal"]);
  let t = (await p("GET", "/transactions")).body.transactions[0];
  assert.deepEqual([t.type, t.amountMinor, t.currency, t.date, t.categoryKey, t.needsReview], ["expense", 1250, "USD", "2026-12-03", "food", true]);
  answer = "down";
  assert.equal((await p("POST", "/sms/import", { text: NEXT })).body.imported, 1);
  assert.equal(sent.length, 1, "read from memory");
  t = (await p("GET", "/transactions")).body.transactions.find((x: any) => x.date === "2026-12-09");
  assert.deepEqual([t.amountMinor, t.merchant.toUpperCase()], [725, "KEDAI CONTOH"]);
});
test("a correction teaches it", async () => {
  const p = await person(); answer = READ;
  await p("POST", "/sms/import", { text: NEW });
  const t = (await p("GET", "/transactions")).body.transactions[0];
  assert.equal((await p("PATCH", `/transactions/${t.id}`, { type: "refund" })).status, 200);
  await p("POST", "/sms/import", { text: NEXT });
  const next = (await p("GET", "/transactions")).body.transactions.find((x: any) => x.date === "2026-12-09");
  assert.equal(next.type, "refund"); assert.equal(sent.length, 1);
  // A wrong amount: the wording was misread, so it's forgotten and asked about again.
  const q = await person(); await q("POST", "/sms/import", { text: NEW });
  const u = (await q("GET", "/transactions")).body.transactions[0]; sent = [];
  await q("PATCH", `/transactions/${u.id}`, { amount: "80" });
  await q("POST", "/sms/import", { text: NEXT }); assert.equal(sent.length, 1);
});
test("numbers the message doesn't hold are never believed", async () => {
  for (const bad of [{ amount: "1250" }, { amount: "2.50" }, { amount: "03" }, { amount: "5521" }, { currency: "EUR" }, { currency: "XXX" }, { kind: "none" }, { kind: "delete" }, { amount: null }]) {
    const p = await person(); answer = { ...READ, ...bad };
    const r = (await p("POST", "/sms/import", { text: NEW })).body;
    assert.equal(r.imported, 0, JSON.stringify(bad));
  }
  const p = await person(); answer = { ...READ, shop: "Invented Shop" };
  await p("POST", "/sms/import", { text: NEW });
  assert.notEqual((await p("GET", "/transactions")).body.transactions[0].merchant, "Invented Shop");
  for (const odd of ["down", "not json", "[]"]) { const q = await person(); answer = odd; const r = await q("POST", "/sms/import", { text: NEW }); assert.deepEqual([r.status, r.body.imported], [200, 0]); }
});
test("passcodes, failures and adverts never leave; long numbers, links and addresses are hidden", async () => {
  const p = await person(); answer = READ;
  for (const s of ["482911 is your OTP for USD 12.50 at WARUNG", "Kode Anda 482911 untuk USD 12.50", "Your payment of USD 12.50 at TEST was declined", "Get USD 50 voucher, apply now", "See you at 7 tomorrow then"]) await p("POST", "/sms/import", { text: s });
  assert.equal(sent.length, 0);
  const { hidden } = await import("../server/services/smart.ts"); assert.equal(hidden("USD 5 https://x.example/1?t=9"), "USD 5 [link]");
  await p("POST", "/sms/import", { text: "Belanja USD 12.50 di WARUNG TEST ref 991234567890 tel +62 812 3456 7890 kartu 4111 1111 1111 1111 info a.b@example.com" });
  const said = sent[0].messages[1].content;
  assert.ok(!/991234567890|3456|4111|1111 1111|example/.test(said), said); assert.ok(said.includes("12.50"));
});
test("a shop Folio doesn't know is filed by what it is, and asked about once", async () => {
  const p = await person(); answer = { ...READ, amount: "640", currency: "JPY", shop: "ZORBLATT KISSA", balance: null };
  const msg = (d: string) => `JPY 640 Axis Bank Card no. XX3390 ${d}-12-26 17:03:00 IST ZORBLATT KISSA`;
  await p("POST", "/sms/import", { text: msg("03") }); await p("POST", "/sms/import", { text: msg("05") });
  const t = (await p("GET", "/transactions")).body.transactions;
  assert.deepEqual(t.map((x: any) => [x.categoryKey, x.amountMinor]), [["food", 640], ["food", 640]]); assert.equal(sent.length, 1);
});
test("one person's memory is not another's", async () => {
  const a = await person(), b = await person(); answer = READ;
  await a("POST", "/sms/import", { text: NEW }); answer = "down"; sent = [];
  assert.equal((await b("POST", "/sms/import", { text: NEXT })).body.imported, 0); assert.equal(sent.length, 1);
});
test("wordings: one that says too little isn't kept, and a different message doesn't match", () => {
  assert.equal(learnShape("USD 5.00 X", { amount: "5.00", type: "expense", currency: "USD" }), null);
  const s = learnShape(NEW, { amount: "12.50", shop: "WARUNG TEST", balance: "80.00", type: "expense", currency: "USD" })!;
  assert.deepEqual(matchShape(NEXT, s), { amount: "7.25", shop: "KEDAI CONTOH", balance: "72.75" });
  assert.equal(matchShape(NEXT.replace("dipakai belanja", "batal dipakai belanja"), s), null);
  const t0 = Date.now(); matchShape("Kartu Anda 5521 dipakai belanja USD 1 di " + "di a ".repeat(190), s); assert.ok(Date.now() - t0 < 200);
});
