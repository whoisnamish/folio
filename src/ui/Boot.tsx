import { useEffect, useRef, useState } from "react";
import { Glyph } from "./Logo.tsx";
import { reducedMotion } from "./spring.ts";

const EASE_IN_OUT = "cubic-bezier(0.645, 0.045, 0.355, 1)";
const MIN_SPIN = 650; // ms: long enough to read as a spin even when the app is already cached

/**
 * Launch: the Folio starburst spins inside its tile (easing up to speed) while the account loads.
 * When the app is ready the spin quickens and the mark zooms toward the viewer, as if flying through
 * it, while the sky behind fades and the page underneath settles from 1.06× to its place.
 * Transform and opacity only, played with the Web Animations API, so it runs on the compositor.
 */
export function BootSplash({ ready }: { ready: boolean }) {
  const root = useRef<HTMLDivElement>(null), bg = useRef<HTMLDivElement>(null), mark = useRef<HTMLDivElement>(null), spin = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const started = useRef(performance.now());
  useEffect(() => {
    if (!ready || gone) return;
    const wait = Math.max(0, MIN_SPIN - (performance.now() - started.current));
    let raf = 0;
    const t = setTimeout(() => raf = requestAnimationFrame(() => raf = requestAnimationFrame(() => {
      const el = root.current, m = mark.current;
      if (!el || !m || reducedMotion() || typeof el.animate !== "function") {
        el?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" });
        setTimeout(() => setGone(true), 200); return;
      }
      spin.current?.getAnimations().forEach((a) => { a.playbackRate = 2.6; });
      // A small pull-back, then the zoom: the mark fills the screen and fades as we pass through it.
      m.animate([
        { transform: "scale(1)", opacity: 1 },
        { transform: "scale(0.9)", opacity: 1, offset: 0.18 },
        { transform: "scale(3.2)", opacity: 1, offset: 0.55 },
        { transform: "scale(14)", opacity: 0.9, offset: 0.8 },
        { transform: "scale(26)", opacity: 0 },
      ], { duration: 680, easing: EASE_IN_OUT, fill: "forwards" });
      // The sky behind stays until the mark is big, then clears to show the page (the mark is on its own
      // layer, so it stays visible through the whole zoom).
      bg.current?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.42 }, { opacity: 0 }], { duration: 680, easing: EASE_IN_OUT, fill: "forwards" });
      // The page arrives from slightly closer, so the zoom carries on into it.
      const page = document.querySelector<HTMLElement>(".app, .auth-wrap, .auth-card");
      page?.animate([{ transform: "scale(1.06)" }, { transform: "scale(1.06)", offset: 0.3 }, { transform: "scale(1)" }], { duration: 680, easing: EASE_IN_OUT });
      setTimeout(() => setGone(true), 700);
    })), wait); // two frames after the page's first paint, so its mount work doesn't eat the zoom's first frames
    return () => { clearTimeout(t); cancelAnimationFrame(raf); };
  }, [ready, gone]);
  if (gone) return null;
  return (
    <div ref={root} className="boot" aria-busy={!ready} aria-label="Loading Folio" role="status">
      <div ref={bg} className="boot-bg" />
      <div ref={mark} className="boot-mark">
        {/* The tile, then the starburst on its own HTML layer: HTML transforms run on the compositor,
            SVG group transforms don't, so the spin keeps turning while the app starts up. */}
        <svg className="boot-tile" width="92" height="92" viewBox="0 0 100 100" aria-hidden="true">
          <defs><linearGradient id="boot-tile" x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor="#ff8a3d" /><stop offset="0.5" stopColor="#e97a7a" /><stop offset="1" stopColor="#8fb0dc" /></linearGradient></defs>
          <rect width="100" height="100" rx="24" fill="url(#boot-tile)" />
        </svg>
        <div ref={spin} className="boot-spin">
          <svg width="92" height="92" viewBox="0 0 100 100" aria-hidden="true"><g transform="translate(19 19) scale(.62)"><Glyph width={10} /></g></svg>
        </div>
      </div>
    </div>
  );
}
