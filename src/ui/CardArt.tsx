/**
 * A card's engraved picture behind a page's first number. It fades into the page, is soft where the words are, and moves a
 * little: the lines drift against the card and the foil changes its light. The fade and the soft spot are drawn into the
 * picture once, so all that ever moves is transform and opacity.
 */
import { useLayoutEffect, useMemo, useRef } from "react";
import { cardLook, patternSeed, type CardLook } from "../../shared/cardThemes.ts";
import type { Account } from "../api.ts";
import { cardLayers, cardPicture, type Picture } from "./cardPicture.ts";
import { useDark } from "./prefs.ts";
import { reducedMotion } from "./spring.ts";
import { markOf } from "./WalletCard.tsx";

type Mark = ReturnType<typeof markOf>;
/** A still picture, as it is on the card. */
export function Art({ look, seed, mark, className }: { look: CardLook; seed: number; mark?: Mark; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    let on = true;
    const put = (p: Picture) => { const c = ref.current; if (!on || !c) return; c.width = p.width; c.height = p.height; c.getContext("2d")!.drawImage(p, 0, 0); };
    const p = cardPicture(look, seed, 880, mark);
    if (p instanceof Promise) p.then(put); else put(p);
    return () => { on = false; };
  }, [look, seed, mark]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

const OVER = 0.05; // how far the picture reaches past its frame on every side, so moving never shows an edge
interface Frame { w: number; h: number; /** Where the words are, down from the top, and how tall. */ y: number; tall: number }
/** Fits the picture to its frame, softens it behind the words, and fades it out below. */
function finish(c: HTMLCanvasElement, from: Picture, { w, h, y, tall }: Frame) {
  const W = (c.width = Math.round(w * (1 + 2 * OVER))), H = (c.height = Math.round(h * (1 + 2 * OVER))), x = c.getContext("2d")!;
  const k = Math.max(W / from.width, H / from.height), dw = from.width * k, dh = from.height * k;
  x.drawImage(from, (W - dw) / 2, (H - dh) / 2, dw, dh);
  // Shrunk and stretched again is a blur that every phone can draw.
  const small = document.createElement("canvas"), soft = document.createElement("canvas"), s = small.getContext("2d")!, t = soft.getContext("2d")!;
  small.width = Math.max(1, Math.round(W / 4)); small.height = Math.max(1, Math.round(H / 4)); s.imageSmoothingQuality = "high"; s.drawImage(c, 0, 0, small.width, small.height);
  soft.width = Math.max(1, Math.round(W / 14)); soft.height = Math.max(1, Math.round(H / 14)); t.imageSmoothingQuality = "high"; t.drawImage(small, 0, 0, soft.width, soft.height);
  small.width = W; small.height = H; s.imageSmoothingQuality = "high"; s.drawImage(soft, 0, 0, W, H);
  const spot = (g: CanvasRenderingContext2D, op: GlobalCompositeOperation) => {
    const rx = Math.min(W * 0.62, h * 0.95), ry = tall * 0.5;
    g.save(); g.globalCompositeOperation = op; g.translate(W / 2, h * OVER + y); g.scale(rx, ry);
    const r = g.createRadialGradient(0, 0, 0, 0, 0, 1); r.addColorStop(0, "#000"); r.addColorStop(0.55, "rgba(0,0,0,0.92)"); r.addColorStop(1, "rgba(0,0,0,0)");
    g.fillStyle = r; g.fillRect(-9, -9, 18, 18); g.restore();
  };
  spot(s, "destination-in"); spot(x, "destination-out"); x.globalCompositeOperation = "lighter"; x.drawImage(small, 0, 0);
  x.globalCompositeOperation = "destination-in";
  const fade = x.createLinearGradient(0, 0, 0, H * 0.96); fade.addColorStop(0, "#000"); fade.addColorStop(0.36, "#000"); fade.addColorStop(0.7, "rgba(0,0,0,0.45)"); fade.addColorStop(1, "rgba(0,0,0,0)");
  x.fillStyle = fade; x.fillRect(0, 0, W, H); x.globalCompositeOperation = "source-over";
  small.width = small.height = soft.width = soft.height = 0;
}
const frame = () => new Promise((r) => requestAnimationFrame(r));

export function MovingArt({ look, seed, mark, className, y, tall }: { look: CardLook; seed: number; mark?: Mark; className: string; /** Where the words are when the picture is as tall as on a phone. */ y: number; tall: number }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = ref.current!; let on = true, timer = 0;
    const size = (): Frame => { const d = Math.min(2, devicePixelRatio || 1), w = el.clientWidth, h = el.clientHeight, base = Number(getComputedStyle(el).getPropertyValue("--h")) || h; return { w: w * d, h: h * d, y: (y + h - base) * d, tall: tall * d }; };
    const make = (p: Picture, cls: string) => { const c = document.createElement("canvas"); c.className = cls; finish(c, p, size()); return c; };
    const empty = (n: ParentNode) => { for (const c of n.querySelectorAll("canvas")) c.width = c.height = 0; }; // iPhones keep a canvas's memory until it's emptied
    const still = (p: Picture, late: boolean) => {
      if (!on) return;
      const c = make(p, "pa"); el.append(c); if (late) c.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
      if (reducedMotion() || !look.lines) return;
      // Once the page has settled, the picture is swapped for its pieces, one a frame, and those move.
      timer = window.setTimeout(async () => {
        const layers = await cardLayers(look, seed, 880, mark), all = document.createElement("div"); all.className = "pa-all";
        const deepest = Math.min(...layers.filter((l) => l.depth >= 0).map((l) => l.depth));
        const near = [0, 1].map(() => document.createElement("canvas"));
        const back = document.createElement("canvas"); back.width = near[0].width = near[1].width = layers[0].picture.width; back.height = near[0].height = near[1].height = layers[0].picture.height;
        const lights = new Map<number, number>();
        for (const l of layers) {
          if (l.depth < 0) back.getContext("2d")!.drawImage(l.picture, 0, 0);
          else { const light = lights.get(l.depth) ?? 0; lights.set(l.depth, light + 1); if (l.depth === deepest && lights.size === 1 && layers.length > 3) { if (!light) back.getContext("2d")!.drawImage(l.picture, 0, 0); } else near[light].getContext("2d")!.drawImage(l.picture, 0, 0); }
          if ("close" in l.picture) l.picture.close();
        }
        for (const [src, cls] of [[back, "pa far"], [near[0], "pa near"], [near[1], "pa near shine"]] as const) { if (on) { await frame(); if (on) all.append(make(src, cls)); } src.width = src.height = 0; }
        if (!on) return empty(all);
        el.append(all); const a = all.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 600, easing: "ease-out" });
        a.onfinish = () => { c.width = c.height = 0; c.remove(); };
      }, 700);
    };
    const p = cardPicture(look, seed, 880, mark);
    if (p instanceof Promise) p.then((q) => still(q, true)); else still(p, false);
    // Out of sight it rests.
    const o = new IntersectionObserver(([e]) => el.toggleAttribute("data-off", !e.isIntersecting)); o.observe(el);
    return () => { on = false; clearTimeout(timer); o.disconnect(); empty(el); el.replaceChildren(); };
  }, [look, seed, mark, y, tall]);
  return <div ref={ref} className={className} aria-hidden="true" />;
}

/** The card something was paid with. */
export function CardArt({ account: a }: { account?: Account }) {
  const look = useMemo(() => cardLook(a?.theme), [a?.theme]);
  return <MovingArt look={look} seed={patternSeed(look, a?.last4 ?? null)} mark={a && markOf(a)} className="card-art" y={250} tall={190} />;
}

/** The pictures behind the pages about money. Budget's is pale on the light sky, black and gold at night. */
export const PAGE_LOOKS = {
  gold: { lines: "rosette", press: null, colour: "ink", foil: "gold", seed: 8063 },
  sand: { lines: "rays", press: null, colour: "sand", foil: "silver", seed: 13003 },
  pay: { lines: "waves", press: "glow", colour: "forest", foil: "gold", seed: 410 },
  spent: { lines: "rosette", press: "dunes", colour: "navy", foil: "pearl", seed: 5527 },
} satisfies Record<string, CardLook>;
export type ArtPage = "budget" | "income" | "activity" | "ahead";
export function PageArt({ of }: { of: ArtPage }) {
  const dark = useDark(), look = of === "income" || of === "ahead" ? PAGE_LOOKS.pay : of === "activity" ? PAGE_LOOKS.spent : dark ? PAGE_LOOKS.gold : PAGE_LOOKS.sand;
  return <MovingArt key={of} look={look} seed={look.seed} className={`page-art ${of}`} y={of === "activity" ? 175 : 205} tall={of === "activity" ? 170 : 190} />;
}
