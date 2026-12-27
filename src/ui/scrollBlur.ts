/**
 * Motion blur while scrolling fast. One pane over the screen, already blurred, whose opacity follows the speed: the page itself is
 * never filtered or redrawn. Reading speed shows nothing, and at rest the pane isn't there at all. If frames start to come late
 * while it shows, it goes for the rest of the visit.
 */
import { reducedMotion } from "./spring.ts";
const KEY = "folio-scroll-blur", FROM = 0.9, FULL = 3; // screen pixels a millisecond
export function startScrollBlur() {
  if (reducedMotion() || !window.CSS?.supports || !(CSS.supports("backdrop-filter", "blur(1px)") || CSS.supports("-webkit-backdrop-filter", "blur(1px)"))) return;
  try { if (sessionStorage.getItem(KEY) === "0") return; } catch { /* storage off */ }
  const pane = document.body.appendChild(document.createElement("div"));
  pane.className = "sb"; pane.hidden = true; pane.setAttribute("aria-hidden", "true"); pane.setAttribute("data-glass-skip", "");
  let y = scrollY, t = 0, v = 0, rest: ReturnType<typeof setTimeout> | undefined, gone: ReturnType<typeof setTimeout> | undefined, watching = false;
  const stop = () => { v = 0; t = 0; pane.style.opacity = "0"; clearTimeout(gone); gone = setTimeout(() => { pane.hidden = true; }, 160); };
  const watch = () => {
    if (watching) return; watching = true;
    let last = 0, n = 0, late = 0;
    const tick = (now: number) => {
      if (pane.hidden) { watching = false; return; }
      if (last && ++n > 2 && now - last > 42) late++;
      last = now;
      if (late >= 4) { removeEventListener("scroll", on); clearTimeout(rest); clearTimeout(gone); pane.remove(); try { sessionStorage.setItem(KEY, "0"); } catch { /* storage off */ } return; }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  };
  function on() {
    const now = performance.now(), at = scrollY, dt = now - t, by = Math.abs(at - y);
    clearTimeout(rest); rest = setTimeout(stop, 90);
    if (!t || dt > 120 || by > innerHeight * 0.9) { t = now; y = at; return; } // the first step, or a jump to another place, says nothing about speed
    if (dt < 4) return;
    t = now; y = at; v += (by / dt - v) * 0.5;
    const show = Math.min(1, Math.max(0, (v - FROM) / (FULL - FROM)));
    if (show > 0 && pane.hidden) { pane.hidden = false; void pane.offsetWidth; watch(); }
    if (!pane.hidden) { clearTimeout(gone); pane.style.opacity = show.toFixed(2); }
  }
  addEventListener("scroll", on, { passive: true });
}
