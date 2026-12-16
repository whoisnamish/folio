/**
 * Interface tests: the real app in a real browser, against the production build and an in-memory
 * database seeded with an awkward account (huge and tiny balances, a long name, Japanese merchants,
 * three currencies, far over budget). Run with `npm run test:ui` (it builds first).
 *
 * Catches what the API tests can't: a screen that crashes or logs errors, a page that scrolls
 * sideways on a small phone, NaN or "undefined" on screen, and wrong numbers on the main cards
 * (Home once said "¥0 over budget" while far over).
 *
 * Needs Chromium for Playwright: `npx playwright install chromium` once (already present where
 * PLAYWRIGHT_BROWSERS_PATH points at installed browsers).
 */
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import { chromium, type Browser, type Page } from "playwright";

const PORT = 8899, BASE = `http://localhost:${PORT}`, API = `${BASE}/api`;
const LOGIN = { email: "ui@example.com", password: "correct horse battery" };
let server: ChildProcess, browser: Browser;

async function call(cookie: { v: string }, method: string, path: string, body?: unknown) {
  const r = await fetch(API + path, { method, headers: { "Content-Type": "application/json", "X-Folio": "1", Cookie: cookie.v, "X-Forwarded-For": "10.7.7.7" }, body: body ? JSON.stringify(body) : undefined });
  const c = r.headers.get("set-cookie"); if (c && /folio_session=[^;]/.test(c)) cookie.v = c.match(/folio_session=[^;]*/)![0];
  return r.json() as Promise<any>;
}

before(async () => {
  server = spawn("npx", ["tsx", "server/index.ts"], { env: { ...process.env, NODE_ENV: "production", FOLIO_DB: ":memory:", PORT: String(PORT), FOLIO_SECRET: "ui-test", FOLIO_MAIL: "log" }, stdio: "ignore", detached: true });
  for (let i = 0; i < 60; i++) { try { if ((await fetch(`${API}/health`)).ok) break; } catch { /* starting */ } await new Promise((r) => setTimeout(r, 500)); }
  // The awkward account.
  const ck = { v: "" };
  await call(ck, "POST", "/auth/register", { ...LOGIN, name: "Bartholomew Maximilian Featherstonehaugh-Wolfeschlegelsteinhausen", baseCurrency: "JPY" });
  await call(ck, "PATCH", "/me", { onboarded: true, profile: { setupDone: true }, monthlyBudget: "180000" });
  const ids: number[] = [];
  for (const a of [
    { kind: "card", bank: "HDFC Bank", name: "Infinia Metal Edition Reserve Credit Card", cardType: "Credit Card", last4: "4821", currency: "INR", balance: "-238250.75", statementDay: 12, dueDay: 2 },
    { kind: "bank", bank: "Japan Post Bank", name: "Yucho Savings", currency: "JPY", balance: "9876543210" },
    { kind: "card", bank: "Wise", name: "Wise USD", cardType: "Forex Prepaid Card", last4: "9999", currency: "USD", balance: "0.01" },
  ]) ids.push((await call(ck, "POST", "/accounts", a)).account.id);
  const merchants = ["Lawson", "7-Eleven Shinjuku Gyoemmae Station East Exit Branch", "スターバックス コーヒー 渋谷", "Zomato", "A"];
  const today = new Date();
  for (let i = 0; i < 40; i++) {
    const d = new Date(today); d.setDate(Math.max(1, today.getDate() - (i % 20)));
    const ccy = i % 5 === 0 ? "INR" : i % 7 === 0 ? "USD" : "JPY";
    await call(ck, "POST", "/transactions", { amount: i === 3 ? "987654321" : ccy === "JPY" ? String(300 + i * 97) : "12.50", currency: ccy, merchant: merchants[i % merchants.length], date: d.toISOString().slice(0, 10), accountId: ids[i % ids.length], force: true });
  }
  browser = await chromium.launch();
});
// npx starts the server as a child of its own, so stop the whole group, not just npx.
after(async () => { await browser?.close(); try { if (server?.pid) process.kill(-server.pid, "SIGTERM"); } catch { server?.kill(); } });

async function signedIn(width: number, height: number): Promise<{ page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: "dark" });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/GL Driver|status of 4\d\d/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + "/");
  await page.request.post(API + "/auth/login", { headers: { "X-Folio": "1", "X-Forwarded-For": "10.7.7.8" }, data: LOGIN });
  await page.evaluate(() => localStorage.setItem("folio-signed-in", "1"));
  return { page, errors };
}

for (const [label, w, h] of [["phone", 390, 844], ["small phone", 320, 640]] as const) {
  test(`every tab renders cleanly on a ${label}`, async () => {
    const { page, errors } = await signedIn(w, h);
    for (const tab of ["home", "activity", "plan", "invest", "cards", "statements", "settings"]) {
      errors.length = 0;
      await page.goto(`${BASE}/#${tab}`); await page.reload();
      await page.waitForSelector(".screen", { timeout: 15000 });
      await page.waitForTimeout(2500);
      const r = await page.evaluate(() => ({
        wide: document.documentElement.scrollWidth - innerWidth,
        bad: (document.body.innerText.match(/.{0,24}\b(NaN|undefined|Infinity)\b.{0,24}|\[object Object\]/) ?? [""])[0],
      }));
      assert.ok(r.wide <= 1, `${tab}: the page scrolls sideways by ${r.wide}px`);
      assert.equal(r.bad, "", `${tab}: shows "${r.bad}"`);
      assert.deepEqual(errors, [], `${tab}: errors in the console`);
    }
    await page.context().close();
  });
}

test("Home's budget card shows the real overspend, not ¥0", async () => {
  const { page } = await signedIn(390, 844);
  await page.goto(`${BASE}/#home`); await page.reload();
  const card = page.locator(".budget-card").first();
  await card.waitFor({ timeout: 15000 }); await page.waitForTimeout(2000);
  const text = (await card.innerText()).replace(/\s+/g, " ");
  assert.match(text, /over budget/);
  assert.doesNotMatch(text, /¥0 over budget/, text);
  assert.match(text, /999%\+ of budget used/);
  await page.context().close();
});

test("adding an expense with the keypad, and the error when the merchant is missing", async () => {
  const { page, errors } = await signedIn(390, 844);
  await page.goto(`${BASE}/#home`); await page.reload(); await page.waitForSelector(".screen"); await page.waitForTimeout(1500);
  await page.getByRole("button", { name: "Add expense" }).click();
  // Adding an expense starts from the bank message; typing it in is one tap away.
  const manual = page.getByRole("button", { name: /type it|enter it|by hand|manual/i }).first();
  await manual.waitFor({ timeout: 15000 });
  await manual.click();
  for (const k of ["4", "5", "0"]) await page.getByRole("button", { name: k, exact: true }).click();
  assert.ok(await page.getByRole("button", { name: ".", exact: true }).isDisabled(), "yen has no decimal point");
  await page.getByRole("button", { name: "Spent", exact: true }).last().click();
  await page.getByRole("button", { name: /^(Save|Add)/ }).last().click();
  await page.waitForTimeout(800);
  assert.match((await page.locator("[role=alert], .error").allInnerTexts()).join(" "), /merchant/i);
  await page.locator("input.xp-name").fill("UI test café");
  await page.getByRole("button", { name: /^(Save|Add)/ }).last().click();
  await page.waitForTimeout(1500);
  const list = await (await fetch(`${API}/transactions?limit=5`, { headers: { Cookie: (await page.context().cookies()).map((c) => `${c.name}=${c.value}`).join("; ") } })).json() as any;
  assert.ok(list.transactions.some((t: any) => t.merchant === "UI test café" && t.amountMinor === 450), "the expense was saved");
  assert.deepEqual(errors, []);
  await page.context().close();
});

test("sign-in: a wrong password says so; forgot password is offered", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark" });
  const page = await ctx.newPage();
  await page.goto(`${BASE}/#signup`); await page.waitForTimeout(2500);
  const signIn = page.getByRole("button", { name: /Sign in/ });
  if (await signIn.count()) await signIn.last().click();
  const email = page.locator("input[type=email]").first();
  if (!(await email.isVisible())) await page.getByRole("button", { name: /email/i }).first().click();
  await email.fill(LOGIN.email);
  await page.locator("input[type=password]").first().fill("not the password");
  await page.locator("input[type=password]").first().press("Enter");
  await page.waitForTimeout(1500);
  assert.match((await page.locator("[role=alert]").allInnerTexts()).join(" "), /incorrect/i);
  await page.getByRole("button", { name: /Forgot your password/ }).click();
  await page.locator("input[type=email]").first().fill(LOGIN.email);
  await page.getByRole("button", { name: /Send reset link/ }).click();
  await page.waitForTimeout(1500);
  assert.match(await page.locator("body").innerText(), /Check your/);
  await ctx.close();
});
