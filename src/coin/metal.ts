/** What the coin is made of: the engraving (the rosette of Folio's cards), the room it reflects, and metal that changes colour from where it's touched. */
import * as T from "three";
import { GOLD } from "./colours.ts";

export const TAU = Math.PI * 2;
export const gold = new T.Color(GOLD);
export const texture = (c: HTMLCanvasElement, srgb = false) => { const t = new T.CanvasTexture(c); t.anisotropy = 8; if (srgb) t.colorSpace = T.SRGBColorSpace; return t; };
export const canvas = (w: number, h = w) => { const c = document.createElement("canvas"); c.width = w; c.height = h; return c; };

/** The lines, as a picture and as a relief worked out from it. The paying card's last digits decide the pattern. */
export function engrave(seed: number, size = 1280) {
  const line = canvas(size), c = line.getContext("2d", { willReadFrequently: true })!;
  c.fillStyle = "#000"; c.fillRect(0, 0, size, size); c.translate(size / 2, size / 2); c.scale(size / 2, size / 2); c.strokeStyle = "#fff";
  const curve = (f: (t: number) => number, w: number, a = 1) => { c.globalAlpha = a; c.lineWidth = w; c.beginPath(); for (let i = 0; i <= 900; i++) { const t = (i / 900) * TAU, r = f(t); c.lineTo(Math.cos(t) * r, Math.sin(t) * r); } c.stroke(); };
  const petals = 10 + (seed % 5), twist = 1.6 + (seed % 7) * 0.25, deep = 0.13;
  for (let i = 0; i < 34; i++) curve((u) => Math.min(0.885, (0.055 + i * 0.0246) * (1 + deep * Math.sin(petals * u + i * twist * 0.05) + deep * 0.42 * Math.sin((petals * 2 + 3) * u - i * 0.09))), 0.0052, 1 - i * 0.012);
  c.globalAlpha = 1; c.strokeStyle = "#000"; c.lineWidth = 0.13; c.beginPath(); c.arc(0, 0, 0.955, 0, TAU); c.stroke(); c.strokeStyle = "#fff"; curve(() => 0.9, 0.006); curve(() => 0.955, 0.004);
  const relief = canvas(size), g = relief.getContext("2d")!, src = c.getImageData(0, 0, size, size).data, out = g.createImageData(size, size), d = out.data;
  const h = (x: number, y: number) => src[(Math.min(size - 1, Math.max(0, y)) * size + Math.min(size - 1, Math.max(0, x))) * 4];
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const i = (y * size + x) * 4, dx = (h(x + 1, y) - h(x - 1, y)) / 255, dy = (h(x, y + 1) - h(x, y - 1)) / 255, l = Math.hypot(dx, dy, 1);
    d[i] = 128 + (dx / l) * 127; d[i + 1] = 128 - (dy / l) * 127; d[i + 2] = 128 + 127 / l; d[i + 3] = 255;
  }
  g.putImageData(out, 0, 0);
  return { line: texture(line), relief: texture(relief) };
}
export type Engraving = ReturnType<typeof engrave>;

/** Soft boxes of light around the coin, by day or by night. */
export function room(gl: T.WebGLRenderer, day: boolean) {
  const s = new T.Scene(); s.background = new T.Color(day ? 0x6d7378 : 0x14161a);
  const box = (x: number, y: number, z: number, w: number, h: number, c: string, i: number) => { const m = new T.Mesh(new T.PlaneGeometry(w, h), new T.MeshBasicMaterial({ color: new T.Color(c).multiplyScalar(i), side: T.DoubleSide })); m.position.set(x, y, z); m.lookAt(0, 0, 0); s.add(m); };
  box(-5, 7, 5, 5, 3, "#fff3df", day ? 7.5 : 6); box(6, 5, 3, 1.6, 7, "#dfeaff", day ? 6 : 4.5); box(0, -7, 4, 9, 1.4, "#ffdba6", 3.2);
  box(-7, -1, 3, 1, 6, "#ffffff", 2.6); box(1, 3, 8, 2.6, 1, "#ffffff", day ? 2.6 : 3.2); box(0, 9, -3, 10, 3, "#ffffff", 3);
  const p = new T.PMREMGenerator(gl), t = p.fromScene(s, 0.025).texture; p.dispose();
  s.traverse((o) => { if (o instanceof T.Mesh) { o.geometry.dispose(); (o.material as T.Material).dispose(); } });
  return t;
}

/** From colour A to colour B (uF is how far the change has spread), with gold in the lines (uI), and how much of a metal each is (uM). uC is where the words sit: calmer there. */
export function metal(colour: string, e: Engraving, rough = 0.3) {
  const u = {
    uA: { value: new T.Color(colour) }, uB: { value: new T.Color(colour) }, uIA: { value: 0 }, uIB: { value: 0 }, uO: { value: new T.Vector2() }, uC: { value: new T.Vector3() },
    uF: { value: 3 }, uG: { value: 0 }, uMA: { value: 0 }, uMB: { value: 0 }, uL: { value: e.line }, uGold: { value: gold },
  };
  const m = new T.MeshPhysicalMaterial({ color: "#fff", metalness: 1, roughness: rough, normalMap: e.relief, normalScale: new T.Vector2(0.9, 0.9), clearcoat: 0.35, clearcoatRoughness: 0.3 });
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader.replace("#include <common>", "#include <common>\nvarying vec2 vP;").replace("#include <begin_vertex>", "#include <begin_vertex>\nvP=position.xy;");
    s.fragmentShader = s.fragmentShader
      .replace("#include <common>", "#include <common>\nvarying vec2 vP;uniform vec3 uA,uB,uGold;uniform float uIA,uIB,uF,uG,uMA,uMB;uniform vec2 uO;uniform vec3 uC;uniform sampler2D uL;")
      .replace("#include <color_fragment>", `float fd=distance(vP,uO)+.05*sin(atan(vP.y-uO.y,vP.x-uO.x)*7.);float ff=1.-smoothstep(uF-.05,uF+.05,fd);float ll=texture2D(uL,vP*.5+.5).r;
        float qq=uC.z*exp(-pow(distance(vP,uC.xy)/.27,4.));ll*=1.-.9*qq;diffuseColor.rgb=mix(uA,uB,ff);diffuseColor.rgb=mix(diffuseColor.rgb,uGold,ll*mix(uIA,uIB,ff));
        diffuseColor.rgb*=1.-.74*qq*mix(uMA,uMB,ff);float mm=max(mix(uMA,uMB,ff),ll*mix(uIA,uIB,ff));`)
      .replace("#include <metalnessmap_fragment>", "#include <metalnessmap_fragment>\nmetalnessFactor=mix(.3,1.,mm);")
      .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor=mix(.42,.27,mm);")
      .replace("#include <normal_fragment_maps>", "#include <normal_fragment_maps>\nnormal=normalize(mix(normal,nonPerturbedNormal,qq*.85));")
      .replace("#include <emissivemap_fragment>", "#include <emissivemap_fragment>\ntotalEmissiveRadiance+=vec3(1.,.72,.3)*exp(-pow((fd-uF)*16.,2.))*uG;");
  };
  m.customProgramCacheKey = () => "coin";
  return { m, u };
}
export type Metal = ReturnType<typeof metal>;

/** Words pressed into the metal; long ones are written smaller. */
const FONT = '-apple-system,"SF Pro Display",system-ui,sans-serif';
export function plate(w: number, h: number) {
  const c = canvas(w, h), t = texture(c, true), m = new T.Mesh(new T.PlaneGeometry(1, h / w), new T.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false, toneMapped: false }));
  m.renderOrder = 3; let was = "";
  return { m, press(big: string, small: string, ink: string, lit: string) {
    const key = `${big}|${small}|${ink}`; if (key === was) return; was = key;
    const g = c.getContext("2d")!; g.clearRect(0, 0, w, h); g.textAlign = "center";
    const write = (text: string, weight: number, size: number, gap: string, y: number) => {
      g.letterSpacing = gap; g.font = `${weight} ${size}px ${FONT}`; const fit = Math.min(1, (w * 0.94) / Math.max(1, g.measureText(text).width)); g.font = `${weight} ${size * fit}px ${FONT}`;
      for (const [dy, col] of [[2.5, lit], [0, ink]] as const) { g.fillStyle = col; g.fillText(text, w / 2, y + dy); }
    };
    write(big, 650, h * 0.44, "-3px", h * (small ? 0.45 : 0.66)); if (small) write(small, 550, h * 0.25, "-1px", h * 0.8);
    t.needsUpdate = true;
  } };
}
export type Plate = ReturnType<typeof plate>;
