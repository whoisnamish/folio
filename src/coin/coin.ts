/**
 * The bill as one engraved coin. Friends are dropped on it and it is cut into slices; a slice is held up to be sent, and comes
 * back as gold once it's paid. This file draws and listens to fingers; what the amounts are is decided in shares.ts, and the
 * words and buttons around it are the screen's (src/screens/Split.tsx, src/screens/Shared.tsx).
 * Everything moves on springs, one drawing a frame, and a phone that can't keep up gets fewer pixels, never fewer frames.
 */
import * as T from "three";
import { haptic, type Haptic } from "../ui/haptics.ts";
import { reducedMotion } from "../ui/spring.ts";
import { friendColour, INK } from "./colours.ts";
import { TAU, canvas, engrave, gold, metal, plate, room, texture, type Metal, type Plate } from "./metal.ts";
import { Shares, YOU } from "./shares.ts";
import { TH, blank, cut } from "./slice.ts";

/** Sharing it out, holding one slice up to send, waiting for the rest, or a friend looking at theirs. */
export type Scene = "split" | "send" | "wait" | "friend";
export interface Person { id: number; name: string; slot: number | null }
export interface CoinOptions {
  stage: HTMLElement; /** Where the friends' names go, and the button at the end of their row. */ names: HTMLElement; add?: HTMLElement | null;
  total: number; money: (minor: number) => string; seed: number; dark: boolean; people: Person[];
  /** The amounts changed; while a bead slides, whose. */ onChange: (holding: number | null) => void;
  /** A slice was tapped. */ onTap: (id: number) => void; /** The slice held up was flicked away. */ onFlick: () => void;
}
const PI = Math.PI, clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v)), mod = (a: number, b = TAU) => ((a % b) + b) % b, mix = (a: number, b: number, t: number) => a + (b - a) * t;
/** The most friends waiting in the row at once; the rest are behind the button. */
const ROW = 4;

export function makeCoin(o: CoinOptions) {
  const calm = reducedMotion(), buzz = (k: Haptic) => haptic(k);
  class Spring {
    x: number; t: number; v = 0;
    constructor(x: number, public k = 170, public c = 20) { this.x = this.t = x; }
    step(d: number) { if (calm) { this.x = this.t; this.v = 0; return; } this.v += ((this.t - this.x) * this.k - this.v * this.c) * d; this.x += this.v * d; }
    set(x: number) { this.x = this.t = x; this.v = 0; }
  }
  let gone = false; const timers = new Set<number>();
  const later = (ms: number, f: () => void) => { const t = window.setTimeout(() => { timers.delete(t); if (!gone) f(); }, calm ? Math.min(ms, 60) : ms); timers.add(t); };

  const cv = canvas(1); cv.className = "co-cv"; cv.setAttribute("aria-hidden", "true");
  const gl = new T.WebGLRenderer({ canvas: cv, alpha: true, antialias: true, powerPreference: "high-performance" }); // throws where there is no 3D: the screen then shows a list
  o.stage.prepend(cv);
  gl.toneMapping = T.ACESFilmicToneMapping;
  const scene = new T.Scene(), cam = new T.PerspectiveCamera(24, 0.5, 0.1, 60), art = engrave(o.seed);
  const key = new T.DirectionalLight("#fff1d8", 0.9); key.position.set(-3, 5, 6); scene.add(key);

  // ---- people: a slice of the coin, and a chip in the row below
  const chipShape = blank(); cut(chipShape, 0, TAU, 0, true, 0.215, 0.36);
  const body = (who: Person) => {
    const you = who.id === YOU, colour = you ? INK : friendColour(who.slot), slice: Metal = metal(colour, art), shape = blank(), m = new T.Mesh(shape, slice.m), label = plate(384, 192), wait = plate(384, 192);
    slice.u.uIA.value = slice.u.uIB.value = 0.9; m.matrixAutoUpdate = label.m.matrixAutoUpdate = false; m.frustumCulled = false; wait.m.material.opacity = 0;
    const chip = new T.Group(), cm = metal(colour, art, 0.26), letter = plate(128, 128); cm.m.normalScale.set(0.35, 0.35);
    letter.m.scale.setScalar(0.36); letter.m.position.z = TH * 0.18 + 0.004; letter.press((Array.from(who.name.trim())[0] ?? "?").toUpperCase(), "", "#fff", "rgba(0,0,0,.35)"); chip.add(new T.Mesh(chipShape, cm.m), letter.m);
    scene.add(m, label.m, chip); if (!you) dish.add(wait.m);
    let el: HTMLButtonElement | null = null;
    if (!you) { el = document.createElement("button"); el.type = "button"; el.className = "co-nm off"; el.textContent = who.name; el.setAttribute("aria-label", `Add ${who.name}`); o.names.append(el); }
    const p = {
      ...who, amt: 0, /** What is still open of it, once that is less than all. */ left: null as number | null, shown: 0, a0: 0, a1: TAU, cx: 0, cy: 0, mid: 0, flood: 3, was: "", colour, slice, shape, m, label, wait, chip, el, sent: false, paid: false, fresh: null as null | { at?: Dot }, w: new T.Vector3(),
      span: new Spring(0, 150, 18), px: new Spring(0, 190, 19), py: new Spring(0, 190, 19), pz: new Spring(0, 190, 17), hero: new Spring(0, 70, 13.5), gone: new Spring(0, 60, 13), x: new Spring(195, 190, 20), y: new Spring(1000, 190, 20), z: new Spring(0, 200, 18), s: new Spring(1, 260, 17), turn: new Spring(0, 60, 7),
    };
    if (el) el.onclick = (e) => { if (e.detail === 0 && at === "split") join(p); }; // the keyboard and screen readers; fingers are read below
    return p;
  };
  type Body = ReturnType<typeof body>; interface Dot { x: number; y: number }

  // ---- the coin's stand: a dark dish with a thin gold rim, seen when a slice is away
  const bill = new T.Group(), dish = new T.Group(); scene.add(bill); bill.add(dish);
  const floor = new T.MeshStandardMaterial({ color: "#101216", metalness: 0.6, roughness: 0.55 });
  { const f = new T.Mesh(new T.CircleGeometry(1.03, 96), floor); f.position.z = -TH / 2 - 0.012; const r = new T.Mesh(new T.TorusGeometry(1.055, 0.017, 12, 140), new T.MeshStandardMaterial({ color: gold, metalness: 1, roughness: 0.22 })); r.position.z = -TH / 2 + 0.004; dish.add(f, r); }
  const B = { x: new Spring(195, 90, 16), y: new Spring(330, 90, 16), s: new Spring(0.8, 110, 15), rx: new Spring(-1.3, 70, 11), ry: new Spring(0, 70, 11), flip: new Spring(0, 16, 6.4), gap: new Spring(0.011, 60, 14) };
  let spin = PI / 2, vel = 0, whole = false, high = 0;
  const soft = canvas(256); { const c = soft.getContext("2d")!, q = c.createRadialGradient(128, 128, 30, 128, 128, 128); q.addColorStop(0, "rgba(0,0,0,.62)"); q.addColorStop(0.62, "rgba(0,0,0,.34)"); q.addColorStop(1, "rgba(0,0,0,0)"); c.fillStyle = q; c.fillRect(0, 0, 256, 256); }
  const shade = new T.Mesh(new T.PlaneGeometry(2.62, 2.7), new T.MeshBasicMaterial({ map: texture(soft), transparent: true, depthWrite: false })); shade.position.set(0, -0.17, -0.3); shade.renderOrder = -2; bill.add(shade);

  // ---- a bead on the rim at every cut, a blade of light along the cut being made, and gold dust
  const beadShape = new T.SphereGeometry(0.068, 28, 20), beadMetal = new T.MeshStandardMaterial({ color: "#ffd98c", metalness: 1, roughness: 0.2 }), beads: { m: T.Mesh; s: Spring }[] = [];
  const glow = canvas(256, 64); { const c = glow.getContext("2d")!, d = c.createImageData(256, 64); for (let y = 0; y < 64; y++) for (let x = 0; x < 256; x++) { const i = (y * 256 + x) * 4, along = Math.sin((x / 255) * PI), v = Math.exp(-(((y - 31.5) / 9) ** 2)) * along ** 0.6, k = Math.exp(-(((y - 31.5) / 2.4) ** 2)); d.data[i] = 255; d.data[i + 1] = 205 + 50 * k; d.data[i + 2] = 120 + 135 * k; d.data[i + 3] = 255 * clamp(v * 0.55 + k * along ** 0.5); } c.putImageData(d, 0, 0); }
  const glowMap = texture(glow, true), blades = [0, 1, 2].map(() => { const m = new T.Mesh(new T.PlaneGeometry(1.16, 0.2), new T.MeshBasicMaterial({ map: glowMap, transparent: true, depthWrite: false, blending: T.AdditiveBlending, toneMapped: false })); m.renderOrder = 2; m.visible = false; bill.add(m); return { m, a: 0, o: 0 }; });
  let nextBlade = 0; const blade = (a: number, light = 1) => { const b = blades[nextBlade++ % 3]; b.a = a; b.o = light; };
  const GRAINS = 150, where = new Float32Array(GRAINS * 3).fill(99), grains = Array.from({ length: GRAINS }, () => ({ l: 0, x: 0, y: 0, z: 0 })), cloud = new T.BufferGeometry(); cloud.setAttribute("position", new T.BufferAttribute(where, 3)); cloud.boundingSphere = new T.Sphere(new T.Vector3(), 99);
  const speck = canvas(32); { const c = speck.getContext("2d")!, q = c.createRadialGradient(16, 16, 0, 16, 16, 16); q.addColorStop(0, "rgba(255,240,200,1)"); q.addColorStop(0.3, "rgba(255,205,110,.9)"); q.addColorStop(1, "rgba(255,170,60,0)"); c.fillStyle = q; c.fillRect(0, 0, 32, 32); }
  const dust = new T.Points(cloud, new T.PointsMaterial({ map: texture(speck, true), size: 0.05, transparent: true, depthWrite: false, toneMapped: false })); dust.renderOrder = 5; scene.add(dust); let nextGrain = 0;
  const spark = (v: T.Vector3, k: number, f = 1) => { if (calm) return; for (let i = 0; i < k; i++) { const j = nextGrain++ % GRAINS, a = Math.random() * TAU, r = (0.4 + Math.random() * 1.2) * f; where[j * 3] = v.x; where[j * 3 + 1] = v.y; where[j * 3 + 2] = v.z; Object.assign(grains[j], { l: 0.6 + Math.random() * 0.6, x: Math.cos(a) * r, y: Math.sin(a) * r + 0.5 * f, z: Math.random() * 0.9 }); } };
  const V = new T.Vector3(), V2 = new T.Vector3(), Q = new T.Quaternion(), Q2 = new T.Quaternion(), lay = new T.Quaternion(), E = new T.Euler(), M = new T.Matrix4(), M2 = new T.Matrix4(), UP = new T.Vector3(0, 0, 1);

  // ---- who is on it
  const you = body({ id: YOU, name: "You", slot: null }), all: Body[] = [you], shares = new Shares<Body>(o.total);
  let ring: Body[] = [you], at: Scene = "split", sel: Body = you, now = 0;
  type Held = { id: number; h: number[][]; chip?: Body; edge?: boolean; p?: Body; q?: Body; wrap?: boolean; flick?: boolean; up?: number; c?: Dot; ang?: number; last?: number; spin?: boolean; slice?: Body; dx?: number; dy?: number; sx: number; sy: number; x: number; y: number; moved?: boolean; over?: Dot | null };
  let held: Held | null = null, pressed = false, typing = false;
  const find = (id: number) => all.find((p) => p.id === id);
  const people = (list: Person[]) => { for (const w of list) { const p = find(w.id); if (!p) { const b = body(w); b.y.set(H + 90); all.push(b); } else if (p.el && p.name !== w.name) { p.name = w.name; p.el.textContent = w.name; p.el.setAttribute("aria-label", `Add ${w.name}`); } } };
  const aim = () => { for (const p of all) p.span.t = shares.has(p) ? p.amt / o.total : 0; };
  const changed = () => { aim(); o.onChange(held?.edge ? (held.p === you ? held.q! : held.p!).id : null); };
  /** The colour (or gold) a slice is turning into, flooding out from a point on it. */
  const become = (p: Body, c: string | T.Color, lines: number, from?: Dot) => { const u = p.slice.u; u.uA.value.copy(u.uB.value); u.uIA.value = u.uIB.value; u.uMA.value = u.uMB.value; u.uMB.value = c === gold ? 1 : 0; u.uB.value.set(c); u.uIB.value = lines; u.uO.value.set(from?.x ?? p.cx, from?.y ?? p.cy); p.flood = calm ? 3 : 0; };
  /** The same, with nothing to see: how it already was. */
  const be = (p: Body, c: string | T.Color, lines: number) => { const u = p.slice.u; for (const k of ["uA", "uB"] as const) u[k].value.set(c); u.uIA.value = u.uIB.value = lines; u.uMA.value = u.uMB.value = c === gold ? 1 : 0; p.flood = 3; };
  function join(p: Body, spot = shares.inn.length, from?: Dot) {
    if (shares.has(p)) return;
    shares.join(p, spot); const u = p.slice.u; u.uB.value.set(INK); u.uIB.value = 0.95; u.uMB.value = 0; for (const k of ["px", "py", "pz"] as const) p[k].set(0);
    p.fresh = { at: from }; p.shown = p.amt; buzz("light"); B.s.v -= 0.9; B.rx.v += 1.2; changed();
  }
  function leave(p: Body, x?: number, y?: number) { if (!shares.has(p) || p === you) return; shares.leave(p); p.x.set(x ?? W / 2); p.y.set(y ?? CY); p.s.set(0.6); p.s.t = 1; buzz("selection"); B.s.v += 0.6; changed(); }
  /** Where each slice lies. One that is leaving keeps its place until it has closed up. */
  function lie() {
    const r = shares.inn.slice();
    for (const p of ring) if (!shares.has(p) && p.span.x > 0.004) { const i = ring.indexOf(p), q = ring.slice(0, i).reverse().find((z) => shares.has(z)); r.splice(q ? r.indexOf(q) + 1 : 0, 0, p); }
    ring = r; const sum = ring.reduce((a, p) => a + p.span.x, 0) || 1; let a = 0;
    for (const p of ring) { const w = (p.span.x / sum) * TAU; p.a0 = a; p.a1 = a + w; a += w; const r2 = ring.length < 2 ? 0 : w > PI * 1.2 ? 0.45 : 0.6; p.mid = (p.a0 + p.a1) / 2; p.cx = Math.cos(p.mid) * r2; p.cy = Math.sin(p.mid) * r2; }
  }

  // ---- from asking to all gold
  const friendsIn = () => shares.inn.filter((p) => p !== you && p.amt > 0);
  const finish = () => { if (whole || !friendsIn().length || friendsIn().some((p) => !p.paid)) return; whole = true; become(you, gold, 0, { x: 0, y: 0 }); B.gap.t = -0.002; B.flip.t += TAU; B.s.v += 2.4; buzz("success"); later(500, () => { for (let i = 0; i < 5; i++) spark(V.set(Math.cos(i * 1.25) * 0.7, high + Math.sin(i * 1.25) * 0.7, 0.4), 16, 1.5); }); };
  const land = (p: Body) => { p.hero.t = 0; later(420, () => { B.s.v -= 1.1; B.rx.v += 1.6; spark(p.w, 18, 0.8); buzz("light"); later(420, finish); }); };
  const open = () => { if (!whole) return; whole = false; B.gap.t = 0.011; B.flip.t += TAU; become(you, INK, 0.95, { x: 0, y: 0 }); };
  const api = {
    shares, people, find,
    join: (id: number) => { const p = find(id); if (p) join(p); }, leave: (id: number) => { const p = find(id); if (p) leave(p); },
    even() { shares.even(); changed(); }, type(id: number, minor: number) { const p = find(id); if (p) { shares.type(p, minor); changed(); } },
    /** A split as it was saved: everyone in place, what's paid in gold and the rest away. */
    load(parts: { id: number; amt: number; left: number }[], equal: boolean, next: Scene) {
      const list = parts.map((x) => ({ p: find(x.id)!, x })).filter((l) => l.p); at = next;
      shares.load(list.map(({ p, x }) => ({ p, amt: x.amt })), equal);
      for (const { p, x } of list) { p.shown = p.amt; p.span.set(p.amt / o.total); p.s.set(0); if (p === you) continue; p.paid = x.left <= 0; p.left = x.left; p.sent = next === "wait" && !p.paid; p.hero.set(p.sent ? 1 : 0); p.gone.set(p.sent ? 1 : 0); if (p.paid && next !== "split") be(p, gold, 0); else be(p, p.colour, 0.9); }
      ring = shares.inn.slice(); if (!shares.has(you)) you.span.set(0);
      whole = next === "wait" && list.length > 1 && friendsIn().every((p) => p.paid); if (whole) { be(you, gold, 0); B.gap.set(-0.002); B.flip.set(TAU); } o.onChange(null);
    },
    show(next: Scene, id?: number) {
      if (at === "split" && next === "send") B.s.v += 1.2; at = next; vel = 0; held = null; const p = id == null ? undefined : find(id); if (p) sel = p;
      // Back to sharing it out: everyone is on the coin again, in their own colours.
      if (next === "split") { open(); for (const q of all) { q.sent = false; q.gone.t = 0; if (q.paid) { q.paid = false; if (q !== you) become(q, q.colour, 0.9); } } }
      if (next === "wait") for (const q of friendsIn()) if (!q.paid && !q.sent) { q.sent = true; q.gone.t = 1; }
    },
    pick(id: number) { const p = find(id); if (p) sel = p; },
    /** The slice held up leaves with its message. */
    fly(id: number) { const p = find(id); if (!p || p.sent) return; p.sent = true; buzz("light"); p.gone.t = 1; p.gone.v = 1.6; spark(p.w, 16, 0.9); },
    /** It comes back as gold and lands; the last one closes the coin. */
    paid(id: number) { const p = find(id); if (!p || p.paid) return; p.paid = true; p.left = 0; be(p, gold, 0); p.hero.set(1); p.gone.set(1); p.gone.t = 0; later(340, () => land(p)); },
    unpaid(id: number, left: number) { const p = find(id); if (!p || !p.paid) return; p.paid = false; p.sent = true; p.left = left; open(); become(p, p.colour, 0.9); p.gone.t = 1; },
    /** On the friend's own page: their slice turns to gold in their hand. */
    turnGold(id: number, seen = true) { const p = find(id); if (!p || p.paid) return; p.paid = true; if (!seen) return be(p, gold, 0); become(p, gold, 0, { x: Math.cos(p.mid) * 0.98, y: Math.sin(p.mid) * 0.98 }); spark(p.w, 34, 1.2); buzz("success"); p.turn.v += 9; },
    /** While something is typed at the top, the coin makes room and the row steps out. */
    typing(on: boolean) { typing = on; held = null; },
    dark(on: boolean) { dark = on; look(); }, size, dispose,
  };

  // ---- where things are, in the picture and on the glass
  let W = 390, H = 796, K = 1, CY = 330, U = 138, TY = 600, small = false, dark = o.dark; const sway = calm ? 0 : 1;
  const wx = (x: number) => (x - W / 2) / U, wy = (y: number) => (H / 2 - y) / U, back = new T.Matrix4(), eye = new T.Vector3(), ray = new T.Vector3();
  const toCoin = (x: number, y: number): Dot => { V.set((x / W) * 2 - 1, 1 - (y / H) * 2, 0.5).unproject(cam); back.copy(bill.matrixWorld).invert(); eye.copy(cam.position).applyMatrix4(back); ray.copy(V).applyMatrix4(back).sub(eye); const t = (TH / 2 - eye.z) / ray.z; return { x: eye.x + ray.x * t, y: eye.y + ray.y * t }; };
  const toGlass = (v: T.Vector3) => { v.project(cam); return [((v.x + 1) * W) / 2, ((1 - v.y) * H) / 2]; };
  const who = (c: Dot) => { const a = mod(Math.atan2(c.y, c.x) - spin); return ring.find((p) => a >= p.a0 && a < p.a1) ?? ring[0]; };
  const rooms: (T.Texture | null)[] = [null, null];
  function look() { const i = dark ? 0 : 1; scene.environment = rooms[i] ??= room(gl, !dark); gl.toneMappingExposure = dark ? 1.02 : 1; (shade.material as T.MeshBasicMaterial).opacity = dark ? 0.9 : 0.55; floor.color.set(dark ? "#101216" : "#23272d"); }
  let cap = 2.5;
  function size() {
    const r = o.stage.getBoundingClientRect(), css = getComputedStyle(o.stage), top = parseFloat(css.paddingTop) || 0, low = parseFloat(css.paddingBottom) || 0;
    if (!r.width || !r.height) return;
    K = Math.min(r.width / 390, r.height / 600, 1.1); W = r.width / K; H = r.height / K; small = H - (top + low) / K < 720;
    U = small ? 118 : 158; CY = (small ? 268 : 334) + (top / K) * 0.7; TY = H - (small ? 134 : 158) / Math.max(1, K) - low / K;
    if (!small && H > 860) { CY += (H - 860) * 0.35; TY -= (H - 860) * 0.1; }
    cam.aspect = W / H; const D = H / (2 * U * Math.tan((12 * PI) / 180)); cam.position.set(0, 0, D); cam.near = D - 6; cam.far = D + 8; cam.updateProjectionMatrix(); cam.updateMatrixWorld();
    gl.setPixelRatio(Math.min(cap, devicePixelRatio || 1)); gl.setSize(r.width, r.height, false);
  }

  // ---- one frame
  let raf = 0, was = 0, slow = 16, eased = 2; const tilt = [0, 0];
  function frame(t: number) {
    raf = requestAnimationFrame(frame);
    const gap = t - was, d = Math.min(0.03, gap / 1000 || 0.016); was = t; now = t / 1000;
    const home = at === "split" || at === "wait"; B.x.t = W / 2; B.y.t = home ? CY + (typing ? 46 : 0) : at === "send" ? (small ? 112 : 128) + (CY - (small ? 268 : 334)) : -140; B.s.t = home ? 1 : at === "send" ? 0.4 : 0.3;
    B.rx.t = (at === "send" ? -0.75 : -0.62) + tilt[1] * 0.2 + sway * Math.sin(now * 0.7) * 0.025; B.ry.t = tilt[0] * 0.24 + sway * Math.sin(now * 0.53) * 0.05;
    if (!held?.spin) { spin += vel * d; vel *= Math.exp(-1.3 * d); if (Math.abs(vel) < 0.02) vel = 0; }
    for (const s of Object.values(B)) s.step(d);
    high = wy(B.y.x); bill.position.set(wx(B.x.x), high, 0); bill.rotation.set(B.rx.x + B.flip.x, B.ry.x, 0); bill.scale.setScalar(Math.max(0.01, B.s.x)); bill.updateMatrixWorld(); lay.copy(bill.quaternion).multiply(Q.setFromAxisAngle(UP, spin));
    for (const p of all) { p.span.step(d); if (p.span.x < 0) p.span.x = 0; } lie();
    const out = all.filter((p) => p !== you && !shares.has(p)).slice(0, ROW), places = out.length + (o.add ? 1 : 0), place = (k: number) => W / 2 + (k - (places - 1) / 2) * Math.min(72, 340 / places);
    const one = whole && Math.abs(B.flip.x - B.flip.t) < PI * 1.5; // closed once it has turned away
    for (const p of all) {
      const inRing = ring.includes(p) && (!one || p === you), alone = ring.length < 2 || one, h = held?.slice === p ? held : null; p.m.visible = inRing && p.a1 - p.a0 > 0.03; p.label.m.visible = p.m.visible;
      p.px.t = h?.dx ?? 0; p.py.t = h?.dy ?? 0; p.pz.t = h ? 0.24 : 0; p.px.k = p.py.k = h ? 900 : 190; p.px.c = p.py.c = h ? 55 : 19;
      p.hero.t = ((at === "send" || at === "friend") && p === sel) || (p.sent && !p.paid) || (p.paid && p.gone.x > 0.1 && p.hero.t) ? 1 : 0;
      for (const s of [p.px, p.py, p.pz, p.hero, p.gone, p.turn]) s.step(d);
      if (p.fresh && p.a1 - p.a0 > 0.12) { const f = p.fresh.at, a = f ? Math.atan2(f.y, f.x) - spin : p.mid, r = f ? Math.hypot(f.x, f.y) : 0.7; p.fresh = null; blade(p.a0); blade(p.a1); become(p, p.colour, 0.9, { x: Math.cos(a) * r, y: Math.sin(a) * r }); }
      const u = p.slice.u; p.flood = Math.min(3, p.flood + d * (p.paid ? 1.15 : 2.1)); u.uF.value = p.flood; u.uG.value = p.flood < 2 ? 0.75 * (1 - p.flood / 2) : 0;
      if (p.m.visible) {
        const k = `${p.a0.toFixed(4)},${p.a1.toFixed(4)},${B.gap.x.toFixed(4)},${alone}`; if (k !== p.was) { p.was = k; cut(p.shape, p.a0, p.a1, B.gap.x, alone); }
        // From its place in the coin to being held up on its own.
        const e = p.hero.x; V.set(p.cx, p.cy, 0).applyAxisAngle(UP, spin); V.x += p.px.x; V.y += p.py.x; V.z += p.pz.x; V.applyMatrix4(bill.matrixWorld);
        const theirs = at === "friend", hy = (theirs ? (small ? 262 : 318) : small ? 268 : 300) + CY - (small ? 268 : 334), hs = (theirs ? 1.2 : 1.5) * (small ? 0.82 : 1), big = clamp((p.a1 - p.a0) / 1.3, 0.5, 1.5);
        V2.set(sway * Math.sin(now * 0.9) * 0.02, wy(hy) + p.gone.x * 4.6 + sway * Math.sin(now * 1.3) * 0.025 + (held?.flick && p === sel ? held.up! : 0), 0.35 + Math.sin(clamp(e) * PI) * 0.9); V.lerp(V2, e); p.w.copy(V);
        E.set(-0.52 + tilt[1] * 0.3 + sway * Math.sin(now * 0.8) * 0.07, sway * Math.sin(now * 0.62) * 0.34 + tilt[0] * 0.5 + p.turn.x, PI / 2 - p.mid); Q.setFromEuler(E); Q2.copy(lay).slerp(Q, clamp(e));
        p.m.matrix.compose(V, Q2, V2.setScalar(mix(B.s.x, hs / Math.sqrt(big), e))).multiply(M.makeTranslation(-p.cx, -p.cy, 0)); p.m.matrixWorldNeedsUpdate = true;
        // Its amount, always the right way up.
        const real = p.left || p.amt; p.shown += (real - p.shown) * (held?.edge || calm ? 1 : 0.28); if (Math.abs(real - p.shown) < Math.max(1, real / 1500)) p.shown = real;
        const w = p.a1 - p.a0, isGold = p.paid || (p === you && whole), up = mix(-spin, p.mid - PI / 2, clamp(e)), r = alone ? 0 : w > PI * 1.2 ? 0.45 : 0.64, ls = Math.min(0.6, 0.2 + w * 0.32) * clamp((w - 0.22) * 6);
        p.label.m.visible = ls > 0.05 && !alone; u.uC.value.set(Math.cos(p.mid) * r, Math.sin(p.mid) * r, alone ? 0 : clamp(ls * 2));
        if (p.label.m.visible) { p.label.press(o.money(Math.round(p.shown)), p.name, p === you && !isGold ? "#f6d494" : "#fffaf0", "rgba(20,10,4,.6)"); M.makeTranslation(Math.cos(p.mid) * r, Math.sin(p.mid) * r, TH / 2 + 0.004).multiply(M2.makeRotationZ(up)).multiply(M2.makeScale(ls, ls, 1)); p.label.m.matrix.multiplyMatrices(p.m.matrix, M); p.label.m.matrixWorldNeedsUpdate = true; }
        if (p !== you) { const m = p.wait.m, on = p.sent && !p.paid && at !== "split" ? (at === "wait" && sel !== p && friendsIn().length > 1 ? 0.42 : 0.95) : 0; m.material.opacity += (on - m.material.opacity) * 0.12; m.visible = m.material.opacity > 0.02; if (m.visible) { p.wait.press(o.money(real), p.name, "#e2c17c", "rgba(0,0,0,.5)"); const a = p.mid + spin; m.position.set(Math.cos(a) * 0.62, Math.sin(a) * 0.62, -TH / 2 + 0.002); m.scale.setScalar(Math.max(0.05, ls * 0.92)); } }
      } else p.wait.m.visible = false;
      if (p === you) { p.chip.visible = false; continue; }
      // The chip waiting below.
      const k = out.indexOf(p), hc = held?.chip === p;
      if (hc) { p.x.t = held!.x; p.y.t = held!.y; p.z.t = 0.55; p.s.t = 1.12; } else if (shares.has(p)) { p.s.t = 0; p.z.t = 0.1; } else { if (k >= 0) p.x.t = place(k); p.y.t = k >= 0 && at === "split" && !typing ? TY : H + 90; p.z.t = 0; p.s.t = 1; }
      p.x.k = p.y.k = hc ? 900 : 190; p.x.c = p.y.c = hc ? 56 : 20; for (const s of [p.x, p.y, p.z, p.s]) s.step(d);
      p.chip.visible = p.s.x > 0.03 && p.y.x < H + 60; if (p.chip.visible) { p.chip.position.set(wx(p.x.x), wy(p.y.x), p.z.x); p.chip.scale.setScalar((p.s.x * 138) / U); p.chip.rotation.set(-0.32 - clamp(p.y.v / 2600, -0.5, 0.5) + tilt[1] * 0.2 + sway * Math.sin(now * 1.1 + p.id) * 0.06, clamp(p.x.v / 1500, -0.7, 0.7) + tilt[0] * 0.3 + sway * Math.sin(now * 0.8 + p.id * 1.7) * 0.07, 0); }
      const off = at !== "split" || k < 0; if (p.el!.classList.contains("off") !== off) { p.el!.classList.toggle("off", off); p.el!.tabIndex = off ? -1 : 0; p.el!.setAttribute("aria-hidden", String(off)); }
      if (!off) p.el!.style.transform = `translate(${p.x.x * K - 38}px,${p.y.x * K - 32}px)`;
    }
    if (o.add) o.add.style.transform = `translate(${place(places - 1) * K - 38}px,${TY * K - 32}px)`;
    while (beads.length < shares.inn.length) { const m = new T.Mesh(beadShape, beadMetal); bill.add(m); beads.push({ m, s: new Spring(0, 240, 17) }); }
    beads.forEach((b, i) => { const p = shares.inn[i]; b.s.t = at === "split" && shares.inn.length > 1 && p ? (held?.edge && held.p === p ? 1.35 : 1) : 0; b.s.step(d); b.m.visible = b.s.x > 0.02; if (p && b.m.visible) { const a = p.a1 + spin; b.m.position.set(Math.cos(a) * 1.025, Math.sin(a) * 1.025, TH / 2 - 0.01); b.m.scale.setScalar(b.s.x); } });
    if (held?.edge) blade(held.p!.a1, 0.75);
    for (const b of blades) { b.m.visible = b.o > 0.02; if (!b.m.visible) continue; const a = b.a + spin; b.m.position.set(Math.cos(a) * 0.52, Math.sin(a) * 0.52, TH / 2 + 0.012); b.m.rotation.z = a; b.m.material.opacity = clamp(b.o * (dark ? 1 : 1.3)); b.o *= Math.exp(-3.4 * d); }
    for (let i = 0; i < GRAINS; i++) { const g = grains[i]; if (g.l <= 0) { where[i * 3] = 99; continue; } g.l -= d; g.y -= 1.9 * d; where[i * 3] += g.x * d; where[i * 3 + 1] += g.y * d; where[i * 3 + 2] += g.z * d; } cloud.attributes.position.needsUpdate = true;
    if (!pressed) { tilt[0] *= Math.exp(-3 * d); tilt[1] *= Math.exp(-3 * d); }
    gl.render(scene, cam);
    if (gap < 250) slow = slow * 0.96 + gap * 0.04; if (slow > 21 && now - eased > 1.5 && cap > 1.25) { cap *= 0.8; eased = now; slow = 16; size(); }
  }

  // ---- fingers
  const spot = (e: PointerEvent) => { const r = o.stage.getBoundingClientRect(); return [(e.clientX - r.left) / K, (e.clientY - r.top) / K]; };
  const note = (h: Held, ...v: number[]) => { h.h.push([now, ...v]); if (h.h.length > 5) h.h.shift(); };
  const speed = (h: Held, i: number) => { const a = h.h[0], b = h.h[h.h.length - 1]; return a && b ? (b[i] - a[i]) / Math.max(0.016, b[0] - a[0]) : 0; };
  function down(e: PointerEvent) {
    if (held || (e.target as HTMLElement).closest("button:not(.co-nm), .co-add, a, input, .co-pane")) return;
    const [x, y] = spot(e), base = { id: e.pointerId, h: [] as number[][], sx: x, sy: y, x, y }; pressed = true; o.stage.setPointerCapture(e.pointerId); held = base;
    if (at === "send") { held = { ...base, flick: true, up: 0, h: [[now, y]] }; return; } if (at === "friend") return;
    if (at === "split") {
      let best: Body | null = null, near = 42; for (const p of all) { if (p === you || shares.has(p) || p.el!.classList.contains("off")) continue; const l = Math.hypot(p.x.x - x, p.y.x + 6 - y); if (l < near) { near = l; best = p; } } if (best) { held = { ...base, chip: best, h: [[now, x, y]] }; buzz("selection"); return; }
      const n = shares.inn.length; if (n > 1) { let i = -1; near = 30; beads.forEach((b, k) => { if (!shares.inn[k]) return; const [a, c] = toGlass(b.m.getWorldPosition(V2)), l = Math.hypot(a - x, c - y); if (l < near) { near = l; i = k; } }); if (i >= 0) { vel = 0; held = { ...base, edge: true, p: shares.inn[i], q: shares.inn[(i + 1) % n], wrap: i === n - 1 }; buzz("selection"); changed(); return; } }
    }
    const c = toCoin(x, y); if (Math.hypot(c.x, c.y) > 1.08) return; vel = 0; held = { ...base, c, ang: Math.atan2(c.y, c.x), p: who(c) };
  }
  function move(e: PointerEvent) {
    const [x, y] = spot(e); if (pressed || e.pointerType === "mouse") { tilt[0] = clamp((x - W / 2) / (W / 2), -1, 1); tilt[1] = clamp((y - CY) / 300, -1, 1); }
    const h = held; if (!h || h.id !== e.pointerId) return;
    if (h.flick) { h.up = clamp((h.sy - y) / U, -0.15, 4); note(h, y); return; }
    if (h.chip) { h.x = x; h.y = y - 14; h.moved ||= Math.hypot(x - h.sx, y - h.sy) > 7; const c = toCoin(x, y - 14); h.over = Math.hypot(c.x, c.y) < 1.1 ? c : null; note(h, x, y); return; }
    if (h.edge) {
      const c = toCoin(x, y), a = mod(Math.atan2(c.y, c.x) - spin), p = h.p!, q = h.q!, sum = ((p.amt + q.amt) / o.total) * TAU; if (!sum) return;
      let w = mod(a - p.a0); if (w > sum) w = w - sum < (TAU - sum) / 2 ? sum : 0; if (sum > TAU - 0.01) { const old = (p.amt / o.total) * TAU; if (Math.abs(w - old) > PI) w = old > PI ? TAU : 0; }
      const keep = p.a0; if (shares.pair(p, q, (w / TAU) * o.total)) buzz("selection"); w = (p.amt / o.total) * TAU; for (const z of shares.inn) z.span.set(z.amt / o.total); if (h.wrap) spin += keep + w - TAU; changed(); return;
    }
    if (!h.c) return; const c = toCoin(x, y);
    if (!h.spin && !h.slice) { if (Math.hypot(x - h.sx, y - h.sy) < 7) return; const dx = c.x - h.c.x, dy = c.y - h.c.y, rx = Math.cos(h.ang!), ry = Math.sin(h.ang!); if (at === "split" && h.p !== you && shares.inn.length > 1 && dx * rx + dy * ry > Math.abs(dy * rx - dx * ry) * 0.7) { h.slice = h.p; h.dx = h.dy = 0; buzz("selection"); } else h.spin = true; h.last = Math.atan2(c.y, c.x); }
    if (h.slice) { h.dx = c.x - h.c.x; h.dy = c.y - h.c.y; h.x = x; h.y = y; } else { const a = Math.atan2(c.y, c.x); spin += mod(a - h.last! + PI) - PI; h.last = a; note(h, spin); }
  }
  function lift(e: PointerEvent) {
    const h = held; if (!h || h.id !== e.pointerId) return; pressed = false; held = null; const dropped = e.type === "pointercancel";
    if (h.flick) { const up = h.up!; sel.gone.set(up / 4.6); sel.gone.t = 0; if (!dropped && (up > 0.55 || (speed(h, 1) < -500 && up > 0.1))) o.onFlick(); return; }
    if (h.chip) {
      const p = h.chip; if (dropped) return; if (!h.moved) return join(p); const vy = speed(h, 2);
      if (h.over) { const g = mod(Math.atan2(h.over.y, h.over.x) - spin), k = shares.inn.findIndex((q) => (q.a0 + q.a1) / 2 > g); join(p, k < 1 ? shares.inn.length : k, h.over); } else if (vy < -700) join(p); else { p.x.v = clamp(speed(h, 1), -2000, 2000); p.y.v = clamp(vy, -2000, 2000); } return;
    }
    if (h.slice) { if (!dropped && Math.hypot(h.dx!, h.dy!) > 0.42) leave(h.slice, h.x, h.y); return; }
    if (h.spin) { const last = h.h[h.h.length - 1]; vel = !last || now - last[0] > 0.06 ? 0 : clamp(speed(h, 1), -12, 12); return; }
    if (h.edge) changed(); else if (h.c && !dropped) o.onTap(h.p!.id);
  }
  o.stage.addEventListener("pointerdown", down); o.stage.addEventListener("pointermove", move); o.stage.addEventListener("pointerup", lift); o.stage.addEventListener("pointercancel", lift);
  const again = () => { rooms[0] = rooms[1] = null; look(); }; cv.addEventListener("webglcontextrestored", again);
  const watch = new ResizeObserver(size); watch.observe(o.stage);

  function dispose() {
    gone = true; cancelAnimationFrame(raf); timers.forEach(clearTimeout); watch.disconnect();
    o.stage.removeEventListener("pointerdown", down); o.stage.removeEventListener("pointermove", move); o.stage.removeEventListener("pointerup", lift); o.stage.removeEventListener("pointercancel", lift);
    for (const p of all) p.el?.remove(); cv.removeEventListener("webglcontextrestored", again); cv.remove();
    scene.traverse((x) => { if (x instanceof T.Mesh || x instanceof T.Points) { x.geometry.dispose(); const m = x.material as T.MeshBasicMaterial; m.map?.dispose(); m.dispose(); } }); art.line.dispose(); art.relief.dispose(); for (const r of rooms) r?.dispose(); gl.dispose(); gl.forceContextLoss();
  }

  shares.inn = [you]; shares.even(); you.span.set(1); look(); size(); people(o.people); B.x.set(W / 2); B.y.set(CY); aim(); you.shown = you.amt;
  all.forEach((p, i) => { p.x.set(W / 2 + (i - 2) * 72); p.y.set(H + 90 + i * 30); }); lie(); gl.compile(scene, cam); raf = requestAnimationFrame((t) => { was = t; frame(t); });
  if ((window as any).__coinTest) (window as any).__coin = { api, all, get s() { return { at, spin, K, H, W, CY, TY, whole }; }, px: (a: number, r: number) => toGlass(new T.Vector3(Math.cos(a + spin) * r, Math.sin(a + spin) * r, TH / 2).applyMatrix4(bill.matrixWorld)).map((v) => v * K) };
  return api;
}
export type Coin = ReturnType<typeof makeCoin>;
export type { Plate };
