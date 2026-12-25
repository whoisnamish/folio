/**
 * Real logos for the merchants Folio sees most, matched on the merchant's name, so a new
 * transaction from one of them gets its logo with nothing to set up. Files live in /public/logos:
 *  - "tile": a square brand tile with its own background (Simple Icons glyphs, CC0, coloured).
 *  - "plate": a full-colour logo on a transparent background, shown on a white plate.
 * Brand names and logos are trademarks of their owners, shown only to identify the merchant.
 * Order matters: the first match wins (Suica before JR, Uber Eats before Uber).
 */
export interface Logo { src: string; kind: "tile" | "plate" }

const LOGOS: [RegExp, string, Logo["kind"]][] = [
  [/7.?eleven|seven.?eleven|ｾﾌﾞﾝ|セブン/i, "seven-eleven.svg", "plate"],
  [/family\s?mart|ファミリーマート|ﾌｧﾐﾘｰﾏｰﾄ/i, "familymart.png", "tile"],
  [/max\s?valu|マックスバリュ|\baeon\b|イオン/i, "aeon.png", "tile"],
  [/v.?drug|valor|ブイドラッグ|バロー|ﾊﾞﾛｰ/i, "v-drug.png", "tile"],
  [/suica|スイカ/i, "suica.png", "tile"],
  [/amazon|ｱﾏｿﾞﾝ|アマゾン/i, "amazon.png", "tile"],
  [/don\s?quij?x?ote|donki|ドン・?キホーテ|ﾄﾞﾝｷ/i, "don-quijote.png", "plate"],
  [/lawson|ローソン|ﾛｰｿﾝ/i, "lawson.png", "tile"],
  [/mc\s?donald|マクドナルド/i, "mcdonalds.svg", "tile"],
  [/uniqlo|ユニクロ/i, "uniqlo.png", "tile"],
  [/^g\.? ?u\.?$|ジーユー/i, "gu.png", "tile"],
  [/nitori|ニトリ/i, "nitori.png", "tile"],
  [/ito.?yokado|ヨーカドー/i, "ito-yokado.png", "tile"],
  [/sushiro|スシロー/i, "sushiro.png", "plate"],
  [/\bshein\b/i, "shein.png", "tile"],
  [/starbucks|スターバックス/i, "starbucks.svg", "tile"],
  [/swiggy/i, "swiggy.svg", "tile"],
  [/zomato/i, "zomato.svg", "tile"],
  [/netflix/i, "netflix.svg", "tile"],
  [/spotify/i, "spotify.svg", "tile"],
  [/uber\s?eats/i, "ubereats.svg", "tile"],
  [/\buber\b/i, "uber.svg", "tile"],
  [/rakuten|楽天/i, "rakuten.svg", "tile"],
  [/\bikea\b/i, "ikea.svg", "tile"],
  [/youtube/i, "youtube.svg", "tile"],
  [/\bgoogle\b/i, "google.svg", "tile"],
  [/\bapple\b/i, "apple.svg", "tile"],
  [/\bclaude\b|anthropic/i, "claude.svg", "tile"],
  [/\bjr\b|jr east|jr west|ＪＲ/i, "jr.svg", "tile"],
];

/** Which logo files exist (set at build time from the list above; trimmed if a file is missing). */
const cache = new Map<string, Logo | null>();
export function logoFor(merchant: string | null | undefined): Logo | null {
  if (!merchant) return null;
  const hit = cache.get(merchant);
  if (hit !== undefined) return hit;
  const m = LOGOS.find(([re]) => re.test(merchant));
  const logo = m ? { src: `/logos/${m[1]}`, kind: m[2] } : null;
  cache.set(merchant, logo);
  return logo;
}
