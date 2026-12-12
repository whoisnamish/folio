/**
 * Onboarding's visual language (after an editorial reference): two light rounded panels on a black
 * frame, one holding a tactile picture (real cards, inked rubber stamps, 3D objects) and one holding
 * the words and a single black pill button.
 *
 * The 3D objects are Microsoft's Fluent Emoji (MIT licence, public/obj/LICENSE.txt).
 */
import { motion } from "motion/react";
import { useId } from "react";
import { Icon } from "./Icon.tsx";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** A 3D object from public/obj. */
export function Obj({ name, size = 44, className = "" }: { name: string; size?: number; className?: string }) {
  return <img className={`ob-obj ${className}`} src={`/obj/${name}.webp`} width={size} height={size} alt="" draggable={false} decoding="async" />;
}

/** A floating 3D object in a picture panel: drops in, then sits at its angle. */
export function Float({ name, x, y, size = 64, r = 0, delay = 0 }: { name: string; x: string; y: string; size?: number; r?: number; delay?: number }) {
  return (
    <motion.span className="ob-float" style={{ left: x, top: y, width: size, height: size }} aria-hidden="true"
      initial={{ opacity: 0, y: 18, scale: 0.9, rotate: r - 8 }} animate={{ opacity: 1, y: 0, scale: 1, rotate: r }}
      transition={{ type: "spring", visualDuration: 0.5, bounce: 0.25, delay }}>
      <Obj name={name} size={size} />
    </motion.span>
  );
}

/**
 * A rubber stamp in ink: double border, a big word, a small line, slightly uneven like a real
 * impression (an SVG turbulence filter roughens the edges and leaves speckles).
 */
export function Stamp({ word, line, color = "#2b3a8f", x, y, r = -8, w = 150, round = false, delay = 0 }: { word: string; line?: string; color?: string; x: string; y: string; r?: number; w?: number; round?: boolean; delay?: number }) {
  const id = useId().replace(/:/g, "");
  const h = round ? w : Math.round(w * 0.52);
  return (
    <motion.svg className="ob-stamp" width={w} height={h} viewBox={`0 0 ${w} ${h}`} style={{ left: x, top: y, color }} aria-hidden="true"
      initial={{ opacity: 0, scale: 1.25, rotate: r }} animate={{ opacity: 0.88, scale: 1, rotate: r }} transition={{ duration: 0.28, ease: EASE_OUT, delay }}>
      <defs>
        <filter id={`ink${id}`} x="-5%" y="-5%" width="110%" height="110%">
          <feTurbulence type="fractalNoise" baseFrequency="0.9" numOctaves="2" seed={w} result="n" />
          <feDisplacementMap in="SourceGraphic" in2="n" scale="2.2" result="d" />
          <feColorMatrix in="n" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  0 0 0 -2.2 1.45" result="holes" />
          <feComposite in="d" in2="holes" operator="in" />
        </filter>
      </defs>
      <g filter={`url(#ink${id})`} fill="none" stroke="currentColor">
        {round ? <>
          <circle cx={w / 2} cy={h / 2} r={w / 2 - 3} strokeWidth="3" />
          <circle cx={w / 2} cy={h / 2} r={w / 2 - 10} strokeWidth="1.4" />
          <text x={w / 2} y={h / 2 + 7} textAnchor="middle" fill="currentColor" stroke="none" fontFamily="Outfit, sans-serif" fontWeight="700" fontSize={w * 0.17} letterSpacing="1">{word}</text>
          {line && <text x={w / 2} y={h / 2 + 26} textAnchor="middle" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace" fontSize={w * 0.085}>{line}</text>}
        </> : <>
          <rect x="3" y="3" width={w - 6} height={h - 6} rx="7" strokeWidth="3" />
          <rect x="9" y="9" width={w - 18} height={h - 18} rx="4" strokeWidth="1.3" />
          <text x={w / 2} y={line ? h / 2 + 2 : h / 2 + 9} textAnchor="middle" fill="currentColor" stroke="none" fontFamily="Outfit, sans-serif" fontWeight="700" fontSize={h * 0.34} letterSpacing="2">{word}</text>
          {line && <text x={w / 2} y={h / 2 + h * 0.27} textAnchor="middle" fill="currentColor" stroke="none" fontFamily="ui-monospace, monospace" fontSize={h * 0.15}>{line}</text>}
        </>}
      </g>
    </motion.svg>
  );
}

/** A tilted pastel card with a black tape label, like a spending pocket. */
export function Pocket({ color, label, line, amount, x, y, r, w = 190, delay = 0, children }: { color: string; label: string; line: string; amount: string; x: string; y: string; r: number; w?: number; delay?: number; children?: React.ReactNode }) {
  return (
    <motion.div className="ob-pocket" style={{ left: x, top: y, width: w, background: color }} aria-hidden="true"
      initial={{ opacity: 0, y: 90, rotate: r * 0.3 }} animate={{ opacity: 1, y: 0, rotate: r }}
      transition={{ type: "spring", visualDuration: 0.55, bounce: 0.2, delay }}>
      <small>{line}</small>
      <b>{label.split(" ").map((w2, i) => <span key={i}>{w2}</span>)}</b>
      <em><Icon name="card" />{amount}</em>
      {children}
    </motion.div>
  );
}

/** An answer as a tile: 3D object, a title and a short line; a black check when chosen. */
export function Tile({ obj, title, sub, on, onClick, i, wide = false, radio = false }: { obj: string; title: string; sub?: string; on: boolean; onClick: () => void; i: number; wide?: boolean; radio?: boolean }) {
  return (
    <motion.button className={`ob-tile ${on ? "on" : ""} ${wide ? "wide" : ""}`} aria-pressed={on} onClick={onClick}
      initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.34, ease: EASE_OUT, delay: 0.18 + i * 0.08 }}>
      <motion.span className="ob-tile-obj" animate={{ scale: on ? [1, 1.16, 1] : 1, rotate: on ? [0, -6, 0] : 0 }} transition={{ duration: 0.36, ease: EASE_OUT }}><Obj name={obj} size={wide ? 40 : 46} /></motion.span>
      <span className="ob-tile-t"><b>{title}</b>{sub && <small>{sub}</small>}</span>
      <span className={`ob-tick ${radio ? "radio" : ""}`} aria-hidden="true">{on && <Icon name="check" />}</span>
    </motion.button>
  );
}

/** Eyebrow, title and one line: the reference's three-part heading. */
export function Heading({ eyebrow, title, sub }: { eyebrow?: string; title: React.ReactNode; sub?: React.ReactNode }) {
  return (
    <div className="ob-head">
      {eyebrow && <motion.span className="ob-eyebrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3, delay: 0.05 }}>{eyebrow}</motion.span>}
      <motion.h1 className="ob-title" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE_OUT, delay: 0.08 }}>{title}</motion.h1>
      {sub && <motion.p className="ob-sub" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE_OUT, delay: 0.14 }}>{sub}</motion.p>}
    </div>
  );
}
