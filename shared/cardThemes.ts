/**
 * How a card looks. Every new card is black with a gold rosette; the pattern comes from its last four digits, so no two
 * are the same. The others are hand-picked looks, each with its own fixed pattern (`seed`).
 */
export interface CardLook { lines: "rosette" | "rays" | "scales" | "orbit"; press?: "logo" | "glow"; colour: [h: number, s: number, l: number]; foil: string[]; seed?: number; /** The colour it's known by in charts. */ dot?: string }
const GOLD = ["#a67c33", "#ffe7ab"], DARK_SILVER = ["#5d646b", "#a9b0b6"], PEARL = ["#8fb7ff", "#ffc2ea", "#fff3b8", "#a8ffe0", "#b6b0ff"];
const INK: CardLook["colour"] = [220, 14, 8];

export const DEFAULT_THEME = "graphite";
export const CARD_LOOKS: Record<string, CardLook> = {
  graphite: { lines: "rosette", colour: INK, foil: GOLD },
  "icici-student": { lines: "rosette", colour: INK, foil: GOLD, seed: 8063, dot: "#c9a45c" },
  "axis-privilege": { lines: "rays", press: "logo", colour: [38, 40, 80], foil: DARK_SILVER, seed: 4210 + 9 * 977, dot: "#d8c295" },
  "cash-scales": { lines: "scales", colour: INK, foil: PEARL, seed: 1967 + 11 * 977, dot: "#9db7f0" },
  "suica-orbit": { lines: "orbit", press: "glow", colour: [158, 46, 14], foil: PEARL, seed: 1967 + 12 * 977, dot: "#2f8a68" },
};
export const cardLook = (theme: string | null | undefined): CardLook => CARD_LOOKS[theme ?? ""] ?? CARD_LOOKS[DEFAULT_THEME];
