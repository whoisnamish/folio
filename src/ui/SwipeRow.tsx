/**
 * A list row with the gestures people know from Mail and WhatsApp. Swipe left for Delete, right for a
 * second action, press and hold (or right-click) for the menu; a tap still opens it. The row follows the
 * finger 1:1, stops open past a short pull so its button can be tapped, and acts on a long swipe. The
 * gestures are shortcuts: everything they do is also a button on the row's own screen.
 */
import { useEffect, useRef, type ReactNode } from "react";
import { Icon } from "./Icon.tsx";
import { haptic } from "./haptics.ts";
import { rubberband, spring, SPRING, VelocityTracker, type SpringHandle } from "./spring.ts";
import { countTap } from "./taps.ts";

const REST = 86, HOLD_MS = 420, EDGE = 20;
/** Only one row is ever open: touching anywhere else closes it. */
let openRow: { el: HTMLElement; close: () => void } | null = null;
if (typeof window !== "undefined") addEventListener("pointerdown", (e) => { if (openRow && !openRow.el.contains(e.target as Node)) openRow.close(); }, true);

export interface RowAction { label: string; icon: string; run: () => void }
export function SwipeRow({ children, left, right, onHold }: { children: ReactNode; left?: RowAction; right?: RowAction; onHold?: (rect: DOMRect) => void }) {
  const box = useRef<HTMLDivElement>(null), face = useRef<HTMLDivElement>(null), del = useRef<HTMLButtonElement>(null), alt = useRef<HTMLButtonElement>(null);
  const x = useRef(0), anim = useRef<SpringHandle | null>(null);
  const g = useRef<{ id: number; x0: number; y0: number; from: number; swiping: boolean; armed: boolean; v: VelocityTracker; hold: number } | null>(null);
  const ate = useRef(false); // this press was a gesture, so the click that follows it isn't a tap

  const paint = (v: number) => {
    x.current = v;
    if (face.current) face.current.style.transform = v ? `translate3d(${v}px,0,0)` : "";
    if (del.current) { del.current.style.width = `${Math.max(0, -v)}px`; del.current.style.visibility = v < 0 ? "visible" : "hidden"; }
    if (alt.current) { alt.current.style.width = `${Math.max(0, v)}px`; alt.current.style.visibility = v > 0 ? "visible" : "hidden"; }
  };
  const to = (v: number, velocity = 0, done?: () => void) => { anim.current?.stop(); anim.current = spring(x.current, v, { ...SPRING.sheet, velocity }, paint, done); };
  const close = () => { if (openRow?.el === box.current) openRow = null; to(0); };
  const act = (side: "left" | "right") => {
    const a = side === "left" ? left : right, w = box.current?.offsetWidth ?? 360;
    if (!a) return close();
    if (openRow?.el === box.current) openRow = null;
    const r = box.current?.getBoundingClientRect();
    if (box.current && r) countTap(box.current, r.left + r.width / 2, r.top + r.height / 2, `swipe-${side}`);
    haptic("light");
    if (side === "left") to(-w, 0, () => { a.run(); paint(0); }); else { to(0); a.run(); }
  };
  useEffect(() => () => { anim.current?.stop(); clearTimeout(g.current?.hold); if (openRow?.el === box.current) openRow = null; }, []);

  const hold = () => {
    const r = face.current?.getBoundingClientRect();
    if (!r || !onHold) return;
    ate.current = true; g.current = null;
    haptic("light");
    if (box.current) countTap(box.current, r.left + r.width / 2, r.top + r.height / 2, "hold");
    onHold(r);
  };
  const down = (e: React.PointerEvent) => {
    ate.current = false;
    if (e.pointerType === "mouse" || !e.isPrimary || (e.target as Element).closest(".sw-act")) return;
    anim.current?.stop();
    // The very edge of the screen belongs to the browser's back gesture.
    const edge = e.clientX < EDGE;
    g.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, from: x.current, swiping: false, armed: false, v: new VelocityTracker(), hold: window.setTimeout(hold, HOLD_MS) };
    if (edge) { clearTimeout(g.current.hold); g.current = null; }
  };
  const move = (e: React.PointerEvent) => {
    const s = g.current; if (!s || e.pointerId !== s.id) return;
    const dx = e.clientX - s.x0, dy = e.clientY - s.y0;
    if (!s.swiping) {
      if (Math.hypot(dx, dy) < 9) return;
      clearTimeout(s.hold);
      if (Math.abs(dx) < Math.abs(dy) * 1.3) { g.current = null; return; } // scrolling the list
      s.swiping = true; ate.current = true; s.x0 = e.clientX - Math.sign(dx) * 2;
      try { box.current?.setPointerCapture(e.pointerId); } catch { /* the pointer has gone */ }
    }
    const w = box.current?.offsetWidth ?? 360;
    let v = s.from + e.clientX - s.x0;
    if ((v < 0 && !left) || (v > 0 && !right)) v = rubberband(v, w) * 0.4;
    s.v.add(v); paint(v);
    const armed = Math.abs(v) > w * 0.5;
    if (armed !== s.armed) { s.armed = armed; box.current?.toggleAttribute("data-armed", armed); if (armed) haptic("light"); }
  };
  const up = () => {
    const s = g.current; g.current = null;
    if (!s) return;
    clearTimeout(s.hold);
    box.current?.removeAttribute("data-armed");
    if (!s.swiping) { if (x.current) { ate.current = true; close(); } return; }
    const vel = s.v.get(), side = x.current < 0 ? "left" : "right";
    if (s.armed && Math.sign(vel || x.current) === Math.sign(x.current)) return act(side);
    const opening = Math.abs(x.current + vel * 0.12) > REST * 0.5 && Math.sign(x.current + vel * 0.12) === Math.sign(x.current) && (side === "left" ? left : right);
    if (!opening) return close();
    if (openRow && openRow.el !== box.current) openRow.close();
    openRow = { el: box.current!, close };
    to(side === "left" ? -REST : REST, vel);
  };
  const cancel = () => { const s = g.current; g.current = null; if (s) { clearTimeout(s.hold); box.current?.removeAttribute("data-armed"); if (x.current) close(); } };

  return (
    <div className="sw" ref={box} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={cancel}
      onClickCapture={(e) => { if (ate.current && !(e.target as Element).closest(".sw-act")) { e.preventDefault(); e.stopPropagation(); ate.current = false; } }}
      onContextMenu={(e) => { if (!onHold) return; e.preventDefault(); if (ate.current) return; clearTimeout(g.current?.hold); hold(); }}>
      {right && <button type="button" ref={alt} className="sw-act alt" data-tap="swipe-right-button" tabIndex={-1} aria-hidden="true" style={{ width: 0, visibility: "hidden" }} onClick={() => act("right")}><span><Icon name={right.icon} />{right.label}</span></button>}
      {left && <button type="button" ref={del} className="sw-act del" data-tap="swipe-left-button" tabIndex={-1} aria-hidden="true" style={{ width: 0, visibility: "hidden" }} onClick={() => act("left")}><span><Icon name={left.icon} />{left.label}</span></button>}
      <div className="sw-face" ref={face}>{children}</div>
    </div>
  );
}
