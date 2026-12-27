/**
 * What makes a card feel alive: it sways a little by itself, the engraved lines shift against each other, and the foil
 * catches the light. Left alone it's a plain looping animation of transform and opacity, which the graphics chip runs by
 * itself. Under a finger it follows the finger, then settles back exactly where the loop was.
 */
const LOOP = 13200, STEPS = 48;
const idle = (u: number): [number, number] => [Math.sin(u * 2 * Math.PI) * 0.6, Math.cos(u * 2 * Math.PI) * 0.4];

type Part = { el: HTMLElement; at: (x: number, y: number) => { transform?: string; opacity?: string } };
export function bringToLife(card: HTMLElement): () => void {
  const parts: Part[] = [{ el: card, at: (x, y) => ({ transform: `perspective(900px) rotateX(${(-y * 7).toFixed(3)}deg) rotateY(${(x * 10).toFixed(3)}deg)` }) }];
  for (const el of card.querySelectorAll<HTMLElement>(".bc-light")) parts.push({ el, at: (x, y) => ({ transform: `translate3d(${(x * 26).toFixed(2)}%, ${(y * 22 - 8).toFixed(2)}%, 0)` }) });
  for (const el of card.querySelectorAll<HTMLElement>(".bc-depth")) {
    const z = Number(el.dataset.depth);
    parts.push({ el, at: (x, y) => ({ transform: `translate3d(${(x * (z - 1) * 1.5).toFixed(3)}%, ${(y * (z - 1) * 1.7).toFixed(3)}%, 0)` }) });
    const shine = el.lastElementChild as HTMLElement | null;
    if (shine) parts.push({ el: shine, at: (x, y) => ({ opacity: (0.5 - 0.5 * Math.cos((x * 1.5 + y * 0.7 + z * 0.18 + 0.25) * Math.PI)).toFixed(3) }) });
  }
  const loops = parts.map((p) => p.el.animate(Array.from({ length: STEPS + 1 }, (_, i) => p.at(...idle(i / STEPS))), { duration: LOOP, iterations: Infinity }));
  const start = document.timeline.currentTime as number | null;
  for (const l of loops) l.startTime = start;

  let held = false, frame = 0, place = 0, x = 0, y = 0, vx = 0, vy = 0, tx = 0, ty = 0;
  const home = () => idle(place / LOOP);
  const step = () => {
    vx = (vx + (tx - x) * 0.07) * 0.76; vy = (vy + (ty - y) * 0.07) * 0.76; x += vx; y += vy;
    if (!held && Math.abs(tx - x) + Math.abs(ty - y) + Math.abs(vx) + Math.abs(vy) < 0.004) {
      frame = 0;
      for (const l of loops) { l.play(); l.currentTime = place; }
      for (const p of parts) { p.el.style.transform = ""; p.el.style.opacity = ""; }
      return;
    }
    for (const p of parts) Object.assign(p.el.style, p.at(x, y));
    frame = requestAnimationFrame(step);
  };
  const follow = (e: PointerEvent) => {
    const r = card.getBoundingClientRect(), keep = (v: number) => Math.max(-1, Math.min(1, v));
    tx = keep(((e.clientX - r.left) / r.width) * 2 - 1); ty = keep(((e.clientY - r.top) / r.height) * 2 - 1); held = true;
    if (frame) return;
    // The loop stands aside but remembers its place.
    place = (Number(loops[0].currentTime) || 0) % LOOP; [x, y] = home(); vx = vy = 0;
    for (const l of loops) l.cancel();
    for (const p of parts) Object.assign(p.el.style, p.at(x, y));
    frame = requestAnimationFrame(step);
  };
  const release = () => { if (!held) return; held = false; [tx, ty] = home(); };
  card.addEventListener("pointerdown", follow); card.addEventListener("pointermove", follow);
  for (const k of ["pointerup", "pointerleave", "pointercancel"] as const) card.addEventListener(k, release);
  return () => {
    cancelAnimationFrame(frame);
    for (const l of loops) l.cancel();
    for (const p of parts) { p.el.style.transform = ""; p.el.style.opacity = ""; }
    card.removeEventListener("pointerdown", follow); card.removeEventListener("pointermove", follow);
    for (const k of ["pointerup", "pointerleave", "pointercancel"] as const) card.removeEventListener(k, release);
  };
}
