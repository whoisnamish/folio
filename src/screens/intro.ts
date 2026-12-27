/**
 * What someone answers before they have an account, kept on the device (signing in with Google leaves the page and comes
 * back) and saved to the account once it exists. Apart from the onboarding screens, so the app can do that without them.
 */
import { api, type User } from "../api.ts";
import { CURRENCIES } from "../../shared/money.ts";
import type { Focus, GoalKind } from "../../shared/focus.ts";

export interface Intro {
  focus: Focus; currency: string;
  /** In whole units of the currency, as chosen on the slider. */
  budget?: number; goal?: { kind: GoalKind; amount: number }; places?: string[]; shares?: string[]; card?: { bank: string; last4: string; theme: string };
  /** They went past the question about their answer. Until then nothing is saved to an account. */
  ready?: boolean;
}
const KEY = "folio-intro";
export const readIntro = (): Intro | null => { try { const v = JSON.parse(localStorage.getItem(KEY) ?? "null"); return v && typeof v.focus === "string" ? v : null; } catch { return null; } };
export const writeIntro = (v: Intro | null) => { try { if (v) localStorage.setItem(KEY, JSON.stringify(v)); else localStorage.removeItem(KEY); } catch { /* private mode */ } };

/** What the rest of Folio goes by (the tour, tips), from the one question asked. */
const GOALS: Record<Focus, string[]> = { track: ["spending"], budget: ["budget"], save: ["saving"], cards: ["spending"], invest: ["investing"] };

/**
 * After signing up or in: the answers go to a new account, once, and never over one that is already set up. Each part is
 * dropped from the device as soon as it's saved, so a lost connection halfway is picked up where it stopped.
 */
export async function applyIntro(u: User): Promise<User> {
  let v = readIntro();
  if (!v?.ready) return u;
  if (u.onboarded || u.profile?.setupDone) { writeIntro(null); return u; }
  const drop = (k: "goal" | "card") => { const { [k]: _, ...rest } = v!; v = rest as Intro; writeIntro(v); };
  try {
    u = (await api("/me", { method: "PATCH", body: {
      ...(CURRENCIES.includes(v.currency) ? { baseCurrency: v.currency } : {}),
      ...(v.focus === "budget" && v.budget ? { monthlyBudget: String(v.budget) } : {}),
      ...(v.focus === "invest" && v.shares?.length ? { marketSymbols: v.shares } : {}),
      profile: { focus: v.focus, goals: GOALS[v.focus], places: v.focus === "track" ? v.places ?? [] : [], ...(v.focus === "save" && v.goal ? { goalKind: v.goal.kind } : {}), setupStep: 1 },
    } })).user;
    if (v.focus === "save" && v.goal) { await api("/goal", { method: "PUT", body: { target: String(v.goal.amount), saved: "0" } }); drop("goal"); }
    if (v.focus === "cards" && v.card) {
      const c = v.card, bank = c.bank.trim();
      await api("/accounts", { body: { kind: "card", bank: bank || "My card", name: bank ? `${bank} card` : "My card", cardType: null, last4: c.last4 || null, currency: v.currency, theme: c.theme } });
      drop("card");
    }
    writeIntro(null);
  } catch { /* still on the device: tried again the next time Folio opens */ }
  return u;
}

/** "mira" → "Mira" for greetings (the name is stored as typed). */
export const cap = (n: string) => n.charAt(0).toUpperCase() + n.slice(1);
