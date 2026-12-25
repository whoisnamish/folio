/**
 * Heat map test, before there are real users to learn from: `npm run heatmap` (after `npm run build`).
 *  1. Walks everyday tasks on a phone screen, tapping the way fingers do (not dead centre), through
 *     Folio's own anonymous counter, and draws the resulting heat map over every screen.
 *  2. Measures every control on every screen: big enough to hit, not crowded, and in thumb's reach.
 * How often each task happens is a guess (TASKS); real counts replace it once people use the app.
 */
const { chromium } = require("playwright"); const { spawn } = require("child_process"); const fs = require("fs"), path = require("path");
const OUT = process.argv[2] || path.join(__dirname, "../data/heatmap"); fs.mkdirSync(OUT, { recursive: true });
const PORT = 9900 + Math.floor(Math.random() * 90), B = `http://localhost:${PORT}`, H = { "X-Folio": "1" }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const gauss = () => (Math.random() + Math.random() + Math.random() - 1.5) / 1.5;
(async () => {
  const srv = spawn("npx", ["tsx", "server/index.ts"], { cwd: path.join(__dirname, ".."), env: { ...process.env, NODE_ENV: "production", FOLIO_DB: ":memory:", PORT: String(PORT), FOLIO_SECRET: "x", FOLIO_MAIL: "log", FOLIO_OWNER_EMAIL: "m@example.com" }, stdio: "ignore", detached: true });
  let b; try {
    for (let i = 0; i < 80; i++) { try { if ((await fetch(B + "/api/health")).ok) break; } catch { /* starting */ } await sleep(250); }
    b = await chromium.launch({ args: ["--disable-3d-apis"] });
    const c = await b.newContext({ viewport: { width: 390, height: 844 }, colorScheme: "dark", hasTouch: true, isMobile: true }), p = await c.newPage(); p.setDefaultTimeout(3000);
    await p.goto(B); const P = async (m, u, d) => (await p.request[m](B + "/api" + u, { headers: H, data: d })).json();
    await P("post", "/auth/register", { email: "m@example.com", name: "Mira", password: "correct horse battery", baseCurrency: "JPY" });
    await P("patch", "/me", { onboarded: true, profile: { setupDone: true, gesturesSeen: true }, monthlyBudget: "60000" });
    const id = (await P("post", "/accounts", { kind: "card", bank: "Rakuten Bank", name: "Rakuten Card", last4: "4821", cardType: "Credit Card", currency: "JPY", balance: "42000", dueDay: 27 })).account.id;
    await P("post", "/accounts", { kind: "bank", bank: "SMBC", name: "Savings", currency: "JPY", balance: "120000" });
    for (let i = 0; i < 24; i++) await P("post", "/transactions", { amount: String(300 + i * 61), currency: "JPY", merchant: ["Lawson", "7-Eleven", "Uniqlo", "Starbucks", "Sushiro"][i % 5], date: new Date(Date.now() - Math.floor(i / 3) * 864e5).toISOString().slice(0, 10), accountId: id });
    await p.evaluate(() => localStorage.setItem("folio-signed-in", "1"));
    await p.goto(B + "/#home"); await p.reload(); await p.waitForSelector(".gt [role=tab]"); await sleep(600);
    let taps = 0;
    const tap = async (loc) => { const l = typeof loc === "string" ? p.locator(loc).first() : loc; await l.scrollIntoViewIfNeeded(); await sleep(60); const r = await l.boundingBox(); if (!r) throw new Error("not there"); await p.touchscreen.tap(r.x + r.width * (0.5 + 0.28 * gauss()), r.y + r.height * (0.5 + 0.28 * gauss())); taps++; await sleep(330); };
    const tab = (n) => tap(p.getByRole("tab", { name: n })), shut = async () => { for (let i = 0; i < 3 && (await p.locator(".sheet").count()); i++) { await p.keyboard.press("Escape"); await sleep(380); } }, btn = (n) => p.getByRole("button", { name: n });
    const TASKS = [
      ["add an expense", 9, async () => { await tap(".fab"); for (const k of String(100 + Math.floor(Math.random() * 3000))) await tap(p.locator(".ad-keys").getByRole("button", { name: k, exact: true })); await tap("[data-tap=add-save]"); if (await btn("Add it anyway").count()) await tap(btn("Add it anyway")); }],
      ["buy the same again", 5, async () => { await tap(".fab"); await tap(p.locator(".ad-rep").nth(Math.floor(Math.random() * 2))); }],
      ["look at a recent one", 5, async () => { await tab("Home"); await tap(p.locator(".tx").nth(Math.floor(Math.random() * 4))); }],
      ["check the budget", 6, async () => { await (Math.random() < 0.5 ? tab("Budget") : (await tab("Home"), tap(".budget-card"))); }],
      ["look through activity", 5, async () => { await tab("Activity"); if (Math.random() < 0.5) await tap(p.locator(".chip").nth(1)); await tap(p.locator(".tx").nth(Math.floor(Math.random() * 6))); }],
      ["check notifications", 4, async () => { await tab("Home"); await tap("[data-tap=bell]:visible"); }],
      ["look at a card", 3, async () => { await tab("Cards"); await tap(p.locator(".screen button").nth(1)); }],
      ["check investments", 2, async () => { await tab("Invest"); await tap("[data-tap=market], .screen button:has-text('See the market')"); await tap("[aria-label='Back to Invest']"); }],
      ["search", 2, async () => { await tab("Home"); await tap("[data-tap=search]:visible"); }],
      ["a statement", 1, async () => { await tab("Activity"); await tap(btn("Statements")); await tap("[aria-label='Back to Activity']"); }],
      ["settings", 1, async () => { await tab("Home"); await tap("[data-tap=profile]:visible"); await tap(p.locator(".screen .r").nth(Math.floor(Math.random() * 5))); }],
    ];
    const bag = TASKS.flatMap((t) => Array(t[1]).fill(t)).sort(() => Math.random() - 0.5), took = {}, lost = {}, end = Date.now() + 55000;
    for (const [name, , run] of bag) { if (Date.now() > end) break; const t0 = taps; try { await run(); (took[name] ??= []).push(taps - t0); } catch (e) { lost[name] = String(e).split("\n")[0].slice(0, 110); } await shut(); }
    await p.evaluate(() => dispatchEvent(new Event("pagehide"))); await sleep(500);
    console.log("tasks done:", Object.values(took).flat().length, "of", bag.length, Object.keys(lost).length ? "\nfailed: " + JSON.stringify(lost) : "");
    // ---- every control on every screen
    const audit = [];
    for (const s of ["home", "activity", "plan", "cards", "invest", "market", "statements", "settings"]) {
      await p.goto(`${B}/#${s}`); await p.waitForSelector(".screen"); await sleep(1100);
      audit.push(...(await p.evaluate((s) => {
        const seen = (e) => { const r = e.getBoundingClientRect(), c = getComputedStyle(e); return r.width > 2 && r.height > 2 && c.visibility !== "hidden" && c.opacity !== "0" && !e.closest("[aria-hidden=true],.d-only"); };
        const list = [...document.querySelectorAll(".screen button, .screen a, .screen input, .screen select, .dock button")].filter(seen);
        // The area that answers a tap, including any invisible margin around a small control.
        const hit = (e) => { const r = e.getBoundingClientRect(), b = getComputedStyle(e, "::before"); let h = r.height, w = r.width; if (b.position === "absolute" && b.content !== "none") { h = Math.max(h, parseFloat(b.height) || 0); w = Math.max(w, parseFloat(b.width) || 0); } const l = e.closest("label"); if (l) { const q = l.getBoundingClientRect(); h = Math.max(h, q.height); w = Math.max(w, q.width); } return [w, h]; };
        return [{ s, n: list.length, wide: document.documentElement.scrollWidth - innerWidth, small: list.map((e) => [e, hit(e)]).filter(([, [w, h]]) => Math.min(w, h) < 40).map(([e, [w, h]]) => `${(e.getAttribute("aria-label") || e.innerText || e.className).replace(/\s+/g, " ").slice(0, 26)} ${Math.round(w)}×${Math.round(h)}`) }];
      }, s)));
    }
    for (const a of audit) console.log(`${a.s.padEnd(11)} ${String(a.n).padStart(3)} controls  ${a.wide > 1 ? `SCROLLS SIDEWAYS ${a.wide}px  ` : ""}${a.small.length ? "small: " + [...new Set(a.small)].join("; ") : "all big enough"}`);
    // ---- heat, drawn by the owner's own view
    await p.goto(B + "/#home"); await p.reload(); await p.waitForSelector(".gt [role=tab]"); await sleep(500);
    await p.evaluate(() => dispatchEvent(new Event("folio:heat"))); await p.waitForSelector(".heat-bar"); await sleep(900);
    for (const s of ["home", "activity", "plan", "cards", "invest", "market", "statements", "settings"]) { await p.evaluate((s) => { location.hash = s; }, s); await sleep(1300); await p.screenshot({ path: path.join(OUT, s + ".png") }); }
    await p.evaluate(() => { location.hash = "home"; }); await sleep(900); await p.locator(".fab").click(); await sleep(1100); await p.screenshot({ path: path.join(OUT, "add.png") });
    const { controls } = await P("get", "/taps?device=phone"); const all = controls.reduce((a, c) => a + c.n, 0), keys = controls.filter((c) => c.el === "add-key").reduce((a, c) => a + c.n, 0), none = controls.filter((c) => c.el === "nothing").reduce((a, c) => a + c.n, 0);
    const sum = {}; for (const c of controls) if (c.el !== "add-key") sum[c.el] = (sum[c.el] || 0) + c.n;
    console.log(`taps: ${all} (${keys} on the amount keys), on nothing: ${none}`); console.log("most used:", Object.entries(sum).sort((a, b) => b[1] - a[1]).slice(0, 12).map(([k, n]) => `${k} ${n}`).join(", "));
    console.log("average taps:", Object.entries(took).map(([k, v]) => `${k} ${(v.reduce((a, x) => a + x, 0) / v.length).toFixed(1)}`).join(", "));
  } finally { await b?.close(); try { process.kill(-srv.pid); } catch { /* gone */ } }
})();
