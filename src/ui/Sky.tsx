import { useEffect, useState } from "react";

/**
 * Light-blue sky with soft clouds, drawn in code.
 *
 * Each cloud is a cluster of white ellipses pushed through fractal noise (feTurbulence →
 * feDisplacementMap) for billowy edges, blurred for softness, and shaded with a faint blue-grey
 * underside. The SVG is rendered once into a bitmap and used as a fixed background, so it costs
 * nothing while scrolling or animating. Until the bitmap is ready (or if drawing fails) the plain sky
 * gradient shows.
 */
const W = 1600, H = 1000;

/**
 * Where clouds may form (cx, cy, rx, ry, strength): a heavy band across the top, a mass on the right,
 * lighter drifts lower down — as in the reference sky.
 */
const ZONES: [number, number, number, number, number][] = [
  [820, 0, 1050, 300, 1], [1520, 300, 420, 300, 1], [120, 220, 360, 200, 0.9],
  [1000, 470, 300, 140, 0.7], [280, 660, 460, 190, 0.75], [1260, 780, 560, 220, 0.85], [700, 1000, 760, 200, 0.8],
];

export function skySvg() {
  const zones = ZONES.map(([cx, cy, rx, ry, k]) => `<ellipse cx="${cx}" cy="${cy}" rx="${rx}" ry="${ry}" fill="url(#zone)" opacity="${k}"/>`).join("");
  // Fractal noise gives the density (alpha); the same noise lit from above shades the undersides
  // blue-grey, which makes the clouds read as volumes rather than cut-outs.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${W}" height="${H}" viewBox="0 0 ${W} ${H}">
    <defs>
      <linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#8fc3ea"/><stop offset=".4" stop-color="#acd3ef"/><stop offset=".75" stop-color="#cfe5f4"/><stop offset="1" stop-color="#e6f1f8"/></linearGradient>
      <radialGradient id="zone"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#fff" stop-opacity=".75"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
      <mask id="m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><rect width="${W}" height="${H}" fill="#000"/>${zones}</mask>
      <filter id="cloud" x="0" y="0" width="100%" height="100%" color-interpolation-filters="sRGB">
        <feTurbulence type="fractalNoise" baseFrequency="0.0024 0.0046" numOctaves="6" seed="8" result="n"/>
        <feColorMatrix in="n" type="matrix" values="0 0 0 0 1  0 0 0 0 1  0 0 0 0 1  4.2 0 0 0 -1.62" result="density"/>
        <feDiffuseLighting in="n" surfaceScale="5" diffuseConstant="1.2" lighting-color="#ffffff" result="light"><feDistantLight azimuth="285" elevation="48"/></feDiffuseLighting>
        <feColorMatrix in="light" type="matrix" values="0.5 0 0 0 0.52  0 0.5 0 0 0.53  0 0 0.46 0 0.56  0 0 0 1 0" result="tint"/>
        <feComposite in="tint" in2="density" operator="in" result="body"/>
        <feGaussianBlur in="body" stdDeviation="2"/>
      </filter>
    </defs>
    <rect width="${W}" height="${H}" fill="url(#sky)"/>
    <g mask="url(#m)"><rect width="${W}" height="${H}" filter="url(#cloud)"/></g>
  </svg>`;
}

const KEY = "folio-sky-v1";
async function render(): Promise<string> {
  try { const hit = localStorage.getItem(KEY); if (hit) return hit; } catch { /* storage off */ }
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(skySvg());
  await img.decode();
  const c = document.createElement("canvas");
  c.width = W; c.height = H;
  c.getContext("2d")!.drawImage(img, 0, 0);
  const url = c.toDataURL("image/jpeg", 0.88);
  try { localStorage.setItem(KEY, url); } catch { /* too large or storage off */ }
  return url;
}

export function Sky() {
  const [url, setUrl] = useState<string | null>(() => { try { return localStorage.getItem(KEY); } catch { return null; } });
  useEffect(() => {
    if (url) return;
    let off = false;
    const run = () => render().then((u) => { if (!off) setUrl(u); }).catch(() => {});
    const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 200));
    idle(run);
    return () => { off = true; };
  }, [url]);
  return <div className="sky" aria-hidden="true">{url && <i className="on" style={{ backgroundImage: `url(${url})` }} />}</div>;
}
