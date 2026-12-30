/** The shape of one slice: rounded corners, a polished bevel, and a top that shares the coin's engraving. Rebuilt in place as it grows. */
import * as T from "three";
import { TAU } from "./metal.ts";

/** How thick the coin is. */
export const TH = 0.17;
const PI = Math.PI, BEVEL = 0.026, CORNER = 0.034, N = 80, ROW = N + 1;
const clamp = (v: number, a: number, b: number) => Math.max(a, Math.min(b, v)), mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** From the top edge, round the bevel, down the side and in again: how far in, how high, and which way it faces. */
const SIDE: [number, number, number, number][] = [];
for (let j = 0; j < 5; j++) { const t = (j / 4) * (PI / 2); SIDE.push([BEVEL * (1 - Math.sin(t)), TH / 2 - BEVEL * (1 - Math.cos(t)), Math.sin(t), Math.cos(t)]); }
for (let j = 0; j < 5; j++) { const t = PI / 2 + (j / 4) * (PI / 2); SIDE.push([BEVEL * (1 - Math.sin(t)), -TH / 2 + BEVEL * (1 + Math.cos(t)), Math.sin(t), Math.cos(t)]); }
const COUNT = SIDE.length * ROW + 2 * (ROW + 1), INDEX: number[] = [];
for (let j = 0; j < SIDE.length - 1; j++) for (let i = 0; i < N; i++) { const a = j * ROW + i, b = a + ROW; INDEX.push(a, b, b + 1, a, b + 1, a + 1); }
{ const t = SIDE.length * ROW, b = t + ROW + 1; for (let i = 0; i < N; i++) INDEX.push(t, t + 1 + i, t + 2 + i, b, b + 2 + i, b + 1 + i); }

export function blank() {
  const g = new T.BufferGeometry();
  for (const [k, n] of [["position", 3], ["normal", 3], ["uv", 2]] as const) g.setAttribute(k, new T.BufferAttribute(new Float32Array(COUNT * n), n));
  g.setIndex(INDEX); g.boundingSphere = new T.Sphere(new T.Vector3(), 1.6);
  return g;
}
const edge = new Float32Array(ROW * 4);
/** From angle a0 to a1, with half a gap on each side; `full` is the whole coin, uncut. */
export function cut(g: T.BufferGeometry, a0: number, a1: number, gap: number, full: boolean, R = 1, h = 1) {
  const w = a1 - a0, m = (a0 + a1) / 2; let kx = 0, ky = 0, n = 0;
  const put = (x: number, y: number, nx: number, ny: number) => { edge[n * 4] = x; edge[n * 4 + 1] = y; edge[n * 4 + 2] = nx; edge[n * 4 + 3] = ny; n++; };
  if (full) for (let i = 0; i < N; i++) { const t = a0 + (i / N) * TAU, c = Math.cos(t), s = Math.sin(t); put(c * R, s * R, c, s); }
  else {
    const rc = Math.min(CORNER, w * R * 0.14), d = gap + rc, rr = R - rc, s0 = Math.asin(clamp(d / rr, 0, 0.9)), b0 = a0 + Math.min(s0, w / 2), b1 = a1 - Math.min(s0, w / 2);
    const big = w > PI, sin = Math.max(0.12, Math.sin(w / 2)), tip = Math.min(0.6 * R, d / sin), at = big ? Math.min(0.4 * R, gap / sin) : tip;
    const arc = (cx: number, cy: number, r: number, from: number, to: number, k: number) => { for (let i = 0; i < k; i++) { const a = mix(from, to, i / (k - 1)), c = Math.cos(a), s = Math.sin(a); put(cx + c * r, cy + s * r, c, s); } };
    arc(Math.cos(b0) * rr, Math.sin(b0) * rr, rc, a0 - PI / 2, b0, 6); arc(0, 0, R, b0, b1, 60); arc(Math.cos(b1) * rr, Math.sin(b1) * rr, rc, b1, a1 + PI / 2, 6);
    arc(Math.cos(m) * at, Math.sin(m) * at, big ? 0 : rc, a1 + PI / 2, a0 + PI * 1.5, 8);
    const q = big ? at + 0.05 : Math.max(tip, 0.55 * R); kx = Math.cos(m) * q; ky = Math.sin(m) * q;
  }
  for (let k = 0; k < 4; k++) edge[N * 4 + k] = edge[k];
  const P = g.attributes.position.array, Q = g.attributes.normal.array, U = g.attributes.uv.array; let v = 0;
  const at = (x: number, y: number, z: number, a: number, b: number, c: number) => { P[v * 3] = x; P[v * 3 + 1] = y; P[v * 3 + 2] = z; Q[v * 3] = a; Q[v * 3 + 1] = b; Q[v * 3 + 2] = c; U[v * 2] = x * 0.5 + 0.5; U[v * 2 + 1] = y * 0.5 + 0.5; v++; };
  for (const [inset, z, s, c] of SIDE) for (let i = 0; i < ROW; i++) { const o = i * 4; at(edge[o] - edge[o + 2] * inset, edge[o + 1] - edge[o + 3] * inset, z * h, edge[o + 2] * s, edge[o + 3] * s, c); }
  for (const z of [1, -1]) { at(kx, ky, (z * TH) / 2 * h, 0, 0, z); for (let i = 0; i < ROW; i++) { const o = i * 4; at(edge[o] - edge[o + 2] * BEVEL, edge[o + 1] - edge[o + 3] * BEVEL, (z * TH) / 2 * h, 0, 0, z); } }
  for (const k of ["position", "normal", "uv"]) g.attributes[k].needsUpdate = true;
}
