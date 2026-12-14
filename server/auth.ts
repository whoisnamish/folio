import type { Request, Response, NextFunction } from "express";
import { all, get, run, insert, now, tx } from "./db.js";
import { sha256, randomToken, hashPassword, verifyPassword } from "./crypto.js";
import { DEFAULT_CATEGORIES } from "../shared/categories.js";
import { CURRENCIES } from "../shared/money.js";
import { credsFor } from "./services/groww.js";

const COOKIE = "folio_session";
const SESSION_DAYS = 30;
const PROD = process.env.NODE_ENV === "production";

export interface User {
  id: number; email: string; name: string; base_currency: string; monthly_budget_minor: number | null;
  alert_threshold: number; last_reviewed_at: string; av_key_enc: string | null; groww_key_enc?: string | null; groww_secret_enc?: string | null; anthropic_key_enc: string | null;
  ingest_token_hash: string | null; created_at: string; pass_hash: string; onboarded_at: string | null; tour_step: number;
  accent: string | null; profile: string | null; market_symbols: string | null; notify: string | null;
}
declare global { namespace Express { interface Request { user: User } } }

export class HttpError extends Error { constructor(public status: number, message: string) { super(message); } }

/** Which notifications a person wants; everything but the daily summary is on until they change it. */
export const NOTIFY_KINDS = ["budget", "scholarship", "card", "transactions", "daily", "weekly", "investing", "quiet"] as const;
export type NotifyPrefs = Record<(typeof NOTIFY_KINDS)[number], boolean>;
export function notifyPrefs(raw: string | null | undefined): NotifyPrefs {
  let v: any = {};
  try { v = raw ? JSON.parse(raw) : {}; } catch { /* default */ }
  return { budget: v.budget ?? true, scholarship: v.scholarship ?? true, card: v.card ?? true, transactions: v.transactions ?? true, daily: v.daily ?? false,
    weekly: v.weekly ?? true, investing: v.investing ?? true, quiet: v.quiet ?? true };
}

/** First-run setup answers, as stored. Unknown keys are dropped. */
/** problems: what the person said gets in the way (asked before sign-up); spendMinor: their rough monthly spending. */
export interface Profile { goals?: string[]; incomes?: string[]; problems?: string[]; spendMinor?: number; setupStep?: number; setupDone?: boolean }
export function parseProfile(raw: string | null | undefined): Profile {
  try { const p = raw ? JSON.parse(raw) : {}; return p && typeof p === "object" ? p : {}; } catch { return {}; }
}

/**
 * Rate limiter for credential endpoints, kept in the database so it holds across
 * serverless instances and cold starts.
 */
async function limit(key: string, max: number, windowMs: number) {
  const t = Date.now();
  await run("DELETE FROM rate_hits WHERE key = ? AND at < ?", key, t - windowMs);
  // Keys that are never used again (one per email tried) would otherwise stay for ever.
  if (Math.random() < 0.05) await run("DELETE FROM rate_hits WHERE at < ?", t - 864e5);
  const n = (await get<{ n: number }>("SELECT COUNT(*) n FROM rate_hits WHERE key = ?", key))!.n;
  if (n >= max) throw new HttpError(429, "Too many attempts. Try again in a few minutes.");
  await run("INSERT INTO rate_hits(key, at) VALUES (?, ?)", key, t);
}

function cookieOf(req: Request): string | null {
  const m = (req.headers.cookie ?? "").match(new RegExp(`(?:^|;\\s*)${COOKIE}=([^;]+)`));
  return m ? decodeURIComponent(m[1]) : null;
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
export async function startSession(res: Response, userId: number) {
  const token = randomToken();
  const expires = new Date(Date.now() + SESSION_DAYS * 864e5);
  await run("INSERT INTO sessions(token_hash, user_id, expires_at, created_at) VALUES (?,?,?,?)", sha256(token), userId, expires.toISOString(), now());
  res.append("Set-Cookie", `${COOKIE}=${token}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_DAYS * 86400}${PROD ? "; Secure" : ""}`);
}

export function publicUser(u: User) {
  return {
    id: u.id, email: u.email, name: u.name, baseCurrency: u.base_currency, monthlyBudgetMinor: u.monthly_budget_minor,
    alertThreshold: u.alert_threshold, lastReviewedAt: u.last_reviewed_at,
    hasMarketKey: !!credsFor(u), marketSource: credsFor(u)?.kind ?? null, hasAssistantKey: !!u.anthropic_key_enc, hasIngestToken: !!u.ingest_token_hash, onboarded: !!u.onboarded_at, tourStep: u.tour_step ?? 0,
    accent: u.accent ?? "teal", profile: parseProfile(u.profile), notify: notifyPrefs(u.notify),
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
  const row = token && await get<User>(
    "SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token_hash = ? AND s.expires_at > ?", sha256(token), now());
  if (!row) return next(new HttpError(401, "Sign in to continue."));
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
  const id = await createUser(email, name, await hashPassword(password), base);
  await startSession(res, id);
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
  await startSession(res, u.id);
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

export async function changePassword(req: Request, res: Response) {
  await limit(`pw:${req.user.id}`, 5, 900e3);
  const cur = typeof req.body.current === "string" && req.body.current.length <= PASS_MAX ? req.body.current : "";
  if (!cur || !((await verifyPassword(normal(cur), req.user.pass_hash)) || (await verifyPassword(cur, req.user.pass_hash)))) throw new HttpError(400, "Current password is incorrect.");
  const next = typeof req.body.next === "string" ? normal(req.body.next) : "";
  checkNewPassword(next);
  await run("UPDATE users SET pass_hash = ? WHERE id = ?", await hashPassword(next), req.user.id);
  // Sign out every other device.
  await run("DELETE FROM sessions WHERE user_id = ? AND token_hash != ?", req.user.id, sha256(cookieOf(req) ?? ""));
  res.json({ ok: true });
}

export async function userByIngestToken(header: string | undefined): Promise<User | undefined> {
  const token = header?.match(/^Bearer\s+(.+)$/i)?.[1];
  if (!token) return undefined;
  return await get<User>("SELECT * FROM users WHERE ingest_token_hash = ?", sha256(token));
}

export { all };
