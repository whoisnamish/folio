import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useSpring, useTransform, useVelocity } from "motion/react";
import { reducedMotion } from "./spring.ts";

/**
 * Liquid glass for the web (after Apple's iOS 26 material, translated from the SwiftUI patterns):
 *
 * - LiquidPill: one glass lens per tab group that slides to the active item on springs, stretching
 *   along its direction of travel and squashing as it goes (velocity-driven), and lifting when pressed.
 *   Press and drag across the group and the lens follows the finger; let go over an item to open it.
 * - useLiquidGlass: glass surfaces catch the light. A soft specular glare follows the pointer, and a
 *   touch blooms from where the finger landed. One delegated listener for the whole app.
 */
export function LiquidPill({ item, className = "", draggable = true, active = '[aria-current="page"]' }: { item: string; className?: string; draggable?: boolean; active?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const spring = { stiffness: 520, damping: 40, mass: 0.8 };
  const x = useSpring(0, spring), w = useSpring(0, spring), y = useSpring(0, spring), h = useSpring(0, spring);
  const vx = useVelocity(x);
  // Stretch along the direction of travel and thin out a little, like a drop being pulled.
  const sx = useTransform(vx, (v) => 1 + Math.min(0.2, Math.abs(v) / 3000));
  const sy = useTransform(vx, (v) => 1 - Math.min(0.12, Math.abs(v) / 4200));
  const [shown, setShown] = useState(false);
  const [lifted, setLifted] = useState(false);
  const placed = useRef(false);
  const drag = useRef<{ id: number; from: Element | null; startX: number; moved: boolean } | null>(null);

  const measure = (jump = false) => {
    const lens = ref.current, box = lens?.parentElement; if (!box) return;
    const on = box.querySelector<HTMLElement>(`${item}${active}`);
    if (!on) { setShown(false); return; }
    const pr = box.getBoundingClientRect(), r = on.getBoundingClientRect();
    const set = (mv: typeof x, v: number) => (jump || !placed.current || reducedMotion() || document.documentElement.dataset.kbd ? mv.jump(v) : mv.set(v));
    set(x, r.left - pr.left + box.scrollLeft); set(y, r.top - pr.top + box.scrollTop); set(w, r.width); set(h, r.height);
    placed.current = true; setShown(true);
  };
  useLayoutEffect(() => { if (!drag.current) measure(); });
  useEffect(() => {
    const box = ref.current?.parentElement; if (!box) return;
    const ro = new ResizeObserver(() => measure(true)); ro.observe(box);
    const items = () => [...box.querySelectorAll<HTMLElement>(item)];
    const at = (cx: number) => items().find((el) => { const r = el.getBoundingClientRect(); return cx >= r.left && cx <= r.right; }) ?? null;
    const down = (e: PointerEvent) => {
      const from = (e.target as Element).closest(item); if (!from || !box.contains(from) || e.button > 0) return;
      if (!draggable) { setLifted(true); drag.current = { id: e.pointerId, from, startX: Infinity, moved: false }; return; }
      drag.current = { id: e.pointerId, from, startX: e.clientX, moved: false };
      setLifted(true);
    };
    const move = (e: PointerEvent) => {
      const d = drag.current; if (!d || d.id !== e.pointerId) return;
      if (d.startX === Infinity || (!d.moved && Math.abs(e.clientX - d.startX) < 8)) return;
      d.moved = true;
      const pr = box.getBoundingClientRect(), over = at(e.clientX);
      const width = over ? over.getBoundingClientRect().width : w.get();
      x.set(Math.max(0, Math.min(pr.width - width, e.clientX - pr.left - width / 2)));
      if (over) { const r = over.getBoundingClientRect(); w.set(r.width); y.set(r.top - pr.top); h.set(r.height); }
    };
    const up = (e: PointerEvent) => {
      const d = drag.current; if (!d || d.id !== e.pointerId) return;
      drag.current = null; setLifted(false);
      if (d.moved && e.type === "pointerup") {
        const over = at(e.clientX);
        // The browser only clicks the item if the press began there too.
        if (over && over !== d.from) { over.click(); return; }
      }
      requestAnimationFrame(() => measure());
    };
    box.addEventListener("pointerdown", down);
    window.addEventListener("pointermove", move, { passive: true });
    window.addEventListener("pointerup", up); window.addEventListener("pointercancel", up);
    return () => { ro.disconnect(); box.removeEventListener("pointerdown", down); window.removeEventListener("pointermove", move); window.removeEventListener("pointerup", up); window.removeEventListener("pointercancel", up); };
  }, [item, draggable]);

  return (
    <motion.span
      ref={ref}
      aria-hidden="true"
      className={`lq-lens ${lifted ? "lifted" : ""} ${className}`}
      style={{ x, y, width: w, height: h, scaleX: sx, scaleY: sy, opacity: shown ? 1 : 0 }}
      animate={{ scale: lifted ? 1.08 : 1 }}
      transition={{ type: "spring", bounce: 0.3, duration: 0.35 }}
    />
  );
}

/** Glass that catches the light (pointer glare on hover devices, a bloom where a touch lands). */
export const GLASS = ".panel, .card, .list, .tile2, .stats, .pill, .tab, .circle, .circle-btn, .icon-btn, .arrow-btn, .btn.gray, .chip, .cs-month, .cs-tools, .ccy-glass, .act .c, .g-btn, .td-acct, .more-grid button, .side-link, .auth-card";

export function useLiquidGlass() {
  useEffect(() => {
    let frame = 0, last: HTMLElement | null = null, pending: PointerEvent | null = null;
    const place = (el: HTMLElement, e: PointerEvent) => {
      const r = el.getBoundingClientRect();
      el.style.setProperty("--lx", `${e.clientX - r.left}px`);
      el.style.setProperty("--ly", `${e.clientY - r.top}px`);
    };
    const move = (e: PointerEvent) => {
      if (e.pointerType !== "mouse") return;
      pending = e;
      if (frame) return;
      frame = requestAnimationFrame(() => {
        frame = 0; const ev = pending!;
        const el = (ev.target as Element | null)?.closest?.(GLASS) as HTMLElement | null;
        if (last && last !== el) last.classList.remove("lq-lit");
        if (el) { place(el, ev); el.classList.add("lq-lit"); }
        last = el;
      });
    };
    const leave = () => { last?.classList.remove("lq-lit"); last = null; };
    const down = (e: PointerEvent) => {
      const el = (e.target as Element | null)?.closest?.(GLASS) as HTMLElement | null; if (!el) return;
      place(el, e);
      el.classList.remove("lq-press"); void el.offsetWidth; el.classList.add("lq-press");
      setTimeout(() => el.classList.remove("lq-press"), 650);
    };
    document.addEventListener("pointermove", move, { passive: true });
    document.addEventListener("pointerdown", down, { passive: true });
    document.documentElement.addEventListener("pointerleave", leave);
    return () => { cancelAnimationFrame(frame); document.removeEventListener("pointermove", move); document.removeEventListener("pointerdown", down); document.documentElement.removeEventListener("pointerleave", leave); };
  }, []);
}
