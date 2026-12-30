/** Who pays what, while a bill is being shared: whole minor units, always adding up to the total. No drawing here. */
import { equalParts } from "../../shared/split.ts";

export interface Sharer { id: number; amt: number }
/** You, in every split. Friends carry their own ids, which start at 1. */
export const YOU = 0;

/** A round amount of about 1/250 of the bill, so sliding a bead lands on ¥50 or ₹5 and never on ¥4,213. */
export function stepFor(total: number) {
  const raw = Math.max(1, total / 250), ten = 10 ** Math.floor(Math.log10(raw));
  return [5, 2, 1].map((k) => k * ten).find((v) => v <= raw) ?? 1;
}

export class Shares<P extends Sharer> {
  inn: P[] = [];
  custom = false;
  readonly step: number;
  /** Amounts someone typed or slid: these stay when another is typed. */
  private kept = new Set<number>();
  constructor(readonly total: number) { this.step = stepFor(total); }

  has(p: P) { return this.inn.includes(p); }
  even() { equalParts(this.total, this.inn.length).forEach((n, i) => { this.inn[i].amt = n; }); this.custom = false; this.kept.clear(); }
  /** Puts amounts back as they were saved. */
  load(list: { p: P; amt: number }[], equal: boolean) { this.inn = list.map(({ p, amt }) => { p.amt = amt; return p; }); this.custom = !equal; }

  join(p: P, at = this.inn.length) {
    if (this.has(p)) return;
    this.inn.splice(at, 0, p);
    if (!this.custom) return this.even();
    const share = this.round(this.total / this.inn.length), sum = this.sum() - p.amt || 1;
    for (const q of this.inn) if (q !== p) q.amt = this.round((q.amt / sum) * (this.total - share));
    p.amt = 0; p.amt = this.total - this.sum();
    if (p.amt < 0) this.even();
  }
  leave(p: P) {
    const i = this.inn.indexOf(p); if (i < 0) return;
    this.inn.splice(i, 1); this.kept.delete(p.id);
    if (!this.custom || this.inn.length < 2) return this.even();
    const sum = this.sum() || 1;
    for (const q of this.inn) q.amt = this.round((q.amt / sum) * this.total);
    this.settle();
  }
  /** Slides the line between two people; their half and half is easy to find. True when it just landed there. */
  pair(p: P, q: P, v: number) {
    const both = p.amt + q.amt, fair = Math.round(both / 2);
    v = Math.min(both, this.round(Math.max(0, Math.min(v, both))));
    const snap = Math.abs(v - fair) < this.total * 0.011, hit = snap && p.amt !== fair;
    if (snap) v = fair;
    if (v !== p.amt) { p.amt = v; q.amt = both - v; this.kept.add(p.id); this.mark(); }
    return hit;
  }
  /** An amount typed for one person. The rest is shared by those nobody typed one for; with none left, by everyone else. */
  type(p: P, v: number) {
    p.amt = Math.max(0, Math.min(Math.round(v), this.total)); this.kept.add(p.id);
    let rest = this.inn.filter((q) => q !== p && !this.kept.has(q.id)), left = this.total - this.inn.filter((q) => !rest.includes(q)).reduce((n, q) => n + q.amt, 0);
    if (!rest.length || left < 0) { rest = this.inn.filter((q) => q !== p); left = this.total - p.amt; this.kept = new Set([p.id]); }
    equalParts(left, rest.length).forEach((n, i) => { rest[i].amt = n; });
    this.mark();
  }

  private sum() { return this.inn.reduce((n, p) => n + p.amt, 0); }
  private round(v: number) { return Math.round(v / this.step) * this.step; }
  /** What rounding left over goes to the biggest part. */
  private settle() { const big = this.inn.reduce((a, b) => (b.amt > a.amt ? b : a)); big.amt += this.total - this.sum(); }
  private mark() { const even = equalParts(this.total, this.inn.length); this.custom = this.inn.some((p, i) => p.amt !== even[i]); }
}
