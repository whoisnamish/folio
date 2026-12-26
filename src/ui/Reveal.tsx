import { useReducedMotion } from "motion/react";
import { useState } from "react";
import { TextEffect } from "@/components/ui/text-effect";

/**
 * Words rise in, one after another (TextEffect "slide" preset; no animated blur, which stutters). With `once`, it plays the first time
 * in a visit only — motion on frequently seen screens should be rare. Plain text under Reduce Motion.
 */
export function Reveal({ text, as = "span", className, delay = 0, once }: { text: string; as?: "span" | "h1" | "p"; className?: string; delay?: number; once?: string }) {
  const reduce = useReducedMotion();
  const [play] = useState(() => {
    if (!once) return true;
    try {
      const k = `folio-reveal-${once}`;
      if (sessionStorage.getItem(k)) return false;
      sessionStorage.setItem(k, "1");
    } catch { /* storage unavailable: just play */ }
    return true;
  });
  if (reduce || !play) { const Tag = as; return <Tag className={className}>{text}</Tag>; }
  return <TextEffect per="word" as={as} preset="slide" delay={delay} className={className}>{text}</TextEffect>;
}
