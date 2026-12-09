/** Painting for the halftone sky (see Sky.tsx). */
// ---------- periodic value noise ----------
function hash(x: number, y: number, seed: number) {
  let h = (x * 374761393 + y * 668265263 + seed * 2147483647) | 0;
  h = Math.imul(h ^ (h >>> 13), 1274126177);
  return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
}
const fade = (t: number) => t * t * (3 - 2 * t);
/** Value noise at (x, y) in lattice units, wrapping every `px` cells horizontally. */
function vnoise(x: number, y: number, px: number, seed: number) {
  const x0 = Math.floor(x), y0 = Math.floor(y), fx = fade(x - x0), fy = fade(y - y0);
  const xa = ((x0 % px) + px) % px, xb = (xa + 1) % px;
  const a = hash(xa, y0, seed), b = hash(xb, y0, seed), c = hash(xa, y0 + 1, seed), d = hash(xb, y0 + 1, seed);
  return a + (b - a) * fx + (c - a) * fy + (a - b - c + d) * fx * fy;
}
/** Fractal noise over u in [0, 1) (wraps) and v (any). */
function fbm(u: number, v: number, cells: number, seed: number) {
  let sum = 0, amp = 0.55, norm = 0, f = 1;
  for (let o = 0; o < 5; o++) {
    const p = cells * f;
    sum += amp * vnoise(u * p, v * p, p, seed + o * 17);
    norm += amp; amp *= 0.5; f *= 2;
  }
  return sum / norm;
}
const smooth = (a: number, b: number, x: number) => { const t = Math.min(1, Math.max(0, (x - a) / (b - a))); return t * t * (3 - 2 * t); };

export type Mode = "day" | "night";
export const PALETTE = {
  day: { top: "#3b72a6", mid: "#5489bb", low: "#93b9d8", dot: [255, 255, 255], shade: [205, 220, 236], alpha: 0.9 },
  night: { top: "#03070f", mid: "#0a1426", low: "#18284a", dot: [168, 182, 210], shade: [96, 110, 140], alpha: 0.62 },
} as const;

/** Paints one seamless tile of halftone clouds (w × h CSS px) into ctx at x offset ox. */
export function paintTile(ctx: CanvasRenderingContext2D, ox: number, w: number, h: number, mode: Mode) {
  const p = PALETTE[mode];
  const step = Math.max(8, Math.min(12, h / 78));
  const cols = Math.round(w / step), gap = w / cols, rows = Math.ceil(h / gap) + 1;
  const aspect = h / w;
  for (let j = 0; j < rows; j++) {
    const y = j * gap, v = (y / h) * aspect;
    // Where clouds form: a thin wispy band at the top, the heavy bank across the middle, scattered puffs low down.
    const band = 0.35 * Math.exp(-(((y / h) - 0.16) ** 2) / 0.01) + Math.exp(-(((y / h) - 0.42) ** 2) / 0.035) + 0.85 * Math.exp(-(((y / h) - 0.82) ** 2) / 0.025);
    for (let i = 0; i < cols; i++) {
      const u = i / cols;
      // Spread the noise out (fractal noise bunches up around 0.5), then carve clouds out of it.
      const raw = fbm(u, v + 3.1, 4, mode === "day" ? 11 : 23);
      const n = 0.5 + (raw - 0.5) * 2.4;
      // Keep the strip under page titles light, so white headings stay readable.
      const top = 0.55 + 0.45 * smooth(0.03, 0.2, y / h);
      const d = smooth(0.42, 0.86, n * (0.7 + 0.42 * band) * top);
      if (d < 0.05) continue;
      // Light from above: where density falls off below a dot, it's lit; the undersides go blue-grey.
      const below = 0.5 + (fbm(u, v + 0.018 + 3.1, 4, mode === "day" ? 11 : 23) - 0.5) * 2.4;
      const lit = Math.min(1, Math.max(0, 0.55 + (n - below) * 4 + d * 0.35));
      const c = p.shade.map((s, k) => Math.round(s + (p.dot[k] - s) * lit));
      const r = gap * (0.12 + 0.36 * Math.pow(d, 0.75));
      ctx.fillStyle = `rgba(${c[0]},${c[1]},${c[2]},${(0.4 + 0.6 * d) * p.alpha})`;
      ctx.beginPath(); ctx.arc(ox + i * gap + gap / 2, y, r, 0, Math.PI * 2); ctx.fill();
    }
  }
}

/** Halftone moon with craters and a soft glow, as a data URL. */
export function moonUrl(size: number) {
  const c = document.createElement("canvas"), dpr = Math.min(2, window.devicePixelRatio || 1);
  c.width = c.height = size * dpr;
  const g = c.getContext("2d")!; g.scale(dpr, dpr);
  const cx = size / 2, R = size * 0.2, step = Math.max(4, size / 52);
  const glow = g.createRadialGradient(cx, cx, R * 0.8, cx, cx, size / 2);
  glow.addColorStop(0, "rgba(220,228,245,0.28)"); glow.addColorStop(1, "rgba(220,228,245,0)");
  g.fillStyle = glow; g.fillRect(0, 0, size, size);
  const craters = [[-0.3, -0.25, 0.22], [0.28, 0.1, 0.18], [-0.05, 0.38, 0.14], [0.35, -0.38, 0.1], [-0.45, 0.2, 0.09]];
  for (let y = cx - R; y <= cx + R; y += step) for (let x = cx - R; x <= cx + R; x += step) {
    const dx = (x - cx) / R, dy = (y - cx) / R, rr = dx * dx + dy * dy;
    if (rr > 1) continue;
    let k = 1 - 0.35 * rr; // limb darkening
    for (const [ax, ay, ar] of craters) { const q = ((dx - ax) ** 2 + (dy - ay) ** 2) / (ar * ar); if (q < 1) k -= 0.35 * (1 - q); }
    g.fillStyle = `rgba(240,244,252,${0.55 + 0.45 * k})`;
    g.beginPath(); g.arc(x, y, step * (0.22 + 0.3 * Math.max(0.2, k)), 0, Math.PI * 2); g.fill();
  }
  return c.toDataURL();
}

