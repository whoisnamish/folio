/**
 * "Continue with Google" (OAuth 2.0 authorization code flow, server side).
 *
 * Switched on by two environment variables from a Google Cloud OAuth client (type "Web application"):
 *   GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET
 * with this authorised redirect URI:  https://<your Folio address>/api/auth/google/callback
 *
 * Only Google-verified email addresses are accepted. An existing Folio account with that email is
 * signed in; otherwise a new one is created (its password is random and unusable: Google is the way in).
 * The client secret never leaves the server.
 */
import { mailEnabled } from "./mail.js";
import crypto from "node:crypto";
import type { Request, Response } from "express";
import { get, run } from "./db.js";
import { createUser, HttpError, startSession } from "./auth.js";
import { hashPassword, randomToken } from "./crypto.js";
import { CURRENCIES } from "../shared/money.js";

const STATE_COOKIE = "folio_oauth";
const PROD = process.env.NODE_ENV === "production";
export const googleEnabled = () => !!(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
const redirectUri = (req: Request) => `${req.protocol}://${req.get("host")}/api/auth/google/callback`;
/** Fetch is swappable so tests never call Google. */
let fetcher: typeof fetch = (...a) => fetch(...a);
export function setGoogleFetch(f: typeof fetch | null) { fetcher = f ?? ((...a) => fetch(...a)); }

/** Step 1: send the person to Google, remembering a random state (and their chosen currency) in a short cookie. */
export function googleStart(req: Request, res: Response) {
  if (!googleEnabled()) return res.redirect(302, "/#signup?error=google-off");
  const state = randomToken();
  const ccy = CURRENCIES.includes(String(req.query.currency)) ? String(req.query.currency) : "";
  res.setHeader("Set-Cookie", `${STATE_COOKIE}=${state}.${ccy}; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=600${PROD ? "; Secure" : ""}`);
  const q = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID!, redirect_uri: redirectUri(req), response_type: "code",
    scope: "openid email profile", state, prompt: "select_account",
  });
  res.redirect(302, `https://accounts.google.com/o/oauth2/v2/auth?${q}`);
}

/** Step 2: Google sends the person back with a code; swap it for their verified email and sign in. */
export async function googleCallback(req: Request, res: Response) {
  const fail = (why: string) => res.redirect(302, `/#signup?error=${why}`);
  const cookie = (req.headers.cookie ?? "").match(new RegExp(`(?:^|;\\s*)${STATE_COOKIE}=([^;]+)`))?.[1] ?? "";
  res.setHeader("Set-Cookie", `${STATE_COOKIE}=; Path=/api/auth/google; HttpOnly; SameSite=Lax; Max-Age=0`);
  const [state, ccy] = decodeURIComponent(cookie).split(".");
  const given = String(req.query.state ?? "");
  if (!googleEnabled()) return fail("google-off");
  if (req.query.error) return fail("google-cancelled");
  if (!state || given.length !== state.length || !crypto.timingSafeEqual(Buffer.from(given), Buffer.from(state))) return fail("google-state");
  const code = String(req.query.code ?? "");
  if (!code) return fail("google-failed");

  let profile: { email?: string; email_verified?: boolean; name?: string; given_name?: string };
  try {
    const tok = await fetcher("https://oauth2.googleapis.com/token", {
      method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ code, client_id: process.env.GOOGLE_CLIENT_ID!, client_secret: process.env.GOOGLE_CLIENT_SECRET!, redirect_uri: redirectUri(req), grant_type: "authorization_code" }),
    });
    if (!tok.ok) return fail("google-failed");
    const { access_token } = await tok.json() as { access_token?: string };
    const info = await fetcher("https://openidconnect.googleapis.com/v1/userinfo", { headers: { Authorization: `Bearer ${access_token}` } });
    if (!info.ok) return fail("google-failed");
    profile = await info.json();
  } catch { return fail("google-failed"); }

  const email = String(profile.email ?? "").trim().toLowerCase();
  if (!email || profile.email_verified !== true) return fail("google-unverified");
  const existing = await get<{ id: number; pass_hash: string; email_proved: number }>("SELECT id, pass_hash, email_proved FROM users WHERE email = ?", email);
  // Someone made an account with this address and a password, and never showed it was theirs. Joining it
  // would hand them this person's money, so it stays shut to Google until a link sent to the address opens it.
  if (existing && !existing.email_proved && !existing.pass_hash.startsWith("google$")) return fail("google-password");
  const id = existing?.id ?? await createUser(email, (profile.name || profile.given_name || email.split("@")[0]).slice(0, 60),
    // No password of its own: a marker no password can match (a reset link can set one later).
    "google$" + randomToken(), CURRENCIES.includes(ccy) ? ccy : "JPY");
  await run("UPDATE users SET email_proved = 1 WHERE id = ?", id);
  await startSession(res, id, req);
  res.redirect(302, "/#home");
}

export function providers(_req: Request, res: Response) { res.json({ google: googleEnabled(), passwordReset: mailEnabled() }); }
export { HttpError };
