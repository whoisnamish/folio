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

const PORT = Number(process.env.UI_PORT) || 8899, BASE = `http://localhost:${PORT}`, API = `${BASE}/api`;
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
  await call(ck, "PATCH", "/me", { onboarded: true, profile: { setupDone: true, gesturesSeen: true }, monthlyBudget: "180000" });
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
  // No graphics chip here, so WebGL would be drawn in software and take many seconds: these tests run on
  // the plain fallbacks, which also checks that everything works on phones without it.
  browser = await chromium.launch({ args: ["--disable-3d-apis"] });
});
// npx starts the server as a child of its own, so stop the whole group, not just npx.
after(async () => { await browser?.close(); try { if (server?.pid) process.kill(-server.pid, "SIGTERM"); } catch { server?.kill(); } });

/** These devices have had last month's card already (every new one is given it once); its own test starts without. */
const signedInHere = (page: Page) => page.evaluate(() => { localStorage.setItem("folio-signed-in", "1"); for (let id = 1; id < 20; id++) localStorage.setItem(`folio-month-seen-${id}`, "9999-12"); });
/** Each test signs in from an address of its own, or the guard against too many tries would stop the later ones. */
let visits = 0;
const address = () => `10.7.8.${++visits}`;
async function signedIn(width: number, height: number): Promise<{ page: Page; errors: string[] }> {
  const ctx = await browser.newContext({ viewport: { width, height }, colorScheme: "dark" });
  const page = await ctx.newPage();
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  page.on("console", (m) => { if (m.type() === "error" && !/GL Driver|WebGL|status of [45]\d\d/.test(m.text())) errors.push(m.text()); });
  await page.goto(BASE + "/");
  await page.request.post(API + "/auth/login", { headers: { "X-Folio": "1", "X-Forwarded-For": address() }, data: LOGIN });
  await signedInHere(page);
  return { page, errors };
}

for (const [label, w, h] of [["phone", 390, 844], ["small phone", 320, 640]] as const) {
  test(`every tab renders cleanly on a ${label}`, async () => {
    const { page, errors } = await signedIn(w, h);
    for (const tab of ["home", "activity", "plan", "invest", "cards", "statements", "settings", "market", "ahead"]) {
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

test("Safe to spend says one number and opens the days ahead; a day tapped says what's left; its sum opens small, and Back closes that", async () => {
  const { page, errors } = await signedIn(390, 844);
  await page.goto(`${BASE}/#home`); await page.reload();
  const card = page.locator(".safe-card"); await card.waitFor({ timeout: 15000 });
  assert.match(await card.innerText(), /¥0\s+a day[\s\S]*budget is used up/, "far over budget, whatever the balance");
  await card.click(); const top = page.locator(".ah-top"); await top.waitFor(); assert.equal(await page.evaluate(() => location.hash), "#ahead");
  const days = page.locator("button.ah-d"), n = await days.count(); assert.ok(n >= 21 && n <= 35, `${n} days`);
  await days.nth(3).click(); assert.match(await top.innerText(), /(left|short) on \d+ \w+/); await days.nth(3).click(); assert.match(await top.innerText(), /runs out|the least you'll have/);
  const how = page.locator("button.safe-how"); await how.waitFor({ timeout: 15000 }); await how.click();
  const pop = page.locator(".safe-pop"); await pop.getByText("In your accounts").waitFor(); await page.waitForTimeout(700);
  const box = (await pop.boundingBox())!; assert.ok(box.x >= 0 && box.x + box.width <= 390 && box.height < 500, JSON.stringify(box));
  await page.goBack(); await page.waitForTimeout(700); assert.equal(await page.locator(".safe-pop:visible").count(), 0); assert.equal(await top.count(), 1);
  await page.getByRole("button", { name: "Back to Home" }).click(); await card.waitFor();
  assert.deepEqual(errors, []); await page.context().close();
});

// ---------- how many taps everyday things take ----------
// These counts are a promise: if a change makes one of them longer, the test fails.
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const txns = async (page: Page) => (await (await page.request.get(`${API}/transactions`)).json()).transactions as any[];
/** Opens a screen on a touch phone and counts real taps on it. */
async function phone(tab: string) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", hasTouch: true, isMobile: true });
  const page = await ctx.newPage();
  await page.goto(BASE + "/");
  await page.request.post(API + "/auth/login", { headers: { "X-Folio": "1", "X-Forwarded-For": address() }, data: LOGIN });
  await signedInHere(page);
  await page.goto(`${BASE}/#${tab}`); await page.reload(); await page.waitForSelector(".tx, .screen", { timeout: 15000 }); await sleep(2000);
  await page.evaluate(() => { (window as any).taps = 0; addEventListener("click", (e) => { if (e.isTrusted && !(e.target as Element).closest(".nt-keys")) (window as any).taps++; }, true); });
  const cdp = await ctx.newCDPSession(page);
  const touch = (type: string, x: number, y: number) => cdp.send("Input.dispatchTouchEvent", { type: type as any, touchPoints: type === "touchEnd" ? [] : [{ x, y }] });
  const row = async () => { const r = page.locator(".sw").first(); await r.scrollIntoViewIfNeeded(); await sleep(300); const b = (await r.boundingBox())!; return { b, name: await r.locator(".t b").innerText(), y: b.y + b.height / 2 }; };
  const swipe = async (from: number, to: number, y: number) => { await touch("touchStart", from, y); for (let i = 1; i <= 10; i++) { await touch("touchMove", from + ((to - from) * i) / 10, y); await sleep(16); } await touch("touchEnd", to, y); };
  return { page, ctx, touch, row, swipe, taps: () => page.evaluate(() => (window as any).taps as number) };
}

test("adding an expense by hand takes two taps plus the amount, with no shop needed", async () => {
  const { page, ctx, taps } = await phone("home");
  await page.getByRole("button", { name: "Add a transaction" }).click();
  await page.locator(".nt-keys").waitFor();
  assert.ok(await page.getByRole("button", { name: ".", exact: true }).isDisabled(), "yen has no decimal point");
  assert.ok(await page.getByRole("button", { name: "Save", exact: true }).isDisabled(), "nothing to save yet");
  for (const k of ["4", "5", "7"]) await page.getByRole("button", { name: k, exact: true }).click();
  await page.getByRole("button", { name: "Save ¥457" }).click(); await sleep(1200);
  assert.equal(await taps(), 2);
  const t = (await txns(page)).find((x) => x.amountMinor === 457);
  assert.ok(t, "it was saved"); assert.ok(t.accountId, "with the card used last");
  await page.getByRole("button", { name: "Undo" }).click(); await sleep(900);
  assert.ok(!(await txns(page)).some((x) => x.amountMinor === 457), "Undo took it back out");
  await ctx.close();
});

test("on an iPhone (no vibration, haptics by a hidden switch) the + window stays open, and a hold menu stays after the finger lifts", async () => {
  const { page, ctx, row, touch } = await phone("activity");
  await ctx.addInitScript(() => { Object.defineProperty(Navigator.prototype, "vibrate", { value: undefined, configurable: true }); });
  await page.reload(); await page.locator(".sw").first().waitFor(); await sleep(2500);
  await page.getByRole("button", { name: "Add a transaction" }).click(); await page.locator(".nt-keys").waitFor(); await sleep(500);
  for (const k of ["1", "2", "8", "4"]) await page.locator(".nt-keys").getByRole("button", { name: k, exact: true }).click();
  await sleep(500);
  assert.ok(await page.getByRole("button", { name: "Save ¥1,284" }).isVisible(), "still open, with every digit");
  await page.keyboard.press("Escape"); await sleep(700);
  const r = await row(); await touch("touchStart", 150, r.y); await sleep(650); await touch("touchEnd", 150, r.y); await sleep(700);
  assert.equal(await page.getByRole("menuitem").count(), 4, "the menu waits for a choice");
  await page.touchscreen.tap(40, 40); await sleep(500);
  assert.equal(await page.locator(".rm").count(), 0, "a tap elsewhere puts it all away");
  await ctx.close();
});

test("losing the connection never blanks the app", async () => {
  const { page, ctx } = await phone("home"); await sleep(3000); await ctx.setOffline(true);
  for (const name of ["Activity", "Budget", "Invest", "Home"]) {
    await page.locator(".dock").getByRole("tab", { name }).click(); await sleep(700);
    assert.ok(await page.locator(".dock").isVisible(), `${name}: the bar is still there`);
    assert.ok((await page.locator(".screen").innerText()).trim().length > 5, `${name}: and so is the page`);
  }
  await ctx.close();
});

test("pasting a bank message is in sight on the add screen, with nothing to scroll", async () => {
  const { page, ctx, taps } = await phone("activity");
  await page.getByRole("button", { name: "Add a transaction" }).click(); await sleep(900);
  const paste = page.getByRole("button", { name: "Paste a message" }), box = (await paste.boundingBox())!;
  assert.ok(box.x >= 0 && box.x + box.width <= page.viewportSize()!.width, "all of it is on the screen");
  await paste.click(); await sleep(900);
  assert.equal(await taps(), 2);
  assert.ok(await page.locator("textarea").first().isVisible(), "somewhere to paste");
  await ctx.close();
});

test("a photo of a receipt fills in the shop, the date and the total, lights them up on the paper, and saves", async () => {
  const { page, ctx } = await phone("home");
  // A made-up receipt, photographed a little askew.
  const day = new Date(Date.now() - 3 * 864e5).toISOString().slice(0, 10), shot = await ctx.newPage(); await shot.setViewportSize({ width: 800, height: 900 });
  await shot.setContent(`<body style="margin:0;background:#4a3a2c;display:grid;place-items:center;height:900px;font:24px monospace"><div style="background:#f3f0e6;padding:30px;width:420px;transform:rotate(-4deg)"><h2 style="text-align:center">SAMPLE NOODLES</h2><p>${day} 12:31</p><p>Ramen set <span style="float:right">980</span></p><p>Dumplings <span style="float:right">460</span></p><h3>TOTAL <span style="float:right">JPY 1,440</span></h3><p>Cash <span style="float:right">2,000</span></p><p>Change <span style="float:right">560</span></p></div>`);
  const picture = await shot.screenshot({ type: "jpeg", quality: 80 }); await shot.close();
  const out: string[] = []; page.on("request", (r) => { if (r.method() !== "GET") out.push(r.url()); });
  await page.getByRole("button", { name: "Add a transaction" }).click(); await page.getByRole("button", { name: "Receipt photo" }).waitFor();
  await page.locator('.add-pop input[type="file"]').setInputFiles({ name: "receipt.jpg", mimeType: "image/jpeg", buffer: picture });
  await page.locator(".rc-view.on").waitFor({ timeout: 40000 }); await sleep(900);
  assert.deepEqual(out, [], "the picture is sent nowhere");
  assert.equal(await page.locator(".rc-lit.on").count(), 3); assert.equal(await page.locator(".rc-found").innerText(), "Matches ¥2,000 paid, ¥560 change");
  assert.match(await page.locator(".add-pop .xp-name").inputValue(), /SAMPLE NOODLES/i);
  await page.getByRole("button", { name: "Save ¥1,440" }).click(); await page.getByText("¥1,440 added").first().waitFor();
  const t = await page.evaluate(async () => (await (await fetch("/api/transactions")).json()).transactions.find((x: any) => x.amountMinor === 1440));
  assert.deepEqual([t.date, t.time?.slice(0, 5), t.categoryKey, t.currency], [day, "12:31", "food", "JPY"]);
  // One that isn't a receipt: said plainly, and the keypad is there.
  await sleep(700); // a second tap on Save is ignored for a moment, and so would this one be
  await page.getByRole("button", { name: "Add a transaction" }).click(); await sleep(700);
  await page.locator('.add-pop input[type="file"]').setInputFiles("public/icons/" + (await import("node:fs")).readdirSync("public/icons").find((f) => f.endsWith(".png"))!);
  await page.getByText(/couldn't/).waitFor({ timeout: 20000 }); assert.ok(await page.locator(".nt-keys").isVisible());
  await ctx.close();
});

test("a long swipe left deletes, Undo keeps it, and leaving the app doesn't lose the delete", async () => {
  const { page, ctx, row, swipe, taps } = await phone("activity");
  const before = (await txns(page)).length;
  let r = await row(); await swipe(350, 60, r.y); await sleep(700);
  assert.equal(await taps(), 0, "one swipe, no taps");
  await page.getByRole("button", { name: "Undo" }).click(); await sleep(5600);
  assert.equal((await txns(page)).length, before, "undone: nothing was deleted");
  r = await row(); await swipe(350, 60, r.y); await sleep(500);
  await page.goto("about:blank"); await sleep(700); // left before the five seconds were up
  await page.goto(BASE + "/");
  assert.equal((await txns(page)).length, before - 1);
  // The phone killed Folio before the delete could be sent: the next opening finishes it.
  const id = (await txns(page))[0].id;
  await page.evaluate((i) => localStorage.setItem("folio-owed-deletes", JSON.stringify([i])), id);
  await page.reload(); await sleep(2500);
  assert.ok(!(await txns(page)).some((x) => x.id === id));
  assert.equal(await page.evaluate(() => localStorage.getItem("folio-owed-deletes")), null);
  await ctx.close();
});

test("a short swipe only opens the button; scrolling and small moves do nothing", async () => {
  const { page, ctx, row, swipe, touch } = await phone("activity");
  const before = (await txns(page)).length, r = await row();
  await swipe(330, 230, r.y); await sleep(600);
  assert.equal(await page.getByRole("button", { name: "Undo" }).count(), 0, "a short pull never deletes by itself");
  assert.ok(await page.locator(".sw-act.del").first().isVisible());
  await touch("touchStart", 200, 40); await touch("touchEnd", 200, 40); await sleep(500);
  assert.ok(!(await page.locator(".sw-act.del").first().isVisible()), "touching elsewhere closes it");
  await touch("touchStart", 200, r.y); for (let i = 1; i < 8; i++) { await touch("touchMove", 200 + i, r.y - i * 14); await sleep(16); } await touch("touchEnd", 0, 0); await sleep(500);
  assert.equal(await page.locator("[role=menu], .sheet").count(), 0, "scrolling opens nothing");
  assert.equal((await txns(page)).length, before);
  await ctx.close();
});

test("swipe right and one tap changes the category; press and hold shows every action", async () => {
  const { page, ctx, row, swipe, touch, taps } = await phone("activity");
  let r = await row(); await swipe(60, 350, r.y); await page.getByRole("dialog", { name: /^Move / }).waitFor(); await sleep(500);
  await page.getByRole("dialog").getByRole("button", { name: "Health", exact: true }).click(); await sleep(1200);
  assert.equal(await taps(), 1);
  assert.ok((await txns(page)).some((x) => x.categoryName === "Health"));
  // The message about the change lies over the first row for a moment; higher up the page, the row is free.
  await page.evaluate(() => scrollTo(0, 300)); await sleep(400);
  r = await row(); await touch("touchStart", 200, r.y); await sleep(650); await touch("touchEnd", 200, r.y); await page.getByRole("menuitem", { name: "Delete" }).waitFor();
  assert.deepEqual(await page.getByRole("menuitem").allInnerTexts(), ["Edit", "Change category", "Add it again", "Delete"]);
  assert.equal(await page.locator(".sheet").count(), 0, "holding doesn't also open it");
  await page.getByRole("menuitem", { name: "Edit" }).click();
  await page.getByRole("dialog", { name: "Edit transaction" }).waitFor();
  await ctx.close();
});

test("search offers suggestions, finds things as you type, and the lit tab leads back", async () => {
  const { page, ctx } = await phone("home");
  await page.getByRole("button", { name: "Search", exact: true }).click();
  const box = page.locator(".gs input").first(); await box.waitFor(); await sleep(400);
  const size = (await page.locator(".gs").boundingBox())!; assert.ok(size.height < 844 / 3, `it starts small, not as a page (${size.height}px)`);
  await box.fill("laws"); await page.getByRole("option", { name: /Lawson/ }).first().waitFor();
  await box.fill("reli"); await page.getByRole("option", { name: /Reliance/ }).first().waitFor();
  await box.fill("state"); await page.getByRole("option", { name: /Statements/ }).first().click(); await sleep(1500);
  assert.equal(await page.evaluate(() => location.hash), "#statements");
  for (const [name, hash] of [["Activity", "#activity"], ["Budget", "#plan"], ["Home", "#home"]]) { await page.locator(".dock").getByRole("tab", { name }).click(); await sleep(900); assert.equal(await page.evaluate(() => location.hash), hash); }
  assert.equal(await page.locator(".m-folder").getByText("All cards", { exact: true }).filter({ visible: true }).count(), 1, "for screen readers only");
  const f = (await page.locator(".m-folder").boundingBox())!; await page.touchscreen.tap(f.x + f.width * 0.45, f.y + f.height * 0.62); await sleep(900);
  assert.equal(await page.evaluate(() => location.hash), "#cards");
  await ctx.close();
});

test("every button is big enough for a thumb", async () => {
  const { page, ctx } = await phone("home"); const small: string[] = [];
  for (const tab of ["home", "activity", "plan", "cards", "invest", "market", "statements", "settings"]) {
    await page.evaluate((t) => { location.hash = t; }, tab); await sleep(1600);
    small.push(...await page.evaluate((tab) => [...document.querySelectorAll<HTMLElement>(".screen button, .dock button")].filter((e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 2 && r.height > 2 && c.visibility !== "hidden" && !e.closest("[aria-hidden=true],.d-only"); })
      .filter((e) => { const r = e.getBoundingClientRect(), b = getComputedStyle(e, "::before"), more = b.position === "absolute" && b.content !== "none"; return Math.min(Math.max(r.width, more ? parseFloat(b.width) || 0 : 0), Math.max(r.height, more ? parseFloat(b.height) || 0 : 0)) < 40; }).map((e) => `${tab}: ${e.getAttribute("aria-label") || e.innerText}`), tab));
  }
  assert.deepEqual([...new Set(small)], []);
  await ctx.close();
});

test("filters open from their button and narrow the list", async () => {
  const { page, ctx } = await phone("activity");
  await page.getByRole("button", { name: "Filters" }).click();
  await page.getByLabel("From").waitFor(); const all = await page.locator(".sw").count();
  await page.getByRole("button", { name: /^From/ }).click(); await sleep(900); await page.getByRole("button", { name: "Done" }).click(); await sleep(900); // the reels start on today
  await page.getByRole("button", { name: /^Show \d+/ }).click(); await sleep(900);
  assert.ok((await page.locator(".sw").count()) < all);
  await page.getByRole("button", { name: "Filters · 1" }).waitFor();
  await ctx.close();
});

test("the bell shows the overspend and what was added, and clears once seen", async () => {
  const { page, ctx } = await phone("home");
  const bell = page.getByRole("button", { name: /^Notifications:/ }).filter({ visible: true }).first();
  await page.getByRole("button", { name: /^Notifications: \d+ new/ }).filter({ visible: true }).first().waitFor();
  await bell.click(); const d = page.getByRole("dialog", { name: "New" }); await d.waitFor(); await sleep(900);
  assert.match(await d.innerText(), /over budget/);
  assert.ok((await d.boundingBox())!.height < 844 * 0.6, "it stays small");
  await page.keyboard.press("Escape"); await sleep(1800);
  assert.match((await bell.getAttribute("aria-label"))!, /nothing new/);
  await ctx.close();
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

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
/** A new visitor with nothing on the device, and the errors their page logs. */
async function visitor(more: object = {}) {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true, colorScheme: "dark", timezoneId: "Asia/Tokyo", ...more });
  const page = await ctx.newPage(), errors: string[] = []; page.on("pageerror", (e) => errors.push(e.message));
  const tap = (name: string) => page.getByRole("button", { name, exact: true }).click(), pick = (name: string) => page.getByRole("radio", { name, exact: true }).click();
  const join = async (email: string) => { await page.getByRole("button", { name: /(Continue with|Use) email/ }).click(); await page.getByLabel("Your name").fill("Mira"); await page.getByLabel("Email").fill(email); await page.getByLabel("Password").fill("correct horse battery"); await tap("Create account"); };
  const me = () => page.request.get(`${API}/me`).then((r) => r.json()).then((r) => r.user);
  await page.goto(BASE); await tap("Get started");
  return { ctx, page, errors, tap, pick, join, me };
}

test("starting: places, sign-up, a real Apple Pay connection that survives a reload, and the folder on Home", async () => {
  const v = await visitor({ userAgent: IPHONE, permissions: ["clipboard-read", "clipboard-write"] }), { page, tap } = v;
  await v.pick("See where it goes"); await tap("Continue");
  await page.locator('[data-place="Starbucks"]').click(); await tap("Continue");
  await v.join("start-track@example.com");
  await v.pick("Apple Pay"); await tap("Continue");
  await tap("Add the shortcut"); await page.getByRole("button", { name: "Done, test it" }).waitFor();
  const link = await page.evaluate(() => navigator.clipboard.readText()); assert.match(link, /\/api\/ingest\/wallet\/.+/);
  await page.goto(BASE); await tap("Done, test it"); // back from the Shortcuts app, Folio opened anew
  assert.equal((await fetch(link, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ merchant: "Starbucks", amount: "¥480", card: "Main card" }) })).status, 201);
  await page.getByText("It works!").waitFor({ timeout: 9000 }); assert.match(await page.locator(".wl").innerText(), /¥480/);
  await tap("Open my Folio"); await page.getByText("This is your Folio").waitFor({ timeout: 15000 });
  assert.equal(await page.locator(".wl").count(), 0); assert.equal(await page.evaluate(() => document.documentElement.classList.contains("setup-open")), false);
  assert.match(await page.locator(".app .folder3").innerText(), /Spent this month/); assert.equal(await page.locator(".app .folder3 .odo-wrap").first().getAttribute("aria-label"), "¥480");
  await tap("Skip"); await sleep(700); await page.getByRole("button", { name: "Add a transaction" }).click();
  await page.getByRole("group", { name: "Your places" }).getByRole("button", { name: "Starbucks" }).click(); assert.equal(await page.getByLabel("Merchant").inputValue(), "Starbucks");
  const u = await v.me(); assert.equal(u.onboarded, true); assert.deepEqual(u.profile.places, ["Starbucks"]);
  assert.deepEqual(v.errors, []); await v.ctx.close();
});

test("starting: a card made before signing up, and one bank text pasted without an iPhone", async () => {
  const v = await visitor(), { page, tap } = v;
  await v.pick("Keep my cards in order"); await tap("Continue");
  await v.pick("Orbit"); await page.getByLabel("Bank").fill("Sample Bank"); await page.getByLabel("Last four digits").fill("1234"); await tap("Continue");
  await v.join("start-cards@example.com"); await v.pick("Bank texts"); await tap("Continue");
  await page.getByLabel("Bank text").fill("hello there"); await tap("Read it"); await page.getByRole("alert").waitFor();
  await page.getByLabel("Bank text").fill(`Rs.480.00 spent on Sample Bank Card XX1234 at STARBUCKS on ${new Date().toLocaleDateString("en-GB").replace(/\//g, "-")}`); await tap("Read it");
  await page.getByText("It works!").waitFor(); await tap("Open my Folio"); await page.getByText("Your cards live here").waitFor({ timeout: 15000 });
  const cards = (await (await page.request.get(`${API}/accounts`)).json()).accounts; assert.equal(cards.length, 1); assert.equal(cards[0].last4, "1234"); assert.match(cards[0].theme, /orbit/i);
  assert.deepEqual(v.errors, []); await v.ctx.close();
});

test("starting: shares ask nothing about payments; a goal and a budget are set for you", async () => {
  await Promise.all([
    (async () => { const v = await visitor({ timezoneId: "Asia/Kolkata" }); await v.pick("Follow my shares"); await v.tap("Continue"); await v.tap("Apple"); await v.tap("Continue"); await v.join("start-invest@example.com"); await v.page.getByText("Your shares live here").waitFor({ timeout: 15000 }); const u = await v.me(); assert.deepEqual(u.marketSymbols, ["NSE:INFY", "NASDAQ:AAPL"]); assert.equal(u.baseCurrency, "INR"); assert.deepEqual(v.errors, []); await v.ctx.close(); })(),
    (async () => { const v = await visitor(); await v.pick("Save for something"); await v.tap("Continue"); await v.tap("A laptop"); await v.tap("Continue"); await v.join("start-save@example.com"); await v.pick("Mostly cash"); await v.tap("Continue"); await v.page.getByText("This is your Folio").waitFor({ timeout: 15000 }); assert.match(await v.page.locator(".app .folder3").innerText(), /Saved for a laptop/); assert.ok((await (await v.page.request.get(`${API}/goal`)).json()).goal.targetMinor > 0); assert.deepEqual(v.errors, []); await v.ctx.close(); })(),
    (async () => { const v = await visitor({ viewport: { width: 1280, height: 800 }, isMobile: false }); await v.pick("Spend less"); await v.tap("Continue"); await v.page.getByText("How much a month?").waitFor(); await v.tap("Continue"); await v.join("start-budget@example.com"); await v.tap("Continue"); await v.tap("Do this on my iPhone"); await v.page.getByText("This is your Folio").waitFor({ timeout: 15000 }); assert.equal((await v.me()).monthlyBudgetMinor, 120000); assert.match(await v.page.locator(".app").innerText(), /Connect Apple Pay/); assert.deepEqual(v.errors, []); await v.ctx.close(); })(),
  ]);
});

test("two people on one phone never see each other's cards, and an offline delete finishes later", async () => {
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  const a = await ctx.newPage(), H = { "X-Folio": "1", "X-Forwarded-For": address() }, call = (m: "post" | "patch" | "get", u: string, data?: unknown) => a.request[m](`${BASE}/api${u}`, { headers: H, data }).then((r) => r.json());
  await a.goto(BASE);
  const join = async (name: string) => { await call("post", "/auth/register", { email: `${name}@example.com`, name, password: "correct horse battery", baseCurrency: "JPY" }); await call("patch", "/me", { onboarded: true, profile: { setupDone: true, gesturesSeen: true } }); };
  await join("Second"); await call("post", "/auth/logout");
  await join("First"); await call("post", "/accounts", { kind: "card", bank: "Rakuten Bank", name: "Private Card", last4: "4821", cardType: "Debit Card", currency: "JPY", balance: "100" });
  const id = (await call("post", "/transactions", { amount: "300", currency: "JPY", merchant: "Lawson", date: new Date().toISOString().slice(0, 10) })).transaction.id;
  const b = await ctx.newPage();
  for (const p of [a, b]) { await p.goto(BASE + "/#cards"); await p.reload(); await p.getByRole("heading", { name: "Private Card" }).waitFor(); }
  // Offline: the delete stays written down, and goes when the connection is back.
  await ctx.setOffline(true);
  await a.evaluate((i) => localStorage.setItem("folio-owed-deletes", JSON.stringify([i])), id); await sleep(300);
  await ctx.setOffline(false); await sleep(1500);
  assert.equal((await call("get", "/transactions")).transactions.length, 0);
  // First signs out here; Second signs in. The other tab follows, and nothing of First's is left.
  await a.goto(BASE + "/#settings"); await a.getByRole("button", { name: "Sign out" }).first().click(); await sleep(1500);
  assert.equal(await b.getByText("Private Card").count(), 0, "the other tab let go too");
  await call("post", "/auth/login", { email: "Second@example.com", password: "correct horse battery" });
  await a.reload(); await sleep(4500); // the other tab starts again by itself
  for (const p of [a, b]) { assert.equal(await p.getByText("Private Card").count(), 0); assert.equal(await p.evaluate(() => JSON.parse(localStorage.getItem("folio-copy") ?? "null")?.data["/me"]?.user.name ?? "Second"), "Second"); }
  assert.ok(!(await a.evaluate(() => JSON.stringify(localStorage))).includes("Private Card"));
  await ctx.close();
});

test("the sky holds still while the + window is open and drifts on after", async () => {
  const { page, ctx } = await phone("home");
  const sky = () => page.evaluate(() => getComputedStyle(document.querySelector(".clouds")!).animationPlayState);
  await page.locator("button.fab").tap(); await page.getByRole("group", { name: "Amount keypad" }).waitFor(); await sleep(2500);
  assert.equal(await sky(), "paused");
  await page.getByRole("button", { name: "Lawson" }).or(page.locator(".nt-meta")).first().waitFor(); // the card and shops still arrive
  await page.keyboard.press("Escape"); await sleep(3500);
  assert.equal(await sky(), "running");
  await ctx.close();
});

test("the + window moves by transform and opacity only, and once closed it hears, shows and keeps nothing", async () => {
  const { page, ctx } = await phone("home");
  const plus = page.locator("button.fab"), pop = page.getByRole("dialog", { name: "New transaction" }), amount = pop.locator(".xp-amount");
  const shut = async () => { await pop.waitFor({ state: "hidden" }); await sleep(600); };
  await plus.tap(); await pop.waitFor(); await sleep(600);
  assert.deepEqual((await pop.evaluate((e) => getComputedStyle(e).transitionProperty)).split(", ").filter((p) => !["transform", "opacity", "visibility", "background-color"].includes(p)), []);
  assert.ok(await pop.evaluate((e) => e.contains(document.activeElement)), "the keyboard is inside it");
  await page.keyboard.press("4"); await page.keyboard.press("2");
  assert.equal(await amount.getAttribute("aria-label"), "Amount ¥42");
  await page.keyboard.press("Escape"); await shut();
  assert.equal(await page.getByRole("group", { name: "Amount keypad" }).count(), 0, "nothing left for a screen reader");
  assert.ok(await plus.evaluate((e) => e === document.activeElement), "a keyboard lands back on the +");
  await page.keyboard.press("7"); // closed: the page's, not the form's
  await plus.tap(); await pop.waitFor(); await sleep(600);
  assert.equal(await amount.getAttribute("aria-label"), "Amount ¥0", "a fresh form each time");
  await page.goBack(); await shut();
  assert.equal(await page.evaluate(() => location.hash), "#home", "Back closed the window, not the screen");
  await plus.tap(); await pop.waitFor(); await sleep(600);
  await page.touchscreen.tap(60, 40); await shut(); // outside
  assert.equal(await page.locator(".sheet").count(), 0, "the tap went no further than closing it");
  await ctx.close();
});

test("last month's card comes once on a device, turns over, is pulled away, and opens again from Activity", async () => {
  const { page, ctx, touch } = await phone("home"); let asked = 0;
  const now = new Date(), last = new Date(now.getFullYear(), now.getMonth() - 1, 1), iso = `${last.getFullYear()}-${String(last.getMonth() + 1).padStart(2, "0")}`, name = last.toLocaleDateString("en-GB", { month: "long" });
  await page.route("**/api/month-end**", (r) => { asked++; return r.fulfill({ json: { monthEnd: { month: iso, currency: "JPY", spentMinor: 142380, about: false, beforeMinor: 153980, leftMinor: 17620, top: { name: "Home", icon: "home", spentMinor: 62000 }, place: { name: "Starbucks", visits: 11, spentMinor: 6490 }, keptMinor: null } } }); });
  await page.evaluate(() => { for (const k of Object.keys(localStorage)) if (k.startsWith("folio-month-seen")) localStorage.removeItem(k); });
  await page.reload();
  const card = page.getByRole("dialog", { name: `How ${name} went` }); await card.waitFor({ timeout: 12000 });
  await page.locator(".mc-card.over").waitFor({ timeout: 6000 }); await sleep(1000);
  const words = await card.locator(".mc-back").innerText();
  assert.match(words, /¥142,380/); assert.match(words, /¥11,600 less than/); assert.match(words, /11 visits/); assert.doesNotMatch(words, /Kept/, "what isn't known isn't there");
  await touch("touchStart", 195, 300); for (let i = 1; i <= 10; i++) { await touch("touchMove", 195, 300 + i * 20); await sleep(16); } await touch("touchEnd", 195, 500);
  await card.waitFor({ state: "detached", timeout: 3000 });
  const before = asked; await page.reload(); await page.waitForSelector(".screen"); await sleep(5000);
  assert.equal(await card.count(), 0, "once is enough"); assert.equal(asked, before);
  await page.goto(`${BASE}/#activity`); await page.waitForSelector(".mt-b"); await sleep(800);
  await page.getByRole("button", { name: /^Month/ }).click(); await page.getByRole("menuitemradio").nth(1).click(); await sleep(900);
  await page.getByRole("button", { name: /^Month/ }).click(); await page.getByRole("menuitem", { name: `How ${name} went` }).click();
  await card.waitFor(); await card.getByRole("button", { name: "Done" }).click(); await card.waitFor({ state: "detached" });
  await ctx.close();
});

test("What's new plays once, says what was fixed, ends on its own, and Folio is there behind it", async () => {
  const { page, ctx } = await phone("home");
  const { RELEASES } = await import("../../shared/releases.ts"), old = RELEASES.find((x) => x.features?.length && x.fixes.length)!, r = { id: RELEASES[0].id, features: old.features!, lines: [] as string[], fixes: old.fixes }; let seen = "";
  await page.route("**/api/me", async (route) => {
    if (route.request().method() === "PATCH") seen = route.request().postDataJSON()?.profile?.newsSeen ?? seen;
    const res = await route.fetch(), body = await res.json();
    if (!seen) body.user.news = r;
    await route.fulfill({ response: res, json: body });
  });
  await page.reload();
  const box = page.getByRole("dialog", { name: "What's new" }); await box.waitFor({ timeout: 12000 });
  await sleep(800); assert.equal(seen, "", "not started yet: closing Folio now brings it back");
  await box.getByRole("button", { name: "Show me" }).click();
  await sleep(500); assert.equal(seen, r.id, "it won't come back");
  for (const f of r.features) { await box.getByRole("heading", { name: f.title }).waitFor(); await box.getByRole("button", { name: "Next" }).click(); }
  for (const x of r.fixes) await box.getByText(x).waitFor();
  await box.getByRole("button", { name: "Done" }).click();
  await box.getByText("You're all set").waitFor();
  await box.waitFor({ state: "detached", timeout: 5000 });
  assert.equal(await page.evaluate(() => location.hash), "#home");
  await page.getByRole("button", { name: "Add a transaction" }).click(); await page.locator(".nt-keys").waitFor();
  await ctx.close();
});

test("What's new made of lines goes straight to them, and says everything on one page", async () => {
  const { page, ctx } = await phone("home"); let seen = "";
  await page.route("**/api/me", async (route) => {
    if (route.request().method() === "PATCH") seen = route.request().postDataJSON()?.profile?.newsSeen ?? seen;
    const res = await route.fetch(), body = await res.json();
    if (!seen) body.user.news = { id: "2026-12-27b", features: [], lines: ["Something new"], fixes: ["Something works"] };
    await route.fulfill({ response: res, json: body });
  });
  await page.reload();
  const box = page.getByRole("dialog", { name: "What's new" }); await box.waitFor({ timeout: 12000 });
  await box.getByRole("heading", { name: "What's new" }).waitFor();
  for (const x of ["Something new", "Something works"]) await box.getByText(x).waitFor();
  assert.equal(await box.getByRole("button", { name: /Show me|Back/ }).count(), 0);
  await box.getByRole("button", { name: "Done" }).click(); await box.waitFor({ state: "detached", timeout: 6000 });
  assert.equal(seen, "2026-12-27b"); await ctx.close();
});

test("a pop-up darkens the page, holds it still, moves by scale and opacity, and leaves nothing behind", async () => {
  const { page, ctx } = await phone("home"); await sleep(1500);
  const cdp = await ctx.newCDPSession(page), veil = () => page.evaluate(() => Number(getComputedStyle(document.querySelector(".pp-veil") ?? document.createElement("i")).opacity) || 0);
  const drag = async () => { const at = await page.evaluate(() => scrollY); await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: 200, y: 700 }] }); for (let y = 680; y > 380; y -= 30) { await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: 200, y }] }); await sleep(16); } await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] }); await sleep(400); return (await page.evaluate(() => scrollY)) - at; };
  for (const [at, open, role, min] of [["ahead", page.getByRole("button", { name: "See how", exact: true }), "dialog", 0.5], ["home", page.getByRole("button", { name: /^Show balance in/ }), "menu", 0.2]] as const) {
    await page.evaluate((t) => { location.hash = t; }, at); await open.waitFor(); await sleep(900); await page.evaluate(() => scrollTo(0, 0)); await open.click(); const pane = page.locator(`.pp[role="${role}"]`); await pane.waitFor(); await sleep(500);
    assert.ok((await veil()) >= min, `${role}: the page goes dark`);
    assert.deepEqual((await pane.evaluate((e) => getComputedStyle(e).transitionProperty)).split(", ").filter((p) => !["scale", "opacity"].includes(p)), []);
    assert.equal(await drag(), 0, `${role}: the page holds still`);
    if (await pane.count()) { await page.keyboard.press("Escape"); await pane.waitFor({ state: "detached" }).catch(() => {}); }
    await sleep(500); assert.equal(await veil(), 0, `${role}: light again`); assert.equal(await page.locator(".pp:visible").count(), 0);
  }
  assert.notEqual(await drag(), 0, "and it scrolls again");
  // Scrolling fast blurs a little, by one pane's opacity; at rest it isn't there.
  await page.evaluate(() => { const w = window as any; w.most = 0; setInterval(() => { const e = document.querySelector<HTMLElement>(".sb"); if (e && !e.hidden) w.most = Math.max(w.most, Number(e.style.opacity)); }, 8); });
  await page.evaluate(async () => { scrollTo(0, 0); for (let i = 0; i < 12; i++) { scrollBy(0, 55); await new Promise(requestAnimationFrame); } });
  assert.ok(await page.evaluate(() => (window as any).most) > 0.3, "fast: blurred"); await sleep(500);
  assert.equal(await page.evaluate(() => document.querySelector<HTMLElement>(".sb")!.hidden), true, "at rest: gone"); await ctx.close();
});

test("the sky is a picture a phone can open again, and it is there after a statement", async () => {
  const { page, ctx } = await phone("statements"); await page.locator(".receipt").first().waitFor();
  assert.equal(await page.evaluate(() => getComputedStyle(document.querySelector(".receipt")!).filter), "none", "a long statement isn't kept in memory twice");
  await page.evaluate(() => { location.hash = "home"; }); await sleep(1500);
  const s = await page.locator(".sky .clouds").evaluate((e) => ({ tag: e.tagName, wide: (e as HTMLImageElement).naturalWidth, drawn: (e as HTMLElement).offsetWidth, screen: innerWidth, o: Number(getComputedStyle(e).opacity) }));
  assert.equal(s.tag, "IMG"); assert.ok(s.wide > 300 && s.drawn > s.screen * 2 && s.o > 0.3, JSON.stringify(s)); await ctx.close();
});

test("an older Folio kept on the phone moves to the newest by itself, but never under someone's finger", async () => {
  const { page, ctx } = await phone("home");
  await page.evaluate(() => navigator.serviceWorker.ready); await page.reload(); await sleep(1500);
  // Yesterday's page: the same Folio, with its styles under another name.
  const age = () => page.evaluate(async () => {
    sessionStorage.removeItem("folio-moved");
    const shell = await caches.open("folio-shell"), html = await (await fetch("/?x", { cache: "no-store" })).text(), css = html.match(/\/assets\/[\w.-]+\.css/)![0];
    await (await caches.open("folio-assets")).put("/assets/index-older.css", new Response(await (await fetch(css)).text(), { headers: { "Content-Type": "text/css" } }));
    await shell.put("/", new Response(html.replaceAll(css, "/assets/index-older.css"), { headers: { "Content-Type": "text/html" } }));
  });
  const isOld = () => page.evaluate(() => !!document.querySelector('link[href="/assets/index-older.css"]')).catch(() => true);
  const until = async (want: boolean) => { for (let i = 0; i < 40; i++) { if ((await isOld()) === want) return true; await sleep(200); } return false; };
  let loads = 0; page.on("load", () => loads++);
  await age(); await page.reload();
  assert.ok(await until(false), "moved to the newest"); await sleep(1500); assert.equal(loads, 2, "once");

  await age(); await page.addInitScript(() => addEventListener("DOMContentLoaded", () => dispatchEvent(new PointerEvent("pointerdown")), { once: true }));
  await page.addInitScript(() => { const t = setInterval(() => dispatchEvent(new PointerEvent("pointerdown")), 50); setTimeout(() => clearInterval(t), 3000); });
  await page.reload(); await sleep(3500);
  assert.equal(await isOld(), true, "left alone while in use");
  await page.evaluate(() => document.dispatchEvent(new Event("visibilitychange"))); // they went away and came back
  assert.ok(await until(false), "moved on the next return");
  await ctx.close();
});

test("New holding, the budget, a goal and income are all filled in the way a plan is, and save", async () => {
  const { page, ctx } = await phone("invest");
  const open = async (name: string | RegExp) => { await page.getByRole("button", { name }).filter({ visible: true }).first().click(); await page.locator(".sheet .xp-top").waitFor(); await sleep(600); assert.equal(await page.locator(".sheet .field").count(), 0, `${name}: no stack of boxes`); };
  const save = async (name: string) => { const tick = page.getByRole("button", { name, exact: true }); assert.equal(await tick.isEnabled(), true, name); await tick.click(); await page.locator(".sheet").waitFor({ state: "detached" }); };
  await open("New holding"); assert.equal(await page.getByRole("button", { name: "Save holding" }).isEnabled(), false, "not before it's filled in");
  await page.getByLabel("How many shares").fill("3.5.1x"); assert.equal(await page.getByLabel("How many shares").inputValue(), "3.51", "one dot, digits only");
  await page.getByLabel("How many shares").fill("12"); await page.getByLabel("NSE symbol").fill("zzz"); await page.getByLabel("Average price").fill("10.5");
  await page.getByRole("button", { name: /^Currency/ }).click(); await page.getByRole("menuitemradio", { name: /^USD/ }).click(); await sleep(500);
  await page.getByRole("button", { name: "Watch", exact: true }).click(); await save("Save holding");
  await page.evaluate(() => { location.hash = "plan"; }); await sleep(1500);
  await open(/^(Edit|Set) budget$/); await page.getByLabel(/^Budget each month/).fill("90000"); await page.getByRole("button", { name: "90%", exact: true }).click(); await save("Save budget");
  await open(/^(Set a|Edit) goal$/); await page.getByLabel(/^Goal in/).fill("150000"); await page.getByLabel(/^Saved so far/).fill("30000"); await save("Save goal");
  await page.locator(".segmented button", { hasText: "Income" }).or(page.getByRole("tab", { name: "Income" })).first().click(); await sleep(900);
  await open(/^Add (income|a source)/); await page.getByLabel("Name", { exact: true }).fill("Allowance"); await page.getByLabel(/^Amount each time/).fill("5000"); await page.getByLabel("First expected date").fill("2027-01-05"); await save("Save income");
  const [me, goal, income, held] = await page.evaluate(() => Promise.all(["/api/me", "/api/goal", "/api/income", "/api/portfolio?range=1M&quick=1"].map((u) => fetch(u).then((r) => r.json()))));
  const got = { me: me.user, goal: goal.goal, income, held: held.holdings };
  assert.equal(got.me.monthlyBudgetMinor, 90000); assert.equal(got.me.alertThreshold, 90); assert.equal(got.goal.targetMinor, 150000); assert.equal(got.goal.savedMinor, 30000);
  assert.ok(got.income.sources.some((s: any) => s.name === "Allowance")); const h = got.held.find((x: any) => x.symbol === "ZZZ"); assert.equal(h.quantity, 12); assert.equal(h.currency, "USD"); assert.equal(h.plan, "Watch");
  await ctx.close();
});

test("a card and Market watch are filled in the way a plan is, with a number that rolls, and save", async () => {
  const { page, ctx } = await phone("cards"); const last = () => page.evaluate(() => fetch("/api/accounts").then((r) => r.json()).then((r) => (r.accounts ?? r).find((a: any) => a.last4 === "1234")));
  await page.getByRole("button", { name: /^(Add|New) (a )?(card|account)/i }).filter({ visible: true }).last().click(); await page.locator(".sheet .xp-top").waitFor(); await sleep(700);
  const tick = page.getByRole("button", { name: "Save account" }); assert.equal(await tick.isEnabled(), false);
  await page.getByLabel("Bank or issuer").fill("Test Bank"); await page.getByLabel("Last four digits").fill("12345"); assert.equal(await page.getByLabel("Last four digits").inputValue(), "1234", "four digits, never more");
  await page.getByLabel("Balance", { exact: true }).fill("2500"); await sleep(400);
  assert.equal(await page.locator(".xp-roll .odo-wrap").getAttribute("aria-label"), "2500");
  const off = await page.evaluate(() => { const a = document.querySelector(".xp-roll")!.getBoundingClientRect(), b = document.querySelector(".xp-grow.roll input")!.getBoundingClientRect(); return Math.max(Math.abs(a.left - b.left), Math.abs(a.right - b.right)); });
  assert.ok(off < 4, `the rolling number sits under the caret (${off}px off)`);
  await page.getByRole("button", { name: "Billing dates" }).click(); await page.getByRole("button", { name: /^Statement day/ }).click(); await page.getByRole("menuitemradio", { name: "Statement on 5", exact: true }).click(); await sleep(400);
  await tick.click(); await page.locator(".sheet").waitFor({ state: "detached" });
  const a = await last(); assert.equal(a.bank, "Test Bank"); assert.equal(a.last4, "1234"); assert.equal(a.balanceMinor, 2500); assert.equal(a.statementDay, 5);
  await page.evaluate(() => { location.hash = "invest"; }); await sleep(1500);
  await page.getByRole("button", { name: "Add a link" }).click(); await page.getByLabel("TradingView link or symbol").fill("NASDAQ:AAPL"); await page.getByRole("button", { name: "Add", exact: true }).click(); await page.getByRole("button", { name: "Remove NASDAQ:AAPL" }).waitFor();
  await page.getByLabel("TradingView link or symbol").fill("BSE:TCS"); await page.getByRole("button", { name: "Save market watch" }).click(); await page.locator(".sheet").waitFor({ state: "detached" });
  assert.deepEqual(await page.evaluate(() => fetch("/api/me").then((r) => r.json()).then((r) => r.user.marketSymbols)), ["NASDAQ:AAPL", "BSE:TCS"], "what was typed but not added yet counts too");
  await ctx.close();
});

test("a card moves by itself, follows a finger, and still opens with a tap", async () => {
  const { page, ctx } = await phone("cards"); const card = page.locator(".cf.on .bcard"); await card.waitFor();
  await page.waitForFunction(() => document.querySelectorAll(".cf.on .bc-depth canvas").length > 1); await sleep(700);
  const drawn = await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>(".cf.on .bc-face")!, d = c.getContext("2d")!.getImageData(0, 0, c.width, c.height).data; return new Set(Array.from({ length: 400 }, (_, i) => d[i * 4004])).size; });
  assert.ok(drawn > 5, "the card is drawn, not a flat colour");
  const loops = () => page.evaluate(() => document.querySelector(".cf.on .bcard")!.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length);
  const moving = await loops(); assert.ok(moving >= 3, "it sways by itself");
  await card.dispatchEvent("pointerdown", { clientX: 300, clientY: 200 }); await sleep(300);
  assert.equal(await loops(), 0, "it stops swaying"); assert.match(await card.evaluate((e) => (e as HTMLElement).style.transform), /rotateY/, "and follows the finger");
  await card.dispatchEvent("pointercancel"); await sleep(2500); assert.equal(await loops(), moving, "then picks up where it was");
  const b = (await card.boundingBox())!; await page.touchscreen.tap(b.x + b.width / 2, b.y + b.height / 2); await page.locator(".cb-stage .bk").waitFor();
  await ctx.close();
});

test("a card tapped on Home turns over to its back, and goes back in the folder; its name and expiry can be changed", async () => {
  const { page, ctx } = await phone("home"), card = page.locator(".f-paper.front .bcard"), turned = () => page.locator(".cb-turn").evaluate((e) => new DOMMatrix(getComputedStyle(e).transform).m11 < 0);
  const tap = async () => { const b = (await card.boundingBox())!; await page.touchscreen.tap(b.x + 80, b.y + 40); }, sheet = page.locator('.sheet[data-layer="card"]');
  await tap(); await sheet.waitFor(); await sleep(1600);
  assert.ok(await turned(), "its back is up"); assert.match(await page.locator(".bk").innerText(), /###/); assert.match(await sheet.innerText(), /You owe|Balance/);
  await page.locator(".cb-turn").dispatchEvent("click"); await sleep(1200); assert.ok(!(await turned()), "a tap turns it again");
  await sheet.getByRole("button", { name: "Edit card details" }).click(); await page.getByLabel("Expiry, month and year").fill("0829"); assert.equal(await page.getByLabel("Expiry, month and year").inputValue(), "08/29");
  await page.getByLabel("Name printed on your cards").fill("Kabir Example"); await page.getByRole("button", { name: "Save account" }).click(); await page.locator(".bk", { hasText: "Kabir Example" }).and(page.locator(".bk", { hasText: "08/29" })).waitFor(); await sleep(900);
  await sheet.getByRole("button", { name: "Close" }).click(); await page.locator(".cb-stage").waitFor({ state: "detached" }); await sleep(400);
  assert.deepEqual(await page.locator(".f-paper.front").evaluate((e) => [getComputedStyle(e).visibility, getComputedStyle(e).translate]), ["visible", "none"], "it's back in the folder");
  // Closed while it is still rising, and opened again straight away: nothing is left behind.
  await tap(); await sleep(90); await page.keyboard.press("Escape"); await page.locator(".cb-stage").waitFor({ state: "detached" }); await sleep(400);
  assert.equal(await page.locator(".f-paper.front").evaluate((e) => getComputedStyle(e).visibility), "visible"); await tap(); await sheet.waitFor(); await sleep(1500); assert.ok(await turned());
  await ctx.close();
});

test("card studio: in Settings; presets, pattern, texture and colour are kept, for more than one card at once, and closing changes nothing", async () => {
  const { page, ctx } = await phone("settings"); const open = page.getByRole("button", { name: "Card studio" }); await open.waitFor();
  const themes = () => page.evaluate(() => fetch("/api/accounts").then((r) => r.json()).then((r) => (r.accounts ?? r).map((a: any) => a.theme) as string[]));
  const before = await themes(), start = async () => { await open.click(); await page.locator(".cd-row").waitFor(); await sleep(600); };
  const press = (name: string) => page.locator(".sheet").getByRole("button", { name, exact: true }).click(), part = async (name: string) => { await page.locator(".sheet").getByRole("tab", { name }).or(page.locator(".sheet .segmented").getByRole("button", { name })).first().click(); await sleep(400); };
  await start(); await press("Orbit"); await press("Close"); await page.locator(".sheet").waitFor({ state: "detached" }); assert.deepEqual(await themes(), before);
  await start(); await press("Folds"); await part("Colour"); assert.equal(await page.getByRole("group", { name: "Foil" }).count(), 0, "a card without lines has no foil");
  await part("Pattern"); await press("Bloom"); await part("Texture"); await press("Gem"); await part("Colour"); await press("teal"); await press("copper"); await press("New pattern");
  await page.locator(".sheet").getByRole("button", { name: /^Card: / }).click(); await page.getByRole("menu").getByRole("menuitemradio").or(page.getByRole("menuitem")).nth(1).click(); await sleep(500);
  await part("Presets"); await press("Lagoon"); await press("Save design"); await page.locator(".sheet").waitFor({ state: "detached" });
  const after = await themes(); assert.match(after[0], /^petals\+facets\/teal\/copper\/\d+$/); assert.match(after[1], /^waves\+dunes\/teal\/ice\/\d+$/); assert.deepEqual(after.slice(2), before.slice(2));
  await ctx.close();
});

test("settings pages: automation shows what it caught, setup acts out the steps, the theme is picked by its picture, and a password needs its old one", async () => {
  const { page, ctx } = await phone("settings"); const s = page.locator(".sheet"), row = (name: string) => page.locator(".screen button.r", { hasText: name }).first(), shut = async () => { await s.getByRole("button", { name: "Close" }).click(); await s.waitFor({ state: "detached" }); };
  await row("Automation").waitFor(); await row("Automation").click(); await s.locator(".folder3").waitFor(); await s.locator(".r", { hasText: "Apple Pay" }).click();
  await s.getByText("Add the shortcut").first().waitFor(); const long = await s.locator(".dm").evaluate((e) => (e as HTMLElement).offsetHeight / (e as HTMLElement).offsetWidth); assert.ok(long > 2.1 && long < 2.2, `a phone as long as a real one, not ${long}`);
  await s.getByRole("button", { name: "See the steps as words" }).click(); assert.match(await s.innerText(), /Run Immediately[\s\S]*not both/); await s.getByRole("button", { name: "Back" }).click(); await s.locator(".folder3").waitFor(); await shut();
  await row("Display").click(); await s.getByRole("radio", { name: "Dark" }).click(); await page.waitForFunction(() => document.documentElement.dataset.theme === "dark"); await s.getByRole("radio", { name: "Automatic" }).click(); await s.getByRole("button", { name: /Main currency/ }).waitFor(); await shut();
  await row("Security").click(); await s.getByText("This device").waitFor(); await s.locator(".r", { hasText: "Change password" }).click(); const save = s.getByRole("button", { name: "Change password" });
  await page.getByLabel("New password").fill("a new long password"); assert.ok(await save.isDisabled(), "the old one is needed too"); await page.getByLabel("Current password").fill("not my password"); await save.click(); await s.getByText("Current password is incorrect.").waitFor();
  await s.getByRole("button", { name: "Close" }).click(); await s.getByText("This device").waitFor(); await shut();
  await row("Privacy").click(); await s.locator(".r", { hasText: "Who helps" }).click(); assert.match(await s.innerText(), /Vercel[\s\S]*Supabase[\s\S]*Frankfurter[\s\S]*TradingView/); await s.getByRole("button", { name: "Back" }).click(); await s.getByRole("button", { name: "Delete my account" }).waitFor(); await shut();
  await row("Notifications").click(); assert.equal(await s.getByRole("switch").count(), 9); await shut();
  await ctx.close();
});

test("Activity starts with the month, another month starts there, and search looks through everything", async () => {
  const { page, ctx } = await phone("activity");
  const top = page.getByRole("region", { name: "This month" }); await top.waitFor(); assert.match(await top.innerText(), /spent/);
  await page.getByRole("button", { name: /^Month:/ }).click(); await page.getByRole("menuitemradio").nth(1).click(); await sleep(1500);
  const month = await page.evaluate(() => new Date(new Date().getFullYear(), new Date().getMonth() - 1, 1).toLocaleDateString("en-GB", { month: "long" }).replace("September", "Sept"));
  assert.match(await page.locator("h1").filter({ visible: true }).innerText(), new RegExp(month));
  await page.getByRole("button", { name: "Search transactions" }).click(); await page.getByRole("searchbox", { name: "Search transactions" }).fill("laws"); await sleep(1300);
  assert.match(await page.locator(".tx .t b").first().innerText(), /Lawson/); assert.equal(await top.count(), 0);
  await page.getByRole("button", { name: "Close search" }).click(); await top.waitFor();
  await ctx.close();
});

test("Activity marks where last month begins, its name stays at the top while it scrolls by, and search has no marks", async () => {
  const { page, ctx } = await phone("activity"); const marks = page.locator(".mm");
  const made = await page.evaluate(async () => {
    const n = new Date(), ids: number[] = [];
    for (let d = 3; d < 20; d++) {
      const x = new Date(n.getFullYear(), n.getMonth() - 1, d), date = `${x.getFullYear()}-${String(x.getMonth() + 1).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
      const r = await fetch("/api/transactions", { method: "POST", headers: { "X-Folio": "1", "Content-Type": "application/json" }, body: JSON.stringify({ amount: "320", currency: "JPY", merchant: "Monthmark", date, force: true }) }); ids.push((await r.json()).transaction.id);
    }
    return { ids, name: new Date(n.getFullYear(), n.getMonth() - 1, 1).toLocaleDateString("en-GB", { month: "long" }) };
  });
  try {
    await page.reload(); await page.locator(".sw").first().waitFor(); await sleep(1500);
    for (let i = 0; i < 20 && !(await marks.count()); i++) { await page.evaluate(() => scrollTo(0, document.body.scrollHeight)); await sleep(200); }
    assert.equal(await marks.count(), 1, "one mark, for last month only"); assert.equal(await marks.innerText(), made.name);
    await page.evaluate(() => { const g = document.querySelector(".mm")!.parentElement!; scrollTo(0, scrollY + g.getBoundingClientRect().top + 400); }); await sleep(600);
    const at = (await marks.boundingBox())!; assert.ok(at.y >= 0 && at.y < 40, `it stays at the top (${at.y})`); assert.equal(await page.locator(".mm span").evaluate((e) => getComputedStyle(e).opacity), "1");
    await page.evaluate(() => scrollTo(0, 0)); await page.getByRole("button", { name: "Search transactions" }).click(); await page.getByRole("searchbox", { name: "Search transactions" }).fill("monthm"); await sleep(1300);
    assert.equal(await page.locator(".tx .t b").first().innerText(), "Monthmark"); assert.equal(await marks.count(), 0);
  } finally { await page.evaluate(async (ids) => { for (const id of ids) await fetch(`/api/transactions/${id}`, { method: "DELETE", headers: { "X-Folio": "1" } }); }, made.ids); await ctx.close(); }
});

test("a payment shows its card, what was paid and how often, and can be added again", async () => {
  const { page, ctx } = await phone("activity");
  await page.locator(".tx", { hasText: "Lawson" }).first().click(); const s = page.locator(".sheet"); await s.locator(".card-art canvas").first().waitFor(); await sleep(1200);
  assert.match(await s.innerText(), /Lawson[\s\S]*Category[\s\S]*\d+ visits?, [¥₹$]/);
  assert.ok(await page.evaluate(() => { const c = document.querySelector<HTMLCanvasElement>(".card-art canvas")!; return c.width > 400; }), "the card is drawn");
  await s.getByRole("button", { name: "Edit transaction" }).click(); await page.getByRole("button", { name: "Save changes" }).waitFor(); await page.getByRole("button", { name: "Close", exact: true }).click(); await s.waitFor({ state: "detached" });
  await page.locator(".tx", { hasText: "Lawson" }).first().click(); await sleep(700); await s.getByRole("button", { name: "Add it again" }).click(); await page.locator(".nt-keys").waitFor();
  await ctx.close();
});

test("the budget says what's left over a card's picture, its charts open from the month, and Income says what was kept", async () => {
  const { page, ctx } = await phone("plan");
  assert.match(await page.getByRole("region", { name: "Monthly budget" }).innerText(), /[¥₹$][\s\S]*(left this month|over your budget)[\s\S]*spent[\s\S]*of /);
  await page.getByRole("img", { name: /of the budget used/ }).waitFor(); assert.ok(await page.evaluate(() => document.querySelector<HTMLCanvasElement>(".page-art canvas")!.width > 400), "the picture is drawn");
  await page.locator(".cg-b").first().click(); await page.locator(".sheet").waitFor(); await sleep(500); await page.locator(".sheet").getByRole("button", { name: "Close", exact: true }).click(); await page.locator(".sheet").waitFor({ state: "detached" });
  await page.getByRole("button", { name: /^Month:/ }).click(); await page.getByRole("menuitem", { name: "Charts and shops" }).click();
  await page.locator(".sheet").getByText("Month by month").waitFor(); await sleep(500); await page.locator(".sheet").getByRole("button", { name: "Close", exact: true }).click(); await page.locator(".sheet").waitFor({ state: "detached" });
  await page.locator(".segmented button", { hasText: "Income" }).or(page.getByRole("tab", { name: "Income" })).first().click();
  assert.match(await page.getByRole("region", { name: "This month" }).filter({ visible: true }).last().innerText(), /(came in|Nothing came in yet)[\s\S]*spent/);
  await ctx.close();
});

test("the month of logos: a tapped day turns the top and the list into that day, and back", async () => {
  const { page, ctx } = await phone("activity"); const day = page.locator("button.ml-d").last(); await day.waitFor();
  const all = await page.locator(".day-head").count(); await day.click(); await sleep(700);
  const top = page.getByRole("region", { name: "This day" }); await top.waitFor();
  assert.equal(await page.locator(".day-head").count(), 1); assert.equal(await day.getAttribute("aria-pressed"), "true");
  await top.getByRole("button", { name: /show all$/ }).click(); await page.getByRole("region", { name: "This month" }).waitFor(); await sleep(400);
  assert.equal(await page.locator(".day-head").count(), all);
  await page.waitForFunction(() => document.querySelectorAll(".page-art .pa.near").length === 2);
  const moves = () => page.evaluate(() => document.querySelector(".page-art")!.getAnimations({ subtree: true }).filter((a) => a.playState === "running").length);
  assert.ok(await moves() >= 3, "the picture moves"); await page.evaluate(() => scrollTo(0, 700)); await sleep(500); assert.equal(await moves(), 0, "and rests out of sight");
  await ctx.close();
});

test("split with friends: share a payment, send it, a friend says it's paid, and it all comes back", async () => {
  const { page, ctx } = await phone("activity");
  await page.locator(".tx").first().click(); await page.getByRole("button", { name: "Split it" }).click();
  const win = page.getByRole("dialog", { name: /^Split / }); await win.waitFor();
  for (const name of ["Mei", "Aarav"]) { await win.getByRole("button", { name: "Add", exact: true }).click(); await win.getByLabel("Your friend's name").fill(name); await win.getByRole("button", { name: "Done", exact: true }).click(); await win.locator("li", { hasText: name }).waitFor(); }
  assert.equal(await win.locator("li").count(), 3);
  await win.getByRole("button", { name: "Split with 2 friends" }).click();
  // The message for each friend holds a link that opens only their own part, with no account.
  await win.getByText(/^Hi Mei/).waitFor(); await win.getByRole("button", { name: "Not now" }).click(); await win.getByText(/^Hi Aarav/).waitFor(); await win.getByRole("button", { name: "Not now" }).click();
  await win.getByRole("button", { name: "Mei paid me" }).waitFor();
  const made = await page.evaluate(async () => { const s = (await (await fetch("/api/friends")).json()).splits[0], p = s.parts.find((x: any) => x.name === "Aarav"); const r = await fetch(`/api/splits/${s.id}/parts/${p.id}/link`, { method: "POST", headers: { "X-Folio": "1", "Content-Type": "application/json" }, body: "{}" }); return JSON.stringify(await r.json()); });
  const token = made.match(/\/s\/([\w-]{24})/)?.[1] ?? made.match(/"token":"([\w-]{24})"/)?.[1]; assert.ok(token, made);
  const other = await browser.newContext({ viewport: { width: 390, height: 844 } }), friend = await other.newPage(); await friend.goto(`${BASE}/s/${token}`);
  await friend.getByText(/your part of/).waitFor(); assert.doesNotMatch(await friend.locator("body").innerText(), /Mei/);
  await friend.getByRole("button", { name: /paid/ }).first().click(); await friend.getByText(/^paid, and/).waitFor(); await other.close();
  // Paid, taken back, and paid again.
  await win.getByRole("button", { name: "Mei paid me" }).click(); await page.getByRole("button", { name: "Undo" }).click(); await win.locator("li", { hasText: "Mei" }).getByText("not paid yet").waitFor();
  await win.locator("li", { hasText: "Mei" }).getByRole("button").click(); await win.getByRole("button", { name: "Mei paid me" }).click(); await win.getByRole("button", { name: "Aarav paid me" }).click();
  await win.getByText("all back with you").waitFor(); await win.getByRole("button", { name: "Done", exact: true }).click(); await win.waitFor({ state: "detached" });
  await page.goto(`${BASE}/#friends`); await page.getByText("nobody owes anybody").waitFor(); assert.doesNotMatch(await page.locator(".screen").innerText(), /NaN|undefined/);
  await ctx.close();
});

test("split with friends is in sight: from Home, picking a payment, and from the + window", async () => {
  const { page, ctx } = await phone("home");
  await page.locator(".fr-line").click(); await page.getByRole("heading", { name: "Friends" }).waitFor();
  await page.getByRole("button", { name: "Split a payment" }).click(); const pick = page.locator(".fr-picks"); await pick.locator(".fr-row").nth(1).waitFor(); await sleep(400);
  await pick.locator(".fr-row").nth(1).click(); const win = page.getByRole("dialog", { name: /^Split / }); await win.getByRole("button", { name: "Add", exact: true }).waitFor();
  await win.getByRole("button", { name: "Close" }).click(); await win.waitFor({ state: "detached" });
  await page.getByRole("button", { name: "Split a payment" }).click(); await sleep(400); await page.getByRole("button", { name: /^A new payment/ }).click();
  const add = page.getByRole("dialog", { name: "New transaction" }), pill = add.getByRole("button", { name: "Split with friends" }); await pill.waitFor(); assert.equal(await pill.getAttribute("aria-pressed"), "true"); await sleep(500);
  for (const k of ["9", "0", "0"]) await add.getByRole("button", { name: k, exact: true }).click();
  await add.getByRole("button", { name: /^Split .900/ }).click(); await win.waitFor(); await win.getByText("you paid all of it").waitFor(); assert.equal((await txns(page)).filter((t) => t.amountMinor === 900 && t.currency === "JPY").length, 1);
  await ctx.close();
});
