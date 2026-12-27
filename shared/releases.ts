/**
 * What changed in Folio, newest first. Every change people would notice gets an entry, in the same push. It is all an update needs:
 *  - everyone who was here before it sees it once, the next time they open Folio (src/ui/WhatsNew.tsx). Whoever missed
 *    earlier ones sees all of them together, films and lines, never only the latest;
 *  - with two new things or more, whoever hasn't opened Folio by the next morning is told by notification.
 * A big new thing is a feature with a `film`, the short animation that shows it (FILMS in WhatsNew.tsx), and a `brief`, how a
 * notification says it. Everything else new is a line of text in `lines`. Fixes are said as what works now, in plain words.
 */
export type Film = "paste" | "card" | "safe";
export interface Feature { film: Film; title: string; line: string; brief: string }
export interface Release { id: string; at: string; features?: Feature[]; lines?: string[]; fixes: string[] }
export interface News { id: string; features: Feature[]; lines: string[]; fixes: string[] }

export const RELEASES: Release[] = [
  {
    id: "2026-12-27g", at: "2026-12-27T08:39:00.000Z",
    lines: ["Budget is a gold dial: what's left, and how much a day", "Activity starts with your month, a line for each day", "A payment shows the card you paid with", "Income says how much you kept", "Invest has a full-width chart, and a line for each share"],
    fixes: ["Bus payments show a bus, not a car"],
  },
  {
    id: "2026-12-27f", at: "2026-12-27T08:19:00.000Z",
    lines: ["Design your own card, in Cards", "Twelve ready-made designs to pick from", "Change the colour, foil and pattern"],
    fixes: [],
  },
  {
    id: "2026-12-27e", at: "2026-12-27T08:04:00.000Z",
    lines: ["All your cards are redrawn: engraved gold on black", "Each card's pattern comes from its last four digits", "Cards move a little, and tilt under your finger"],
    fixes: [],
  },
  {
    id: "2026-12-27d", at: "2026-12-27T07:47:00.000Z",
    lines: ["Adding a card is simpler", "Market watch is quicker to fill in", "Numbers roll as you type"],
    fixes: [],
  },
  {
    id: "2026-12-27c", at: "2026-12-27T07:38:00.000Z",
    lines: ["New holding is quicker to fill in", "So are your budget, goals and income"],
    fixes: ["The tick turns green when it's ready"],
  },
  {
    id: "2026-12-27b", at: "2026-12-27T07:00:00.000Z",
    lines: ["Menus and windows open smoothly", "The page behind goes dark", "Fast scrolling has a soft blur", "Every button looks the same", "Automation and Display are tidier"],
    fixes: ["Changing currency looks clean", "The sky returns after a statement"],
  },
  {
    id: "2026-12-27", at: "2026-12-27T06:00:00.000Z",
    features: [
      { film: "paste", title: "Paste it. It's saved.", line: "Copy a bank message, tap once, and there's nothing to type.", brief: "save a payment by pasting it" },
      { film: "card", title: "Tap to pay, see it here", line: "Apple Pay payments now land on your card.", brief: "see Apple Pay on your card" },
      { film: "safe", title: "What you can spend", line: "One number for today, with bills and savings already taken off.", brief: "know what's safe to spend" },
    ],
    fixes: ["Card payments no longer say Cash", "Payment times match where you paid", "Returned cheques aren't counted", "Folio updates by itself"],
  },
];

/** Everything this person hasn't seen yet, all updates together, and nothing from before they joined. */
export function newsFor(joined: string, seen: string | undefined, releases = RELEASES): News | null {
  const fresh = releases.filter((r) => r.at > joined && (!seen || r.id > seen));
  if (!fresh.length) return null;
  return { id: fresh[0].id, features: fresh.flatMap((r) => r.features ?? []), lines: [...new Set(fresh.flatMap((r) => r.lines ?? []))], fixes: [...new Set(fresh.flatMap((r) => r.fixes))] };
}
