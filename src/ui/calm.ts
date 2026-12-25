/**
 * The glass engine is a big piece of code with shaders to compile. It loads once the first screen has
 * finished arriving, so opening Folio stays smooth; until then controls show their plain look.
 */
import { startTransition, useEffect, useId, useState, type ComponentType } from "react";
import { later } from "./later.ts";
let open: () => void = () => {};
const calm = new Promise<void>((r) => { open = r; });
/** The first screen has landed (or someone has already reached for a control): bring the glass in. */
export const bringGlass = () => open();
export const lazyGlass = <P,>(load: () => Promise<ComponentType<P>>) => later<P>(() => calm.then(load));

/**
 * Drawing a piece of glass costs a few milliseconds, and a screen has a dozen. Doing that while the screen
 * is still arriving is what made switching feel slow, so every control first shows a plain copy of itself
 * (same size, same place) and is swapped for the real glass one at a time once things are still. Never while
 * a finger is down (the tap would be lost) or while the control has the keyboard.
 */
let queue: { id: string; run: () => void }[] = [], running = false, touched = 0, held = false;
if (typeof window !== "undefined") {
  addEventListener("pointerdown", () => { held = true; touched = performance.now(); }, true);
  for (const e of ["pointerup", "pointercancel"]) addEventListener(e, () => { held = false; touched = performance.now(); }, true);
  addEventListener("scroll", () => { touched = performance.now(); }, { passive: true, capture: true });
}
function step() {
  if (!queue.length) { running = false; return; }
  if (held || performance.now() - touched < 350) { setTimeout(step, 200); return; }
  const focus = document.activeElement?.getAttribute("data-wait"), i = queue.findIndex((q) => q.id !== focus);
  if (i < 0) { setTimeout(step, 500); return; }
  queue.splice(i, 1)[0].run();
  setTimeout(step, 40);
}
/** A phone keeps the still copy for the small controls inside a page: a dozen live pieces of glass is what made it lag. The tab bar, the +, the bell and what opens from them stay live. */
export const STILL = typeof matchMedia !== "undefined" && matchMedia("(pointer: coarse)").matches;
/** False while the screen is still moving, then true for good. Put `wait` on the plain copy as `data-wait`. */
export function useStill() {
  const wait = useId(), [still, setStill] = useState(false);
  useEffect(() => {
    if (STILL) return;
    const t = setTimeout(() => { queue.push({ id: wait, run: () => startTransition(() => setStill(true)) }); if (!running) { running = true; step(); } }, 600);
    return () => { clearTimeout(t); queue = queue.filter((q) => q.id !== wait); };
  }, []);
  return { still, wait };
}
