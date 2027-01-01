/**
 * What changed in Folio, newest first. Every change people would notice gets an entry, in the same push. It is all an update needs:
 *  - everyone who was here before it sees it once, the next time they open Folio (src/ui/WhatsNew.tsx). Whoever missed
 *    earlier ones sees all of them together, films and lines, never only the latest;
 *  - with two new things or more, whoever hasn't opened Folio by the next morning is told by notification.
 * A big new thing is a feature with a `film`, the short animation that shows it (FILMS in WhatsNew.tsx), and a `brief`, how a
 * notification says it. Everything else new is a line of text in `lines`. Fixes are said as what works now, in plain words.
 */
export type Film = "paste" | "card" | "safe" | "budget" | "payment" | "income" | "activity" | "studio" | "start" | "settings" | "receipt" | "ahead" | "split" | "flip" | "month" | "monthcard";
export interface Feature { film: Film; title: string; line: string; brief: string }
export interface Release { id: string; at: string; features?: Feature[]; lines?: string[]; fixes: string[] }
export interface News { id: string; features: Feature[]; lines: string[]; fixes: string[] }

export const RELEASES: Release[] = [
  {
    id: "2027-01-01p", at: "2027-01-01T15:00:00.000Z",
    features: [{ film: "monthcard", title: "Your month, on a card", line: "When a new month starts, the last one arrives as a card that turns over to show how it went.", brief: "see how your month went on a card" }],
    lines: ["See any past month's card again: tap the month's name in Activity"],
    fixes: [],
  },
  {
    id: "2027-01-01m", at: "2027-01-01T15:00:00.000Z",
    features: [{ film: "month", title: "Where last month begins", line: "Activity now marks each month. Its name stays at the top while you scroll through it.", brief: "see where each month begins" }],
    fixes: [],
  },
  {
    id: "2027-01-01f", at: "2027-01-01T14:45:00.000Z",
    features: [{ film: "flip", title: "Turn your card over", line: "Tap a card on Home. It flips to its back, with your balance and latest payments below.", brief: "flip a card to see its back" }],
    lines: ["Add a card's expiry date, and choose the name on your cards, with the pencil"],
    fixes: [],
  },
  {
    id: "2026-12-30u", at: "2026-12-30T16:00:00.000Z",
    features: [{ film: "split", title: "Split with friends", line: "It's on Home. Pick a payment, drop your friends on the coin and send. Each slice comes back as gold once it's paid.", brief: "split a bill with your friends" }],
    fixes: [],
  },
  {
    id: "2026-12-30t", at: "2026-12-30T15:20:00.000Z",
    lines: ["Split with friends is on Home now, one tap away", "Tap +, type an amount and tap Split to share it straight away"],
    fixes: [],
  },
  {
    id: "2026-12-30s", at: "2026-12-30T12:20:00.000Z",
    lines: ["Your friend's link shows their part and how to pay you, with no account needed", "Friends shows who owes whom, also when a friend paid", "Share the rent once, and every month after is shared by itself", "Your budget counts only your own part"],
    fixes: [],
  },
  {
    id: "2026-12-30r", at: "2026-12-30T11:29:00.000Z",
    features: [{ film: "receipt", title: "Snap a receipt", line: "Tap +, then Receipt photo. Folio fills in the shop, date and total. The photo never leaves your phone.", brief: "add a payment from a photo of its receipt" }],
    fixes: [],
  },
  {
    id: "2026-12-30a", at: "2026-12-30T11:42:00.000Z",
    features: [{ film: "ahead", title: "Days ahead", line: "Your rent, bills and next pay, and the day money runs out. Tap Safe to spend.", brief: "see the days ahead" }],
    lines: ["Tap a day to see what you'd have left"],
    fixes: [],
  },
  {
    id: "2026-12-28a", at: "2026-12-28T16:20:00.000Z",
    fixes: ["Paste a message, and a few other buttons, no longer vanish when you use an ad blocker"],
  },
  {
    id: "2026-12-27l", at: "2026-12-27T10:40:00.000Z",
    features: [{ film: "settings", title: "Settings, redrawn", line: "Every page shows what it's for. Automation counts what it caught this month.", brief: "see the new settings pages" }],
    lines: ["Pick light or dark by its picture", "See every device you're signed in on"],
    fixes: ["Setting up automations is acted out on a phone, step by step"],
  },
  {
    id: "2026-12-27k", at: "2026-12-27T09:40:00.000Z",
    features: [{ film: "start", title: "A new way to start", line: "Friends who join pick what matters, and Folio sets itself up around it.", brief: "see the new way to start" }],
    fixes: [],
  },
  {
    id: "2026-12-27j", at: "2026-12-27T09:16:00.000Z",
    features: [{ film: "studio", title: "Card studio", line: "Make each card your own. It's in Settings.", brief: "design your cards in the Card studio" }],
    lines: ["18 ready-made card designs", "New patterns, textures, colours and foils", "Surprise me makes a card for you"],
    fixes: [],
  },
  {
    id: "2026-12-27i", at: "2026-12-27T09:07:00.000Z",
    features: [{ film: "activity", title: "Your month in logos", line: "Each day shows where you spent most. Tap a day to see it.", brief: "see your month as shop logos" }],
    lines: ["The pictures behind your pages move a little, and are soft behind the words"],
    fixes: [],
  },
  {
    id: "2026-12-27h", at: "2026-12-27T09:01:00.000Z",
    features: [
      { film: "payment", title: "Your card, on every payment", line: "Open a payment and see the card you paid with behind it.", brief: "see your card on every payment" },
      { film: "budget", title: "See what's left", line: "One number, one gold bar, and a picture for each kind of spending.", brief: "see your budget at a glance" },
      { film: "income", title: "Payday looks like payday", line: "What came in, where from, and how much of it you kept.", brief: "see how much you kept" },
    ],
    fixes: ["No more black circle on the light budget"],
  },
  {
    id: "2026-12-27g", at: "2026-12-27T08:39:00.000Z",
    lines: ["Invest has a full-width chart, and a line for each share"],
    fixes: ["Bus payments show a bus, not a car"],
  },
  {
    id: "2026-12-27f", at: "2026-12-27T08:19:00.000Z",
    lines: ["Change a card's colour, foil and pattern"],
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
