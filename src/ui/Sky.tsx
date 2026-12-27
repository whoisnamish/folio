import { useEffect, useRef, useState } from "react";
import { useTheme } from "./prefs.ts";
import { PALETTE, moonUrl, paintTile, type Mode } from "./skyPaint.ts";

/**
 * Halftone sky, drawn in code: clouds made of a square grid of dots whose size follows the cloud's
 * density, over a deep blue gradient (or, at night, smoky grey dots over navy with a halftone moon).
 *
 * It is painted once, then kept as a picture. A phone short of memory (a long statement does it) empties a canvas
 * for good, and the clouds were gone from every screen after it; a picture it simply opens again.
 *
 * The cloud field is periodic noise, so the tile repeats with no seam. The picture
 * holds two copies side by side, and slides left to right with a CSS transform
 * (compositor only). The slide advances in whole-pixel steps a few times a second instead of every
 * frame, so the frosted panels above it only re-blur a few times a second.
 */

/** `night` forces the night sky (onboarding is always dark, whatever the theme). */
export function Sky({ night = false }: { night?: boolean } = {}) {
  const { resolved } = useTheme();
  const mode: Mode = night || resolved === "dark" ? "night" : "day";
  const [clouds, setClouds] = useState("");
  const [tw, setTw] = useState(0);
  const [moon, setMoon] = useState<string | null>(null);

  useEffect(() => {
    let lastH = 0, lastW = 0, gone = false, url = "";
    const draw = () => {
      const h = window.innerHeight, w = Math.max(window.innerWidth, Math.round(h * 1.6));
      // Phones resize when their toolbars slide; only redraw for a real size change.
      if (Math.abs(h - lastH) < 120 && Math.abs(w - lastW) < 120 && lastH) return;
      lastH = h; lastW = w;
      const c = document.createElement("canvas");
      const dpr = Math.min(window.innerWidth < 900 ? 1 : 1.5, window.devicePixelRatio || 1); // soft clouds: a phone needs no more, and it is 2 screens wide
      c.width = Math.round(w * 2 * dpr); c.height = Math.round(h * dpr);
      const g = c.getContext("2d")!; g.scale(dpr, dpr);
      paintTile(g, 0, w, h, mode);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.drawImage(c, 0, 0, w * dpr, h * dpr, w * dpr, 0, w * dpr, h * dpr); // second copy for the loop
      c.toBlob((b) => {
        c.width = c.height = 0;
        if (gone || !b) return;
        const old = url; url = URL.createObjectURL(b); setClouds(url); setTw(w);
        if (old) setTimeout(() => URL.revokeObjectURL(old), 2000);
      });
    };
    const idle = (window as any).requestIdleCallback ?? ((f: () => void) => setTimeout(f, 60));
    const id = idle(draw);
    let t: ReturnType<typeof setTimeout>;
    const onResize = () => { clearTimeout(t); t = setTimeout(draw, 250); };
    window.addEventListener("resize", onResize);
    return () => { gone = true; if (url) { const u = url; setTimeout(() => URL.revokeObjectURL(u), 2000); } window.removeEventListener("resize", onResize); clearTimeout(t); (window as any).cancelIdleCallback?.(id); };
  }, [mode]);

  // Frosted windows sit over this sky, and every step it takes makes the phone blur them again. So on a phone it
  // holds still while a finger is down, the page is scrolling or a window is open, and drifts on once things are calm.
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) return;
    let t: ReturnType<typeof setTimeout> | undefined, down = false, last = 0;
    const play = (state: "paused" | "") => box.current?.querySelectorAll<HTMLElement>(".clouds, .moon").forEach((e) => { e.style.animationPlayState = state; });
    const covered = () => [...document.querySelectorAll<HTMLElement>("[data-glass-popup], .add-pop.open, .sheet, .rm, .nw")].some((e) => e.offsetHeight > 0);
    const check = () => { if (down || performance.now() - last < 900 || covered()) t = setTimeout(check, 1000); else { t = undefined; play(""); } };
    const hold = () => { last = performance.now(); if (t === undefined) { play("paused"); t = setTimeout(check, 1000); } };
    const press = () => { down = true; hold(); }, lift = () => { down = false; hold(); };
    const o = { passive: true, capture: true };
    addEventListener("pointerdown", press, o); addEventListener("scroll", hold, o); addEventListener("keydown", hold, o);
    for (const e of ["pointerup", "pointercancel"]) addEventListener(e, lift, o);
    return () => {
      clearTimeout(t); removeEventListener("pointerdown", press, o); removeEventListener("scroll", hold, o); removeEventListener("keydown", hold, o);
      for (const e of ["pointerup", "pointercancel"]) removeEventListener(e, lift, o);
    };
  }, []);

  useEffect(() => { if (mode === "night" && !moon) setMoon(moonUrl(260)); }, [mode, moon]);

  const p = PALETTE[mode];
  const dur = Math.max(60, tw / 9); // ~9 px per second
  return (
    <div ref={box} className={`sky ${mode}`} aria-hidden="true" style={{ background: `linear-gradient(180deg, ${p.top} 0%, ${p.mid} 45%, ${p.low} 100%)` }}>
      {mode === "night" && <i className="stars" />}
      {mode === "night" && moon && <img className="moon" src={moon} alt="" />}
      {clouds && <img className="clouds on" src={clouds} alt="" draggable={false} style={{ ["--tw" as any]: `${tw}px`, width: tw * 2, height: "100%", animationDuration: `${dur}s` }} />}
    </div>
  );
}
