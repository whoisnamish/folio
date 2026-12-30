import { asPerson, inZone, realZone, rememberZone } from "./zone.js";
import { maskCards } from "../shared/sms.js";
import express, { type Request, type Response, type NextFunction } from "express";
import { ConfigError, explainDbError, reads, ready, run } from "./db.js";
import { secretConfigured } from "./crypto.js";
import { changePassword, csrf, endSession, forgotPassword, HttpError, listSessions, login, logout, register, requireUser, resetPassword, userByIngestToken } from "./auth.js";
import { afterImport, core, h, ingestBody, walletTransaction } from "./routes/core.js";
import { googleCallback, googleStart, providers } from "./google.js";
import { scheduledRun } from "./services/notify.js";
import { income } from "./routes/income.js";
import { portfolio } from "./routes/portfolio.js";
import { overview } from "./routes/overview.js";
import { extras } from "./routes/extras.js";
import { friends, share } from "./routes/friends.js";
import { nse } from "./routes/nse.js";
import { importMessages } from "./services/ingest.js";

export const app = express();
app.disable("x-powered-by");
app.set("trust proxy", 1);
app.use((_req, res, next) => {
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("X-Frame-Options", "DENY");
  res.setHeader("Referrer-Policy", "no-referrer");
  res.setHeader("Content-Security-Policy", "default-src 'self'; script-src 'self' 'wasm-unsafe-eval' https://s3.tradingview.com; frame-src https://s.tradingview.com https://www.tradingview-widget.com https://*.tradingview.com; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'");
  if (process.env.NODE_ENV === "production") res.setHeader("Strict-Transport-Security", "max-age=31536000; includeSubDomains");
  next();
});
// Connect and create the schema before the first API request is handled.
/** Deployment check: open /api/health in a browser. Reports configuration problems, never values. */
app.get("/api/health", async (_req, res) => {
  const secret = secretConfigured();
  let database = "ok";
  try { await ready(); } catch (e) { database = explainDbError(e); }
  res.setHeader("Cache-Control", "no-store");
  res.status(database === "ok" && secret ? 200 : 503).json({ ok: database === "ok" && secret, database, secret: secret ? "ok" : "FOLIO_SECRET is not set." });
});
app.use("/api", (_req, _res, next) => { ready().then(() => next(), (e) => next(new ConfigError(explainDbError(e)))); });
app.use("/api", express.json({ limit: "5mb" }), (_req, res, next) => { res.setHeader("Cache-Control", "no-store"); next(); }, csrf);

app.post("/api/auth/register", h(register));
app.post("/api/auth/login", h(login));
app.post("/api/auth/logout", h(logout));
app.get("/api/auth/providers", providers);
app.post("/api/auth/forgot", h(forgotPassword));
app.post("/api/auth/reset", h(resetPassword));
app.get("/api/auth/google", googleStart);
app.get("/api/auth/google/callback", h(googleCallback));

/**
 * Personal ingest endpoint for automations that can see incoming SMS on the user's own device
 * (iOS Shortcuts "When I get a message", Android SMS forwarders). Authenticated by a bearer token.
 */
/** What a shortcut sent, as kept for the Automation screen: card numbers masked. */
const saidByPhone = (b: Record<string, unknown>) => maskCards([b.title, b.subtitle, b.body, b.text].filter((x) => typeof x === "string").join(" | ")).slice(0, 300) || null;
/** The latest automation attempt, kept on the user so the Automation screen can show it. */
async function noteAttempt(userId: number, a: Record<string, unknown>) {
  await run("UPDATE users SET ingest_last = ? WHERE id = ?", JSON.stringify({ ...a, at: new Date().toISOString() }), userId).catch(() => {});
}
/** The key can also be the link's last part, so a Shortcut needs only a link: no header to set up. */
const ingestUser = (req: Request) => userByIngestToken(req.params.key ? `Bearer ${req.params.key}` : req.get("authorization"));
app.post(["/api/ingest/sms", "/api/ingest/sms/:key"], h(async (req, res) => {
  const user = await ingestUser(req);
  if (!user) throw new HttpError(401, "Invalid ingest token.");
  await asPerson(user, async () => {
  let r;
  try { r = await importMessages(user.id, ingestBody(req.body), "ingest"); }
  catch (e: any) { await noteAttempt(user.id, { kind: "sms", ok: false, error: String(e?.message ?? e).slice(0, 200) }); throw e; }
  await noteAttempt(user.id, { kind: "sms", ok: true, result: r.imported ? "added" : r.duplicates ? "duplicate" : "not a transaction" });
  await afterImport(user, r, true);
  res.json({ imported: r.imported, duplicates: r.duplicates, ignored: r.ignored, balances: r.balances });
  });
}));

/**
 * Apple Wallet: a Shortcuts automation on "When I tap <card>" sends the amount, merchant and card.
 * Same bearer token as the SMS link.
 */
app.post(["/api/ingest/wallet", "/api/ingest/wallet/:key"], h(async (req, res) => {
  const user = await ingestUser(req);
  if (!user) throw new HttpError(401, "Invalid ingest token.");
  // What arrived, without the values themselves, so the Automation screen can say what went wrong.
  const b = req.body ?? {};
  const got = Object.fromEntries(["amount", "merchant", "card", "text", "title", "subtitle", "body"].map((k) => [k, typeof b[k] === "string" ? (b[k].trim() ? "filled" : "empty") : b[k] == null ? "missing" : typeof b[k]]));
  try {
    const r = await asPerson(user, () => walletTransaction(user, b));
    if ("ignored" in r) { await noteAttempt(user.id, { kind: "wallet", ok: true, got, result: "not a transaction", text: saidByPhone(b) }); return res.json({ ignored: r.ignored }); }
    await noteAttempt(user.id, { kind: "wallet", ok: true, got, result: "duplicateOfId" in r ? "duplicate" : "added" });
    res.status("duplicateOfId" in r ? 200 : 201).json("duplicateOfId" in r ? { duplicate: true } : { added: true, merchant: r.transaction.merchant, amountMinor: r.transaction.amountMinor, currency: r.transaction.currency });
  } catch (e: any) {
    await noteAttempt(user.id, { kind: "wallet", ok: false, got, error: String(e?.message ?? e).slice(0, 200), text: saidByPhone(b) });
    throw e;
  }
}));

/**
 * Daily notification run, called by Vercel's scheduler (vercel.json "crons"). When CRON_SECRET is set,
 * Vercel sends it and it is required; without it, a stray call does no harm (every alert is sent once).
 */
app.get("/api/cron/notify", h(async (req, res) => {
  const secret = process.env.CRON_SECRET;
  if (secret && req.get("authorization") !== `Bearer ${secret}`) throw new HttpError(401, "Not allowed.");
  res.json(await scheduledRun(req.query.kind === "weekly" ? "weekly" : "daily"));
}));

app.use("/api", share); // a friend with a link has no account

app.use("/api", requireUser);
app.use("/api", (req, _res, next) => (req.method === "GET" ? reads.run(new Map(), next) : next()));
// Every answer below is worked out on the clock of the phone that asked.
app.use("/api", (req, _res, next) => {
  const tz = realZone(req.get("X-Tz"));
  rememberZone(req.user, tz).then(() => inZone(tz ?? realZone(req.user.tz), next), next);
});
app.post("/api/me/password", h(changePassword));
app.get("/api/sessions", h(listSessions));
app.delete("/api/sessions/:id", h(endSession));
app.use("/api", core, income, portfolio, overview, extras, friends, nse);
app.use("/api", (_req, _res, next) => next(new HttpError(404, "Not found.")));

app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
  // An object where a word should be: the sender's mistake, not the server's.
  if (err instanceof TypeError && /convert object to primitive/i.test(err.message)) return res.status(400).json({ error: "That isn't valid." });
  if (err instanceof HttpError) return res.status(err.status).json({ error: err.message });
  if (err instanceof ConfigError) { console.error(err.message); return res.status(503).json({ error: `Folio is not set up correctly: ${err.message}` }); }
  if (err?.type === "entity.too.large") return res.status(413).json({ error: "That file is too large." });
  if (err?.type === "entity.parse.failed") return res.status(400).json({ error: "Invalid request." });
  console.error(err);
  res.status(500).json({ error: "Something went wrong. Please try again." });
});
