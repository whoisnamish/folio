/**
 * What changed in Folio, newest first. Adding an entry here is all an update needs:
 *  - everyone who was here before it sees it once, the next time they open Folio (src/ui/WhatsNew.tsx);
 *  - with two new things or more, whoever hasn't opened Folio by the next morning is told by notification.
 * `film` is the short animation that shows it (FILMS in WhatsNew.tsx). `brief` is how a notification says it.
 * Fixes are said as what works now, in plain words. Small updates wait and are shown with the next new thing.
 */
export type Film = "paste" | "card" | "safe";
export interface Feature { film: Film; title: string; line: string; brief: string }
export interface Release { id: string; at: string; features: Feature[]; fixes: string[] }
export interface News { id: string; features: Feature[]; fixes: string[] }

export const RELEASES: Release[] = [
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

/** What this person hasn't seen yet: nothing from before they joined, and nothing until there is something new to show. */
export function newsFor(joined: string, seen: string | undefined, releases = RELEASES): News | null {
  const fresh = releases.filter((r) => r.at > joined && (!seen || r.id > seen));
  const features = fresh.flatMap((r) => r.features).slice(0, 3);
  return features.length ? { id: fresh[0].id, features, fixes: [...new Set(fresh.flatMap((r) => r.fixes))].slice(0, 5) } : null;
}
