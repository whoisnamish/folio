/**
 * The owner's heat map, drawn over the live app: walk through the screens and see where people tap.
 * Counts are anonymous (ui/taps.ts). Taps here aren't counted while it's on.
 */
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useApp } from "../ctx.ts";
import { Icon } from "../ui/Icon.tsx";
import { Sheet, useLoad, useSheetClose } from "../ui/kit.tsx";
import { loadHeat, TAP_GRID } from "../ui/taps.ts";

type Spot = { screen: string; layer: string; x: number; y: number; n: number };
const NAMES: Record<string, string> = { home: "Home", activity: "Activity", plan: "Budget", invest: "Invest", cards: "Cards", statements: "Statements", settings: "Profile", market: "Market" };

/** Soft blobs whose heat adds up, then coloured from blue (rare) to red (most). */
function paint(cv: HTMLCanvasElement, spots: Spot[], w: number, h: number, at: (s: Spot) => [number, number]) {
  cv.width = w; cv.height = h;
  const c = cv.getContext("2d", { willReadFrequently: true })!;
  const max = Math.max(1, ...spots.map((s) => s.n));
  for (const s of spots) {
    const [x, y] = at(s), r = 34;
    if (y < -r || y > h + r) continue;
    const g = c.createRadialGradient(x, y, 0, x, y, r);
    g.addColorStop(0, `rgba(0,0,0,${0.18 + 0.72 * Math.sqrt(s.n / max)})`); g.addColorStop(1, "rgba(0,0,0,0)");
    c.fillStyle = g; c.fillRect(x - r, y - r, r * 2, r * 2);
  }
  const img = c.getImageData(0, 0, w, h), d = img.data;
  for (let i = 0; i < d.length; i += 4) {
    const a = d[i + 3] / 255; if (!a) continue;
    const hue = 240 * (1 - Math.min(1, a * 1.1)), f = (n: number) => { const k = (n + hue / 30) % 12; return 255 * (0.52 - 0.48 * Math.max(-1, Math.min(k - 3, 9 - k, 1))); };
    d[i] = f(0); d[i + 1] = f(8); d[i + 2] = f(4); d[i + 3] = Math.min(200, 60 + a * 190);
  }
  c.putImageData(img, 0, 0);
}

export function HeatMap({ onClose }: { onClose: () => void }) {
  const { tab } = useApp();
  const device = innerWidth >= 900 ? "desktop" as const : "phone" as const;
  const { data, error } = useLoad(() => loadHeat(device, 14), [device]);
  const cv = useRef<HTMLCanvasElement>(null);
  const [list, setList] = useState(false);
  useEffect(() => { document.documentElement.dataset.heat = "1"; return () => { delete document.documentElement.dataset.heat; }; }, []);
  useEffect(() => {
    if (!data) return;
    let last = "";
    const draw = () => {
      const el = cv.current; if (!el) return;
      const sheets = document.querySelectorAll<HTMLElement>(".sheet:not([data-layer=heat])"), sheet = sheets[sheets.length - 1], r = sheet?.getBoundingClientRect(), scroll = sheet?.querySelector(".sheet-body")?.scrollTop ?? 0;
      const key = [tab, scrollY, innerWidth, innerHeight, sheet?.dataset.layer, r?.top, scroll].join();
      if (key === last) return; last = key;
      const cell = innerWidth / TAP_GRID.cols, row = TAP_GRID.row;
      const spots = data.spots.filter((s) => s.screen === tab && (sheet ? s.layer === sheet.dataset.layer : s.layer === "page" || s.layer === "bar"));
      paint(el, spots, innerWidth, innerHeight, (s) => sheet && r ? [r.left + ((s.x + 0.5) * r.width) / TAP_GRID.cols, r.top + (s.y + 0.5) * row - scroll]
        : s.layer === "bar" ? [(s.x + 0.5) * cell, innerHeight - (s.y + 0.5) * row] : [(s.x + 0.5) * cell, (s.y + 0.5) * row - scrollY]);
    };
    const t = setInterval(draw, 120); draw();
    return () => clearInterval(t);
  }, [data, tab]);
  const total = data?.spots.filter((s) => s.screen === tab).reduce((a, s) => a + s.n, 0) ?? 0;
  return <>{createPortal(<>
    <canvas ref={cv} className="heat" aria-hidden="true" />
    <div className="heat-bar" role="status"><b>{NAMES[tab]}</b><span>{error ?? (data ? `${total.toLocaleString("en-US")} taps, 14 days` : "Loading…")}</span><button onClick={() => setList(true)}>List</button><button aria-label="Turn the heat map off" onClick={onClose}><Icon name="x" /></button></div>
  </>, document.body)}{list && data && <HeatList data={data} tab={tab} onClose={() => setList(false)} />}</>;
}
function HeatList({ data, tab, onClose }: { data: { controls: { screen: string; layer: string; el: string; n: number }[] }; tab: string; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const here = data.controls.filter((c) => c.screen === tab), all = here.reduce((a, c) => a + c.n, 0) || 1;
  return (
    <Sheet closeRef={sheet.ref} title={`Taps on ${NAMES[tab]}`} onClose={onClose} layer="heat">
      <p className="footnote muted">“nothing” is a tap on something that isn't a button: people expected it to do something.</p>
      <div className="list rows2">{here.slice(0, 40).map((c) => <div className="r" key={c.layer + c.el}><span className="rt">{c.el}<small>{c.layer}</small></span><span className="rv num">{c.n} · {Math.round((c.n / all) * 100)}%</span></div>)}</div>
      {here.length === 0 && <p className="footnote muted">No taps on this screen yet.</p>}
    </Sheet>
  );
}
