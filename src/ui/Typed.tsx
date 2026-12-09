import { useReducedMotion } from "motion/react";

/**
 * Text that types itself out. Every character is laid out from the start (so lines never reflow)
 * and appears at its moment, a few milliseconds after the one before it, like a typewriter. Only
 * visibility flips, so there is no per-letter layer to composite and it stays smooth at 60 fps. Words stay unbroken; a caret blinks at the end once the line is typed.
 */
export function Typed({ text, speed = 22, delay = 120, className }: { text: string; speed?: number; delay?: number; className?: string }) {
  const reduce = useReducedMotion();
  if (reduce) return <span className={className}>{text}</span>;
  let i = 0;
  const words = text.split(/(\s+)/);
  const total = text.replace(/\s/g, "").length;
  return (
    <span className={`typed ${className ?? ""}`} aria-label={text} style={{ ["--typed-end" as any]: `${delay + total * speed}ms` }}>
      {words.map((w, wi) => /^\s+$/.test(w) ? <span key={wi} aria-hidden="true"> </span> : (
        <span key={wi} className="tw" aria-hidden="true">
          {[...w].map((ch, ci) => <span key={ci} className="tc" style={{ animationDelay: `${delay + i++ * speed}ms` }}>{ch}</span>)}
        </span>
      ))}
      <span className="caret" aria-hidden="true" />
    </span>
  );
}
