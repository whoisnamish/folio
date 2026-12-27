/**
 * Motion blur: a screen or window arrives slightly out of focus and sharpens as it settles. The graphics chip does it, for a
 * fifth of a second. A device that can't draw it at full speed is noticed after two slow turns, and gets the plain motion from then on.
 */
import { reducedMotion } from "./spring.ts";
const KEY = "folio-smear";
let slow = 0;
export const smears = () => document.documentElement.dataset.smear === "1";
function off() { delete document.documentElement.dataset.smear; try { localStorage.setItem(KEY, "0"); } catch { /* storage off */ } }

export function startSmear() {
  const root = document.documentElement;
  try { if (localStorage.getItem(KEY) === "0") return; } catch { /* storage off */ }
  if (reducedMotion()) return;
  root.dataset.smear = "1";
  document.addEventListener("animationstart", (e) => {
    if (!smears() || !/^smear/.test(e.animationName) || document.hidden) return;
    let last = 0, n = 0, late = 0; const from = performance.now();
    const tick = (t: number) => {
      if (last && ++n > 2 && t - last > 42) late++; // the first frames are the new screen being drawn, not the blur; 42 ms allows a phone saving power
      last = t;
      if (t - from < 260) requestAnimationFrame(tick); else if (late >= 3 && ++slow >= 2) off();
    };
    requestAnimationFrame(tick);
  });
}
