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

export interface PayWay { kind: "link" | "upi" | "note"; /** What to copy: an ID, or a line of words. */ text: string; url?: string; /** Where the link goes, for its button. */ to?: string }
/** What someone wrote under "How friends pay you", as something a friend can use: a link, a UPI ID, or words to copy. */
export function payWay(payTo: string | null | undefined, major: string, currency: string, owner: string): PayWay | null {
  const text = (payTo ?? "").trim(); if (!text) return null;
  const link = text.match(/https:\/\/[^\s<>"']+/i)?.[0];
  if (link) try { return { kind: "link", text: link, url: new URL(link).href, to: new URL(link).hostname.replace(/^(www|qr|pay)\./, "") }; } catch { /* words, then */ }
  const upi = currency === "INR" ? text.match(/(?:^|[\s:])([\w.-]{2,}@[a-z][a-z0-9]+)(?=$|[\s,;])/i)?.[1] : undefined; // no dot after the @: an email address isn't one
  if (upi) return { kind: "upi", text: upi, url: `upi://pay?pa=${encodeURIComponent(upi)}&pn=${encodeURIComponent(owner)}&am=${major}&cu=INR` };
  return { kind: "note", text };
}
