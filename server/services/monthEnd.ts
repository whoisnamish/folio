/** How a month that has ended went, in a few lines. What isn't known is null, and nothing is shown for it. */
import { all, get } from "../db.js";
import type { User } from "../auth.js";
import { monthIncome, shiftMonth, spending, thisMonth } from "./summary.js";

const VISITS = 3; // fewer isn't a habit
export interface MonthEnd {
  month: string; currency: string; spentMinor: number;
  /** Some of it was in another money, turned into this one at the day's rate. */
  about: boolean;
  /** What the month before came to; null when Folio wasn't used for the whole of it. */
  beforeMinor: number | null;
  /** Below zero: that much over the budget. */
  leftMinor: number | null;
  top: { name: string; icon: string; spentMinor: number } | null;
  place: { name: string; visits: number; spentMinor: number } | null;
  /** What came in, less what was spent. */
  keptMinor: number | null;
}
/** Null for a month that isn't over, or in which nothing was spent. */
export async function monthEnd(user: User, month: string): Promise<MonthEnd | null> {
  if (month >= thisMonth()) return null;
  const prev = shiftMonth(month, -1), of = (m: string) => spending(user, `${m}-01`, `${m}-31`);
  const [s, before, cameIn, cats, first] = await Promise.all([of(month), of(prev), monthIncome(user, month),
    all<{ id: number; name: string; icon: string }>("SELECT id,name,icon FROM categories WHERE user_id = ? AND kind = 'expense'", user.id),
    get<{ d: string | null }>("SELECT MIN(date) d FROM transactions WHERE user_id = ?", user.id)]);
  if (!s.count || s.total <= 0) return null;
  const top = cats.map((c) => ({ name: c.name, icon: c.icon, spentMinor: s.byCategory.get(c.id) ?? 0 })).sort((a, b) => b.spentMinor - a.spentMinor)[0];
  const place = s.merchants.filter((m) => m.count >= VISITS).sort((a, b) => b.count - a.count || b.total - a.total)[0];
  const budget = user.monthly_budget_minor;
  return {
    month, currency: user.base_currency, spentMinor: s.total, about: s.estimated !== 0,
    beforeMinor: before.count && first?.d && first.d <= `${prev}-07` ? before.total : null,
    leftMinor: budget ? budget - s.total : null,
    top: top?.spentMinor > 0 ? top : null,
    place: place ? { name: place.name, visits: place.count, spentMinor: place.total } : null,
    keptMinor: cameIn > 0 ? cameIn - s.total : null,
  };
}
