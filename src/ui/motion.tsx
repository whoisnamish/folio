/**
 * Motion for the whole app (motion/react, per the Motion skill's React rules):
 *  - CountUp: key amounts rise in character by character on first open, then count between values.
 * Transform + opacity only (GPU-accelerated); no overshoot — this is a finance app.
 * Under Reduce Motion, content fades without moving, and numbers appear at their final value.
 */
import { animate } from "motion/react";
import { useEffect, useRef, useState } from "react";
import { TextReveal } from "@/components/ui/text-reveal-animation";
import { reducedMotion } from "./spring.ts";

const EASE = [0.16, 1, 0.3, 1] as const;
/** Last shown value per number, so a remount doesn't count up from zero again. */
const shown = new Map<string, number>();
/**
 * A key amount. The first time it appears in a visit its characters rise into place (TextReveal);
 * after that, when the value changes, it counts from the old value to the new one.
 */
export function CountUp({ value, format, className, id }: { value: number; format: (v: number) => string; className?: string; id: string }) {
  const [first] = useState(() => !shown.has(id));
  const ref = useRef<HTMLSpanElement>(null);
  const prev = useRef(shown.get(id) ?? value);
  useEffect(() => {
    const el = ref.current;
    if (!el) { prev.current = value; shown.set(id, value); return; }
    if (reducedMotion() || prev.current === value) { el.textContent = format(value); prev.current = value; shown.set(id, value); return; }
    const controls = animate(prev.current, value, {
      duration: 0.3, ease: EASE,
      onUpdate: (v) => { el.textContent = format(v); },
    });
    prev.current = value;
    shown.set(id, value);
    return () => controls.stop();
  }, [value]);
  // The final value is in the DOM from the start (for screen readers and if JS animation is skipped).
  if (first && prev.current === value) return <TextReveal as="span" word={format(value)} className={className} delay={0.12} step={0.03} />;
  return <span ref={ref} className={className}>{format(value)}</span>;
}
