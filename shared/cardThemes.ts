/**
 * How a card looks. A new card is black with a gold rosette, its pattern drawn from its last four digits, so no two are the
 * same. In the Card studio people pick another one: that's kept in the account's `theme` as "waves+glow/plum/rose/8063":
 * the engraved lines, what is pressed into the card, the colour, the foil, and the number the pattern is drawn from.
 */
export const LINES = ["rosette", "rays", "scales", "orbit", "waves", "contours", "weave", "petals", "dots"] as const;
export const PRESSES = ["logo", "glow", "dunes", "folds", "ripple", "facets"] as const;
/** Hue, saturation, lightness; and how the colour shows in a chart, where a near-black or cream one wouldn't. */
export const COLOURS: Record<string, { hsl: [number, number, number]; dot?: string }> = {
  ink: { hsl: [220, 14, 8] }, navy: { hsl: [222, 52, 17], dot: "#4a6fb5" }, forest: { hsl: [158, 46, 14], dot: "#2f8a68" }, plum: { hsl: [300, 34, 18], dot: "#8d5a96" },
  wine: { hsl: [342, 60, 20], dot: "#a63a5a" }, clay: { hsl: [16, 62, 29], dot: "#b8622f" }, sand: { hsl: [38, 40, 80], dot: "#d8c295" }, bone: { hsl: [45, 18, 91], dot: "#c9c4b4" },
  slate: { hsl: [214, 14, 24], dot: "#7d8998" }, teal: { hsl: [186, 58, 16], dot: "#2f8f9b" }, blush: { hsl: [350, 42, 86], dot: "#dfaab4" }, mist: { hsl: [208, 34, 85], dot: "#a9c2d8" },
};
/** Each foil twice: on a dark card and, deeper, on a pale one. */
export const FOILS: Record<string, [string[], string[]]> = {
  gold: [["#a67c33", "#ffe7ab"], ["#7d5a1c", "#c79a45"]], silver: [["#7f8890", "#eef2f5"], ["#5d646b", "#a9b0b6"]], rose: [["#a9685c", "#ffd6c9"], ["#8a4a3e", "#cf8d7e"]],
  pearl: [["#8fb7ff", "#ffc2ea", "#fff3b8", "#a8ffe0", "#b6b0ff"], ["#4d74c4", "#b9569a", "#a98524", "#2f9474", "#6a5fc0"]],
  copper: [["#8f4a26", "#ffc08f"], ["#7c3b1a", "#c8794a"]], ice: [["#5f8fb0", "#e2f6ff"], ["#3f6f92", "#8db9d4"]],
};
export interface CardLook { lines: (typeof LINES)[number] | null; press: (typeof PRESSES)[number] | null; colour: string; foil: string; /** The number its pattern is drawn from; without one, the last four digits. */ seed?: number }

export const DEFAULT_THEME = "graphite";
const NAMED: Record<string, CardLook> = {
  graphite: { lines: "rosette", press: null, colour: "ink", foil: "gold" },
  "icici-student": { lines: "rosette", press: null, colour: "ink", foil: "gold", seed: 8063 },
  "axis-privilege": { lines: "rays", press: "logo", colour: "sand", foil: "silver", seed: 4210 + 9 * 977 },
  "cash-scales": { lines: "scales", press: null, colour: "ink", foil: "pearl", seed: 1967 + 11 * 977 },
  "suica-orbit": { lines: "orbit", press: "glow", colour: "forest", foil: "pearl", seed: 1967 + 12 * 977 },
};
const read = (theme: string): CardLook | null => {
  if (Object.hasOwn(NAMED, theme)) return NAMED[theme];
  const m = /^([a-z]*)\+([a-z]*)\/([a-z]+)\/([a-z]+)\/(\d{1,7})$/.exec(theme);
  if (!m || !Object.hasOwn(COLOURS, m[3]) || !Object.hasOwn(FOILS, m[4])) return null;
  if ((m[1] && !LINES.includes(m[1] as any)) || (m[2] && !PRESSES.includes(m[2] as any))) return null;
  return { lines: (m[1] || null) as CardLook["lines"], press: (m[2] || null) as CardLook["press"], colour: m[3], foil: m[4], seed: Number(m[5]) };
};
export const isTheme = (theme: unknown): theme is string => typeof theme === "string" && read(theme) != null;
/** An older theme that no longer exists is drawn as the standard card. */
export const cardLook = (theme: string | null | undefined): CardLook => read(theme ?? "") ?? NAMED[DEFAULT_THEME];
export const themeOf = (l: CardLook, seed: number) => `${l.lines ?? ""}+${l.press ?? ""}/${l.colour}/${l.foil}/${seed}`;
export const patternSeed = (l: CardLook, last4: string | null | undefined) => l.seed ?? (Number(last4) || 5527);
export const isPale = (l: CardLook) => COLOURS[l.colour].hsl[2] > 60;

/** Ready-made cards, the first being the one everybody starts with. */
export const PRESETS: { name: string; look: CardLook }[] = ([
  ["Rosette", "rosette", null, "ink", "gold"], ["Dunes", "contours", "dunes", "wine", "gold"], ["Orbit", "orbit", "glow", "forest", "pearl"], ["Sunset", "waves", "glow", "clay", "rose"],
  ["Rays", "rays", null, "wine", "rose"], ["Scales", "scales", null, "navy", "gold"], ["Silk", "weave", null, "plum", "pearl"], ["Folds", null, "folds", "navy", "silver"],
  ["Forest", "rays", "folds", "forest", "gold"], ["Map", "contours", null, "bone", "gold"], ["Sand", null, "dunes", "clay", "gold"], ["Ripple", null, "ripple", "bone", "silver"],
  ["Bloom", "petals", null, "blush", "copper"], ["Night", "dots", "glow", "navy", "ice"], ["Lagoon", "waves", "dunes", "teal", "ice"], ["Gem", null, "facets", "plum", "gold"], ["Copper", "petals", "facets", "slate", "copper"], ["Plain", null, null, "slate", "silver"],
] as const).map(([name, lines, press, colour, foil]) => ({ name, look: { lines, press, colour, foil } }));
