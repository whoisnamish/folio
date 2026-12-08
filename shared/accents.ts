/**
 * Accent colours. Each recolours the whole app: buttons, selection, highlights, the Folio mark's
 * gradient and the home-screen icon. Colours are Apple's system palette; every accent has a light-mode
 * value dark enough for text on white and a dark-mode value bright enough on black (WCAG AA), each with
 * the text colour that reads on top of it.
 */
export interface Accent {
  key: string;
  name: string;
  /** The mark's gradient, bottom-left to top-right. */
  stops: [string, string, string];
  light: string; onLight: string;
  dark: string; onDark: string;
}

export const ACCENTS: Accent[] = [
  { key: "teal", name: "Teal", stops: ["#b8f5df", "#3cc9a4", "#0e6b63"], light: "#0f6b62", onLight: "#ffffff", dark: "#7be3c6", onDark: "#00261f" },
  { key: "folio", name: "Folio", stops: ["#19c37d", "#20b7c9", "#6c7bff"], light: "#0a7d5a", onLight: "#ffffff", dark: "#3ad07f", onDark: "#04210f" },
  { key: "ocean", name: "Ocean", stops: ["#64d2ff", "#0a84ff", "#5e5ce6"], light: "#0062cc", onLight: "#ffffff", dark: "#409cff", onDark: "#00132b" },
  { key: "violet", name: "Violet", stops: ["#e0a8ff", "#bf5af2", "#5e5ce6"], light: "#8944ab", onLight: "#ffffff", dark: "#c38bff", onDark: "#1f0636" },
  { key: "rose", name: "Rose", stops: ["#ffa8c8", "#ff375f", "#bf5af2"], light: "#c4153f", onLight: "#ffffff", dark: "#ff6482", onDark: "#33000f" },
  { key: "sunset", name: "Sunset", stops: ["#ffd60a", "#ff9f0a", "#ff453a"], light: "#b25000", onLight: "#ffffff", dark: "#ffab3d", onDark: "#2e1600" },
  { key: "mint", name: "Mint", stops: ["#a3f0c2", "#00c7be", "#30b0c7"], light: "#00736d", onLight: "#ffffff", dark: "#3fd9cf", onDark: "#00201e" },
  { key: "lime", name: "Lime", stops: ["#e4f56b", "#a6e22e", "#34c759"], light: "#3c7a00", onLight: "#ffffff", dark: "#b2ec4b", onDark: "#142400" },
  { key: "graphite", name: "Graphite", stops: ["#ffffff", "#c7c7cc", "#8e8e93"], light: "#3a3a3c", onLight: "#ffffff", dark: "#e5e5ea", onDark: "#000000" },
];
export const DEFAULT_ACCENT = "teal";
export const accentOf = (key: string | null | undefined) => ACCENTS.find((a) => a.key === key) ?? ACCENTS[0];

/** The app icon: the white starburst on the warm-to-cool gradient tile (rounded corners for favicons only). */
export function iconSvg(_a: Accent, rounded = true): string {
  const rays = ["M18.9 19.8L39.9 42.4L50 29.8V5.5", "M81.1 80.2L60.1 57.6L50 70.2V94.5", "M60.9 34.5L82.8 17.7", "M63.9 50H97", "M3 50H36.6", "M17.7 81.5L39.9 63.4"];
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 512 512">
  <defs>
    <linearGradient id="c" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stop-color="#ff8a3d"/><stop offset="0.5" stop-color="#e97a7a"/><stop offset="1" stop-color="#8fb0dc"/></linearGradient>
    <radialGradient id="b" cx="0.75" cy="1" r="0.8"><stop offset="0" stop-color="#7fa7d8"/><stop offset="0.6" stop-color="#a68fc0" stop-opacity=".7"/><stop offset="1" stop-color="#a68fc0" stop-opacity="0"/></radialGradient>
    <radialGradient id="a" cx="0.15" cy="0.1" r="0.9"><stop offset="0" stop-color="#ff9a3c"/><stop offset="0.55" stop-color="#f0745a" stop-opacity=".9"/><stop offset="1" stop-color="#f0745a" stop-opacity="0"/></radialGradient>
  </defs>
  <rect width="512" height="512"${rounded ? ' rx="114"' : ""} fill="url(#c)"/>
  <rect width="512" height="512"${rounded ? ' rx="114"' : ""} fill="url(#b)"/>
  <rect width="512" height="512"${rounded ? ' rx="114"' : ""} fill="url(#a)"/>
  <g transform="translate(118 118) scale(2.76)" fill="none" stroke="#fff" stroke-width="10" stroke-linecap="round" stroke-linejoin="round">
    ${rays.map((d) => `<path d="${d}"/>`).join("")}
  </g>
</svg>`;
}

/** The web app manifest for an accent: its icon set and colours, so an installed Folio carries the chosen icon. */
export function manifestFor(a: Accent) {
  return {
    name: "Folio", short_name: "Folio", description: "Personal finance and investments",
    start_url: "/", display: "standalone", background_color: "#a8d1ee", theme_color: "#a8d1ee",
    icons: [
      { src: `/icons/${a.key}.svg`, sizes: "any", type: "image/svg+xml", purpose: "any" },
      { src: `/icons/${a.key}-192.png`, sizes: "192x192", type: "image/png", purpose: "any" },
      { src: `/icons/${a.key}-512.png`, sizes: "512x512", type: "image/png", purpose: "any" },
      { src: `/icons/${a.key}-maskable-512.png`, sizes: "512x512", type: "image/png", purpose: "maskable" },
    ],
    share_target: { action: "/", method: "GET", params: { text: "share_text", title: "share_title" } },
  };
}

/**
 * CSS for every accent, keyed on <html data-accent>. Light values by default; dark values when the
 * system is dark (unless Folio is forced light) or Folio is forced dark. More specific than the base
 * theme rules, so it wins regardless of order.
 */
export function accentCss(): string {
  return ACCENTS.map((a) => {
    const sel = `:root[data-accent="${a.key}"]`;
    const soft = (hex: string, alpha: number) => `color-mix(in srgb, ${hex} ${alpha}%, transparent)`;
    const light = `--g1:${a.stops[0]};--g2:${a.stops[1]};--g3:${a.stops[2]};--accent:${a.light};--on-accent:${a.onLight};--accent-soft:${soft(a.light, 12)};`;
    const dark = `--accent:${a.dark};--on-accent:${a.onDark};--accent-soft:${soft(a.dark, 16)};`;
    return `${sel}{${light}}@media (prefers-color-scheme: dark){${sel}:not([data-theme="light"]){${dark}}}${sel}[data-theme="dark"]{${dark}}`;
  }).join("\n");
}
