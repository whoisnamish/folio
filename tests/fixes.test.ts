/** Cash, dates on the person's own clock, plans, currency changes, long statements and shutting people out. All made up. */
import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import type { Server } from "node:http";
process.env.FOLIO_DB = ":memory:"; process.env.FOLIO_SECRET = "fixes-test";
let server: Server, base = "", n = 0;
before(async () => {
  const { app } = await import("../server/app.js"); server = app.listen(0); await new Promise((r) => server.once("listening", r)); base = `http://127.0.0.1:${(server.address() as any).port}/api`;
  // One euro is 160 yen, 100 rupees or 1.6 dollars, whatever is asked.
  const E: Record<string, number> = { EUR: 1, JPY: 160, INR: 100, USD: 1.6, KRW: 1600 };
  (await import("../server/services/fxlive.ts")).setFxFetcher((async (url: string) => {
    const q = new URL(url).searchParams, b = q.get("base")!;
    return new Response(JSON.stringify({ base: b, date: "2026-12-01", rates: Object.fromEntries(q.get("symbols")!.split(",").filter((c) => E[c]).map((c) => [c, E[c] / E[b]])) }));
  }) as any);
});
after(() => { server.close(); });
async function person(email: string, currency = "JPY", tz = "Asia/Tokyo") {
  const ip = `10.8.0.${++n}`; let cookie = "";
  const call = async (method: string, path: string, body?: unknown, headers: Record<string, string> = {}) => {
    const r = await fetch(base + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", "X-Tz": tz, "X-Forwarded-For": ip, Cookie: cookie, ...headers }, body: body ? JSON.stringify(body) : undefined });
    const c = r.headers.get("set-cookie"); if (c && !headers.Cookie) cookie = c.split(";")[0];
    return { status: r.status, body: (await r.json().catch(() => null)) as any, cookie };
  };
  assert.equal((await call("POST", "/auth/register", { email, name: "Test", password: "correct horse battery", baseCurrency: currency })).status, 201);
  return call;
}
const dayIn = (tz: string, off = 0) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(Date.now() + off * 864e5));
const cashOf = async (P: any) => (await P("GET", "/accounts")).body.accounts.find((a: any) => a.kind === "cash")?.balanceMinor;

test("cash goes down when spent and up when taken out; undoing puts it back; cards don't move", async () => {
  const P = await person("cash@example.com"), day = dayIn("Asia/Tokyo");
  const card = (await P("POST", "/accounts", { kind: "card", name: "Card", currency: "JPY", balance: "50000" })).body.account;
  const cash = (await P("POST", "/accounts", { kind: "cash", name: "Cash", currency: "JPY", balance: "3000" })).body.account;
  const t = (await P("POST", "/transactions", { merchant: "Lunch", amount: "450", date: day, accountId: cash.id })).body.transaction;
  assert.equal(await cashOf(P), 2550);
  await P("PATCH", `/transactions/${t.id}`, { amount: "500" }); assert.equal(await cashOf(P), 2500);
  await P("PATCH", `/transactions/${t.id}`, { accountId: card.id }); assert.equal(await cashOf(P), 3000, "paid by card after all");
  await P("PATCH", `/transactions/${t.id}`, { accountId: cash.id }); await P("DELETE", `/transactions/${t.id}`); assert.equal(await cashOf(P), 3000);
  await P("POST", "/transactions", { merchant: "ATM", amount: "10000", cashWithdrawal: true, accountId: card.id, date: day }); assert.equal(await cashOf(P), 13000);
  await P("POST", "/transactions", { merchant: "Old lunch", amount: "900", date: dayIn("Asia/Tokyo", -40), accountId: cash.id }); assert.equal(await cashOf(P), 13000, "spent before the cash was counted");
  await P("PATCH", `/accounts/${cash.id}`, { balance: "8000" }); assert.equal(await cashOf(P), 8000);
  assert.equal((await P("GET", "/accounts")).body.accounts.find((a: any) => a.id === card.id).balanceMinor, 50000);
  await P("POST", "/accounts", { kind: "card", name: "Credit", cardType: "Credit Card", currency: "JPY", balance: "-12000" });
  assert.equal((await P("GET", "/home")).body.balance.minor, 58000, "card debt isn't in the total");
});

test("today is the person's today", async () => {
  const E = await person("kiritimati@example.com", "JPY", "Pacific/Kiritimati"), W = await person("pago@example.com", "USD", "Pacific/Pago_Pago");
  for (const [P, tz] of [[E, "Pacific/Kiritimati"], [W, "Pacific/Pago_Pago"]] as const) {
    const t = (await P("POST", "/transactions", { merchant: "Kiosk", amount: "5" })).body.transaction;
    assert.equal(t.date, dayIn(tz));
    const h = (await P("GET", "/home")).body; assert.equal(h.summary.month, dayIn(tz).slice(0, 7)); assert.equal(h.week.at(-1).date, dayIn(tz));
  }
  assert.notEqual(dayIn("Pacific/Kiritimati"), dayIn("Pacific/Pago_Pago"));
  assert.equal((await E("GET", "/home", undefined, { "X-Tz": "Not/AZone" })).status, 200);
});

test("Wallet amounts keep their currency; money back and declined notices aren't purchases", async () => {
  const P = await person("wallet@example.com"), { token } = (await P("POST", "/me/ingest-token", { kind: "wallet" })).body;
  const send = async (b: object) => (await fetch(`${base}/ingest/wallet/${token}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(b) })).json() as any;
  for (const [amount, minor, ccy] of [["₩5,000", 5000, "KRW"], ["£12.00", 1200, "GBP"], ["CHF 9.50", 950, "CHF"], ["฿120.00", 12000, "THB"], ["AED 25.00", 2500, "AED"], ["HK$80.00", 8000, "HKD"], ["S$12.30", 1230, "SGD"], ["Rs.500", 50000, "INR"], ["1.234,50 €", 123450, "EUR"], ["¥1,200", 1200, "JPY"]] as const) {
    const r = await send({ amount, merchant: `Shop ${ccy}`, card: "" }); assert.deepEqual([r.amountMinor, r.currency], [minor, ccy], amount);
  }
  assert.ok((await send({ amount: "-¥500", merchant: "Shop" })).ignored);
  assert.ok((await send({ title: "Test Card", body: "Declined ¥900 Silver Mart" })).ignored);
});

test("two banks' cards with the same digits stay apart; the bank's reference tells two equal payments apart; each currency has its cash", async () => {
  const P = await person("banks@example.com", "INR", "Asia/Kolkata"), text = (t: string) => P("POST", "/sms/import", { text: t });
  await P("POST", "/accounts", { kind: "card", bank: "HDFC Bank", name: "HDFC", last4: "4321", currency: "INR" });
  await text("INR 250.00 spent on ICICI Bank Card XX4321 on 12-Dec-26 at SILVER MART.");
  const t = (await P("GET", "/transactions")).body.transactions[0]; assert.notEqual(t.accountName, "HDFC");
  const pay = (ref: string) => `Rs.80.00 debited from A/c XX7788 on 12-Dec-26 to VPA kiosk@upi UPI Ref ${ref}. -HDFC Bank`;
  assert.equal((await text(pay("634500000001"))).body.imported, 1); assert.equal((await text(pay("634500000002"))).body.imported, 1); assert.equal((await text(pay("634500000002"))).body.imported, 0);
  for (const currency of ["INR", "USD"]) await P("POST", "/transactions", { merchant: "ATM", amount: "20", currency, cashWithdrawal: true });
  assert.equal((await P("GET", "/accounts")).body.accounts.filter((a: any) => a.kind === "cash").length, 2);
});

test("statements reach every row, and purchases abroad carry what they were on the card", async () => {
  const P = await person("rows@example.com"), card = (await P("POST", "/accounts", { kind: "card", name: "Card", currency: "JPY", balance: "100000" })).body.account.id;
  await P("POST", "/transactions", { merchant: "Far shop", amount: "10", currency: "USD", accountId: card, date: dayIn("Asia/Tokyo", -40) });
  const { run } = await import("../server/db.js");
  await run(`INSERT INTO transactions(user_id,account_id,type,amount_minor,currency,date,merchant,merchant_key,source,fingerprint,created_at,updated_at)
    SELECT user_id, account_id, 'expense', 10, 'JPY', ?, 'Many', 'MANY', 'manual', 'f' || g, created_at, created_at FROM transactions, generate_series(1, 520) g WHERE merchant = 'Far shop'`, dayIn("Asia/Tokyo"));
  const all = (await P("GET", `/transactions?account=${card}&from=${dayIn("Asia/Tokyo", -60)}`)).body.transactions;
  assert.equal(all.length, 521); assert.equal(all.at(-1).accountMinor, 1000, "$10 is ¥1,000 here");
  assert.equal((await P("GET", "/transactions")).body.transactions.length, 500);
  assert.equal((await P("GET", "/transactions?q=%25")).body.transactions.length, 0, "% is a letter, not everything");
  for (const q of ["category=abc", "account=1e99", "q=%00", "category=99999999999", "type=%00"]) assert.equal((await P("GET", `/transactions?${q}`)).status, 200, q);
  assert.equal((await P("POST", "/sms/import", { messages: [null] })).status, 400);
  assert.equal((await P("POST", "/categories", { name: { toString: 1 } })).status, 400);
  assert.equal((await P("GET", "/me", undefined, { Cookie: "folio_session=%" })).status, 401);
});

test("plans: whole months run into each other, and a deleted card or category keeps its spending counted", async () => {
  const P = await person("plans@example.com"), day = dayIn("Asia/Tokyo"), [y, m] = day.split("-").map(Number);
  const first = (k: number) => new Date(Date.UTC(y, m - 1 + k, 1)).toISOString().slice(0, 10), last = (k: number) => new Date(Date.UTC(y, m + k, 0)).toISOString().slice(0, 10);
  for (const k of [-3, -10]) {
    const p = (await P("POST", "/plans", { name: "Month", amount: "1000", repeat: "monthly", startDate: first(k), endDate: last(k) })).body.plan;
    assert.deepEqual([p.periodStart, p.periodEnd, p.status], [first(0), last(0), "active"]);
  }
  const old = first(-2), short = (await P("POST", "/plans", { name: "One day", amount: "1000", repeat: "monthly", startDate: old, endDate: old })).body.plan;
  assert.ok(day.endsWith("-01") ? short.status === "active" : short.status === "upcoming" && short.periodStart === first(1));
  assert.equal((await P("POST", "/plans", { name: "x", amount: "1", repeat: "yearly", startDate: day, endDate: day })).status, 400);
  const card = (await P("POST", "/accounts", { kind: "bank", name: "Bank", currency: "JPY", balance: "90000" })).body.account.id, cat = (await P("POST", "/categories", { name: "Dining" })).body.category.id;
  await P("PUT", "/goal", { target: "300000", accountId: card });
  await P("POST", "/transactions", { merchant: "Dinner", amount: "700", date: day, accountId: card, categoryId: cat });
  const id = (await P("POST", "/plans", { name: "Both", amount: "5000", startDate: day, endDate: day, accountIds: [card], categoryIds: [cat] })).body.plan.id;
  const plan = async () => (await P("GET", "/plans")).body.plans.find((p: any) => p.id === id);
  assert.equal((await plan()).spentMinor, 700);
  await P("DELETE", `/accounts/${card}`); await P("DELETE", `/categories/${cat}`);
  const p = await plan(); assert.equal(p.spentMinor, 700);
  assert.equal((await P("PATCH", `/plans/${id}`, { name: "Both", amount: "5000", startDate: day, endDate: day, accountIds: p.accountIds, categoryIds: p.categoryIds })).status, 200, "still saves");
  assert.equal((await P("GET", "/goal")).body.goal.savedMinor, 90000, "savings aren't forgotten with the account");
  assert.equal((await P("GET", "/export")).body.emergencyGoal.targetMinor, 300000);
});

test("changing the main currency converts budgets, limits, plans and the goal; an account keeps its number", async () => {
  const P = await person("base@example.com"), day = dayIn("Asia/Tokyo");
  const cat = (await P("GET", "/categories")).body.categories.find((c: any) => c.kind === "expense").id;
  await P("PATCH", "/me", { monthlyBudget: "80000" }); await P("PATCH", `/categories/${cat}`, { budget: "16000" });
  await P("POST", "/plans", { name: "Trip", amount: "50000", startDate: day, endDate: day }); await P("PUT", "/goal", { target: "320000", saved: "160000" });
  const acct = (await P("POST", "/accounts", { kind: "bank", name: "Savings", currency: "JPY", balance: "120000" })).body.account.id;
  assert.equal((await P("PATCH", "/me", { baseCurrency: "INR" })).body.user.monthlyBudgetMinor, 5000000);
  assert.equal((await P("GET", "/categories")).body.categories.find((c: any) => c.id === cat).budgetMinor, 1000000);
  assert.equal((await P("GET", "/plans")).body.plans[0].amountMinor, 3125000);
  const g = (await P("GET", "/goal")).body.goal; assert.deepEqual([g.targetMinor, g.savedMinor], [20000000, 10000000]);
  assert.equal((await P("PATCH", `/accounts/${acct}`, { currency: "INR" })).body.account.balanceMinor, 12000000);
  assert.equal((await P("PATCH", "/me", { monthlyBudget: "0" })).body.user.monthlyBudgetMinor, null, "0 means no budget");
});

test("a new password shuts everyone else out: sessions, notifications, shortcuts", async () => {
  const P = await person("shut@example.com"), sub = (id: string) => ({ endpoint: `https://web.push.apple.com/${id}`, keys: { p256dh: "BAAA", auth: "xyz" } });
  assert.equal((await P("POST", "/push/subscribe", { subscription: { ...sub("x"), endpoint: "https://127.0.0.1:9000/x" } })).status, 400);
  await P("POST", "/push/subscribe", { subscription: sub("mine") }); assert.equal((await P("POST", "/push/subscribe", { subscription: sub("theirs") })).body.devices, 2);
  const a = (await P("POST", "/me/ingest-token", { kind: "sms" })).body.token, b = (await P("POST", "/me/ingest-token", { kind: "wallet" })).body.token;
  const hit = async (k: string) => (await fetch(`${base}/ingest/wallet/${k}`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ amount: "¥10", merchant: "Kiosk", time: k }) })).status;
  assert.notEqual(await hit(a), 401, "the first shortcut still works"); assert.notEqual(await hit(b), 401);
  assert.equal((await P("POST", "/me/password", { current: "correct horse battery", next: "a different password", endpoint: sub("mine").endpoint })).status, 200);
  assert.equal(await hit(a), 401); assert.equal(await hit(b), 401);
  const { all } = await import("../server/db.js"); assert.deepEqual((await all<any>("SELECT endpoint FROM push_subs WHERE endpoint LIKE '%/mine' OR endpoint LIKE '%/theirs'")).map((r) => r.endpoint), [sub("mine").endpoint]);
  for (let i = 0; i < 5; i++) assert.equal((await P("DELETE", "/me", { password: "wrong one here" })).status, 403);
  assert.match((await P("DELETE", "/me", { password: "wrong one here" })).body.error, /in 1[45] minutes/);
});

test("Save pressed again after a lost reply adds nothing twice; the same sale twice still can be", async () => {
  const P = await person("again@example.com"), b = { merchant: "Kiosk", amount: "300", reqId: "press-0001" };
  const one = await P("POST", "/transactions", b), two = await P("POST", "/transactions", b);
  assert.equal(two.status, 201); assert.equal(two.body.transaction.id, one.body.transaction.id);
  assert.equal((await P("POST", "/transactions", { ...b, reqId: "press-0002" })).status, 409);
});

test("shares: a price is needed, one company once", async () => {
  const P = await person("shares@example.com", "INR", "Asia/Kolkata"), add = (b: object) => P("POST", "/holdings", { name: "Company", quantity: "2", avgPrice: "100", currency: "USD", symbol: "AAA", ...b });
  assert.equal((await add({ avgPrice: "" })).status, 400); assert.equal((await add({ quantity: "1e308" })).status, 400); assert.equal((await add({})).status, 201); assert.equal((await add({ symbol: "BBB" })).status, 201);
  const h = (await P("GET", "/portfolio")).body.holdings.find((x: any) => x.symbol === "BBB");
  const r = await P("PATCH", `/holdings/${h.id}`, { symbol: "AAA" }); assert.equal(r.status, 400); assert.match(r.body.error, /already have/);
});

test("everyday words are filed, and keep the person's own wording", async () => {
  const { identifyMerchant } = await import("../shared/merchants.ts");
  for (const [w, c] of [["Lunch", "food"], ["Cafeteria lunch", "food"], ["Izakaya", "food"], ["Coffee", "food"], ["Groceries", "groceries"], ["Rent", "housing"], ["Internet", "bills"], ["Rent a car", "transport"], ["Taxi home", "transport"], ["Textbook", "education"]])
    assert.deepEqual([identifyMerchant(w).name, identifyMerchant(w).category], [w, c]);
  assert.equal(identifyMerchant("Starbucks Coffee").name, "Starbucks"); // a shop Folio knows still wins
  assert.equal(identifyMerchant("Parentheses").category, "uncategorised"); // "rent" inside a word is nothing
});

test("quick prices: the saved answer comes at once and says so, and asking again brings the new one", async () => {
  const { nseQuote, setNse } = await import("../server/services/nse.ts");
  const { run } = await import("../server/db.ts");
  let price = 100, calls = 0;
  setNse(async () => ({ listTools: async () => ({ tools: [] }), close: async () => {}, callTool: async () => { calls++; return { content: [{ type: "text", text: JSON.stringify({ stock: { lastTradedPrice: price } }) }] }; } }) as any);
  assert.equal((await nseQuote("QUICKCO", true)).data.last, 100); // nothing saved yet: it waits
  await run("UPDATE market_cache SET fetched_at = ? WHERE key LIKE 'nse:live:%'", "2026-01-01T00:00:00.000Z");
  price = 120; const before = calls;
  const q = await nseQuote("QUICKCO", true);
  assert.deepEqual([q.data.last, q.updating, calls], [100, true, before]);
  const next = await nseQuote("QUICKCO");
  assert.deepEqual([next.data.last, next.updating], [120, false]);
  setNse(null);
});

test("one GET asks the database the same thing once, and a write in between is seen", async () => {
  const { reads, all, get, run } = await import("../server/db.ts");
  await reads.run(new Map(), async () => {
    const [a, b] = await Promise.all([all("SELECT 1 AS n"), all("SELECT 1 AS n")]);
    a[0].n = 9; assert.equal(b[0].n, 1); // no shared rows
    assert.equal(reads.getStore()!.size, 1);
    await run("INSERT INTO app_settings(key, value) VALUES ('t-read', 'a')");
    assert.equal((await get("SELECT value FROM app_settings WHERE key = 't-read'")).value, "a");
    await run("UPDATE app_settings SET value = 'b' WHERE key = 't-read'");
    assert.equal((await get("SELECT value FROM app_settings WHERE key = 't-read'")).value, "b");
  });
});

test("a message about something typed in by hand joins it; two shops at one price stay two", async () => {
  const P = await person("typed@example.com", "INR", "Asia/Kolkata");
  const acct = (await P("POST", "/accounts", { kind: "bank", bank: "HDFC Bank", name: "HDFC Bank account", last4: "5566", currency: "INR" })).body.account;
  await P("POST", "/transactions", { merchant: "Home loan EMI", amount: "18500", currency: "INR", date: "2026-11-05", accountId: acct.id });
  await P("POST", "/transactions", { merchant: "Lunch with a friend", amount: "300", currency: "INR", date: "2026-11-06", accountId: acct.id });
  const sms = "Alert: INR 18,500.00 debited from HDFC Bank A/c **5566 on 05-NOV-26 towards EMI HOME LOAN. Avl bal INR 40,000.00";
  assert.equal((await P("POST", "/sms/import", { text: sms })).body.imported, 0);
  assert.equal((await P("POST", "/sms/import", { text: "Rs.300.00 debited from HDFC Bank A/c XX5566 on 06-11-26 to RAMESH STORES. UPI Ref 634500000200" })).body.imported, 1);
  assert.equal((await P("POST", "/sms/import", { text: sms })).body.duplicates, 1, "and once more is still the same one");
  assert.equal((await P("GET", "/transactions?all=1")).body.transactions.length, 3);
});
test("rent and subscriptions are announced before they're due, a price rise included; groceries aren't", async () => {
  const P = await person("bills@example.com"), on = (m: number) => { const d = new Date(`${dayIn("Asia/Tokyo", 1)}T00:00:00Z`); return new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() - m, Math.min(d.getUTCDate(), 28))).toISOString().slice(0, 10); };
  for (const m of [3, 2, 1]) {
    await P("POST", "/transactions", { merchant: "Rent", amount: "78000", date: on(m) });
    await P("POST", "/transactions", { merchant: "Netflix", amount: m === 1 ? "1890" : "1490", date: on(m) });
    await P("POST", "/transactions", { merchant: "Lawson", amount: "500", date: on(m) });
  }
  const due = (await P("GET", "/budget")).body.recurring.filter((r: any) => r.bill).map((r: any) => [r.merchant, r.amountMinor]);
  assert.deepEqual(due.sort(), [["Netflix", 1890], ["Rent", 78000]]);
  if (Number(dayIn("Asia/Tokyo", 1).slice(8)) <= 28) assert.deepEqual((await P("GET", "/notifications")).body.alerts.filter((a: any) => a.id.startsWith("bill:")).map((a: any) => a.title).sort(), ["Netflix due tomorrow", "Rent due tomorrow"]);
});
test("someone new gets an emergency fund from the days they've used; two rides at one price aren't questioned", async () => {
  const P = await person("newbie@example.com"), d = (n: number) => dayIn("Asia/Tokyo", -n);
  await P("POST", "/transactions", { merchant: "Tools", amount: "30000", date: d(29) });
  assert.equal((await P("GET", "/goal")).body.avgMonthlyMinor, 30000);
  for (let i = 0; i < 2; i++) assert.equal((await P("POST", "/transactions", { merchant: "Train", amount: "480", date: d(0) })).status, 201);
  const pay = (await P("POST", "/transactions", { type: "income", merchant: "Amazon", amount: "1980", date: d(1) })).body.transaction;
  assert.equal((await P("PATCH", `/transactions/${pay.id}`, { type: "refund" })).body.transaction.categoryName, "Shopping", "a refund comes off its own category");
});
