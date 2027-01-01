import type { Focus, GoalKind, Pay } from "../shared/focus.js";
import type { Request, Response, NextFunction } from "express";
import { newsFor } from "../shared/releases.js";
import { all, get, run, insert, now, tx } from "./db.js";
import { sha256, randomToken, hashPassword, verifyPassword } from "./crypto.js";
import { DEFAULT_CATEGORIES } from "../shared/categories.js";
import { CURRENCIES } from "../shared/money.js";
import { appUrl, mailEnabled, sendMail } from "./mail.js";

const COOKIE = "folio_session";
const SESSION_DAYS = 30;
const PROD = process.env.NODE_ENV === "production";

export interface User {
  id: number; email: string; name: string; base_currency: string; monthly_budget_minor: number | null;
  alert_threshold: number; last_reviewed_at: string; av_key_enc: string | null; avatar?: string | null; anthropic_key_enc: string | null;
  ingest_token_hash: string | null; ingest_last?: string | null; created_at: string; pass_hash: string; onboarded_at: string | null; tour_step: number;
  tz?: string | null; email_proved?: number; ingest_wallet_hash?: string | null; smart?: number; pay_to?: string | null;
  accent: string | null; profile: string | null; market_symbols: string | null; notify: string | null; emergency_goal?: string | null;
}
declare global { namespace Express { interface Request { user: User; sessionCreatedAt?: string } } }

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Which notifications a person wants; everything but the daily summary is on until they change it. */
export const NOTIFY_KINDS = ["budget", "scholarship", "card", "transactions", "daily", "weekly", "investing", "updates", "quiet"] as const;
export type NotifyPrefs = Record<(typeof NOTIFY_KINDS)[number], boolean>;
export function notifyPrefs(raw: string | null | undefined): NotifyPrefs {
  let v: any = {};
  try { v = raw ? JSON.parse(raw) : {}; } catch { /* default */ }
  return { budget: v.budget ?? true, scholarship: v.scholarship ?? true, card: v.card ?? true, transactions: v.transactions ?? true, daily: v.daily ?? false,
    weekly: v.weekly ?? true, investing: v.investing ?? true, updates: v.updates ?? true, quiet: v.quiet ?? true };
}

/** First-run setup answers, as stored. Unknown keys are dropped. */
/** problems: what the person said gets in the way (asked before sign-up); spendMinor: their rough monthly spending. */
export interface Profile { goals?: string[]; incomes?: string[]; problems?: string[]; spendMinor?: number; /** What matters most to them, asked first of all. */ focus?: Focus; places?: string[]; goalKind?: GoalKind; pay?: Pay; setupStep?: number; setupDone?: boolean; gesturesSeen?: boolean; /** The name on the back of their cards, when it isn't the one they signed up with. */ cardName?: string; /** The newest update shown (shared/releases.ts). */ newsSeen?: string }
export function parseProfile(raw: string | null | undefined): Profile {
  try { const p = raw ? JSON.parse(raw) : {}; return p && typeof p === "object" ? p : {}; } catch { return {}; }
}

/**
 * Rate limiter for credential endpoints, kept in the database so it holds across
 * serverless instances and cold starts.
 */
export async function limit(key: string, max: number, windowMs: number) {
  const t = Date.now();
  await run("DELETE FROM rate_hits WHERE key = ? AND at < ?", key, t - windowMs);
  // Keys that are never used again (one per email tried) would otherwise stay for ever.
  if (Math.random() < 0.05) await run("DELETE FROM rate_hits WHERE at < ?", t - 864e5);
  // One count at a time for each key, or tries sent all at once would each see room and all slip under.
  await tx(async () => {
    await get("SELECT pg_advisory_xact_lock(hashtext(?))", key);
    const n = Number((await get<{ n: number }>("SELECT COUNT(*) n FROM rate_hits WHERE key = ?", key))!.n);
    if (n >= max) {
      const first = (await get<{ at: number }>("SELECT MIN(at) at FROM rate_hits WHERE key = ?", key))?.at ?? t;
      const mins = Math.max(1, Math.ceil((Number(first) + windowMs - t) / 60e3));
      throw new HttpError(429, `Too many attempts. Try again in ${mins} minute${mins === 1 ? "" : "s"}.`);
    }
    await run("INSERT INTO rate_hits(key, at) VALUES (?, ?)", key, t);
  });
}

function cookieOf(req: Request): string | null {
  const m = (req.headers.cookie ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  try { return m ? decodeURIComponent(m[1]) : null; } catch { return null; }
}
/** A new account with the default categories. Shared by email sign-up and Google. */
export async function createUser(email: string, name: string, passHash: string, base: string) {
  return tx(async () => {
    const t = now();
    const uid = await insert("INSERT INTO users(email,name,pass_hash,base_currency,last_reviewed_at,created_at) VALUES (?,?,?,?,?,?)", email, name, passHash, base, t, t);
    // One statement for all categories: sign-up is a few round trips, not twenty.
    await run(`INSERT INTO categories(user_id,key,name,icon,slot,kind) VALUES ${DEFAULT_CATEGORIES.map(() => "(?,?,?,?,?,?)").join(",")}`,
      ...DEFAULT_CATEGORIES.flatMap((c) => [uid, c.key, c.name, c.icon, c.slot, c.kind]));
    return uid;
  });
}
/** A short description of the device, from its user agent ("Safari on iPhone"), for the signed-in devices list. */
export function deviceOf(ua: string | undefined): string {
  const u = ua ?? "";
  const os = /iPhone/.test(u) ? "iPhone" : /iPad/.test(u) ? "iPad" : /Android/.test(u) ? "Android" : /Mac OS X|Macintosh/.test(u) ? "Mac" : /Windows/.test(u) ? "Windows" : /Linux/.test(u) ? "Linux" : "";
  const br = /EdgA?\//.test(u) ? "Edge" : /CriOS|Chrome\//.test(u) ? "Chrome" : /FxiOS|Firefox\//.test(u) ? "Firefox" : /Safari\//.test(u) ? "Safari" : "";
  return br && os ? `${br} on ${os}` : os || br || "Unknown device";
}
export async function startSession(res: Response, userId: number, req?: Request) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await run("INSERT INTO sessions(token_hash, user_id, expires_at, created_at, user_agent, last_seen) VALUES (?,?,?,?,?,?)", sha256(token), userId, expires.toISOString(), now(), deviceOf(req?.get("user-agent")), now());
  res.append("Set-Cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${PROD ? "; Secure" : ""}`);
}

export function publicUser(u: User) {
  return {
    id: u.id, email: u.email, name: u.name, baseCurrency: u.base_currency, monthlyBudgetMinor: u.monthly_budget_minor,
    alertThreshold: u.alert_threshold, lastReviewedAt: u.last_reviewed_at,
    hasIngestToken: !!(u.ingest_token_hash || u.ingest_wallet_hash), onboarded: !!u.onboarded_at, tourStep: u.tour_step ?? 0,
    accent: u.accent ?? "teal", profile: parseProfile(u.profile), avatar: u.avatar ?? null, news: newsFor(u.created_at, parseProfile(u.profile).newsSeen), notify: notifyPrefs(u.notify),
    // Reading unknown messages with AI: null when this server has no key for it.
    smart: process.env.AI_GATEWAY_API_KEY ? !!u.smart : null,
    marketSymbols: ((): string[] => { try { const v = JSON.parse(u.market_symbols ?? "[]"); return Array.isArray(v) ? v : []; } catch { return []; } })(),
  };
}

/** State-changing requests must carry a custom header, which a cross-site form cannot send. */
export function csrf(req: Request, _res: Response, next: NextFunction) {
  if (["GET", "HEAD", "OPTIONS"].includes(req.method) || req.path.startsWith("/ingest/")) return next();
  if (req.get("X-Folio") !== "1") return next(new HttpError(403, "Missing request header."));
  next();
}

export async function requireUser(req: Request, _res: Response, next: NextFunction) {
  try {
  const token = cookieOf(req);
  const row = token && await get<User & { s_last_seen: string | null; s_created_at: string }>(
    "SELECT u.*, s.last_seen AS s_last_seen, s.created_at AS s_created_at FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?", sha256(token), now());
  if (!row) return next(new HttpError(401, "Sign in to continue."));
  // "Last active" for the devices list, written at most once an hour per session.
  if (!row.s_last_seen || Date.now() - Date.parse(row.s_last_seen) > 3600e3) await run("UPDATE sessions SET last_seen = ? WHERE token_hash = ?", now(), sha256(token!));
  req.sessionCreatedAt = row.s_created_at;
  delete (row as any).s_last_seen; delete (row as any).s_created_at;
  req.user = row;
  next();
  } catch (e) { next(e); }
}

/** Passwords: 10 to 256 characters. Long enough for a passphrase, short enough that hashing one stays cheap. */
const PASS_MIN = 10, PASS_MAX = 256;
/** The same password typed on different keyboards can arrive as different Unicode (é as one character or two). */
const normal = (p: string) => p.normalize("NFC");
function checkNewPassword(p: string) {
  if ([...p].length < PASS_MIN) throw new HttpError(400, `Use a password of at least ${PASS_MIN} characters.`);
  if (p.length > PASS_MAX) throw new HttpError(400, `Use a password of at most ${PASS_MAX} characters.`);
  if (!p.trim()) throw new HttpError(400, "A password can't be only spaces.");
}
/** Plain text, no control characters (NUL, bidi overrides), trimmed. */
const clean = (v: unknown, max: number) => String(v ?? "").replace(/[\u0000-\u001f\u007f\u202a-\u202e\u2066-\u2069]/g, "").trim().slice(0, max);

export async function register(req: Request, res: Response) {
  await limit(`reg:${req.ip}`, 5, 3600e3);
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase() : "";
  const name = clean(req.body.name, 60);
  const password = typeof req.body.password === "string" ? normal(req.body.password) : "";
  const base = CURRENCIES.includes(req.body.baseCurrency) ? req.body.baseCurrency : "JPY";
  if (email.length > 254 || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter a valid email address.");
  if (!name) throw new HttpError(400, "Enter your name.");
  checkNewPassword(password);
  if (await get("SELECT 1 FROM users WHERE email = ?", email)) throw new HttpError(409, "An account with this email already exists.");
  // Two sign-ups at the same moment: the second one hears the same as if it had come later.
  const id = await createUser(email, name, await hashPassword(password), base).catch((e) => {
    if (/unique|duplicate/i.test(String(e?.message))) throw new HttpError(409, "An account with this email already exists.");
    throw e;
  });
  await startSession(res, id, req);
  res.status(201).json({ user: publicUser((await get<User>("SELECT * FROM users WHERE id = ?", id))!) });
}

export async function login(req: Request, res: Response) {
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase().slice(0, 254) : "";
  // Per address, and per network across addresses, so trying many emails is limited too.
  await limit(`login-ip:${req.ip}`, 30, 900e3);
  await limit(`login:${req.ip}:${email}`, 10, 900e3);
  const raw = typeof req.body.password === "string" ? req.body.password : "";
  const u = await get<User>("SELECT * FROM users WHERE email = ?", email);
  // Verify against a dummy hash when the user is unknown so timing does not reveal it. An over-long
  // password is never hashed (it can't be right). The normalised form is tried too, for passwords
  // set before normalisation that a different keyboard now sends composed differently.
  const hash = u?.pass_hash ?? "scrypt$AAAAAAAAAAAAAAAAAAAAAA$AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA";
  const ok = raw.length <= PASS_MAX && ((await verifyPassword(normal(raw), hash)) || (normal(raw) !== raw && (await verifyPassword(raw, hash))));
  if (!u || !ok) throw new HttpError(401, "Email or password is incorrect.");
  await startSession(res, u.id, req);
  // Housekeeping: expired sessions are cleared on sign-in rather than by a timer.
  await run("DELETE FROM sessions WHERE expires_at < ?", now());
  res.json({ user: publicUser(u) });
}

export async function logout(req: Request, res: Response) {
  const token = cookieOf(req);
  if (token) await run("DELETE FROM sessions WHERE token_hash = ?", sha256(token));
  res.setHeader("Set-Cookie", `${COOKIE}=; Path=/; HttpOnly; SameSite=Lax; Max-Age=0`);
  res.json({ ok: true });
}

export { verifyPassword, normal, PASS_MAX };
/** What else lets someone in or tells them things: reset links, notifications on other devices, automation links. */
async function shutOut(userId: number, keepEndpoint = "") {
  await run("DELETE FROM password_resets WHERE user_id = ?", userId);
  await run("DELETE FROM push_subs WHERE user_id = ? AND endpoint != ?", userId, keepEndpoint);
  await run("UPDATE users SET ingest_token_hash = NULL, ingest_wallet_hash = NULL WHERE id = ?", userId);
}
export async function changePassword(req: Request, res: Response) {
  await limit(`pw:${req.user.id}`, 5, 900e3);
  const cur = typeof req.body.current === "string" && req.body.current.length <= PASS_MAX ? req.body.current : "";
  if (!cur || !((await verifyPassword(normal(cur), req.user.pass_hash)) || (await verifyPassword(cur, req.user.pass_hash)))) throw new HttpError(400, "Current password is incorrect.");
  const next = typeof req.body.next === "string" ? normal(req.body.next) : "";
  checkNewPassword(next);
  await run("UPDATE users SET pass_hash = ? WHERE id = ?", await hashPassword(next), req.user.id);
  // Sign out every other device.
  await run("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", req.user.id, sha256(cookieOf(req) ?? ""));
  await shutOut(req.user.id, typeof req.body.endpoint === "string" ? req.body.endpoint : "");
  res.json({ ok: true });
}

// ---------- password reset ----------
const RESET_MINUTES = 30;
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));
const escapeHtml = (s: string) => s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);

/**
 * Sends a reset link if the email has an account. Always answers the same way, in about the same
 * time, so it can't be used to find out who has an account. The link holds a one-time token,
 * stored only as a hash, valid for 30 minutes; asking again replaces the earlier one.
 */
export async function forgotPassword(req: Request, res: Response) {
  if (!mailEnabled()) throw new HttpError(503, "Password reset isn't available on this server yet.");
  const email = typeof req.body.email === "string" ? req.body.email.trim().toLowerCase().slice(0, 254) : "";
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) throw new HttpError(400, "Enter the email address you signed up with.");
  await limit(`forgot-ip:${req.ip}`, 10, 3600e3);
  await limit(`forgot:${email}`, 3, 3600e3);
  const started = Date.now();
  const u = await get<User>("SELECT * FROM users WHERE email = ?", email);
  if (u) {
    const token = randomToken();
    await run("DELETE FROM password_resets WHERE user_id = ?", u.id);
    await run("INSERT INTO password_resets(token_hash, user_id, expires_at, created_at) VALUES (?,?,?,?)", sha256(token), u.id, new Date(Date.now() + RESET_MINUTES * 60e3).toISOString(), now());
    const link = `${appUrl()}/#reset?token=${encodeURIComponent(token)}`;
    try {
      await sendMail({
        to: u.email, subject: "Reset your Folio password",
        text: `Hi ${u.name},\n\nSomeone asked to reset the password for your Folio account (${u.email}). Choose a new one here within ${RESET_MINUTES} minutes:\n\n${link}\n\nIf it wasn't you, ignore this email. Your password stays the same.\n\nFolio`,
        html: `<div style="font-family:-apple-system,Segoe UI,sans-serif;font-size:16px;line-height:1.5;color:#111;max-width:480px"><p>Hi ${escapeHtml(u.name)},</p><p>Someone asked to reset the password for your Folio account (${escapeHtml(u.email)}). Choose a new one within ${RESET_MINUTES} minutes:</p><p><a href="${link}" style="display:inline-block;background:#1f7a55;color:#fff;padding:12px 20px;border-radius:999px;text-decoration:none;font-weight:600">Choose a new password</a></p><p style="color:#666;font-size:14px">If it wasn't you, ignore this email. Your password stays the same.</p></div>`,
      });
    } catch (e) { console.error("reset email failed:", (e as Error).message); }
  }
  await pause(Math.max(0, 600 - (Date.now() - started)));
  res.json({ ok: true });
}

/** Sets a new password from a reset link, signs every device out, and signs this one in. */
export async function resetPassword(req: Request, res: Response) {
  await limit(`reset-ip:${req.ip}`, 20, 900e3);
  const token = typeof req.body.token === "string" ? req.body.token.slice(0, 200) : "";
  const row = token ? await get<{ user_id: number }>("SELECT user_id FROM password_resets WHERE token_hash = ? AND expires_at > ?", sha256(token), now()) : undefined;
  if (!row) throw new HttpError(400, "This reset link has expired or was already used. Ask for a new one.");
  const password = typeof req.body.password === "string" ? normal(req.body.password) : "";
  checkNewPassword(password);
  const hash = await hashPassword(password);
  // Used up first: the same link sent twice at once works for one of them only.
  if (!(await run("DELETE FROM password_resets WHERE token_hash = ?", sha256(token))).changes) throw new HttpError(400, "This reset link has expired or was already used. Ask for a new one.");
  await run("UPDATE users SET pass_hash = ?, email_proved = 1 WHERE id = ?", hash, row.user_id);
  await shutOut(row.user_id);
  await run("DELETE FROM sessions WHERE user_id = ?", row.user_id);
  await startSession(res, row.user_id, req);
  res.json({ user: publicUser((await get<User>("SELECT * FROM users WHERE id = ?", row.user_id))!) });
}

// ---------- signed-in devices ----------
/** Every session on the account: device, when it signed in, when it was last used, and which one is this. */
export async function listSessions(req: Request, res: Response) {
  const mine = sha256(cookieOf(req) ?? "");
  const rows = await all<{ token_hash: string; user_agent: string | null; created_at: string; last_seen: string | null }>(
    "SELECT token_hash, user_agent, created_at, last_seen FROM sessions WHERE user_id = ? AND expires_at > ? ORDER BY COALESCE(last_seen, created_at) DESC", req.user.id, now());
  res.json({ sessions: rows.map((r) => ({ id: r.token_hash.slice(0, 16), device: r.user_agent || "Unknown device", signedInAt: r.created_at, lastSeen: r.last_seen ?? r.created_at, current: r.token_hash === mine })) });
}
/** Signs out one device (by its id from the list), or "others": every device but this one. */
export async function endSession(req: Request, res: Response) {
  const mine = sha256(cookieOf(req) ?? "");
  const id = String(req.params.id ?? "");
  if (id === "others") await run("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", req.user.id, mine);
  else {
    if (!/^[0-9a-f]{16}$/.test(id)) throw new HttpError(404, "Not found.");
    if (mine.startsWith(id)) throw new HttpError(400, "To sign out of this device, use Sign out.");
    await run("DELETE FROM sessions WHERE user_id = ? AND substr(token_hash, 1, 16) = ?", req.user.id, id);
  }
  res.json({ ok: true });
}
/** Whether this session signed in within the last ten minutes (lets a Google account confirm deletion without a password). */
export const freshSession = (req: Request) => !!req.sessionCreatedAt && Date.now() - Date.parse(req.sessionCreatedAt) < 600e3;

export async function userByIngestToken(header: string | undefined): Promise<User | undefined> {
  const token = header?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return undefined;
  return await get<User>("SELECT * FROM users WHERE ingest_token_hash = ? OR ingest_wallet_hash = ?", sha256(token), sha256(token));
}

export { all };
