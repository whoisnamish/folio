/**
 * The wording of a message, remembered. Once a message Folio didn't know has been read, its wording is kept with holes where the
 * amount, the shop and the balance stood. The next message worded the same way is read from that, with nobody asked.
 */
export type SmartType = "expense" | "income" | "refund" | "transfer";
export interface Shape { re: string; holes: ("amount" | "shop" | "balance")[]; type: SmartType; currency: string; /** Someone has looked at a payment read this way and agreed. */ sure?: boolean }

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\\/]/g, "\\$&");
const HOLE = { amount: "(\\d[\\d.,]{0,19})", balance: "(\\d[\\d.,]{0,19})", shop: "(.{1,60}?)" };
/** What changes from one message to the next: dates, times, references, card tails. */
const CHANGES = /\d|^(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*[.,]?$|^(?:mon|tue|wed|thu|fri|sat|sun)[a-z]*[.,]?$|^[ap]m[.,]?$/i;

/** @returns null when the wording is too short to tell this message from any other. */
export function learnShape(text: string, r: { amount: string; shop?: string; balance?: string; type: SmartType; currency: string }): Shape | null {
  const spans: { at: number; end: number; hole: "amount" | "shop" | "balance" }[] = [];
  for (const hole of ["amount", "shop", "balance"] as const) {
    const v = r[hole]; if (!v) continue;
    // The first place it stands that nothing else has taken: a balance can equal the amount.
    for (let at = text.indexOf(v); at >= 0; at = text.indexOf(v, at + 1)) if (!spans.some((s) => at < s.end && at + v.length > s.at)) { spans.push({ at, end: at + v.length, hole }); break; }
  }
  if (!spans.some((s) => s.hole === "amount")) return null;
  spans.sort((a, b) => a.at - b.at);
  let re = "", from = 0, words = 0;
  const plain = (s: string) => s.split(/(\s+)/).map((t) => {
    if (!t) return "";
    if (/^\s+$/.test(t)) return "\\s+";
    if (CHANGES.test(t)) return "\\S{1,40}";
    words += (t.match(/[A-Za-z\u00c0-\u024f\u0400-\u04ff]{2,}/g)?.length ?? 0) + (t.match(/[^\x00-\u052f\p{P}\p{S}]/gu)?.length ?? 0) / 2;
    return esc(t);
  }).join("");
  for (const s of spans) { re += plain(text.slice(from, s.at)) + HOLE[s.hole]; from = s.end; }
  re += plain(text.slice(from));
  return words >= 3 ? { re: `^${re}$`, holes: spans.map((s) => s.hole), type: r.type, currency: r.currency } : null;
}

export function matchShape(text: string, s: Shape): { amount: string; shop?: string; balance?: string } | null {
  let m: RegExpMatchArray | null = null;
  try { m = text.match(new RegExp(s.re, "iu")) ?? null; } catch { try { m = text.match(new RegExp(s.re, "i")); } catch { return null; } }
  if (!m) return null;
  const out: Record<string, string> = {};
  s.holes.forEach((h, i) => { out[h] = m![i + 1].replace(/[.,]+$/, "").trim(); });
  return out.amount ? (out as { amount: string }) : null;
}
