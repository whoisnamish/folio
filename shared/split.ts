/** Sharing a payment out. Whole minor units only, and the parts always add up to the total. */

/** The same for everyone; what can't be shared evenly goes, one unit each, to the first ones (you, when you're in it). */
export function equalParts(total: number, people: number): number[] {
  if (people < 1) return [];
  const each = Math.floor(total / people), over = total - each * people;
  return Array.from({ length: people }, (_, i) => each + (i < over ? 1 : 0));
}

/** Last month's parts, for this month's total. What friends agreed to in money stays, and yours takes up the difference. */
export function carryParts(was: { friend: boolean; minor: number }[], total: number, equal: boolean): number[] {
  if (equal) return equalParts(total, was.length);
  const friends = was.reduce((n, p) => n + (p.friend ? p.minor : 0), 0), me = was.findIndex((p) => !p.friend);
  if (me >= 0 && friends <= total) return was.map((p, i) => (i === me ? total - friends : p.minor));
  const before = was.reduce((n, p) => n + p.minor, 0) || 1, out = was.map((p) => Math.floor((p.minor / before) * total));
  for (let left = total - out.reduce((a, b) => a + b, 0), i = 0; left > 0; left--, i = (i + 1) % out.length) out[i]++;
  return out;
}
