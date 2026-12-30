/**
 * Reads the words off a picture, on the device itself: one small model finds the lines, a second reads them (PP-OCRv5 mobile,
 * Apache-2.0, which knows Japanese, Chinese and English together). Nothing is sent anywhere.
 * Works on plain pixels, so it runs in a worker (worker.ts) and in tests.
 */
export interface Pixels { data: Uint8ClampedArray | Uint8Array; width: number; height: number }
export interface Word { text: string; score: number; x: number; y: number; w: number; h: number; /** Its middle and its lean, in the picture. */ cx: number; cy: number; a: number }
/** Something on the paper, as parts of the picture's width and height, leaning by `a`. */
export interface Spot { x: number; y: number; w: number; h: number; a: number; text: string }
export interface Page { /** The paper, upright, with a little of what's around it. */ picture: Pixels; rows: { text: string; spots: Spot[] }[] }
export interface Models {
  /** One float for each pixel: how much it looks like text. */
  find(input: Float32Array, w: number, h: number): Promise<Float32Array>;
  /** For one line 48 high: letters by time steps. */
  read(input: Float32Array, w: number): Promise<{ data: Float32Array; steps: number; letters: number }>;
  letters: string[];
}
interface Line { cx: number; cy: number; w: number; h: number; a: number }

/** Averages down when shrinking (a phone's picture is far larger than needed), blends when growing. */
export function shrink(p: Pixels, w: number, h: number): Pixels {
  const out = new Uint8ClampedArray(w * h * 4), sx = p.width / w, sy = p.height / h;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
    const x0 = Math.floor(x * sx), x1 = Math.max(x0 + 1, Math.min(p.width, Math.floor((x + 1) * sx))), y0 = Math.floor(y * sy), y1 = Math.max(y0 + 1, Math.min(p.height, Math.floor((y + 1) * sy)));
    let r = 0, g = 0, b = 0, n = 0;
    for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) { const i = (yy * p.width + xx) * 4; r += p.data[i]; g += p.data[i + 1]; b += p.data[i + 2]; n++; }
    const o = (y * w + x) * 4; out[o] = r / n; out[o + 1] = g / n; out[o + 2] = b / n; out[o + 3] = 255;
  }
  return { data: out, width: w, height: h };
}
export function turn(p: Pixels): Pixels {
  const w = p.height, h = p.width, out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < p.height; y++) for (let x = 0; x < p.width; x++) { const i = (y * p.width + x) * 4, o = (x * w + (w - 1 - y)) * 4; for (let k = 0; k < 4; k++) out[o + k] = p.data[i + k]; }
  return { data: out, width: w, height: h };
}

const MEAN = [0.485, 0.456, 0.406], STD = [0.229, 0.224, 0.225];
async function lines(p: Pixels, m: Models): Promise<Line[]> {
  const W = Math.max(32, Math.round(p.width / 32) * 32), H = Math.max(32, Math.round(p.height / 32) * 32), s = shrink(p, W, H), N = W * H;
  const input = new Float32Array(N * 3);
  for (let i = 0; i < N; i++) for (let c = 0; c < 3; c++) input[c * N + i] = (s.data[i * 4 + 2 - c] / 255 - MEAN[c]) / STD[c];
  const map = await m.find(input, W, H), seen = new Uint8Array(N), stack = new Int32Array(N), out: Line[] = [], kx = p.width / W, ky = p.height / H;
  const blobs: { px: number[]; a: number; long: number }[] = [];
  for (let i = 0; i < N; i++) {
    if (seen[i] || map[i] < 0.3) continue;
    let top = 0, sum = 0; const px: number[] = []; stack[top++] = i; seen[i] = 1;
    while (top) {
      const j = stack[--top], x = j % W, y = (j - x) / W; px.push(j); sum += map[j];
      for (let dy = -1; dy <= 1; dy++) for (let dx = -1; dx <= 1; dx++) { const X = x + dx, Y = y + dy; if (X < 0 || Y < 0 || X >= W || Y >= H) continue; const q = Y * W + X; if (!seen[q] && map[q] >= 0.3) { seen[q] = 1; stack[top++] = q; } }
    }
    if (px.length < 12 || sum / px.length < 0.5) continue;
    // Which way it leans: the main axis of its pixels.
    let mx = 0, my = 0; for (const j of px) { mx += (j % W) * kx; my += ((j / W) | 0) * ky; } mx /= px.length; my /= px.length;
    let xx = 0, yy = 0, xy = 0; for (const j of px) { const dx = (j % W) * kx - mx, dy = ((j / W) | 0) * ky - my; xx += dx * dx; yy += dy * dy; xy += dx * dy; }
    const l = Math.sqrt((xx - yy) ** 2 + 4 * xy * xy), long = Math.sqrt((xx + yy + l) / Math.max(1e-6, xx + yy - l));
    blobs.push({ px, a: 0.5 * Math.atan2(2 * xy, xx - yy), long });
  }
  const sure = blobs.filter((b) => b.long > 4).map((b) => b.a).sort((a, b) => a - b), lean = sure.length ? sure[sure.length >> 1] : 0;
  for (const b of blobs) {
    const a = b.long > 4 && Math.abs(b.a - lean) < 0.25 ? b.a : lean, c = Math.cos(a), t = Math.sin(a);
    let u0 = 1e9, u1 = -1e9, v0 = 1e9, v1 = -1e9;
    for (const j of b.px) { const x = (j % W) * kx, y = ((j / W) | 0) * ky, u = x * c + y * t, v = -x * t + y * c; if (u < u0) u0 = u; if (u > u1) u1 = u; if (v < v0) v0 = v; if (v > v1) v1 = v; }
    const w = u1 - u0 + kx, h = v1 - v0 + ky, grow = (w * h * 1.6) / (2 * (w + h)), u = (u0 + u1 + kx) / 2, v = (v0 + v1 + ky) / 2;
    out.push({ cx: u * c - v * t, cy: u * t + v * c, w: w + 2 * grow, h: h + 2 * grow, a });
  }
  return out;
}

/**
 * One line cut out straight, 48 high. A short one gets empty room after it, up to 320, the width the model learned on:
 * without it "2,000" can come back as "2,00" and "1,000" as "7,000".
 */
function cut(p: Pixels, l: Line): { input: Float32Array; w: number } {
  const w = Math.max(24, Math.min(1600, Math.round((48 * l.w) / l.h))), W = Math.ceil(Math.max(w, 320) / 8) * 8, input = new Float32Array(W * 48 * 3), c = Math.cos(l.a), t = Math.sin(l.a), k = l.w / w, kv = l.h / 48;
  const n = Math.max(1, Math.min(3, Math.round(kv)));
  for (let y = 0; y < 48; y++) for (let x = 0; x < w; x++) {
    let r = 0, g = 0, b = 0;
    for (let q = 0; q < n * n; q++) {
      const u = (x + ((q % n) + 0.5) / n) * k - l.w / 2, v = (y + (((q / n) | 0) + 0.5) / n) * kv - l.h / 2, X = Math.max(0, Math.min(p.width - 1.001, l.cx + u * c - v * t - 0.5)), Y = Math.max(0, Math.min(p.height - 1.001, l.cy + u * t + v * c - 0.5));
      const x0 = X | 0, y0 = Y | 0, fx = X - x0, fy = Y - y0, i = (y0 * p.width + x0) * 4, d = i + p.width * 4, A = (1 - fx) * (1 - fy), B = fx * (1 - fy), C = (1 - fx) * fy, D = fx * fy, z = p.data;
      r += z[i] * A + z[i + 4] * B + z[d] * C + z[d + 4] * D; g += z[i + 1] * A + z[i + 5] * B + z[d + 1] * C + z[d + 5] * D; b += z[i + 2] * A + z[i + 6] * B + z[d + 2] * C + z[d + 6] * D;
    }
    const o = y * W + x, f = 127.5 * n * n; input[o] = b / f - 1; input[W * 48 + o] = g / f - 1; input[2 * W * 48 + o] = r / f - 1;
  }
  return { input, w: W };
}

const fit = (p: Pixels, most: number) => { const k = Math.min(1, most / Math.max(p.width, p.height)); return k < 1 ? shrink(p, Math.round(p.width * k), Math.round(p.height * k)) : p; };
function crop(p: Pixels, x0: number, y0: number, w: number, h: number): Pixels {
  const out = new Uint8ClampedArray(w * h * 4);
  for (let y = 0; y < h; y++) out.set(p.data.subarray(((y0 + y) * p.width + x0) * 4, ((y0 + y) * p.width + x0 + w) * 4), y * w * 4);
  return { data: out, width: w, height: h };
}
const scaled = (ls: Line[], k: number) => ls.map((l) => ({ ...l, cx: l.cx * k, cy: l.cy * k, w: l.w * k, h: l.h * k }));

async function word(p: Pixels, l: Line, m: Models): Promise<Word | null> {
  const { input, w } = cut(p, l), r = await m.read(input, w);
  let text = "", last = 0, sum = 0, n = 0;
  for (let s = 0; s < r.steps; s++) {
    let best = 0, v = -1; for (let k = 0, o = s * r.letters; k < r.letters; k++) if (r.data[o + k] > v) { v = r.data[o + k]; best = k; }
    if (best && best !== last) { text += m.letters[best - 1] ?? " "; sum += v; n++; }
    last = best;
  }
  const c = Math.cos(l.a), t = Math.sin(l.a);
  return n ? { text: text.trim(), score: sum / n, x: l.cx * c + l.cy * t - l.w / 2, y: -l.cx * t + l.cy * c - l.h / 2, w: l.w, h: l.h, cx: l.cx, cy: l.cy, a: l.a } : null;
}
/** How sure the reading is of a few of the longest lines: upside down or sideways, it's guessing. */
async function upright(p: Pixels, ls: Line[], m: Models) {
  const few = [...ls].sort((a, b) => b.w / b.h - a.w / a.h).slice(0, 5); let sum = 0, n = 0;
  for (const l of few) { const w = await word(p, l, m); if (w) { sum += w.score * w.text.length; n += w.text.length; } }
  return n > 5 ? sum / n : 0;
}

/** The paper, and every line on it from top to bottom, what stands side by side joined with two spaces. */
export async function readPicture(whole: Pixels, m: Models, say?: (done: number) => void): Promise<Page> {
  let p = fit(whole, 3200), small = fit(p, 960), found = scaled(await lines(small, m), p.width / small.width);
  if (!found.length) return { picture: fit(p, 1200), rows: [] };
  // The paper is only a part of the picture: look again at that part, larger.
  let x0 = p.width, y0 = p.height, x1 = 0, y1 = 0;
  for (const l of found) { const r = Math.hypot(l.w, l.h) / 2, dx = Math.min(r, Math.abs(l.w * Math.cos(l.a)) / 2 + l.h), dy = Math.min(r, Math.abs(l.w * Math.sin(l.a)) / 2 + l.h); x0 = Math.min(x0, l.cx - dx); x1 = Math.max(x1, l.cx + dx); y0 = Math.min(y0, l.cy - dy); y1 = Math.max(y1, l.cy + dy); }
  const room = 0.05 * Math.max(x1 - x0, y1 - y0); x0 -= room; y0 -= room; x1 += room; y1 += room;
  // At least as tall as it is wide, where the picture allows: that is the shape of the window it's shown in.
  const short = (x1 - x0 - (y1 - y0)) / 2; if (short > 0) { y0 -= short; y1 += short; }
  x0 = Math.max(0, Math.floor(x0)); y0 = Math.max(0, Math.floor(y0)); x1 = Math.min(p.width, Math.ceil(x1)); y1 = Math.min(p.height, Math.ceil(y1));
  const tall = found.map((l) => l.h).sort((a, b) => a - b)[found.length >> 1] * (small.width / p.width);
  const was = p.width;
  if (x1 - x0 > 32 && y1 - y0 > 32) { p = crop(p, x0, y0, x1 - x0, y1 - y0); found = found.map((l) => ({ ...l, cx: l.cx - x0, cy: l.cy - y0 })); }
  if (tall < 26 && p.width < was * 1.01) {
    const k = Math.min(1440 / Math.max(p.width, p.height), (30 / tall) * (small.width / was)), again = shrink(p, Math.round(p.width * k), Math.round(p.height * k)), more = await lines(again, m);
    found = more.length ? scaled(more, p.width / again.width) : found;
  }
  // Lying on its side or upside down: turned until the words make sense.
  let best = { p, found, sure: await upright(p, found, m) };
  for (let i = 0; i < 3 && best.sure < 0.88; i++) { p = turn(p); const s = fit(p, 960), f = scaled(await lines(s, m), p.width / s.width), sure = await upright(p, f, m); if (sure > best.sure) best = { p, found: f, sure }; }
  const words: Word[] = []; let done = 0;
  for (const l of best.found.slice(0, 160)) { const w = await word(best.p, l, m); say?.(++done / best.found.length); if (w && w.score > 0.5) words.push(w); }
  // Lines side by side are found along one lean for the whole paper: each word's own is a little off, and that adds up across it.
  const by = [...words].sort((a, b) => a.a - b.a); let half = by.reduce((n, w) => n + w.w, 0) / 2, lean = 0; for (const w of by) { lean = w.a; if ((half -= w.w) <= 0) break; }
  for (const w of words) { const c = Math.cos(lean), t = Math.sin(lean); w.x = w.cx * c + w.cy * t - w.w / 2; w.y = -w.cx * t + w.cy * c - w.h / 2; }
  const W = best.p.width, H = best.p.height, k = Math.min(1, 1000 / W, 3000 / H);
  return {
    picture: k < 1 ? shrink(best.p, Math.round(W * k), Math.round(H * k)) : best.p,
    rows: rows(words).map((r) => ({ text: r.map((w) => w.text).join("  "), spots: r.map((w) => ({ x: w.cx / W, y: w.cy / H, w: w.w / W, h: w.h / H, a: w.a, text: w.text })) })).filter((r) => r.text),
  };
}
export function rows(words: Word[]): Word[][] {
  const out: Word[][] = [];
  for (const w of [...words].sort((a, b) => a.y + a.h / 2 - b.y - b.h / 2)) {
    const row = out.find((r) => r.some((o) => Math.min(o.y + o.h, w.y + w.h) - Math.max(o.y, w.y) > 0.5 * Math.min(o.h, w.h)) && !r.some((o) => Math.min(o.x + o.w, w.x + w.w) - Math.max(o.x, w.x) > 0.5 * Math.min(o.w, w.w)));
    if (row) row.push(w); else out.push([w]);
  }
  return out.map((r) => r.sort((a, b) => a.x - b.x));
}
