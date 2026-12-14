import { useEffect, useRef, useState } from "react";
import { Glyph } from "./Logo.tsx";
import { reducedMotion } from "./spring.ts";

const EASE_IN_OUT = "cubic-bezier(0.645, 0.045, 0.355, 1)";
const MIN_SPIN = 350; // ms: a brief spin even when the app is cached, without holding up a fast launch
const ZOOM = 520; // ms: quick enough that launch feels instant, long enough to read as a fly-through
/** Motion blur, faked cheaply: ghost copies trailing the real one in both the spin and the zoom. */
const TRAILS = [0, 1, 2, 3, 4];

/**
 * Launch: the Folio starburst spins (easing up to speed) while the account loads. When the app is
 * ready the spin quickens and the mark zooms toward the viewer, as if flying through it, while the
 * sky behind clears to the page. Motion blur comes from trailing ghost copies (each a separate
 * compositor layer, lagging a few milliseconds), not from blur filters, which would repaint every
 * frame. Transform and opacity only, via the Web Animations API, so it holds 60 fps on phones.
 */
export function BootSplash({ ready }: { ready: boolean }) {
  const bg = useRef<HTMLDivElement>(null), stage = useRef<HTMLDivElement>(null);
  const [gone, setGone] = useState(false);
  const started = useRef(performance.now());
  // The drifting sky holds still while the launch plays, so the GPU has only the mark to move.
  useEffect(() => { const r = document.documentElement; r.dataset.boot = "1"; return () => { delete r.dataset.boot; }; }, []);
  useEffect(() => {
    if (!ready || gone) return;
    const wait = Math.max(0, MIN_SPIN - (performance.now() - started.current));
    let raf = 0, t: ReturnType<typeof setTimeout>;
    // Keep spinning until the first screen has drawn its content (its data has arrived), so the zoom
    // plays over a settled page instead of competing with it. Give up waiting after 1 s.
    const until = performance.now() + wait + 1000;
    // Any first screen counts once it has drawn and its loading placeholders are gone.
    const settled = () => !!document.querySelector(".screen, .ob, .setup") && !document.querySelector(".screen .skeleton");
    const poll = () => { if (settled() || performance.now() > until) go(); else t = setTimeout(poll, 50); };
    const go = () => raf = requestAnimationFrame(() => raf = requestAnimationFrame(() => {
      const st = stage.current;
      if (!st || reducedMotion() || typeof st.animate !== "function") {
        if (bg.current?.parentElement) bg.current.parentElement.style.pointerEvents = "none";
        bg.current?.parentElement?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: 200, easing: "ease-out", fill: "forwards" });
        setTimeout(() => setGone(true), 200); return;
      }
      // The app is usable from the moment the zoom starts: taps go through the splash to the page.
      if (bg.current?.parentElement) bg.current.parentElement.style.pointerEvents = "none";
      st.querySelectorAll<HTMLElement>(".boot-spin").forEach((el) => el.getAnimations().forEach((a) => { a.playbackRate = 2.2; }));
      // Each ghost zooms a few milliseconds behind the one in front: a radial streak, like zoom blur.
      st.querySelectorAll<HTMLElement>(".boot-layer").forEach((el, i) => {
        el.animate([
          { transform: "scale(1)", opacity: i ? 0.5 / i : 1 },
          { transform: "scale(0.9)", opacity: i ? 0.5 / i : 1, offset: 0.15 },
          { transform: "scale(3)", opacity: i ? 0.55 / i : 1, offset: 0.55 },
          { transform: "scale(14)", opacity: i ? 0.4 / i : 0.9, offset: 0.8 },
          { transform: "scale(28)", opacity: 0 },
        ], { duration: ZOOM, delay: i * 22, easing: EASE_IN_OUT, fill: "forwards" });
      });
      bg.current?.animate([{ opacity: 1 }, { opacity: 1, offset: 0.45 }, { opacity: 0 }], { duration: ZOOM, easing: EASE_IN_OUT, fill: "forwards" });
      setTimeout(() => setGone(true), ZOOM + TRAILS.length * 22 + 40);
    })); // two frames after that paint, so its mount work doesn't eat the zoom's first frames
    t = setTimeout(poll, wait);
    return () => { clearTimeout(t); cancelAnimationFrame(raf); };
  }, [ready, gone]);
  // Done: let the sky drift again (the flag would otherwise outlive the splash, which stays mounted).
  useEffect(() => { if (gone) delete document.documentElement.dataset.boot; }, [gone]);
  if (gone) return null;
  return (
    <div className="boot" aria-busy={!ready} aria-label="Loading Folio" role="status">
      <div ref={bg} className="boot-bg" />
      <div ref={stage} className="boot-mark">
        {TRAILS.map((i) => (
          <div key={i} className={`boot-layer ${i ? "ghost" : ""}`} style={{ opacity: i ? 0.5 / i : 1 }}>
            {/* Ghosts also lag the spin, which smears the rays round the turn. */}
            <div className="boot-spin" style={{ animationDelay: `${i * 28}ms, ${900 + i * 28}ms` }}>
              <svg width="92" height="92" viewBox="0 0 100 100" aria-hidden="true"><Glyph width={8} /></svg>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
