/** Small endpoints behind the everyday shortcuts: one-tap repeats and the bell. */
import { Router } from "express";
import { all, get } from "../db.js";
import { h, queryTransactions } from "./core.js";
import { bankShort, money, monthName, shortDate, shortSource, when } from "../services/notify.js";
import { billsDue, incomeSummary, monthSummary, nextDue, thisMonth, today } from "../services/summary.js";

export const extras = Router();
const DAY = 864e5;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);

/**
 * For the add screen: the card used last, and the shops bought from most in the last 60 days, each
 * with what was paid there last time, so the same purchase can be added again in one tap.
 */
extras.get("/quick", h(async (req, res) => {
  const uid = req.user.id, since = iso(Date.parse(today()) - 60 * DAY);
  const rows = await all<any>(
    `SELECT DISTINCT ON (t.merchant_key) t.id, t.merchant, t.merchant_key, t.amount_minor, t.currency, t.category_id, t.account_id, c.name AS category_name, n.n, n.latest
     FROM transactions t
     JOIN (SELECT merchant_key, COUNT(*) n, MAX(date) latest FROM transactions WHERE user_id = ? AND type = 'expense' AND date >= ? GROUP BY merchant_key) n ON n.merchant_key = t.merchant_key
     LEFT JOIN categories c ON c.id = t.category_id
     WHERE t.user_id = ? AND t.date >= ? AND t.type = 'expense' AND t.needs_review = 0
       AND t.merchant <> 'Expense' AND NOT EXISTS (SELECT 1 FROM categories x WHERE x.user_id = t.user_id AND x.name = t.merchant)
     ORDER BY t.merchant_key, t.date DESC, t.id DESC`, uid, since, uid, since);
  const last = await get<{ account_id: number | null }>(
    "SELECT t.account_id FROM transactions t JOIN accounts a ON a.id = t.account_id AND a.archived = 0 WHERE t.user_id = ? AND t.type = 'expense' ORDER BY t.created_at DESC, t.id DESC LIMIT 1", uid);
  res.json({
    accountId: last?.account_id ?? null,
    repeats: rows.sort((a, b) => Number(b.n) - Number(a.n) || (a.latest < b.latest ? 1 : -1)).slice(0, 8).map((r) => ({
      merchant: r.merchant, amountMinor: r.amount_minor, currency: r.currency, categoryId: r.category_id, accountId: r.account_id,
    })),
  });
}));

/** What the bell shows: things that need attention now, then what was added lately. Nothing is sent. */
extras.get("/notifications", h(async (req, res) => {
  const u = req.user, day = today(), t0 = Date.parse(day);
  const alerts: { id: string; icon: string; tone: "over" | "warning" | "info"; title: string; body: string; go: string }[] = [];
  const s = await monthSummary(u, thisMonth());
  if (s.budget) {
    const left = s.budget - s.spent, days = Math.max(1, s.daysInMonth - s.daysElapsed);
    if (left < 0) alerts.push({ id: `budget-over:${s.month}`, icon: "pie", tone: "over", title: `${money(-left, s.currency)} over budget`, body: `You've spent ${money(s.spent, s.currency)} of ${money(s.budget, s.currency)} in ${monthName(s.month)}.`, go: "plan" });
    else if (s.pctUsed != null && s.pctUsed >= u.alert_threshold) alerts.push({ id: `budget-${u.alert_threshold}:${s.month}`, icon: "pie", tone: "warning", title: `${s.pctUsed}% of your budget used`, body: `${money(left, s.currency)} left for ${days} day${days === 1 ? "" : "s"}.`, go: "plan" });
    else if (s.projected != null && s.daysElapsed >= 8 && s.projected > s.budget * 1.05) alerts.push({ id: `budget-pace:${s.month}`, icon: "trend", tone: "warning", title: "Spending a bit fast", body: `At this rate you'll end ${monthName(s.month)} about ${money(s.projected - s.budget, s.currency)} over.`, go: "plan" });
  }
  const review = (await get<{ n: number }>("SELECT COUNT(*) n FROM transactions WHERE user_id = ? AND needs_review = 1", u.id))!.n;
  if (review) alerts.push({ id: `review:${review}`, icon: "question", tone: "warning", title: `${review} to check`, body: "Folio wasn't sure about the shop or the category.", go: "review" });
  for (const src of (await incomeSummary(u)).sources) for (const p of src.payments) {
    if (!p.expectedDate || p.outstandingMinor <= 0) continue;
    const n = Math.round((Date.parse(p.expectedDate) - t0) / DAY);
    if (n < -60 || n > 7) continue;
    alerts.push({ id: `income:${p.id}:${n < 0 ? "late" : "soon"}`, icon: "in", tone: n < 0 ? "warning" : "info", title: n < 0 ? `Still waiting on ${shortSource(src.name)}` : `${shortSource(src.name)} arrives ${when(p.expectedDate, day)}`,
      body: n < 0 ? `${money(p.outstandingMinor, src.currency)} was due on ${shortDate(p.expectedDate)}.` : `${money(p.outstandingMinor, src.currency)} expected.`, go: "income" });
  }
  for (const a of await all<any>("SELECT id, bank, name, due_day FROM accounts WHERE user_id = ? AND archived = 0 AND due_day IS NOT NULL", u.id)) {
    const due = nextDue(t0, a.due_day);
    if (due - t0 <= 7 * DAY) alerts.push({ id: `card-due:${a.id}:${iso(due)}`, icon: "card", tone: "warning", title: `${bankShort(a.bank) || a.name} bill due ${when(iso(due), day)}`, body: `Pay by ${shortDate(iso(due))} to avoid interest.`, go: "cards" });
  }
  for (const b of await billsDue(u.id, day, 3)) alerts.push({ id: `bill:${b.merchantKey}:${b.nextExpected}`, icon: "calendar", tone: "info", title: `${b.merchant} due ${when(b.nextExpected, day)}`, body: `${money(b.amountMinor, b.currency)} last time.`, go: "plan" });
  const rank = { over: 0, warning: 1, info: 2 };
  alerts.sort((a, b) => rank[a.tone] - rank[b.tone]);
  const fresh = await queryTransactions(u, { newOnly: "1" }, 30);
  // Older rows fill the list up to eight. What's new comes from its own query: a receipt typed in late is dated long ago.
  const older = fresh.length >= 8 ? [] : (await queryTransactions(u, {}, 40)).filter((t: any) => !fresh.some((x: any) => x.id === t.id));
  const recent = [...fresh, ...older].sort((a: any, b: any) => (a.createdAt < b.createdAt ? 1 : -1)).slice(0, Math.max(8, fresh.length));
  res.json({ alerts, recent, newCount: fresh.length });
}));
