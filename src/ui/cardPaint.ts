/** Draws a card's picture: the matte card, what is pressed into it, and the engraved foil lines. Runs in a worker, so it never holds up the screen. */
import { COLOURS, FOILS, isPale, type CardLook } from "../../shared/cardThemes.ts";
import { AXIS, ICICI } from "./cardMarks.ts";

const W = 1000, H = 631, TAU = Math.PI * 2;
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
type Surface = OffscreenCanvas | HTMLCanvasElement;
export interface PaintJob { look: CardLook; /** Whose logo to press in. */ mark?: "axis" | "icici"; seed: number; width: number; /** Each depth of line on its own, in two lights, so they can shift and shimmer. */ layers: boolean }
/** An engraved line: how deep it sits (0 far to 2 near), how strong, how wide. `cut` clears what is under it first. */
interface Line { path: Path2D; depth: number; alpha: number; width: number; cut?: boolean }

const random = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${Math.max(0, Math.min(100, l))}%, ${a})`;

const loop = (n: number, at: (u: number) => [number, number]) => { const p = new Path2D(); for (let i = 0; i <= n; i++) p.lineTo(...at(i / n)); return p; };
const DRAW: Record<NonNullable<CardLook["lines"]>, (r: () => number) => Line[]> = {
  rosette(r) {
    const k = 3 + Math.floor(r() * 8), k2 = k * 2 + 1 + Math.floor(r() * 4), X = W * (0.62 + r() * 0.2), Y = H * (0.3 + r() * 0.4), m = 0.07 + r() * 0.2, t = 1.2 + r() * 2.2;
    return Array.from({ length: 46 }, (_, i) => ({ depth: i < 14 ? 2 : i < 29 ? 1 : 0, alpha: 1 - i * 0.014, width: 1.7, path: loop(540, (v) => {
      const u = v * TAU, q = (24 + i * 13.5) * (1 + m * Math.sin(k * u + i * t * 0.05) + m * 0.42 * Math.sin(k2 * u - i * 0.09));
      return [X + q * Math.cos(u), Y + q * Math.sin(u)];
    }) }));
  },
  rays(r) {
    const X = W * (0.6 + r() * 0.35), Y = H * (r() > 0.5 ? 1.06 : -0.06), n = 150, k = 4 + Math.floor(r() * 9), k2 = k * 2 + 3, out: Line[] = [];
    for (let z = 0; z < 3; z++) {
      const path = new Path2D();
      for (let i = z; i < n; i += 3) {
        const u = (i / n) * TAU, a = 95 + 42 * Math.sin(u * k) + z * 24, b = 430 + 120 * Math.sin(u * k + 1) + 80 * Math.sin(u * k2) + z * 170;
        path.moveTo(X + a * Math.cos(u), Y + a * Math.sin(u)); path.lineTo(X + b * Math.cos(u), Y + b * Math.sin(u));
      }
      out.push({ path, depth: 2 - z, alpha: 0.95, width: 2 });
    }
    for (let i = 0; i < 5; i++) { const path = new Path2D(); path.arc(X, Y, 18 + i * 9, 0, TAU); out.push({ path, depth: 2, alpha: 0.9, width: 1.8 }); }
    return out;
  },
  orbit(r) {
    const X = W * (0.62 + r() * 0.16), Y = H * (0.4 + r() * 0.2), a = 330 + r() * 170, b = 70 + r() * 130, n = 48 + Math.floor(r() * 26);
    return Array.from({ length: n }, (_, i) => { const path = new Path2D(); path.ellipse(X, Y, a, b, (i / n) * Math.PI, 0, TAU); return { path, depth: i % 3, alpha: 0.8, width: 1.35 }; });
  },
  scales(r) {
    const R = 74 + r() * 46, n = 4 + Math.floor(r() * 3), out: Line[] = [];
    for (let y = -R * 0.2, j = 0; y < H + R * 1.6; y += R * 0.5, j++) for (let x = (j % 2) * R - R; x < W + R * 2; x += R * 2) {
      const under = new Path2D(); under.arc(x, y, R, 0, TAU); out.push({ path: under, depth: 1, alpha: 1, width: 0, cut: true });
      const path = new Path2D(); for (let i = 0; i < n; i++) { const q = R * (1 - i / n); path.moveTo(x + q, y); path.arc(x, y, q, 0, TAU); }
      out.push({ path, depth: 1, alpha: 0.9, width: 1.9 });
    }
    return out;
  },
  waves(r) {
    const f = 0.004 + r() * 0.004, g = 0.009 + r() * 0.006, A = 40 + r() * 50, p = r() * 9, e = 0.05 + r() * 0.09;
    return Array.from({ length: 52 }, (_, i) => ({ depth: Math.floor(i / 18), alpha: 0.95, width: 1.6, path: loop(200, (u) => {
      const x = u * 1040 - 20, v = 0.25 + 0.75 * Math.sin(u * Math.PI * (0.7 + 1.5 * e)) ** 2;
      return [x, -60 + i * 14.5 + A * v * Math.sin(x * f + p + i * e) + A * 0.4 * v * Math.sin(x * g - i * e * 1.6)];
    }) }));
  },
  /** Height lines of a made-up landscape: each cell of a fine grid gets the bit of line that crosses it. */
  contours(r) {
    const G = 8, nx = 127, ny = 81, hills = Array.from({ length: 7 }, () => [r() * W * 1.1, r() * H * 1.1, 120 + r() * 210, r() > 0.3 ? 1 : -0.8]), F: number[] = [];
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) F.push(hills.reduce((v, [a, b, s, k]) => v + k * Math.exp(-((i * G - a) ** 2 + (j * G - b) ** 2) / (2 * s * s)), 0));
    const lo = Math.min(...F), hi = Math.max(...F);
    return Array.from({ length: 23 }, (_, n) => {
      const L = lo + ((n + 0.6) / 23.4) * (hi - lo), path = new Path2D(), t = (u: number, v: number) => (L - u) / (v - u);
      for (let j = 0; j < ny - 1; j++) for (let i = 0; i < nx - 1; i++) {
        const a = F[j * nx + i], b = F[j * nx + i + 1], c = F[(j + 1) * nx + i + 1], d = F[(j + 1) * nx + i], q: number[][] = [];
        if (a < L !== b < L) q.push([i + t(a, b), j]); if (b < L !== c < L) q.push([i + 1, j + t(b, c)]);
        if (d < L !== c < L) q.push([i + t(d, c), j + 1]); if (a < L !== d < L) q.push([i, j + t(a, d)]);
        for (let z = 0; z + 1 < q.length; z += 2) { path.moveTo(q[z][0] * G, q[z][1] * G); path.lineTo(q[z + 1][0] * G, q[z + 1][1] * G); }
      }
      return { path, depth: n < 8 ? 0 : n < 14 ? 1 : 2, alpha: 0.95, width: n % 4 ? 1.6 : 3 };
    });
  },
  weave(r) {
    const X = W * (0.95 + r() * 0.3), Y = -H * (0.1 + r() * 0.4), X2 = W * (0.2 + r() * 0.4), Y2 = H * (1.5 + r() * 0.5), out: Line[] = [];
    for (let i = 0; i < 64; i++) {
      const near = new Path2D(); near.arc(X, Y, 60 + i * 17, 0, TAU); out.push({ path: near, depth: 2, alpha: 0.85, width: 1.7 });
      const far = new Path2D(); far.arc(X2, Y2, 180 + i * 17, 0, TAU); out.push({ path: far, depth: 0, alpha: 0.6, width: 1.7 });
    }
    return out;
  },
  /** Flowers of thin petals, one inside the other. */
  petals(r) {
    const k = 5 + Math.floor(r() * 5), X = W * (0.6 + r() * 0.24), Y = H * (0.3 + r() * 0.4), turn = 0.012 + r() * 0.03;
    return Array.from({ length: 40 }, (_, i) => ({ depth: i < 13 ? 2 : i < 26 ? 1 : 0, alpha: 1 - i * 0.012, width: 1.6, path: loop(k * 90, (v) => {
      const u = v * TAU, q = (30 + i * 15) * (0.42 + 0.58 * Math.abs(Math.cos((k * u) / 2 + i * turn)));
      return [X + q * Math.cos(u), Y + q * Math.sin(u)];
    }) }));
  },
  /** A field of dots that swell and shrink. */
  dots(r) {
    const X = W * (0.55 + r() * 0.4), Y = H * r(), f = 0.006 + r() * 0.006, p = r() * TAU, sizes = Array.from({ length: 7 }, () => new Path2D());
    for (let y = 8, j = 0; y < H; y += 17, j++) for (let x = 8 + (j % 2) * 10; x < W; x += 20) {
      const v = 0.5 + 0.5 * Math.sin(Math.hypot(x - X, y - Y) * f * 2 - p + 0.8 * Math.sin(y * f + p)), n = Math.round(v * 7) - 1;
      if (n >= 0) { const q = 0.8 + n * 0.62; sizes[n].moveTo(x + q, y); sizes[n].arc(x, y, q, 0, TAU); }
    }
    return sizes.map((path, n) => ({ path, depth: n < 3 ? 0 : n < 5 ? 1 : 2, alpha: 0.9, width: 1.5 * (0.8 + n * 0.62) }));
  },
};

/** What is pressed into the card, in light and shade of its own colour. `d` is how deep. */
const PRESS: Record<NonNullable<CardLook["press"]>, (x: Ctx, c: [number, number, number], d: number, r: () => number, mark?: PaintJob["mark"]) => void> = {
  logo(x, [h, s, l], d, _r, who) {
    if (!who) return;
    const mark = new Path2D(who === "axis" ? AXIS : ICICI), [size, X, Y] = who === "axis" ? [33, 330, -78] : [36, 430, -82];
    const put = (fill: string | CanvasGradient, dx: number, dy: number) => { x.save(); x.fillStyle = fill; x.translate(X + dx, Y + dy); x.scale(size, size); x.fill(mark); x.restore(); };
    const face = x.createLinearGradient(0, 0, 24, 24); face.addColorStop(0, hsl(h, s, l - d * 0.35)); face.addColorStop(1, hsl(h, s, l + d * 0.4));
    put(hsl(h, s, l + d * 1.9, 0.6), 2.4, 3); put(hsl(h, s, l - d * 1.1), -1.6, -2); put(face, 0, 0);
  },
  glow(x, [h, s, l], d, r) {
    // Warm colours stay warm: turned further, orange goes olive.
    const o = (r() > 0.5 ? 1 : -1) * (h < 60 ? 0.4 : 1);
    for (const [a, b, R, turn, m] of [[0.88, 0.08, 620, 24 * o, 1.75], [0.5, 1.1, 640, -16 * o, 0.9], [0.02, 0.4, 420, 34 * o, 0.35]]) {
      const X = W * (a + (r() - 0.5) * 0.2), Y = H * (b + (r() - 0.5) * 0.2), g = x.createRadialGradient(X, Y, 0, X, Y, R), sat = Math.min(72, s * 0.95 + 4);
      g.addColorStop(0, hsl(h + turn, sat, l + d * m)); g.addColorStop(1, hsl(h + turn, sat, l + d * m, 0)); x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
  },
  dunes(x, [h, s, l], d, r) {
    const f = 0.0032 + r() * 0.0022;
    for (let i = 0; i < 6; i++) {
      const y0 = 90 + i * 98, A = 34 + r() * 46, p = r() * TAU, g = x.createLinearGradient(0, y0 - 70, 0, y0 + 190);
      g.addColorStop(0, hsl(h + i * 2, s, l + d * (1.15 - i * 0.12))); g.addColorStop(1, hsl(h + i * 2, s, l - d * (0.35 + i * 0.07)));
      x.save(); x.shadowColor = "rgba(0,0,0,0.3)"; x.shadowBlur = 34 * x.getTransform().a; x.shadowOffsetY = -6; x.fillStyle = g; x.beginPath(); x.moveTo(-40, H + 40);
      for (let u = -40; u <= W + 40; u += 10) x.lineTo(u, y0 + A * Math.sin(u * f + p) + A * 0.4 * Math.sin(u * f * 2.3 - p));
      x.lineTo(W + 40, H + 40); x.fill(); x.restore();
    }
  },
  folds(x, [h, s, l], d, r) {
    const lean = 150 + r() * 200;
    for (let a = -lean - 60; a < W + 60;) {
      const w = 130 + r() * 170, k = (w * H) / (H * H + lean * lean), g = x.createLinearGradient(a, H, a + H * k, H + lean * k);
      g.addColorStop(0, hsl(h, s, l + d * (0.75 + r() * 0.5))); g.addColorStop(0.75, hsl(h, s, l - d * 0.1)); g.addColorStop(1, hsl(h, s, l - d * 0.75));
      x.fillStyle = g; x.beginPath(); x.moveTo(a + lean, -2); x.lineTo(a + lean + w + 1, -2); x.lineTo(a + w + 1, H + 2); x.lineTo(a, H + 2); x.fill(); a += w;
    }
  },
  /** Cut like a stone: small flat faces, each catching the light its own way. */
  facets(x, [h, s, l], d, r) {
    const nx = 7, ny = 5, at = Array.from({ length: (nx + 1) * (ny + 1) }, (_, n) => { const i = n % (nx + 1), j = Math.floor(n / (nx + 1)); return [((i + (r() - 0.5) * 0.7) / nx) * W * 1.16 - W * 0.08, ((j + (r() - 0.5) * 0.7) / ny) * H * 1.2 - H * 0.1]; });
    const face = (...q: number[]) => { x.fillStyle = x.strokeStyle = hsl(h, s, l + d * (r() * 1.7 - 0.75)); x.lineWidth = 1.2; x.beginPath(); for (const n of q) x.lineTo(at[n][0], at[n][1]); x.closePath(); x.fill(); x.stroke(); };
    for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) { const n = j * (nx + 1) + i, m = n + nx + 1; if (r() > 0.5) { face(n, n + 1, m); face(n + 1, m + 1, m); } else { face(n, n + 1, m + 1); face(n, m + 1, m); } }
  },
  ripple(x, [h, s, l], d, r) {
    const X = W * (0.58 + r() * 0.34), Y = H * (0.2 + r() * 0.6), n = 13 + Math.floor(r() * 7), g = x.createRadialGradient(X, Y, 0, X, Y, 980);
    for (let i = 0; i <= n * 8; i++) { const u = i / (n * 8); g.addColorStop(u, hsl(h, s, l + d * 0.95 * Math.sin(u * n * TAU) * (1 - u * 0.8))); }
    x.fillStyle = g; x.fillRect(0, 0, W, H);
  },
};
function paintBase(x: Ctx, { look, seed, width, mark }: PaintJob) {
  const [h, s, l] = COLOURS[look.colour].hsl, pale = isPale(look), d = (pale ? 7 : l < 12 ? 9 : 11) * (look.lines ? 0.6 : 1), r = random(seed * 7919 + 3), plain = !look.press || (look.press === "logo" && !mark), L = plain && !pale ? l * 0.62 : l;
  const bg = x.createRadialGradient(W * 0.2, 0, 0, W * 0.4, H * 0.3, W);
  bg.addColorStop(0, hsl(h, s, L + (plain ? 5 : 8))); bg.addColorStop(0.6, hsl(h, s, L + 1)); bg.addColorStop(1, hsl(h, s, L - (plain ? 3 : 4)));
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  if (look.press) PRESS[look.press](x, [h, s, l], d, r, mark);
  if (width < 500) return;
  // A fine grain, so it reads as a material and not a flat colour.
  const image = x.getImageData(0, 0, width, Math.round(width * 0.631)), p = image.data, n = random(5);
  for (let i = 0; i < p.length; i += 4) { const v = (n() - 0.5) * 7; p[i] += v; p[i + 1] += v; p[i + 2] += v; }
  x.putImageData(image, 0, 0);
}

const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
function foil(x: Ctx, colours: string[], depth: number, light: 0 | 1) {
  const n = colours.length, g = x.createLinearGradient(-W * 0.12 * depth, 0, W * (1 - 0.12 * depth), H * 0.5);
  for (let i = 0; i <= 12; i++) {
    const u = ((i / 12) * n * 1.5 + (light * n) / 2) % n, a = rgb(colours[Math.floor(u) % n]), b = rgb(colours[(Math.floor(u) + 1) % n]), t = u - Math.floor(u);
    g.addColorStop(i / 12, `rgb(${a.map((v, k) => Math.round(v + (b[k] - v) * t)).join(",")})`);
  }
  return g;
}
function engrave(x: Ctx, lines: Line[], depth: number | null, width: number) {
  for (const l of lines) {
    if (depth != null && l.depth !== depth) continue;
    if (l.cut) { x.globalCompositeOperation = "destination-out"; x.globalAlpha = 1; x.fill(l.path); x.globalCompositeOperation = "source-over"; }
    else { x.globalAlpha = l.alpha; x.lineWidth = width < 500 ? l.width * 1.7 : l.width; x.stroke(l.path); }
  }
  // The lines fade out under the words.
  x.globalAlpha = 1; x.globalCompositeOperation = "destination-out";
  const fade = x.createLinearGradient(0, 0, W * 0.7, 0); fade.addColorStop(0, "rgba(0,0,0,0.86)"); fade.addColorStop(0.5, "rgba(0,0,0,0.55)"); fade.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = fade; x.fillRect(0, 0, W, H); x.globalCompositeOperation = "source-over";
}

/** One finished picture; or, for `layers`, two pictures (two lights) for each depth that has lines, far to near. */
export function paintCard<S extends Surface>(job: PaintJob, surface: (w: number, h: number) => S): { picture: S; depth: number }[] {
  const { look, seed, width, layers } = job;
  const sheet = (draw: (x: Ctx) => void) => { const c = surface(width, Math.round(width * 0.631)), x = c.getContext("2d") as Ctx; x.scale(width / W, width / W); draw(x); return c; };
  const lines = look.lines ? DRAW[look.lines](random(seed * 7919 + 1)) : [];
  const engraving = (depth: number | null, light: 0 | 1) => sheet((x) => { x.strokeStyle = foil(x, FOILS[look.foil][isPale(look) ? 1 : 0], depth ?? 1, light); engrave(x, lines, depth, width); });
  if (!layers) return [{ depth: 0, picture: sheet((x) => { paintBase(x, job); if (lines.length) x.drawImage(engraving(null, 0), 0, 0, W, H); }) }];
  const out = [{ depth: -1, picture: sheet((x) => paintBase(x, job)) }];
  for (const depth of [0, 1, 2]) if (lines.some((l) => l.depth === depth)) for (const light of [0, 1] as const) out.push({ depth, picture: engraving(depth, light) });
  return out;
}
