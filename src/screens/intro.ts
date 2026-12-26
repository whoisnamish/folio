/**
 * What a visitor answered before they had an account (their problems, rough spending, currency),
 * kept on the device and saved to the account once it exists. Split from Welcome.tsx so the app
 * shell can apply it after sign-in without downloading the onboarding screens.
 */
import { api, type User } from "../api.ts";
import { CURRENCIES, toMinor } from "../../shared/money.ts";

export interface Intro { problems: string[]; spend?: number; currency: string }
const KEY = "folio-intro";
export const readIntro = (): Intro | null => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v && Array.isArray(v.problems) ? v : null; } catch { return null; } };
export const writeIntro = (v: Intro) => { try { localStorage.setItem(KEY, JSON.stringify(v)); } catch { /* private mode */ } };

/**
 * After sign-up or sign-in: save what was answered before the account existed, once, to a new
 * account's profile (never over setup someone has already done). Returns the updated user.
 */
export async function applyIntro(u: User): Promise<User> {
  const v = readIntro();
  if (!v) return u;
  try { localStorage.removeItem(KEY); } catch { /* storage off */ }
  if (u.profile?.setupDone || u.profile?.problems?.length) return u;
  const goals = [...new Set(v.problems.map((p) => ({ spending: "spending", spread: "spending", bills: "budget", overspend: "budget", saving: "saving" } as Record<string, string>)[p]).filter(Boolean))];
  const spendMinor = v.spend == null ? undefined : toMinor(String(v.spend), v.currency) ?? undefined;
  try {
    const r = await api("/me", { method: "PATCH", body: { profile: { problems: v.problems, goals, spendMinor, setupStep: Math.max(u.profile?.setupStep ?? 0, 3) }, ...(CURRENCIES.includes(v.currency) ? { baseCurrency: v.currency } : {}) } });
    return r.user;
  } catch { return u; }
}

/** "mira" → "Mira" for greetings (the name is stored as typed). */
export const cap = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);

