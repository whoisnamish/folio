import { MerchantLogo } from "./MerchantLogo.tsx";

/**
 * A recognisable mark for a merchant: brand colours and a short wordmark for the shops Folio knows,
 * otherwise a monogram in a colour derived from the name (the same merchant always gets the same one).
 * Drawn, not logo images, so they stay sharp and load instantly.
 */
const BRANDS: [RegExp, { bg: string; fg: string; text: string; stripe?: string }][] = [
  [/7.?eleven|seven/i, { bg: "#ffffff", fg: "#008163", text: "7", stripe: "linear-gradient(180deg,#f58220 0 33%,#ee1c25 33% 66%,#008163 66%)" }],
  [/uniqlo/i, { bg: "#ff0000", fg: "#fff", text: "UQ" }],
  [/lawson/i, { bg: "#0068b7", fg: "#fff", text: "L" }],
  [/family\s?mart/i, { bg: "#ffffff", fg: "#00a040", text: "FM", stripe: "linear-gradient(180deg,#0076c0 0 50%,#00a040 50%)" }],
  [/starbucks/i, { bg: "#00704a", fg: "#fff", text: "★" }],
  [/sushiro/i, { bg: "#e60012", fg: "#fff", text: "鮨" }],
  [/mcdonald/i, { bg: "#da291c", fg: "#ffc72c", text: "M" }],
  [/don\s?quijote|donki/i, { bg: "#ffe200", fg: "#e60012", text: "ド" }],
  [/maxvalu/i, { bg: "#e4007f", fg: "#fff", text: "MV" }],
  [/aeon/i, { bg: "#b5007f", fg: "#fff", text: "Æ" }],
  [/amazon/i, { bg: "#232f3e", fg: "#ff9900", text: "a" }],
  [/suica|jr\b|jr east/i, { bg: "#00a650", fg: "#fff", text: "S" }],
  [/apple/i, { bg: "#111", fg: "#fff", text: "" }],
  [/spotify/i, { bg: "#1ed760", fg: "#000", text: "♫" }],
  [/netflix/i, { bg: "#000", fg: "#e50914", text: "N" }],
  [/uber/i, { bg: "#000", fg: "#fff", text: "U" }],
  [/daiso/i, { bg: "#e5007f", fg: "#fff", text: "D" }],
  [/matsukiyo|matsumoto/i, { bg: "#ffe100", fg: "#004ea2", text: "MK" }],
];
const PALETTE = ["#3d7fd6", "#e8743b", "#2fae7a", "#7a66d9", "#e05570", "#0f8a8a", "#c98a1a", "#5867c4"];
const hash = (s: string) => [...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7);

export function MerchantMark({ name, size = 42 }: { name: string; size?: number }) {
  return <MerchantLogo merchant={name} className="mmark-logo" fallback={<DrawnMark name={name} size={size} />} />;
}

function DrawnMark({ name, size }: { name: string; size: number }) {
  const brand = BRANDS.find(([re]) => re.test(name))?.[1];
  const words = name.replace(/[^\p{L}\p{N} ]/gu, " ").trim().split(/\s+/).filter(Boolean);
  const mono = (words.length > 1 ? words[0][0] + words[1][0] : (words[0] ?? "?").slice(0, 2)).toUpperCase();
  const bg = brand?.bg ?? PALETTE[hash(name) % PALETTE.length];
  return (
    <span className="mmark" aria-hidden="true" style={{ width: size, height: size, background: bg, color: brand?.fg ?? "#fff", fontSize: size * (((brand?.text ?? mono).length > 1) ? 0.34 : 0.44) }}>
      {brand?.stripe && <i style={{ background: brand.stripe }} />}
      <b>{brand?.text ?? mono}</b>
    </span>
  );
}
