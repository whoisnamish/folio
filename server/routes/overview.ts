/**
 * Read-only figures for the dashboard charts (Money Flow, Spending, Monthly Overview, stat tiles).
 * Everything is summed from the person's own transactions and recorded income payments and shown in
 * their base currency: a rate they set wins, otherwise the live ECB reference rate. Nothing is written.
 */
import { Router } from "express";
import { all } from "../db.js";
import { h } from "./core.js";
import { rates, today } from "../services/summary.js";
import { liveRates } from "../services/fxlive.js";
import { convertMinor } from "../../shared/money.js";

export const overview = Router();

const monthKey = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;

overview.get("/overview", h(async (req, res) => {
  const u = req.user;
  const n = Math.max(3, Math.min(12, Number(req.query.months) || 7));
  const now = new Date(`${today()}T00:00:00`);
  const months = Array.from({ length: n }, (_, i) => monthKey(new Date(now.getFullYear(), now.getMonth() - (n - 1 - i), 1)));
  // Through the end of the current month, not "today": the server runs in UTC while people record
  // payments in their own time zone (a payment received on the 9th in Japan is still the 8th in UTC).
  const from = `${months[0]}-01`, last = months[months.length - 1];
  const to = `${last}-${String(new Date(Number(last.slice(0, 4)), Number(last.slice(5)), 0).getDate()).padStart(2, "0")}`;

  const own = await rates(u);
  const ccys = (await all<{ currency: string }>("SELECT DISTINCT currency FROM transactions WHERE user_id = ? UNION SELECT DISTINCT currency FROM income_sources WHERE user_id = ?", u.id, u.id)).map((r) => r.currency);
  const live = await liveRates(u.base_currency, ccys);
  let unconverted = 0;
  const toBase = (minor: number, ccy: string): number | null => {
    if (ccy === u.base_currency) return minor;
    const r = own[ccy] ?? (live.rates[ccy] ? 1 / live.rates[ccy] : null);
    if (r == null) { unconverted++; return null; }
    return convertMinor(minor, ccy, u.base_currency, r);
  };

  type M = { month: string; in: number; out: number; moved: number; byCategory: Record<string, number>; card: number; other: number; thirds: [number, number, number]; days: number };
  const data = new Map<string, M>(months.map((m) => [m, { month: m, in: 0, out: 0, moved: 0, byCategory: {}, card: 0, other: 0, thirds: [0, 0, 0], days: new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate() }]));
  const week = { in: 0, out: 0, from: new Date(now.getTime() - 6 * 864e5).toISOString().slice(0, 10) };
  // Per-day amounts for each row of the Money Flow chart: "in", "moved", or a category id.
  const points = new Map<string, number>();
  const point = (date: string, row: string, v: number) => { const k = `${date}|${row}`; points.set(k, (points.get(k) ?? 0) + v); };

  const tx = await all<any>(
    `SELECT t.date, t.type, t.amount_minor - t.shared_minor AS amount_minor, t.currency, t.category_id, t.income_payment_id, a.kind AS account_kind
       FROM transactions t LEFT JOIN accounts a ON a.id = t.account_id
      WHERE t.user_id = ? AND t.date >= ? AND t.date <= ?`, u.id, from, to);
  for (const t of tx) {
    const m = data.get(t.date.slice(0, 7)); if (!m) continue;
    const v = toBase(Number(t.amount_minor), t.currency); if (v == null) continue;
    if (t.type === "income" && t.income_payment_id) continue; // counted below, with the recorded income
    if (t.type === "income") { m.in += v; point(t.date, "in", v); if (t.date >= week.from) week.in += v; continue; }
    if (t.type === "transfer") { m.moved += v; point(t.date, "moved", v); continue; }
    const s = t.type === "refund" ? -v : v;
    m.out += s;
    if (t.date >= week.from) week.out += s;
    const k = String(t.category_id ?? "none");
    m.byCategory[k] = (m.byCategory[k] ?? 0) + s;
    point(t.date, k, s);
    if (t.account_kind === "card") m.card += s; else m.other += s;
    const day = Number(t.date.slice(8, 10));
    m.thirds[day <= 10 ? 0 : day <= 20 ? 1 : 2] += s;
  }
  // Scholarship, allowance and other income recorded under Plan → Income counts as money in.
  const pays = await all<any>(
    `SELECT p.received_minor, p.received_date, s.currency FROM income_payments p JOIN income_sources s ON s.id = p.source_id
      WHERE p.user_id = ? AND p.received_minor > 0 AND p.received_date >= ? AND p.received_date <= ?`, u.id, from, to);
  for (const p of pays) {
    const m = data.get(p.received_date.slice(0, 7)); if (!m) continue;
    const v = toBase(Number(p.received_minor), p.currency); if (v == null) continue;
    m.in += v; point(p.received_date, "in", v); if (p.received_date >= week.from) week.in += v;
  }

  // Income still owed (scholarship instalments, allowances) by its expected date, for "expected" markers.
  const owed = await all<any>(
    `SELECT p.expected_date, p.expected_minor - p.received_minor AS left_minor, s.currency, s.name, s.kind FROM income_payments p JOIN income_sources s ON s.id = p.source_id
      WHERE p.user_id = ? AND p.expected_date >= ? AND p.expected_minor > p.received_minor ORDER BY p.expected_date`, u.id, from);
  const expected: { date: string; v: number; name: string; kind: string }[] = [];
  for (const o of owed) { const v = toBase(Number(o.left_minor), o.currency); if (v != null && data.has(o.expected_date.slice(0, 7))) expected.push({ date: o.expected_date, v, name: o.name, kind: o.kind }); }
  const cats = await all<any>("SELECT id, name, icon, slot FROM categories WHERE user_id = ?", u.id);
  res.json({
    currency: u.base_currency, months: [...data.values()], week: { in: week.in, out: week.out, net: week.in - week.out },
    categories: cats.map((c) => ({ id: String(c.id), name: c.name, icon: c.icon, slot: c.slot })),
    points: [...points].filter(([, v]) => v > 0).map(([k, v]) => { const [date, row] = k.split("|"); return { date, row, v }; }),
    expected, unconverted, rateDate: live.date,
  });
}));
