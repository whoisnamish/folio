import { useEffect } from "react";
import { reducedMotion } from "./spring.ts";

/**
 * Motion blur for fast scrolling: while the page moves faster than a quick flick, rows get a slight
 * vertical blur (two strengths), gone as soon as it slows. Off under Reduce Motion.
 */
export function FlingBlur() {
  useEffect(() => {
    if (reducedMotion()) return;
    const root = document.documentElement;
    let lastY = scrollY, lastT = performance.now(), frame = 0, level = 0, idle: ReturnType<typeof setTimeout>;
    const set = (l: number) => { if (l === level) return; level = l; if (l) root.dataset.fling = String(l); else delete root.dataset.fling; };
    // Only the user's own flings blur: programmatic smooth scrolls (the tour, "scroll to top") don't.
    let userUntil = 0;
    const user = () => { userUntil = performance.now() + 700; };
    const inputs = ["wheel", "touchmove", "keydown"] as const;
    inputs.forEach((ev) => addEventListener(ev, user, { passive: true }));
    const onScroll = () => {
      if (performance.now() > userUntil) { set(0); return; }
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        const t = performance.now(), dt = Math.max(1, t - lastT), v = Math.abs(scrollY - lastY) / dt * 1000; // px/s
        lastY = scrollY; lastT = t;
        set(v > 3200 ? 2 : v > 1700 ? 1 : 0);
        clearTimeout(idle); idle = setTimeout(() => set(0), 90);
      });
    };
    addEventListener("scroll", onScroll, { passive: true });
    return () => { inputs.forEach((ev) => removeEventListener(ev, user)); removeEventListener("scroll", onScroll); cancelAnimationFrame(frame); clearTimeout(idle); delete root.dataset.fling; };
  }, []);
  return (
    <svg width="0" height="0" style={{ position: "absolute" }} aria-hidden="true">
      <filter id="fling-blur" x="0" y="-20%" width="100%" height="140%"><feGaussianBlur stdDeviation="0 1.2" /></filter>
      <filter id="fling-blur-2" x="0" y="-30%" width="100%" height="160%"><feGaussianBlur stdDeviation="0 2.4" /></filter>
    </svg>
  );
}
