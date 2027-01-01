import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
import { SAMPLE_MESSAGES } from "../shared/sms.ts";

process.env.FOLIO_DB = ":memory:";
process.env.FOLIO_SECRET = "test-secret";

let server: Server, base = "";
before(async () => {
  const { app } = await import("../server/app.ts");
  await new Promise<void>((r) => { server = app.listen(0, r); });
  base = `http://localhost:${(server.address() as any).port}/api`;
});
after(() => server.close());

function client() {
  let cookie = "";
  return async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const res = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", Cookie: cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const set = res.headers.get("set-cookie");
    if (set) cookie = set.split(";")[0];
    return { status: res.status, body: (await res.json()) as any };
  };
}
const A = client(), B = client();

test("register: a new account starts with no cards", async () => {
  assert.equal((await A("GET", "/me")).status, 401);
  assert.equal((await A("POST", "/auth/register", { email: "a@example.com", name: "A", password: "short" })).status, 400);
  assert.equal((await A("POST", "/auth/register", { email: "a@example.com", name: "A", password: "correct horse battery" })).status, 201);
  // Nobody starts with someone else's cards: a new account has none until the person adds theirs.
  const { accounts } = (await A("GET", "/accounts")).body;
  assert.deepEqual(accounts, []);
});

test("importing the four sample messages", async () => {
  const pre = (await A("POST", "/sms/preview", { text: SAMPLE_MESSAGES.join("\n") })).body.items;
  assert.deepEqual(pre.map((i: any) => i.status), ["new", "new", "new", "new"]);
  assert.deepEqual(pre.map((i: any) => i.category), ["Shopping / Home & Furniture", "Transportation / Ride", "Groceries / Convenience Store", "Stored-value top-up"]);
  const r = (await A("POST", "/sms/import", { text: SAMPLE_MESSAGES.join("\n") })).body;
  assert.equal(r.imported, 4);

  const { accounts } = (await A("GET", "/accounts")).body;
  const icici = accounts.find((a: any) => a.last4 === "4821"), axis = accounts.find((a: any) => a.last4 === "3390");
  assert.equal(icici.balanceMinor, 42756);
  assert.equal(icici.currency, "JPY");
  assert.equal(icici.balanceSource, "sms");
  assert.equal(axis.balanceMinor, null, "Axis balance stays unknown");
  assert.ok(accounts.find((a: any) => a.kind === "wallet" && a.name === "Mobile Suica"));

  const s = (await A("GET", "/budget?month=2026-10")).body.summary;
  assert.equal(s.spent, 4779 + 500 + 421, "top-up is not spending");
  assert.deepEqual(s.transfers, [{ currency: "JPY", total: 4000, n: 1 }]);
});

test("duplicates are not recorded twice", async () => {
  const again = (await A("POST", "/sms/import", { text: SAMPLE_MESSAGES.join("\n") })).body;
  assert.equal(again.imported, 0);
  assert.equal(again.duplicates, 4);
  // Same purchase reported with different wording (no time) is still a duplicate.
  const reworded = (await A("POST", "/sms/import", { text: "JPY 421.00 spent on Axis Bank Card XX3390 at FAMILYMART on 04-Oct-2026." })).body;
  assert.equal(reworded.duplicates, 1);
  // Same merchant and amount at a different time on the same day is a separate purchase.
  const second = (await A("POST", "/sms/import", { text: "JPY 421 Axis Bank Card no. XX3390 04-10-26 21:15:00 IST FAMILYMART" })).body;
  assert.equal(second.imported, 1);
  const manual = await A("POST", "/transactions", { type: "expense", amount: "500", currency: "JPY", date: "2026-10-03", merchant: "Uber", accountId: 2 });
  assert.equal(manual.status, 409);
  assert.equal((await A("GET", "/transactions")).body.transactions.length, 5);
});

test("Suica journeys count once, as transport", async () => {
  const suica = (await A("GET", "/accounts")).body.accounts.find((a: any) => a.name === "Mobile Suica");
  const j = await A("POST", "/transactions", { type: "expense", amount: "210", currency: "JPY", date: "2026-10-06", merchant: "JR East", accountId: suica.id });
  assert.equal(j.status, 201);
  assert.equal(j.body.transaction.categoryName, "Transportation");
  const s = (await A("GET", "/budget?month=2026-10")).body.summary;
  assert.equal(s.spent, 4779 + 500 + 421 + 421 + 210);
  assert.equal(s.categories.find((c: any) => c.name === "Transportation").spent, 710);
});

test("older balance does not overwrite a newer one; balance notices update", async () => {
  await A("POST", "/sms/import", { text: "JPY 100.00 has been made using your ICICI Bank Forex Prepaid Card XX4821 at LAWSON on 01-Oct-2026. Current available balance on your Forex Prepaid Card is JPY 99,999.00." });
  let icici = (await A("GET", "/accounts")).body.accounts.find((a: any) => a.last4 === "4821");
  assert.equal(icici.balanceMinor, 42756);
  const r = (await A("POST", "/sms/import", { text: "Available balance on your ICICI Bank Forex Prepaid Card XX4821 is JPY 60,000.00 as on 06-Oct-2026." })).body;
  assert.equal(r.imported, 0);
  assert.equal(r.balances, 1);
  icici = (await A("GET", "/accounts")).body.accounts.find((a: any) => a.last4 === "4821");
  assert.equal(icici.balanceMinor, 60000);
});

test("category corrections are learned", async () => {
  await A("POST", "/sms/import", { text: "JPY 800 Axis Bank Card no. XX3390 07-10-26 12:00:00 IST TANAKA SHOTEN" });
  const txns = (await A("GET", "/transactions?q=tanaka")).body.transactions;
  assert.equal(txns[0].categoryName, "Uncategorised");
  assert.equal(txns[0].needsReview, true);
  const food = (await A("GET", "/categories")).body.categories.find((c: any) => c.key === "groceries");
  await A("PATCH", `/transactions/${txns[0].id}`, { categoryId: food.id });
  await A("POST", "/sms/import", { text: "JPY 650 Axis Bank Card no. XX3390 09-10-26 13:00:00 IST TANAKA SHOTEN" });
  const after = (await A("GET", "/transactions?q=tanaka")).body.transactions;
  assert.deepEqual(after.map((t: any) => [t.categoryName, t.needsReview]), [["Groceries / Convenience Store", false], ["Groceries / Convenience Store", false]]);
});

test("since last visit resets after review", async () => {
  let h = (await A("GET", "/home")).body;
  assert.equal(h.sinceLastVisit.count, 9);
  assert.equal(h.sinceLastVisit.totals[0].spentMinor, 4779 + 500 + 421 + 421 + 210 + 100 + 800 + 650);
  await A("POST", "/review");
  h = (await A("GET", "/home")).body;
  assert.equal(h.sinceLastVisit.count, 0);
});

test("refunds reduce spending; other currencies count at the live rate, or your own", async () => {
  const { setFxFetcher } = await import("../server/services/fxlive.ts");
  await A("POST", "/sms/import", { text: "Refund of JPY 421 has been credited to your Axis Bank Card XX3390 from FAMILYMART on 10-10-26." });
  await A("POST", "/sms/import", { text: "INR 1,000.00 spent on Axis Bank Card XX3390 at AMAZON on 11-Oct-2026." });
  const base = 4779 + 500 + 421 + 421 + 210 + 100 + 800 + 650 - 421;
  // No rate anywhere (the rate service is down, nothing cached): left out, and listed as such.
  setFxFetcher((async () => { throw new Error("offline"); }) as any);
  let s = (await A("GET", "/budget?month=2026-10")).body.summary;
  assert.equal(s.spent, base);
  assert.deepEqual(s.unconverted, [{ currency: "INR", minor: 100000, count: 1 }]);
  // The live rate (1 JPY = 0.5 INR, so ₹1,000 = ¥2,000) counts it, as an estimate.
  setFxFetcher((async () => new Response(JSON.stringify({ date: "2026-10-11", rates: { INR: 0.5 } }))) as any);
  s = (await A("GET", "/budget?month=2026-10")).body.summary;
  assert.equal(s.spent, base + 2000);
  assert.equal(s.estimatedPortion, 2000);
  assert.deepEqual(s.unconverted, []);
  setFxFetcher(null);
  // A rate you set wins over the live one.
  await A("PUT", "/fx/INR", { rate: 1.8 });
  s = (await A("GET", "/budget?month=2026-10")).body.summary;
  assert.equal(s.spent, base + 1800);
  assert.equal(s.estimatedPortion, 1800);
});

test("budget alerts", async () => {
  await A("PATCH", "/me", { monthlyBudget: "10000" });
  const s = (await A("GET", "/budget?month=2026-10")).body.summary;
  assert.equal(s.budget, 10000);
  assert.equal(s.alerts[0].level, "warning");
  assert.equal(s.remaining, 10000 - s.spent);
});

test("scholarship: expected money is not received money", async () => {
  await A("POST", "/income/sources", { kind: "scholarship", name: "Test Scholarship", currency: "JPY", recurrence: "monthly", amount: "117000", firstDate: "2026-10-25", occurrences: 3 });
  let inc = (await A("GET", "/income")).body;
  assert.equal(inc.totals[0].scholarshipReceived, 0);
  assert.equal(inc.totals[0].scholarshipOutstanding, 351000);
  assert.deepEqual(inc.sources[0].payments.map((p: any) => p.expectedDate), ["2026-10-25", "2026-11-25", "2026-12-25"]);
  await A("PATCH", `/income/payments/${inc.sources[0].payments[0].id}`, { received: "117000", receivedDate: "2026-10-26" });
  await A("POST", "/income/sources", { kind: "family", name: "Family", currency: "JPY" });
  inc = (await A("GET", "/income")).body;
  assert.equal(inc.totals[0].scholarshipReceived, 117000);
  assert.equal(inc.totals[0].scholarshipOutstanding, 234000);
  assert.equal(inc.totals[0].otherReceived, 0);
});

test("users cannot see or change each other's data; CSRF header required", async () => {
  await B("POST", "/auth/register", { email: "b@example.com", name: "B", password: "another long password" });
  assert.equal((await B("GET", "/transactions")).body.transactions.length, 0);
  const aTxn = (await A("GET", "/transactions")).body.transactions[0];
  assert.equal((await B("PATCH", `/transactions/${aTxn.id}`, { note: "x" })).status, 404);
  assert.equal((await B("DELETE", `/transactions/${aTxn.id}`)).status, 404);
  assert.equal((await B("PATCH", "/accounts/1", { name: "x" })).status, 404);
  assert.equal((await B("POST", "/transactions", { amount: "1", currency: "JPY", merchant: "x", accountId: 1 })).status, 404);
  assert.equal((await A("POST", "/review", undefined, { "X-Folio": "" })).status, 403);
  assert.equal((await A("POST", "/accounts", { name: "Card", last4: "4111111111111111" })).status, 400, "full card numbers are rejected");
});

test("ingest endpoint with personal token", async () => {
  const { token } = (await A("POST", "/me/ingest-token")).body;
  const res = await fetch(base + "/ingest/sms", { method: "POST", headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` }, body: JSON.stringify({ text: "JPY 300 Axis Bank Card no. XX3390 12-10-26 09:00:00 IST STARBUCKS" }) });
  assert.deepEqual(await res.json(), { imported: 1, duplicates: 0, ignored: 0, balances: 0 });
  const bad = await fetch(base + "/ingest/sms", { method: "POST", headers: { "Content-Type": "application/json", Authorization: "Bearer nope" }, body: "{}" });
  assert.equal(bad.status, 401);
});

test("first-run tour progress is saved and finishing marks the account onboarded", async () => {
  const C = client();
  const r = await C("POST", "/auth/register", { email: `tour${Date.now()}@example.com`, name: "Tour", password: "a long test password" });
  assert.equal(r.body.user.onboarded, false);
  assert.equal(r.body.user.tourStep, 0);
  assert.equal((await C("PATCH", "/me", { tourStep: 3 })).body.user.tourStep, 3);
  assert.equal((await C("GET", "/me")).body.user.tourStep, 3, "a reload resumes at the saved step");
  const done = (await C("PATCH", "/me", { onboarded: true, tourStep: 0 })).body.user;
  assert.equal(done.onboarded, true);
  assert.equal(done.tourStep, 0);
  assert.equal((await C("PATCH", "/me", { tourStep: 99 })).body.user.tourStep, 10, "out-of-range steps are clamped");
  const again = (await C("PATCH", "/me", { onboarded: false })).body.user;
  assert.equal(again.onboarded, false, "setup can be asked for again");
  assert.equal(again.tourStep, 0, "and starts from the welcome");
  // What someone answers while starting is kept, and only what Folio knows.
  const p = (await C("PATCH", "/me", { profile: { focus: "track", goalKind: "trip", pay: "apple", places: ["Starbucks", " Starbucks ", "", 7, "x".repeat(90), ...Array.from({ length: 12 }, (_, i) => `Shop ${i}`)] } })).body.user.profile;
  assert.equal(p.focus, "track"); assert.equal(p.goalKind, "trip"); assert.equal(p.pay, "apple");
  assert.equal(p.places.length, 8); assert.equal(p.places[0], "Starbucks"); assert.equal(p.places[1].length, 40);
  const q = (await C("PATCH", "/me", { profile: { focus: "hacking", pay: { a: 1 }, setupStep: 2 } })).body.user.profile;
  assert.equal(q.focus, "track", "an unknown answer changes nothing"); assert.equal(q.pay, "apple"); assert.equal(q.setupStep, 2);
});

const D = client(); // shared by the tests below (sign-ups are rate-limited)
test("same-day identical purchases with different balances are both kept; re-pasting adds nothing", async () => {
  assert.equal((await D("POST", "/auth/register", { email: "same-day@example.com", name: "S", password: "correct horse battery" })).status, 201);
  const a = "JPY 302.00 has been made using your ICICI Bank Forex Prepaid Card XX4821 at SEVEN-ELEVEN on 27-Oct-2026 . Current available balance on your Forex Prepaid Card is JPY 64,889.00 0.";
  const b = "JPY 302.00 has been made using your ICICI Bank Forex Prepaid Card XX4821 at SEVEN-ELEVEN on 27-Oct-2026 . Current available balance on your Forex Prepaid Card is JPY 64,587.00 0.";
  const first = (await D("POST", "/sms/import", { text: `${a}\n\n${b}` })).body;
  assert.equal(first.imported, 2, "two messages, two balances: two purchases");
  const again = (await D("POST", "/sms/import", { text: `${a}\n\n${b}` })).body;
  assert.equal(again.imported, 0);
  assert.equal(again.duplicates, 2);
});

test("an Axis 'using … Credit Card' alert pasted with its line break imports as one purchase", async () => {
  const r = (await D("POST", "/sms/import", { text: "JPY 339 using Axis Bank Credit Card no. XX3390 on 31-10-26 21:02:52 IST at \nSEVEN-ELEVE." })).body;
  assert.equal(r.imported, 1);
  const t = (await D("GET", "/transactions")).body.transactions[0];
  assert.equal(t.merchant, "7-Eleven");
  assert.equal(t.amountMinor, 339);
});

test("earlier imports left uncategorised are re-read on the next import", async () => {
  const { run, get } = await import("../server/db.ts");
  // Recreate how the old parser stored an ICICI 7-Eleven purchase: merchant "Seven", uncategorised, needs review.
  const t = (await D("GET", "/transactions")).body.transactions.find((x: any) => x.merchant === "7-Eleven" && x.amountMinor === 302);
  const unc = await get<{ id: number }>("SELECT id FROM categories WHERE user_id = (SELECT user_id FROM transactions WHERE id = ?) AND key = 'uncategorised'", t.id);
  await run("UPDATE transactions SET merchant = 'Seven', merchant_key = 'SEVEN', category_id = ?, needs_review = 1 WHERE id = ?", unc!.id, t.id);
  const r = (await D("POST", "/sms/import", { text: "JPY 402.00 has been made using your ICICI Bank Forex Prepaid Card XX4821 at FAMILYMART on 28-Oct-2026 . Current available balance on your Forex Prepaid Card is JPY 58,734.00 0." })).body;
  assert.equal(r.imported, 1);
  assert.equal(r.recategorised, 1);
  const fixed = (await D("GET", "/transactions")).body.transactions.find((x: any) => x.id === t.id);
  assert.equal(fixed.merchant, "7-Eleven");
  assert.equal(fixed.needsReview, false);
  assert.match(fixed.categoryName, /^Groceries/);
});

test("cash withdrawals: chosen by hand or converted, never counted as spending, never learned", async () => {
  const spent = async () => (await D("GET", "/budget?month=2026-11")).body.summary.spent;
  const before = await spent();
  const axis = (await D("GET", "/accounts")).body.accounts.find((a: any) => a.last4 === "3390");
  // Chosen by hand
  const w = await D("POST", "/transactions", { cashWithdrawal: true, amount: "10000", currency: "JPY", date: "2026-11-03", accountId: axis.id });
  assert.equal(w.status, 201);
  assert.equal(w.body.transaction.type, "transfer");
  assert.equal(w.body.transaction.categoryKey, "cash");
  assert.equal(w.body.transaction.categoryName, "Cash withdrawal");
  assert.equal(w.body.transaction.transferName, "Cash");
  assert.equal(w.body.transaction.merchant, "Cash withdrawal");
  assert.equal(await spent(), before, "a withdrawal is not spending");
  // Converted from a purchase (e.g. an ATM inside a 7-Eleven recorded as 7-Eleven)
  const p = await D("POST", "/transactions", { type: "expense", amount: "5000", currency: "JPY", date: "2026-11-04", merchant: "7-Eleven", accountId: axis.id });
  assert.equal(await spent(), before + 5000);
  const c = await D("PATCH", `/transactions/${p.body.transaction.id}`, { cashWithdrawal: true });
  assert.equal(c.body.transaction.categoryKey, "cash");
  assert.equal(await spent(), before, "converting removes it from spending");
  // …and 7-Eleven purchases are still groceries afterwards.
  const next = await D("POST", "/transactions", { type: "expense", amount: "300", currency: "JPY", date: "2026-11-05", merchant: "7-Eleven", accountId: axis.id });
  assert.match(next.body.transaction.categoryName, /^Groceries/);
  // An imported ATM message lands in the same place.
  const imp = (await D("POST", "/sms/import", { text: "JPY 20000 using Axis Bank Credit Card no. XX3390 on 06-11-26 11:00:00 IST at SEVEN BANK ATM." })).body;
  assert.equal(imp.items[0].category, "Cash withdrawal");
  assert.equal(await spent(), before + 300);
});

test("a purchase typed in at an ATM is recorded as a withdrawal", async () => {
  const r = await D("POST", "/transactions", { type: "expense", amount: "3000", currency: "JPY", date: "2026-11-07", merchant: "Seven Bank ATM" });
  assert.equal(r.body.transaction.type, "transfer");
  assert.equal(r.body.transaction.categoryKey, "cash");
});

test("card line settings: billing cycle days and last top-up (set, or from money added)", async () => {
  const accts = (await D("GET", "/accounts")).body.accounts;
  const axis = accts.find((a: any) => a.last4 === "3390"), icici = accts.find((a: any) => a.last4 === "4821");
  const a = (await D("PATCH", `/accounts/${axis.id}`, { cardLine: "cycle", statementDay: 15, dueDay: 5 })).body.account;
  assert.deepEqual([a.cardLine, a.statementDay, a.dueDay], ["cycle", 15, 5]);
  assert.equal((await D("PATCH", `/accounts/${axis.id}`, { statementDay: 32 })).status, 400);
  // The back of the card: when it runs out, and one name for all of them.
  assert.equal((await D("PATCH", `/accounts/${axis.id}`, { expiry: "08/29" })).body.account.expiry, "08/29");
  assert.equal((await D("PATCH", `/accounts/${axis.id}`, { name: axis.name })).body.account.expiry, "08/29", "kept when something else changes");
  for (const expiry of ["13/29", "8/29", "0829"]) assert.equal((await D("PATCH", `/accounts/${axis.id}`, { expiry })).status, 400);
  assert.equal((await D("PATCH", `/accounts/${axis.id}`, { expiry: null })).body.account.expiry, null);
  assert.equal((await D("PATCH", "/me", { profile: { cardName: " Kabir Example " } })).body.user.profile.cardName, "Kabir Example");
  assert.equal((await D("PATCH", "/me", { profile: { cardName: "" } })).body.user.profile.cardName, undefined, "left empty, it's their own name again");
  const i = (await D("PATCH", `/accounts/${icici.id}`, { cardLine: "topup", lastTopup: "2026-10-20" })).body.account;
  assert.equal(i.lastTopup, "2026-10-20");
  // Money transferred onto the card later moves the date forward by itself.
  await D("POST", "/transactions", { type: "transfer", amount: "50000", currency: "JPY", date: "2026-11-08", merchant: "Forex reload", transferAccountId: icici.id });
  const after = (await D("GET", "/accounts")).body.accounts.find((x: any) => x.id === icici.id);
  assert.equal(after.lastTopup, "2026-11-08");
});


test("setup: accent, answers, watchlist and card looks are personal", async () => {
  const E = D; // sign-ups are rate-limited; the shared test account has never been through setup
  let u = (await E("GET", "/me")).body.user;
  assert.equal(u.accent, "teal");
  assert.deepEqual(u.marketSymbols, [], "no one else's stocks");
  assert.equal(u.profile.setupDone, undefined);
  u = (await E("PATCH", "/me", { accent: "violet", profile: { goals: ["budget", "investing", "nonsense"], incomes: ["scholarship"], setupStep: 3 } })).body.user;
  assert.equal(u.accent, "violet");
  assert.deepEqual(u.profile.goals, ["budget", "investing"], "unknown answers are dropped");
  assert.equal(u.profile.setupStep, 3);
  assert.equal((await E("PATCH", "/me", { accent: "chartreuse" })).status, 400);
  u = (await E("PATCH", "/me", { profile: { setupDone: true } })).body.user;
  assert.deepEqual([u.profile.goals, u.profile.setupDone], [["budget", "investing"], true], "answers merge");
  u = (await E("PATCH", "/me", { marketSymbols: ["NASDAQ:AAPL", "bse:tcs"] })).body.user;
  assert.deepEqual(u.marketSymbols, ["NASDAQ:AAPL", "BSE:TCS"]);
  assert.equal((await E("PATCH", "/me", { marketSymbols: ["<script>"] })).status, 400);
  // Every new card gets the one standard look; a hand-picked one can be set, a made-up one can't.
  const c1 = (await E("POST", "/accounts", { kind: "card", bank: "ICICI Bank", cardType: "Forex Prepaid Card", name: "ICICI forex", last4: "1234", currency: "JPY" })).body.account;
  const c2 = (await E("POST", "/accounts", { kind: "card", bank: "HDFC Bank", cardType: "Credit Card", name: "HDFC credit", last4: "5678", currency: "INR" })).body.account;
  assert.deepEqual([c1.theme, c2.theme], ["graphite", "graphite"]);
  assert.equal((await E("PATCH", `/accounts/${c1.id}`, { theme: "suica-orbit" })).body.account.theme, "suica-orbit");
  assert.equal((await E("PATCH", `/accounts/${c1.id}`, { theme: "constructor" })).body.account.theme, "suica-orbit");
  assert.equal((await E("PATCH", `/accounts/${c1.id}`, { theme: "waves+glow/plum/rose/8063" })).body.account.theme, "waves+glow/plum/rose/8063", "their own design");
  for (const theme of ["waves+glow/plum/rose/<b>", "waves+/toString/rose/1", "stars+/ink/gold/1"]) assert.equal((await E("PATCH", `/accounts/${c1.id}`, { theme })).body.account.theme, "waves+glow/plum/rose/8063", theme);
  assert.equal((await E("PATCH", `/accounts/${c1.id}`, { theme: "+/plum/rose/1" })).body.account.theme, "+/plum/rose/1", "a plain card is a choice too");
  // Asking for setup again resets its progress.
  u = (await E("PATCH", "/me", { onboarded: false })).body.user;
  assert.deepEqual([u.profile.setupDone, u.profile.setupStep], [false, 0]);
});

test("home insights: what changed, plus insights from the person's own records", async () => {
  await D("PATCH", "/me", { monthlyBudget: "60000", profile: { goals: ["budget", "scholarship"] } });
  const ins = (await D("GET", "/home")).body.insights;
  assert.equal(typeof ins.change, "string");
  assert.ok(ins.change.length > 10);
  assert.ok(Array.isArray(ins.more) && ins.more.length > 0);
  for (const i of ins.more) assert.ok(["info", "good", "warn"].includes(i.tone));
  // Warnings come first; nothing is invented (every insight refers to something recorded or a suggestion).
  const firstOk = ins.more.findIndex((i: any) => i.tone !== "warn");
  assert.ok(firstOk === -1 || ins.more.slice(firstOk).every((i: any) => i.tone !== "warn"));
});

test("notifications: subscribe, preferences, alerts sent once, dead devices forgotten", async () => {
  const { setPushSender, dailyChecks, budgetCheck } = await import("../server/services/notify.ts");
  const { get, run } = await import("../server/db.ts");
  const sent: { endpoint: string; body: any }[] = [];
  let gone = new Set<string>();
  setPushSender(async (sub, payload) => {
    if (gone.has(sub.endpoint)) throw Object.assign(new Error("gone"), { statusCode: 410 });
    sent.push({ endpoint: sub.endpoint, body: JSON.parse(payload) });
  });
  try {
    const key = (await D("GET", "/push/key")).body.publicKey;
    assert.match(key, /^[A-Za-z0-9_-]{80,}$/, "server signing key, generated once");
    assert.equal((await D("GET", "/push/key")).body.publicKey, key);
    assert.equal((await D("POST", "/push/subscribe", { subscription: { endpoint: "nope" } })).status, 400);
    const sub = { endpoint: "https://web.push.apple.com/device-a", keys: { p256dh: "BAAA", auth: "xyz" } };
    assert.equal((await D("POST", "/push/subscribe", { subscription: sub })).body.devices, 1);
    const me = (await D("GET", "/me")).body.user;
    assert.deepEqual(me.notify, { budget: true, scholarship: true, card: true, transactions: true, daily: false, weekly: true, investing: true, updates: true, quiet: true });
    // Test notification reaches the device.
    const test = await D("POST", "/push/test", { endpoint: sub.endpoint });
    assert.equal(test.status, 200);
    assert.deepEqual(test.body.devices.map((d: any) => [d.ok, d.thisDevice, d.service]), [[true, true, "Apple"]]);
    assert.equal(sent.at(-1)!.body.title, "Test from Folio 🔔");
    // Budget: set a tiny budget so this month's spending is over it → one alert, never repeated.
    await D("PATCH", "/me", { monthlyBudget: "1" });
    await D("POST", "/transactions", { type: "expense", amount: "500", currency: "JPY", date: new Date().toISOString().slice(0, 10), merchant: "Lawson" });
    // Anything added on the website notifies every device on the account (someone else may have added it).
    assert.ok(sent.some((s) => s.body.title === "Added ¥500 at Lawson" && s.body.url === "/#activity"), "hand-added transaction is announced");
    const pasted = ["JPY 1,234 using Axis Bank Credit Card no. XX3390 on 01-12-26 08:41:10 IST at \nSTARBUCKS COFFEE.", "JPY 2,980 using Axis Bank Credit Card no. XX3390 on 02-12-26 14:02:10 IST at \nUNIQLO.CO"].join("\n\n");
    await D("POST", "/sms/import", { text: pasted });
    assert.ok(sent.some((s) => s.body.title === "2 transactions added" && /¥4,214 spent at Starbucks.* and Uniqlo/i.test(s.body.body)), "pasted messages are announced as one summary");
    const u = await get<any>("SELECT * FROM users WHERE email = 'same-day@example.com'");
    await budgetCheck(u); await budgetCheck(u);
    const over = sent.filter((s) => s.body.title === "You've gone over budget");
    assert.equal(over.length, 1, "sent once, not again");
    assert.equal(over[0].body.url, "/#plan");
    // Preferences: daily summary is off by default, on when chosen; sent once per day.
    let n = sent.length;
    await dailyChecks(u, "2026-11-21");
    const isDaily = (t: string) => /^Morning, |didn't spend anything yesterday|Yesterday was a big one/.test(t);
    assert.ok(!sent.slice(n).some((s) => isDaily(s.body.title)));
    await D("PATCH", "/me", { notify: { daily: true } });
    const u2 = await get<any>("SELECT * FROM users WHERE email = 'same-day@example.com'");
    n = sent.length;
    await dailyChecks(u2, "2026-11-21"); await dailyChecks(u2, "2026-11-21");
    assert.equal(sent.slice(n).filter((s) => isDaily(s.body.title)).length, 1);
    // Card due: due day set on a card → alert inside three days.
    const card = (await D("GET", "/accounts")).body.accounts.find((a: any) => a.kind === "card");
    await D("PATCH", `/accounts/${card.id}`, { statementDay: 10, dueDay: 23 });
    n = sent.length;
    await dailyChecks(u2, "2026-11-21");
    assert.ok(sent.slice(n).some((s) => /card bill is due (Monday|in|tomorrow|today|Sunday|Tuesday)/.test(s.body.title) && /Pay by 23 Nov to skip the interest/.test(s.body.body)), "card due in two days");
    // A device that has gone away is removed.
    gone = new Set([sub.endpoint]);
    await D("POST", "/push/test", {});
    assert.equal((await get<{ n: number }>("SELECT COUNT(*) n FROM push_subs WHERE endpoint = ?", sub.endpoint))!.n, 0);
    await run("UPDATE users SET monthly_budget_minor = NULL WHERE email = 'same-day@example.com'");
  } finally { setPushSender(null); }
});

test("daily notification run: open without CRON_SECRET, required with it", async () => {
  const r = await fetch(base + "/cron/notify");
  assert.equal(r.status, 200);
  process.env.CRON_SECRET = "s3cret";
  try {
    assert.equal((await fetch(base + "/cron/notify")).status, 401);
    assert.equal((await fetch(base + "/cron/notify", { headers: { Authorization: "Bearer s3cret" } })).status, 200);
  } finally { delete process.env.CRON_SECRET; }
});


test("notification wording: spending, top-ups, money in, low balance, quiet hours, weekly recap", async () => {
  const { setPushSender, setPushClock, afterTransactions, flushQueue, weeklyRecap, lowBalanceCheck } = await import("../server/services/notify.ts");
  const { get, run } = await import("../server/db.ts");
  const sent: any[] = [];
  setPushSender(async (_sub, payload) => { sent.push(JSON.parse(payload)); });
  try {
    const sub = { endpoint: "https://web.push.apple.com/device-b", keys: { p256dh: "BAAA", auth: "xyz" } };
    await D("POST", "/push/subscribe", { subscription: sub, tz: "Asia/Tokyo" });
    const u = await get<any>("SELECT * FROM users WHERE email = 'same-day@example.com'");
    setPushClock(() => new Date("2026-11-21T03:00:00Z")); // noon in Tokyo
    // One purchase: "Spent ¥494 at 7-Eleven", the card on the second line.
    await afterTransactions(u, [{ merchant: "7-Eleven", merchantKey: "7 ELEVEN", amountMinor: 494, currency: "JPY", type: "expense", bank: "Axis Bank", last4: "3390", category: "Groceries / Convenience Store" }], true);
    assert.deepEqual([sent.at(-1).title, sent.at(-1).body], ["Spent ¥494 at 7-Eleven", "Axis ••3390"]);
    // A place never seen before.
    await afterTransactions(u, [{ merchant: "Kaldi Coffee Farm", merchantKey: "KALDI NEVER SEEN", amountMinor: 880, currency: "JPY", type: "expense", category: "Groceries / Convenience Store" }], true);
    assert.equal(sent.at(-1).body, "First time there. I put it under Groceries.");
    // Several places, and a top-up.
    await afterTransactions(u, [
      { merchant: "7-Eleven", amountMinor: 300, currency: "JPY", type: "expense" }, { merchant: "McDonald's", amountMinor: 740, currency: "JPY", type: "expense" },
      { merchant: "Ito-Yokado", amountMinor: 1175, currency: "JPY", type: "expense" }, { merchant: "Mobile Suica", amountMinor: 2000, currency: "JPY", type: "transfer", wallet: "Mobile Suica" },
    ], true);
    assert.ok(sent.some((x) => x.title === "Spent ¥2,215 across 3 places" && x.body === "7-Eleven, McDonald's and Ito-Yokado"));
    assert.ok(sent.some((x) => x.title === "Topped up ¥2,000 on Mobile Suica" && x.body === "Not counted as spending"));
    // Website imports are announced as "Added …" (for whoever else is on the account), never as automatic "Spent …".
    const before = sent.length;
    await afterTransactions(u, [{ merchant: "Lawson", amountMinor: 200, currency: "JPY", type: "expense" }], false);
    assert.ok(!sent.slice(before).some((x) => /^Spent /.test(x.title)));
    // Money in matching an expected scholarship payment.
    const src = (await D("POST", "/income/sources", { kind: "scholarship", name: "JASSO Honors Scholarship", currency: "JPY", recurrence: "monthly", amount: "48000", firstDate: "2026-11-25", occurrences: 2 })).body.id;
    await afterTransactions(u, [{ merchant: "JASSO", amountMinor: 48000, currency: "JPY", type: "income", date: "2026-11-24" }], true);
    assert.ok(sent.some((x) => x.title === "JASSO just came in 💸" && x.body === "¥48,000 arrived. Tap to mark it received."));
    assert.ok(src);
    // Forex card low: ¥1,000 left, spending about ¥1,000 a day on it.
    const forex = (await D("POST", "/accounts", { kind: "card", bank: "ICICI Bank", cardType: "Forex Prepaid Card", name: "ICICI forex", last4: "9999", currency: "JPY", balance: "1000" })).body.account;
    for (let i = 1; i <= 21; i++) await D("POST", "/transactions", { type: "expense", amount: "1000", currency: "JPY", date: new Date(Date.now() - i * 864e5).toISOString().slice(0, 10), merchant: `Shop ${i}`, accountId: forex.id, force: true });
    // Adding those also ran the check as they arrived; clear that so the wording is checked on the full history.
    await run("DELETE FROM notify_log WHERE key LIKE 'low:%'");
    await lowBalanceCheck(await get<any>("SELECT * FROM users WHERE email = 'same-day@example.com'"));
    assert.ok(sent.some((x) => x.title === "Your forex card is getting low" && /^¥1,000 left on ICICI\. That's about 1 day at your usual pace\.$/.test(x.body)));
    // Quiet hours: 2 am in Tokyo → held; sent once it's morning.
    setPushClock(() => new Date("2026-11-21T17:00:00Z"));
    const n = sent.length;
    await afterTransactions(u, [{ merchant: "FamilyMart", amountMinor: 402, currency: "JPY", type: "expense" }], true);
    assert.equal(sent.length, n, "held during quiet hours");
    assert.equal((await get<{ n: number }>("SELECT COUNT(*) n FROM push_queue"))!.n, 1);
    setPushClock(() => new Date("2026-11-21T23:30:00Z")); // 08:30 in Tokyo
    assert.equal(await flushQueue(), 1);
    assert.equal(sent.at(-1).title, "Spent ¥402 at FamilyMart");
    // Weekly recap.
    assert.equal(await weeklyRecap(await get<any>("SELECT * FROM users WHERE email = 'same-day@example.com'"), new Date().toISOString().slice(0, 10)), true);
    assert.match(sent.at(-1).title, /^You spent ¥[\d,]+ this week$/);
    await run("DELETE FROM push_subs WHERE endpoint = ?", sub.endpoint);
  } finally { setPushSender(null); setPushClock(null); }
});

test("Continue with Google: off without keys; state checked; verified email signs in or creates the account", async () => {
  const { setGoogleFetch } = await import("../server/google.ts");
  const raw = (path: string, cookie = "") => fetch(base + path, { redirect: "manual", headers: cookie ? { Cookie: cookie } : {} });
  assert.equal((await (await raw("/auth/providers")).json()).google, false);
  assert.equal((await raw("/auth/google")).headers.get("location"), "/#signup?error=google-off");
  process.env.GOOGLE_CLIENT_ID = "test-client"; process.env.GOOGLE_CLIENT_SECRET = "test-secret";
  let verified = true;
  setGoogleFetch((async (url: string) => String(url).includes("/token")
    ? new Response(JSON.stringify({ access_token: "at" }))
    : new Response(JSON.stringify({ email: "Google.Person@example.com", email_verified: verified, name: "Google Person" }))) as any);
  try {
    assert.equal((await (await raw("/auth/providers")).json()).google, true);
    const start = await raw("/auth/google?currency=INR");
    const to = new URL(start.headers.get("location")!);
    assert.equal(to.host, "accounts.google.com");
    assert.equal(to.searchParams.get("client_id"), "test-client");
    const state = to.searchParams.get("state")!;
    const stateCookie = start.headers.get("set-cookie")!.split(";")[0];
    // A forged state is refused.
    assert.equal((await raw(`/auth/google/callback?code=c&state=nope${"x".repeat(state.length - 4)}`, stateCookie)).headers.get("location"), "/#signup?error=google-state");
    // An unverified email is refused.
    verified = false;
    assert.equal((await raw(`/auth/google/callback?code=c&state=${state}`, stateCookie)).headers.get("location"), "/#signup?error=google-unverified");
    verified = true;
    const done = await raw(`/auth/google/callback?code=c&state=${state}`, stateCookie);
    assert.equal(done.headers.get("location"), "/#home");
    const session = done.headers.getSetCookie().find((c) => c.startsWith("folio_session="))!.split(";")[0];
    const me = await (await fetch(base + "/me", { headers: { Cookie: session } })).json() as any;
    assert.equal(me.user.email, "google.person@example.com");
    assert.equal(me.user.baseCurrency, "INR", "the currency chosen before sign-up");
    // Signing in again reaches the same account.
    const again = await raw(`/auth/google/callback?code=c&state=${state}`, stateCookie);
    const s2 = again.headers.getSetCookie().find((c) => c.startsWith("folio_session="))!.split(";")[0];
    assert.equal(((await (await fetch(base + "/me", { headers: { Cookie: s2 } })).json()) as any).user.id, me.user.id);
  } finally { delete process.env.GOOGLE_CLIENT_ID; delete process.env.GOOGLE_CLIENT_SECRET; setGoogleFetch(null); }
});

/** A client that appears to come from its own network address, so rate limits don't carry between tests. */
const withIp = (c: ReturnType<typeof client>, ip: string) => (m: string, p: string, b?: unknown) => c(m, p, b, { "X-Forwarded-For": ip });

test("hostile input: amounts, dates, times, ids and text are rejected cleanly, never a 500", async () => {
  const H = withIp(client(), "10.0.0.7");
  assert.equal((await H("POST", "/auth/register", { email: "hostile@example.com", name: "Hostile‮\u0000 Name", password: "correct horse battery" })).status, 201);
  assert.equal((await H("GET", "/me")).body.user.name, "Hostile Name", "control characters are stripped");
  const t = (body: object) => H("POST", "/transactions", { merchant: "Shop", force: true, ...body });
  // Amounts: too large to store exactly, arrays, zero and negatives.
  assert.equal((await t({ amount: "99999999999999999999" })).status, 400);
  assert.equal((await t({ amount: "9007199254740993" })).status, 400);
  assert.equal((await t({ amount: [1] })).status, 400);
  assert.equal((await t({ amount: "0" })).status, 400);
  assert.equal((await t({ amount: "-5" })).status, 400);
  assert.equal((await t({ amount: "1,000" })).body.transaction.amountMinor, 1000);
  // Dates and times must exist.
  assert.equal((await t({ amount: "1", date: "2026-02-30" })).status, 400);
  assert.equal((await t({ amount: "1", date: "1900-01-01" })).status, 400);
  assert.equal((await t({ amount: "1", date: "2099-01-01" })).status, 400);
  assert.equal((await t({ amount: "1", time: "25:99" })).status, 400);
  assert.equal((await t({ amount: "1", time: "23:59" })).status, 201);
  // Ids that aren't numbers are simply not found.
  assert.equal((await t({ amount: "1", accountId: "1 OR 1=1" })).status, 404);
  assert.equal((await H("DELETE", "/categories/abc")).status, 404);
  assert.equal((await H("POST", "/transactions/abc/link-income", {})).status, 404);
  assert.equal((await H("PATCH", "/holdings/abc", { quantity: "1" })).status, 404);
  // Balances past what can be stored.
  assert.equal((await H("POST", "/accounts", { kind: "card", name: "C", balance: "-99999999999999999999" })).status, 400);
});

test("passwords: length limits, spaces only, and the same password typed with different Unicode", async () => {
  const P = withIp(client(), "10.0.0.8");
  assert.equal((await P("POST", "/auth/register", { email: "pw@example.com", name: "P", password: "          " })).status, 400);
  assert.equal((await P("POST", "/auth/register", { email: "pw@example.com", name: "P", password: "a".repeat(257) })).status, 400);
  assert.equal((await P("POST", "/auth/register", { email: "x".repeat(250) + "@example.com", name: "P", password: "correct horse battery" })).status, 400);
  // "é" as one character when signing up, as "e" + accent when signing in.
  assert.equal((await P("POST", "/auth/register", { email: "pw@example.com", name: "P", password: "café au lait 🔑" })).status, 201);
  assert.equal((await withIp(client(), "10.0.0.9")("POST", "/auth/login", { email: "PW@example.com ", password: "café au lait 🔑" })).status, 200);
  assert.equal((await withIp(client(), "10.0.0.9")("POST", "/auth/login", { email: "pw@example.com", password: "a".repeat(100000) })).status, 401);
  assert.equal((await P("POST", "/me/password", { current: "café au lait 🔑", next: "b".repeat(300) })).status, 400);
});

test("password reset: one-time emailed link, same answer for unknown emails, other devices signed out", async () => {
  const { setMailer } = await import("../server/mail.ts");
  const sent: { to: string; text: string }[] = [];
  setMailer(async (m) => { sent.push(m); });
  try {
    const R = withIp(client(), "10.0.1.1"), other = withIp(client(), "10.0.1.2");
    assert.equal((await R("POST", "/auth/register", { email: "reset@example.com", name: "Reset", password: "old password 123" })).status, 201);
    assert.equal((await other("POST", "/auth/login", { email: "reset@example.com", password: "old password 123" })).status, 200);
    assert.equal((await R("GET", "/auth/providers")).body.passwordReset, true);
    // Unknown and known emails get the same answer; only the real one gets mail.
    const anon = withIp(client(), "10.0.1.3");
    const unknown = await anon("POST", "/auth/forgot", { email: "nobody@example.com" });
    const known = await anon("POST", "/auth/forgot", { email: "Reset@Example.com", }, );
    assert.equal(unknown.status, 200); assert.equal(known.status, 200);
    assert.deepEqual(unknown.body, known.body);
    assert.equal(sent.length, 1); assert.equal(sent[0].to, "reset@example.com");
    // The link points at the app's own address, never at a Host header someone sent.
    const forged = await fetch(base + "/auth/forgot", { method: "POST", headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Forwarded-For": "10.0.1.4", "X-Forwarded-Host": "evil.example", Host: "evil.example" }, body: JSON.stringify({ email: "reset@example.com" }) });
    assert.equal(forged.status, 200);
    assert.ok(!sent[1].text.includes("evil.example"), "reset link must not use the request's host");
    const token = decodeURIComponent(sent[1].text.match(/#reset\?token=([^\s]+)/)![1]);
    const first = decodeURIComponent(sent[0].text.match(/#reset\?token=([^\s]+)/)![1]);
    // Asking again replaced the first link.
    assert.equal((await anon("POST", "/auth/reset", { token: first, password: "new password 456" })).status, 400);
    assert.equal((await anon("POST", "/auth/reset", { token, password: "short" })).status, 400);
    const done = await anon("POST", "/auth/reset", { token, password: "new password 456" });
    assert.equal(done.status, 200); assert.equal(done.body.user.email, "reset@example.com");
    assert.equal((await anon("GET", "/me")).status, 200, "signed in on this device");
    assert.equal((await other("GET", "/me")).status, 401, "every other device is signed out");
    assert.equal((await anon("POST", "/auth/reset", { token, password: "another one 789" })).status, 400, "a link works once");
    assert.equal((await withIp(client(), "10.0.1.5")("POST", "/auth/login", { email: "reset@example.com", password: "old password 123" })).status, 401);
    assert.equal((await withIp(client(), "10.0.1.6")("POST", "/auth/login", { email: "reset@example.com", password: "new password 456" })).status, 200);
  } finally { setMailer(null); }
});

test("signed-in devices: listed with this one marked, others can be signed out; deleting the account needs the password", async () => {
  const D = withIp(client(), "10.0.2.1"), phone = withIp(client(), "10.0.2.2");
  await D("POST", "/auth/register", { email: "devices@example.com", name: "D", password: "device password 1" });
  await phone("POST", "/auth/login", { email: "devices@example.com", password: "device password 1" });
  const list = (await D("GET", "/sessions")).body.sessions;
  assert.equal(list.length, 2); assert.equal(list.filter((s: any) => s.current).length, 1);
  const theirs = list.find((s: any) => !s.current);
  assert.equal((await D("DELETE", `/sessions/${list.find((s: any) => s.current).id}`)).status, 400, "this device signs out with Sign out");
  assert.equal((await D("DELETE", "/sessions/xyz")).status, 404);
  assert.equal((await D("DELETE", `/sessions/${theirs.id}`)).status, 200);
  assert.equal((await phone("GET", "/me")).status, 401);
  // Deleting: wrong password refused; a fresh sign-in (this session is new) or the right password works.
  assert.equal((await D("DELETE", "/me", { password: "wrong password!" })).status, 403);
  assert.equal((await D("DELETE", "/me", { password: "device password 1" })).status, 200);
  assert.equal((await D("GET", "/me")).status, 401);
});

test("emergency fund goal: suggested from spending, typed or following an account, others' accounts refused", async () => {
  const G = withIp(client(), "10.0.3.1"), other = withIp(client(), "10.0.3.2");
  await G("POST", "/auth/register", { email: "goal@example.com", name: "G", password: "goal password 1", baseCurrency: "JPY" });
  await other("POST", "/auth/register", { email: "goal2@example.com", name: "O", password: "goal password 2" });
  const theirs = (await other("POST", "/accounts", { kind: "bank", name: "Theirs", currency: "JPY", balance: "500000" })).body.account.id;
  let r = (await G("GET", "/goal")).body;
  assert.equal(r.goal, null); assert.equal(r.currency, "JPY");
  // Typed amount.
  r = (await G("PUT", "/goal", { target: "300000", saved: "75000" })).body;
  assert.equal(r.goal.targetMinor, 300000); assert.equal(r.goal.savedMinor, 75000); assert.equal(r.goal.pct, 25); assert.equal(r.goal.account, null);
  // Following an account: its balance is what's saved, and it follows changes.
  const mine = (await G("POST", "/accounts", { kind: "bank", name: "Savings", currency: "JPY", balance: "120000" })).body.account.id;
  r = (await G("PUT", "/goal", { target: "300000", accountId: mine })).body;
  assert.equal(r.goal.savedMinor, 120000); assert.equal(r.goal.account.name, "Savings");
  await G("PATCH", `/accounts/${mine}`, { balance: "330000" });
  r = (await G("GET", "/goal")).body;
  assert.equal(r.goal.savedMinor, 330000); assert.equal(r.goal.pct, 110);
  // Someone else's account, a bad target, a negative saved amount.
  assert.equal((await G("PUT", "/goal", { target: "300000", accountId: theirs })).status, 404);
  assert.equal((await G("PUT", "/goal", { target: "0" })).status, 400);
  assert.equal((await G("PUT", "/goal", { target: "1000", saved: "-5" })).status, 400);
  assert.equal((await G("DELETE", "/goal")).body.goal, null);
});

test("income in another currency shows its worth in the base currency, today and a month ago", async () => {
  const { setFxFetcher } = await import("../server/services/fxlive.ts");
  // Today 1 JPY = 0.5 INR (₹1 = ¥2); a month ago 1 JPY = 0.55 INR.
  setFxFetcher((async (url: string) => new Response(JSON.stringify({ date: "2026-12-14", rates: { INR: String(url).includes("/latest") ? 0.5 : 0.55 } }))) as any);
  try {
    const I = withIp(client(), "10.0.4.1");
    await I("POST", "/auth/register", { email: "allowance@example.com", name: "I", password: "allowance pw 1", baseCurrency: "JPY" });
    await I("POST", "/income/sources", { kind: "allowance", name: "From home", amount: "50000", currency: "INR", recurrence: "monthly", firstDate: "2026-12-01", occurrences: 3 });
    await I("POST", "/income/sources", { kind: "scholarship", name: "Stipend", amount: "145000", currency: "JPY", recurrence: "monthly", firstDate: "2026-12-01", occurrences: 3 });
    const r = (await I("GET", "/income")).body;
    const home = r.sources.find((s: any) => s.name === "From home"), stipend = r.sources.find((s: any) => s.name === "Stipend");
    assert.equal(r.worth[home.id].nowMinor, 100000);
    assert.equal(r.worth[home.id].monthAgoMinor, 90909);
    assert.equal(r.worth[home.id].currency, "JPY");
    assert.equal(r.worth[stipend.id], undefined, "money already in the base currency needs no conversion");
  } finally { setFxFetcher(null); }
});

test("a reminder to paste bank texts after four quiet days, once per quiet spell", async () => {
  const { setPushSender, dailyChecks } = await import("../server/services/notify.ts");
  const { get, run } = await import("../server/db.ts");
  const sent: any[] = [];
  setPushSender(async (_sub, payload) => { sent.push(JSON.parse(payload)); });
  try {
    const Q = withIp(client(), "10.0.5.1");
    await Q("POST", "/auth/register", { email: "quiet@example.com", name: "Q", password: "quiet password 1" });
    await Q("PATCH", "/me", { notify: { quiet: false } });
    await Q("POST", "/push/subscribe", { subscription: { endpoint: "https://web.push.apple.com/quiet", keys: { p256dh: "BAAA", auth: "xyz" } } });
    const t = (await Q("POST", "/transactions", { amount: "500", merchant: "Lawson", force: true })).body.transaction;
    const u = (await get<any>("SELECT * FROM users WHERE email = ?", "quiet@example.com"))!;
    const reminders = () => sent.filter((p) => p.title === "Any bank texts to add?");
    // Added two days before: too soon.
    await run("UPDATE transactions SET created_at = ? WHERE id = ?", "2026-11-18T09:00:00.000Z", t.id);
    await dailyChecks(u, "2026-11-20");
    assert.equal(reminders().length, 0);
    // Five quiet days: one reminder, and not again the next day of the same spell.
    await dailyChecks(u, "2026-11-23");
    await dailyChecks(u, "2026-11-24");
    assert.equal(reminders().length, 1);
    assert.match(reminders()[0].body, /Nothing new since 18 Nov/);
  } finally { setPushSender(null); }
});

test("plans: a budget for a date range, limited to wallets and categories, repeating ones roll over", async () => {
  const P = withIp(client(), "10.0.6.1"), other = withIp(client(), "10.0.6.2");
  await P("POST", "/auth/register", { email: "plans@example.com", name: "P", password: "plans password 1", baseCurrency: "JPY" });
  await other("POST", "/auth/register", { email: "plans2@example.com", name: "O", password: "plans password 2" });
  const theirs = (await other("POST", "/accounts", { kind: "bank", name: "Theirs", currency: "JPY" })).body.account.id;
  const card = (await P("POST", "/accounts", { kind: "card", name: "Card", currency: "JPY" })).body.account.id;
  const cash = (await P("POST", "/accounts", { kind: "cash", name: "Cash", currency: "JPY" })).body.account.id;
  const cats = (await P("GET", "/categories")).body.categories.filter((c: any) => c.kind === "expense");
  const food = cats.find((c: any) => c.key === "food") ?? cats[0], travel = cats.find((c: any) => c.id !== food.id);
  const add = (amount: string, date: string, accountId: number, categoryId: number) => P("POST", "/transactions", { amount, merchant: "Shop " + amount, date, accountId, categoryId, force: true });
  const today = new Date().toISOString().slice(0, 10);
  await add("3000", today, card, food.id);
  await add("5000", today, cash, food.id);
  await add("7000", today, card, travel.id);
  await add("9999", "2020-01-05", card, food.id);
  const start = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), end = new Date(Date.now() + 10 * 864e5).toISOString().slice(0, 10);
  // Everything in range.
  let r = await P("POST", "/plans", { name: "Osaka trip", amount: "30000", startDate: start, endDate: end });
  assert.equal(r.status, 201);
  assert.equal(r.body.plan.spentMinor, 15000); assert.equal(r.body.plan.remainingMinor, 15000); assert.equal(r.body.plan.status, "active");
  assert.equal(r.body.plan.daysLeft, 11); assert.equal(r.body.plan.perDayMinor, Math.floor(15000 / 11));
  // Only the card, leaving travel out.
  r = await P("PATCH", `/plans/${r.body.plan.id}`, { name: "Osaka trip", amount: "30000", startDate: start, endDate: end, accountIds: [card], excludedIds: [travel.id] });
  assert.equal(r.body.plan.spentMinor, 3000);
  // Only travel.
  r = await P("PATCH", `/plans/${r.body.plan.id}`, { name: "Osaka trip", amount: "30000", startDate: start, endDate: end, categoryIds: [travel.id] });
  assert.equal(r.body.plan.spentMinor, 7000);
  // A weekly plan that started weeks ago is on its current week.
  const weekly = (await P("POST", "/plans", { name: "Weekly", amount: "10000", repeat: "weekly", startDate: new Date(Date.now() - 22 * 864e5).toISOString().slice(0, 10), endDate: new Date(Date.now() - 16 * 864e5).toISOString().slice(0, 10) })).body.plan;
  assert.ok(weekly.periodStart <= today && weekly.periodEnd >= today, JSON.stringify(weekly));
  assert.equal(weekly.spentMinor, 15000);
  // Bad input and someone else's wallet.
  assert.equal((await P("POST", "/plans", { name: "x", amount: "1000", startDate: end, endDate: start })).status, 400);
  assert.equal((await P("POST", "/plans", { name: "", amount: "1000", startDate: start, endDate: end })).status, 400);
  assert.equal((await P("POST", "/plans", { name: "x", amount: "1000", repeat: "weekly", startDate: start, endDate: end })).status, 400);
  assert.equal((await P("POST", "/plans", { name: "x", amount: "1000", startDate: start, endDate: end, accountIds: [theirs] })).status, 404);
  assert.equal((await P("POST", "/plans", { name: "x", amount: "1000", startDate: start, endDate: end, categoryIds: [food.id], excludedIds: [food.id] })).status, 400);
  assert.equal((await other("GET", "/plans")).body.plans.length, 0, "plans are private");
  assert.equal((await other("DELETE", `/plans/${weekly.id}`)).status, 404);
  assert.equal((await P("DELETE", `/plans/${weekly.id}`)).body.ok, true);
  assert.equal((await P("GET", "/plans")).body.plans.length, 1);
});

test("Apple Wallet automation: amount as the phone shows it, matched to the card, duplicates skipped", async () => {
  const W = withIp(client(), "10.0.7.1");
  await W("POST", "/auth/register", { email: "wallet@example.com", name: "W", password: "wallet password 1", baseCurrency: "JPY" });
  const card = (await W("POST", "/accounts", { kind: "card", name: "SMBC Card", currency: "JPY", last4: "1234" })).body.account.id;
  const { token } = (await W("POST", "/me/ingest-token")).body;
  const send = (body: any, auth = `Bearer ${token}`) => fetch(base + "/ingest/wallet", { method: "POST", headers: { "Content-Type": "application/json", Authorization: auth }, body: JSON.stringify(body) });
  let r = await send({ amount: "¥1,200", merchant: "LAWSON", card: "Visa •••• 1234", date: "2026-12-10", time: "08:15" });
  assert.equal(r.status, 201);
  r = await send({ amount: "$12.30", merchant: "Apple", card: "Some other card", date: "2026-12-10" });
  assert.equal(r.status, 201);
  r = await send({ amount: "12,30 €", merchant: "Cafe", card: "", date: "2026-12-10" });
  assert.equal(r.status, 201);
  // The same tap sent twice is skipped.
  r = await send({ amount: "¥1,200", merchant: "LAWSON", card: "Visa •••• 1234", date: "2026-12-10", time: "08:15" });
  assert.deepEqual([r.status, (await r.json()).duplicate], [200, true]);
  const list = (await W("GET", "/transactions?limit=10")).body.transactions;
  const lawson = list.find((t: any) => t.amountMinor === 1200);
  // The Automation page: how many this month, the latest one, and the shops, newest first.
  const auto = (await W("GET", "/automation?month=2026-12")).body;
  assert.deepEqual([auto.month, auto.wallet.count, auto.wallet.latest.merchant, auto.wallet.latest.amountMinor, auto.wallet.latest.currency, auto.sms.latest], [3, 3, "Cafe", 1230, "EUR", null]);
  assert.deepEqual(auto.shops.map((s: string) => s.toLowerCase()), ["cafe", "apple", "lawson"]); assert.equal((await W("GET", "/automation?month=2026-11")).body.month, 0);
  assert.equal(lawson.accountId, card); assert.equal(lawson.currency, "JPY"); assert.equal(lawson.source, "wallet"); assert.equal(lawson.type, "expense");
  assert.ok(list.some((t: any) => t.currency === "USD" && t.amountMinor === 1230 && t.accountId == null));
  assert.ok(list.some((t: any) => t.currency === "EUR" && t.amountMinor === 1230));
  assert.equal(list.length, 3);
  // A Suica top-up paid from Wallet is money moved onto Suica, not spending.
  assert.equal((await send({ amount: "¥10", merchant: "Suica", card: "Axis Bank IOCL Credit Card", date: "2026-12-16" })).status, 201);
  const topup = (await W("GET", "/transactions?limit=10")).body.transactions.find((t: any) => t.amountMinor === 10);
  assert.equal(topup.type, "transfer"); assert.match(topup.transferName ?? "", /Suica/);
  // A Wallet notification sent as text: card, merchant, amount. Its money-in twin is ignored.
  const axis = (await W("POST", "/accounts", { kind: "card", name: "Axis Bank IOCL Credit Card", currency: "INR", last4: "5555" })).body.account.id;
  let n = await send({ amount: "", merchant: "", card: "", text: "Axis Bank\nLAWSON SHINJUKU\n¥1,280", date: "2026-12-16" });
  assert.equal(n.status, 201);
  const lawson2 = (await W("GET", "/transactions?limit=20")).body.transactions.find((t: any) => t.amountMinor === 1280);
  assert.equal(lawson2.currency, "JPY"); assert.equal(lawson2.accountId, axis); assert.equal(lawson2.type, "expense"); assert.match(lawson2.merchant, /Lawson/i);
  // The same notification all on one line: the card's name comes off the front. A top-up is a transfer.
  n = await send({ amount: "", text: "Axis Bank Suica ¥100", date: "2026-12-16" });
  assert.equal(n.status, 201);
  const one = (await W("GET", "/transactions?limit=30")).body.transactions.find((t: any) => t.amountMinor === 100);
  assert.equal(one.type, "transfer"); assert.match(one.transferName ?? "", /Suica/); assert.equal(one.accountId, axis); assert.equal(one.rawSms, "Axis Bank Suica ¥100");
  // A Suica purchase also states the new balance: it's still a purchase, at the shop it names.
  n = await send({ amount: "", text: "Suica\nFamilyMart\n¥340. Your new balance is ¥225.", date: "2026-12-16" });
  assert.equal(n.status, 201);
  const fm = (await W("GET", "/transactions?limit=40")).body.transactions.find((t: any) => t.amountMinor === 340);
  assert.equal(fm.type, "expense"); assert.match(fm.merchant, /FamilyMart/i);
  n = await send({ amount: "", text: "Suica\n+¥10 Credit\nYour new balance is ¥565.", date: "2026-12-16" });
  assert.deepEqual([n.status, (await n.json()).ignored], [200, "money in, not a purchase"]);
  assert.equal((await send({ amount: "¥100", merchant: "x" }, "Bearer nope")).status, 401);
  // The key as the link's last part: a shortcut needs only the link.
  const viaLink = await fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: "¥450", merchant: "Doutor", date: "2026-12-11" }) });
  assert.equal(viaLink.status, 201);
  assert.equal((await fetch(`${base}/ingest/wallet/folio_wrong`, { method: "POST", headers: { "Content-Type": "application/json" }, body: "{}" })).status, 401);
  const sms = await fetch(`${base}/ingest/sms/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ text: "JPY 300 Axis Bank Card no. XX3390 12-10-26 09:00:00 IST STARBUCKS" }) });
  assert.equal(sms.status, 200);
  assert.equal((await send({ amount: "nothing", merchant: "x" })).status, 400);
});

test("Japanese shop names: chains are recognised and filed; unknown ones keep their name", async () => {
  const { identifyMerchant } = await import("../shared/merchants.ts");
  const s = identifyMerchant("セブンイレブン 駅前店");
  assert.equal(s.name, "7-Eleven"); assert.equal(s.category, "groceries");
  assert.equal(identifyMerchant("ファミリーマート 日進店").name, "FamilyMart");
  assert.equal(identifyMerchant("マックスバリュ 日進店").name, "MaxValu");
  assert.equal(identifyMerchant("マクドナルド 赤池店").name, "McDonald's");
  assert.equal(identifyMerchant("スギ薬局 日進店").category, "health");
  const u = identifyMerchant("ラーメン一番 本店");
  assert.equal(u.name, "ラーメン一番 本店"); assert.equal(u.category, "food"); // the word is enough to file it
  assert.equal(identifyMerchant("青空商店 本店").known, false);
  // End to end: the Wallet notification as Apple writes it.
  const J = withIp(client(), "10.0.8.1");
  await J("POST", "/auth/register", { email: "ja@example.com", name: "J", password: "japanese pw 1", baseCurrency: "JPY" });
  const { token } = (await J("POST", "/me/ingest-token")).body;
  const r = await fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: "", text: "セブンイレブン 駅前店\n¥874", date: "2026-12-17" }) });
  assert.equal(r.status, 201);
  const t = (await J("GET", "/transactions?limit=5")).body.transactions[0];
  assert.equal(t.merchant, "7-Eleven"); assert.equal(t.amountMinor, 874); assert.equal(t.categoryKey, "groceries");
});

test("Wallet notification with only the card and amount: the card isn't taken for the shop", async () => {
  const K = withIp(client(), "10.0.9.1");
  await K("POST", "/auth/register", { email: "noshop@example.com", name: "K", password: "no shop pw 1", baseCurrency: "JPY" });
  const axis = (await K("POST", "/accounts", { kind: "card", bank: "Axis Bank", name: "Axis Bank Card", currency: "JPY", last4: "3390" })).body.account.id;
  const { token } = (await K("POST", "/me/ingest-token")).body;
  const r = await fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: "", text: "Axis Bank\n¥494", date: "2026-12-18" }) });
  assert.equal(r.status, 201);
  const t = (await K("GET", "/transactions?limit=5")).body.transactions[0];
  assert.equal(t.amountMinor, 494); assert.equal(t.accountId, axis);
  assert.notEqual(t.merchant, "Axis Bank"); assert.equal(t.categoryKey, "uncategorised"); assert.equal(t.needsReview, true);
});

test("Wallet notification sent in parts: the shop in the body is read", async () => {
  const L = withIp(client(), "10.0.9.2");
  await L("POST", "/auth/register", { email: "parts@example.com", name: "L", password: "parts pw 12", baseCurrency: "JPY" });
  await L("POST", "/accounts", { kind: "card", bank: "Axis Bank", name: "Axis Bank Card", currency: "JPY", last4: "3390" });
  const { token } = (await L("POST", "/me/ingest-token")).body;
  const r = await fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ amount: "", text: "Axis Bank\n¥259", title: "Axis Bank", body: "セブンイレブン 駅前店\n¥259", date: "2026-12-18" }) });
  assert.equal(r.status, 201);
  const t = (await L("GET", "/transactions?limit=5")).body.transactions[0];
  assert.equal(t.merchant, "7-Eleven"); assert.equal(t.amountMinor, 259); assert.equal(t.categoryKey, "groceries");
});


test("Suica rides arrive as Bus and Train, filed under transport, with the route kept", async () => {
  const S = withIp(client(), "10.0.9.41");
  await S("POST", "/auth/register", { email: "rides@example.com", name: "S", password: "rides pw 12", baseCurrency: "JPY" });
  const { token } = (await S("POST", "/me/ingest-token")).body;
  const send = (text: string) => fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: "", text, date: "2026-12-18" }) });
  assert.equal((await send("Suica\n¥210 for Bus")).status, 201);
  assert.equal((await send("Suica\n¥240 for Transit\nKita Station → Minami Station")).status, 201);
  const ts = (await S("GET", "/transactions?limit=5")).body.transactions;
  assert.deepEqual(ts.map((t: any) => `${t.merchant} ${t.amountMinor} ${t.categoryKey}`).sort(), ["Bus 210 transport", "Train 240 transport"]);
  assert.match(JSON.stringify(ts.find((t: any) => t.merchant === "Train")), /Kita → Minami/);
});

test("a Wallet payment that doesn't name its card goes on the only card used there, never on cash", async () => {
  const N = withIp(client(), "10.0.9.43");
  await N("POST", "/auth/register", { email: "noname@example.com", name: "N", password: "noname pw 12", baseCurrency: "JPY" });
  const { token } = (await N("POST", "/me/ingest-token")).body;
  const send = async (parts: object) => { const r = await fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(parts) }); assert.equal(r.status, 201, await r.text()); };
  const find = async (minor: number) => (await N("GET", "/transactions?limit=30")).body.transactions.find((t: any) => t.amountMinor === minor);
  const add = async (body: object) => (await N("POST", "/accounts", body)).body.account.id;
  const one = await add({ kind: "card", bank: "Test Bank", name: "Test Bank Card", currency: "JPY" }), ic = await add({ kind: "wallet", name: "Mobile Suica", currency: "JPY" });
  const two = await add({ kind: "card", bank: "Other Bank", name: "Other Bank Card", currency: "JPY" });
  await send({ subtitle: "Corner Shop, Town", body: "¥101" });
  assert.equal((await find(101)).accountId, null, "nothing to go on yet"); assert.equal((await find(101)).source, "wallet");
  await send({ title: "Test Bank", subtitle: "Corner Shop, Town", body: "¥102" });
  await send({ subtitle: "Corner Shop, Town", body: "¥103" });
  assert.equal((await find(102)).accountId, one); assert.equal((await find(103)).accountId, one);
  await send({ subtitle: "¥210 for Bus", body: "Your new balance is ¥375." });
  assert.equal((await find(210)).accountId, ic, "a ride is on the travel card");
  await send({ subtitle: "Corner Shop, Town", body: "¥104. Your new balance is ¥271." });
  assert.equal((await find(104)).accountId, ic, "only a travel card says what is left");
  await send({ title: "Other Bank", subtitle: "Corner Shop, Town", body: "¥105" });
  await send({ subtitle: "Corner Shop, Town", body: "¥106" });
  assert.equal((await find(105)).accountId, two); assert.equal((await find(106)).accountId, null, "two cards in use: not guessed");
});
test("a tap is timed where the money was spent, even when another phone opened Folio last", async () => {
  const { tapTime, inZone, localNow } = await import("../server/zone.ts"), { get, run } = await import("../server/db.ts");
  const id = (await get<{ id: number }>("SELECT id FROM users WHERE email = 'noname@example.com'"))!.id;
  const india = () => inZone("Asia/Kolkata", () => tapTime(id, "JPY")), at = (z: string) => inZone(z, () => localNow());
  assert.deepEqual(await india(), at("Asia/Kolkata"), "no phone of theirs is in Japan");
  await run("INSERT INTO push_subs(user_id, endpoint, p256dh, auth, tz, created_at) VALUES (?,?,?,?,?,?)", id, "https://push.example/z", "x", "y", "Asia/Tokyo", new Date().toISOString());
  assert.deepEqual(await india(), at("Asia/Tokyo"));
});

test("profile photo: a small picture is kept and can be removed; anything else is refused", async () => {
  const V = withIp(client(), "10.0.9.42");
  await V("POST", "/auth/register", { email: "photo@example.com", name: "V", password: "photo pw 12", baseCurrency: "JPY" });
  const pic = "data:image/webp;base64,UklGRg==";
  assert.equal((await V("PATCH", "/me", { avatar: pic })).status, 200);
  assert.equal((await V("GET", "/me")).body.user.avatar, pic);
  for (const bad of ["https://example.com/a.png", "data:image/svg+xml;base64,PHN2Zz4=", "data:image/png;base64," + "A".repeat(90_001)]) assert.equal((await V("PATCH", "/me", { avatar: bad })).status, 400);
  assert.equal((await V("PATCH", "/me", { avatar: null })).status, 200);
  assert.equal((await V("GET", "/me")).body.user.avatar, null);
});

test("what came in this month counts payments in and income marked as received, once each", async () => {
  const V = withIp(client(), "10.0.9.43");
  await V("POST", "/auth/register", { email: "camein@example.com", name: "V", password: "came in pw 12", baseCurrency: "JPY" });
  const came = async (m = "2026-10") => (await V("GET", `/budget?month=${m}`)).body.cameIn;
  assert.equal(await came(), 0);
  const t = (await V("POST", "/transactions", { type: "income", merchant: "Job", amount: "50000", date: "2026-10-05", currency: "JPY" })).body.transaction;
  assert.equal(await came(), 50000);
  const src = (await V("POST", "/income/sources", { kind: "part-time", name: "Job", currency: "JPY", recurrence: "none", amount: "50000", firstDate: "2026-10-05" })).body.id;
  assert.equal((await V("POST", `/transactions/${t.id}/link-income`, { sourceId: src })).status, 200);
  assert.equal(await came(), 50000, "linked to its source, it isn't counted twice");
  await V("POST", "/income/payments", { sourceId: src, expected: "7000", received: "7000", receivedDate: "2026-10-20" });
  assert.equal(await came(), 57000); assert.equal(await came("2026-11"), 0);
  await V("POST", "/transactions", { type: "refund", merchant: "Shop", amount: "900", date: "2026-10-06", currency: "JPY" });
  assert.equal(await came(), 57000, "a refund isn't income");
});

test("each day's biggest payment is found across currencies, for the month of logos", async () => {
  const V = withIp(client(), "10.0.9.44");
  await V("POST", "/auth/register", { email: "logos@example.com", name: "V", password: "logos pw 12", baseCurrency: "JPY" });
  await V("PUT", "/fx", { from: "INR", rate: 1.8 });
  const add = async (merchant: string, amount: string, currency: string, type = "expense") => (await V("POST", "/transactions", { type, merchant, amount, date: "2026-10-05", currency })).body.transaction?.id;
  await add("Cafe", "900", "JPY"); const big = await add("Books", "700", "INR"); await add("Shop", "5000", "JPY", "refund");
  const daily = (await V("GET", "/budget?month=2026-10")).body.summary.daily;
  assert.equal(daily[3].top, null); assert.equal(daily[4].top, big);
});
