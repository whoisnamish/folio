import { useEffect } from "react";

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
