/**
 * Swipe a row as in Apple's Messages: a round button slides out from under it, grows as you pull, and a
 * long pull does it straight away. Only transforms move, and the release plays on the compositor (Web
 * Animations), so it stays at the screen's full rate even while the app is busy. Press and hold opens the
 * row's menu. Everything here is also a button on the transaction's own screen.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { haptic, hapticOnLift } from "./haptics.ts";
import { reducedMotion, rubberband, springSamples, VelocityTracker } from "./spring.ts";

const REST = 74, HOLD_MS = 380, EDGE = 20;
let openRow: { el: HTMLElement; close: () => void } | null = null;
if (typeof window !== "undefined") addEventListener("pointerdown", (e) => { if (openRow && !openRow.el.contains(e.target as Node)) openRow.close(); }, true);

export interface RowAction { label: string; icon: string; run: () => void }
/** Where the finger was, so the menu can grow out of that spot. */
export type HoldAt = { rect: DOMRect; x: number; y: number };
export function SwipeRow({ children, left, right, onHold }: { children: ReactNode; left?: RowAction; right?: RowAction; onHold?: (at: HoldAt) => void }) {
  const box = useRef<HTMLDivElement>(null), face = useRef<HTMLDivElement>(null), del = useRef<HTMLButtonElement>(null), alt = useRef<HTMLButtonElement>(null);
  const x = useRef(0), w = useRef(360), run = useRef<{ stop: () => void } | null>(null);
  const g = useRef<{ id: number; x0: number; y0: number; from: number; swiping: boolean; armed: boolean; v: VelocityTracker; t: number; hold: number } | null>(null);
  const ate = useRef(false), heldNow = useRef(false);
  /** A delete that is still sliding away: done at once if the app or the screen is left before it lands. */
  const owed = useRef<(() => void) | null>(null);

  /** The button sits in the middle of the gap it's revealed by, and grows into place. */
  const faceAt = (v: number) => `translate3d(${v}px,0,0)`;
  const btnAt = (v: number) => { const p = Math.min(1, Math.abs(v) / REST), far = Math.max(0, Math.abs(v) - REST) / 2; return { transform: `translate3d(${v < 0 ? -far : far}px,0,0) scale(${0.35 + 0.65 * p})`, opacity: String(Math.min(1, p * 1.5)) }; };
  const show = (v: number) => { if (del.current) del.current.style.visibility = v < 0 ? "visible" : "hidden"; if (alt.current) alt.current.style.visibility = v > 0 ? "visible" : "hidden"; };
  const paint = (v: number) => {
    x.current = v;
    if (face.current) face.current.style.transform = v ? faceAt(v) : "";
    const b = v < 0 ? del.current : alt.current; if (b && v) Object.assign(b.style, btnAt(v));
    show(v);
  };
  const to = (v: number, velocity = 0, done?: () => void) => {
    run.current?.stop();
    const from = x.current, f = face.current, b = from < 0 || v < 0 ? del.current : alt.current;
    if (!f || reducedMotion() || Math.abs(from - v) < 0.5) { paint(v); done?.(); return; }
    show(from || v);
    const s = springSamples(from, v, { damping: 0.86, response: 0.34, velocity }), opt = { duration: (s.length - 1) * (1000 / 60), easing: "linear", fill: "forwards" } as const, start = performance.now();
    const a = f.animate(s.map((p) => ({ transform: faceAt(p) })), opt), c = b?.animate(s.map(btnAt) as Keyframe[], opt);
    let live = true;
    const end = (at: number) => { if (!live) return; live = false; paint(at); a.cancel(); c?.cancel(); };
    a.onfinish = () => { if (!live) return; end(v); done?.(); };
    run.current = { stop: () => end(s[Math.min(s.length - 1, Math.round(((performance.now() - start) / opt.duration) * (s.length - 1)))]) };
  };
  const close = () => { if (openRow?.el === box.current) openRow = null; to(0); };
  const act = (side: "left" | "right") => {
    const a = side === "left" ? left : right;
    if (!a) return close();
    if (openRow?.el === box.current) openRow = null;
    haptic("light");
    if (side === "right") { to(0); a.run(); return; }
    // Off it goes, then the rows below close the gap.
    const now = () => { if (!owed.current) return; owed.current = null; removeEventListener("pagehide", now, true); document.removeEventListener("visibilitychange", hid, true); a.run(); };
    const hid = () => { if (document.visibilityState === "hidden") now(); };
    owed.current = now; addEventListener("pagehide", now, true); document.addEventListener("visibilitychange", hid, true);
    to(-w.current - 20, 0, () => {
      const el = box.current; if (!el) return now();
      const h = el.offsetHeight, below: HTMLElement[] = []; for (let n = el.nextElementSibling; n; n = n.nextElementSibling) below.push(n as HTMLElement);
      const as = reducedMotion() ? [] : below.slice(0, 12).map((n) => n.animate([{ transform: "none" }, { transform: `translate3d(0,${-h}px,0)` }], { duration: 220, easing: "cubic-bezier(0.32, 0.72, 0, 1)", fill: "forwards" }));
      const fin = () => { now(); as.forEach((x) => x.cancel()); paint(0); };
      if (as.length) as[0].onfinish = fin; else fin();
    });
  };
  useEffect(() => () => { owed.current?.(); run.current?.stop(); clearTimeout(g.current?.hold); if (openRow?.el === box.current) openRow = null; }, []);

  // Once held, the finger belongs to the menu: the page must not scroll under it. (Has to be listening before the touch starts, and not passively, or an iPhone ignores it.)
  useEffect(() => {
    const el = box.current; if (!el) return;
    const move = (e: TouchEvent) => { if (heldNow.current && e.cancelable) e.preventDefault(); };
    // Lifting the finger isn't a tap on whatever the menu put under it.
    const end = (e: TouchEvent) => { if (heldNow.current) { heldNow.current = false; if (e.cancelable) e.preventDefault(); hapticOnLift("light"); } };
    el.addEventListener("touchmove", move, { passive: false }); el.addEventListener("touchend", end, { passive: false }); el.addEventListener("touchcancel", end);
    return () => { el.removeEventListener("touchmove", move); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
  }, []);
  const hold = (cx: number, cy: number) => {
    const rect = face.current?.getBoundingClientRect();
    if (!rect || !onHold) return;
    ate.current = true; g.current = null; heldNow.current = true; box.current?.removeAttribute("data-press");
    haptic("light"); onHold({ rect, x: cx, y: cy });
  };
  const down = (e: React.PointerEvent) => {
    ate.current = false; heldNow.current = false;
    if (e.pointerType === "mouse" || !e.isPrimary || (e.target as Element).closest(".sw-act") || e.clientX < EDGE) return; // the screen's edge is the browser's back gesture
    run.current?.stop(); w.current = box.current?.offsetWidth ?? 360;
    const cx = e.clientX, cy = e.clientY;
    box.current?.setAttribute("data-press", "");
    g.current = { id: e.pointerId, x0: cx, y0: cy, from: x.current, swiping: false, armed: false, v: new VelocityTracker(), t: e.timeStamp, hold: window.setTimeout(() => hold(cx, cy), HOLD_MS) };
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current; if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (!s.swiping) {
      if (Math.hypot(dx, dy) < 8) return;
      clearTimeout(s.hold); box.current?.removeAttribute("data-press");
      if (Math.abs(dx) < Math.abs(dy) * 1.2) { g.current = null; return; }
      s.swiping = true; ate.current = true; s.x0 = e.clientX;
      try { box.current?.setPointerCapture(e.pointerId); } catch { /* the pointer has gone */ }
    }
    let v = s.from + e.clientX - s.x0;
    if ((v < 0 && !left) || (v > 0 && !right)) v = rubberband(v, w.current) * 0.35;
    s.v.add(v); paint(v);
    const armed = Math.abs(v) > w.current * 0.52;
    if (armed !== s.armed) { s.armed = armed; box.current?.toggleAttribute("data-armed", armed); if (armed) haptic("light"); }
  };
  const up = (e: React.PointerEvent) => {
    const s = g.current; g.current = null; box.current?.removeAttribute("data-press");
    if (!s) return;
    clearTimeout(s.hold); box.current?.removeAttribute("data-armed");
    // The page was busy and the timer came late: what counts is how long the finger was down.
    if (!s.swiping && !x.current && onHold && e.type === "pointerup" && e.timeStamp - s.t >= HOLD_MS) return hold(s.x0, s.y0);
    if (!s.swiping) { if (x.current) { ate.current = true; close(); } return; }
    const vel = s.v.get(), side = x.current < 0 ? "left" : "right", aim = x.current + vel * 0.1;
    if (s.armed && Math.sign(vel || x.current) === Math.sign(x.current)) return act(side);
    if (!(Math.abs(aim) > REST * 0.5 && Math.sign(aim) === Math.sign(x.current) && (side === "left" ? left : right))) { if (openRow?.el === box.current) openRow = null; return to(0, vel); }
    if (openRow && openRow.el !== box.current) openRow.close();
    openRow = { el: box.current!, close };
    haptic("light");
    to(side === "left" ? -REST : REST, vel);
  };
  const cancel = () => { const s = g.current; g.current = null; box.current?.removeAttribute("data-press"); if (s) { clearTimeout(s.hold); box.current?.removeAttribute("data-armed"); if (x.current) close(); } };

  return (
    <div className="sw" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
      onClickCapture={(e) => { if (ate.current && !(e.target as Element).closest(".sw-act")) { e.preventDefault(); e.stopPropagation(); ate.current = false; } }}
      onContextMenu={(e) => { if (!onHold) return; e.preventDefault(); if (ate.current) return; clearTimeout(g.current?.hold); hold(e.clientX, e.clientY); }}>
      {right && <button type="button" ref={alt} className="sw-act alt" tabIndex={-1} aria-hidden="true" style={{ visibility: "hidden" }} onClick={() => act("right")}><Icon name={right.icon} /></button>}
      {left && <button type="button" ref={del} className="sw-act del" tabIndex={-1} aria-hidden="true" style={{ visibility: "hidden" }} onClick={() => act("left")}><Icon name={left.icon} /></button>}
      <div className="sw-face" ref={face}>{children}</div>
    </div>
  );
}
