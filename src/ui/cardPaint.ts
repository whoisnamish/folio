/** Draws a card's picture: the matte card, what is pressed into it, and the engraved foil lines. Runs in a worker, so it never holds up the screen. */
import type { CardLook } from "../../shared/cardThemes.ts";
import { AXIS } from "./cardMarks.ts";

const W = 1000, H = 631, TAU = Math.PI * 2;
type Ctx = OffscreenCanvasRenderingContext2D | CanvasRenderingContext2D;
type Surface = OffscreenCanvas | HTMLCanvasElement;
export interface PaintJob { look: CardLook; seed: number; width: number; /** Each depth of line on its own, in two lights, so they can shift and shimmer. */ layers: boolean }
/** An engraved line: how deep it sits (0 far to 2 near), how strong, how wide. `cut` clears what is under it first. */
interface Line { path: Path2D; depth: number; alpha: number; width: number; cut?: boolean }

const random = (s: number) => () => { s = (s + 0x6d2b79f5) | 0; let t = Math.imul(s ^ (s >>> 15), 1 | s); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
const hsl = (h: number, s: number, l: number, a = 1) => `hsla(${h}, ${s}%, ${Math.max(0, Math.min(100, l))}%, ${a})`;
export const isPale = (look: CardLook) => look.colour[2] > 60;

const loop = (n: number, at: (u: number) => [number, number]) => { const p = new Path2D(); for (let i = 0; i <= n; i++) p.lineTo(...at(i / n)); return p; };
const LINES: Record<CardLook["lines"], (r: () => number) => Line[]> = {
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
};

function paintBase(x: Ctx, look: CardLook, seed: number, width: number) {
  const [h, s, l] = look.colour, pale = isPale(look), d = (pale ? 7 : l < 12 ? 9 : 11) * 0.6, r = random(seed * 7919 + 3), plain = !look.press, L = plain && !pale ? l * 0.62 : l;
  const bg = x.createRadialGradient(W * 0.2, 0, 0, W * 0.4, H * 0.3, W);
  bg.addColorStop(0, hsl(h, s, L + (plain ? 5 : 8))); bg.addColorStop(0.6, hsl(h, s, L + 1)); bg.addColorStop(1, hsl(h, s, L - (plain ? 3 : 4)));
  x.fillStyle = bg; x.fillRect(0, 0, W, H);
  if (look.press === "logo") {
    const mark = new Path2D(AXIS), put = (fill: string | CanvasGradient, dx: number, dy: number) => { x.save(); x.fillStyle = fill; x.translate(330 + dx, -78 + dy); x.scale(33, 33); x.fill(mark); x.restore(); };
    const face = x.createLinearGradient(0, 0, 24, 24); face.addColorStop(0, hsl(h, s, l - d * 0.35)); face.addColorStop(1, hsl(h, s, l + d * 0.4));
    put(hsl(h, s, l + d * 1.9, 0.6), 2.4, 3); put(hsl(h, s, l - d * 1.1), -1.6, -2); put(face, 0, 0);
  } else if (look.press === "glow") {
    const o = r() > 0.5 ? 1 : -1;
    for (const [a, b, R, turn, m] of [[0.88, 0.08, 620, 24 * o, 1.75], [0.5, 1.1, 640, -16 * o, 0.9], [0.02, 0.4, 420, 34 * o, 0.35]]) {
      const X = W * (a + (r() - 0.5) * 0.2), Y = H * (b + (r() - 0.5) * 0.2), g = x.createRadialGradient(X, Y, 0, X, Y, R), sat = Math.min(72, s * 0.95 + 4);
      g.addColorStop(0, hsl(h + turn, sat, l + d * m)); g.addColorStop(1, hsl(h + turn, sat, l + d * m, 0)); x.fillStyle = g; x.fillRect(0, 0, W, H);
    }
  }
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
export function paintCard<S extends Surface>({ look, seed, width, layers }: PaintJob, surface: (w: number, h: number) => S): { picture: S; depth: number }[] {
  const sheet = (draw: (x: Ctx) => void) => { const c = surface(width, Math.round(width * 0.631)), x = c.getContext("2d") as Ctx; x.scale(width / W, width / W); draw(x); return c; };
  const lines = LINES[look.lines](random(seed * 7919 + 1));
  const engraving = (depth: number | null, light: 0 | 1) => sheet((x) => { x.strokeStyle = foil(x, look.foil, depth ?? 1, light); engrave(x, lines, depth, width); });
  if (!layers) return [{ depth: 0, picture: sheet((x) => { paintBase(x, look, seed, width); x.drawImage(engraving(null, 0), 0, 0, W, H); }) }];
  const out = [{ depth: -1, picture: sheet((x) => paintBase(x, look, seed, width)) }];
  for (const depth of [0, 1, 2]) if (lines.some((l) => l.depth === depth)) for (const light of [0, 1] as const) out.push({ depth, picture: engraving(depth, light) });
  return out;
}
