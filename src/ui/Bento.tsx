/**
 * Onboarding's visual language: Folio's night (dark glass over the dot-cloud sky, Folio green) with
 * tactile objects: a wallet of real card art, stickers that land on a board when you pick
 * a chip, icons from the app's one pack, and two-tone
 * titles: the first line white, the rest grey.
 */
import { AnimatePresence, motion } from "motion/react";
import { Icon } from "./Icon.tsx";
import { Odometer } from "./parts.tsx";

const EASE_OUT = [0.23, 1, 0.32, 1] as const;

/** One of the app's icons at any size, on a chip, a sticker or alone. */
export function Obj({ name, size = 44, className = "" }: { name: string; size?: number; className?: string }) {
  return <span className={`ob-obj ${className}`} style={{ width: size, height: size }} aria-hidden="true"><Icon name={name} width={size * 0.8} height={size * 0.8} /></span>;
}

/**
 * Progress as segments across the top, one per step. The current segment fills by scaleX
 * (compositor only, 450 ms ease-in-out), so it glides at full frame rate.
 */
export function Segments({ n, at, part = 1 }: { n: number; at: number; part?: number }) {
  return (
    <div className="ob-segs" role="progressbar" aria-valuemin={0} aria-valuemax={n} aria-valuenow={at + part} aria-label={`Step ${at + 1} of ${n}`}>
      {Array.from({ length: n }, (_, i) => <span key={i}><i style={{ transform: `scaleX(${i < at ? 1 : i === at ? part : 0})` }} /></span>)}
    </div>
  );
}

/** The top bar: back on the left, segments filling the rest. */
export function TopBar({ n, at, part, onBack, onSkip }: { n: number; at: number; part?: number; onBack?: () => void; onSkip?: () => void }) {
  return (
    <header className="ob-top">
      {onBack ? <button className="ob-back" onClick={onBack} aria-label="Back"><Icon name="back" /></button> : <span className="ob-back ghost" />}
      <Segments n={n} at={at} part={part} />
      {onSkip ? <button className="ob-skip" onClick={onSkip}>Skip</button> : null}
    </header>
  );
}

/** A title in two tones: the lead in white, the rest in grey (as one sentence for screen readers). */
export function Title({ lead, rest, sub, center = false }: { lead: React.ReactNode; rest?: React.ReactNode; sub?: React.ReactNode; center?: boolean }) {
  return (
    <div className={`ob-head ${center ? "center" : ""}`}>
      <motion.h1 className="ob-h1" initial={{ opacity: 0, y: 14 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.42, ease: EASE_OUT, delay: 0.05 }}>
        {lead}{rest && <> <span className="dim">{rest}</span></>}
      </motion.h1>
      {sub && <motion.p className="ob-sub" initial={{ opacity: 0, y: 8 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.4, ease: EASE_OUT, delay: 0.12 }}>{sub}</motion.p>}
    </div>
  );
}

/** A choice as a pill: an icon in a coloured disc and a label; white when chosen. */
export function Chip({ obj, label, tint, on, onClick, i = 0 }: { obj: string; label: string; tint: string; on: boolean; onClick: () => void; i?: number }) {
  return (
    <motion.button className={`ob-chip ${on ? "on" : ""}`} aria-pressed={on} onClick={onClick}
      initial={{ opacity: 0, y: 12, scale: 0.96 }} animate={{ opacity: 1, y: 0, scale: 1 }} transition={{ duration: 0.32, ease: EASE_OUT, delay: 0.16 + i * 0.06 }}>
      <span className="ob-chip-ic" style={{ background: tint }}><Obj name={obj} size={22} /></span>{label}
    </motion.button>
  );
}

export interface Sticker { id: string; obj: string; text: string; tint: string; x?: number; y?: number; r?: number }
/** Where the nth sticker lands: alternating sides, stepping down the board, each at its own angle. */
const SLOTS = [{ l: 5, y: 8, r: -7 }, { rt: 5, y: 26, r: 6 }, { l: 8, y: 44, r: 4 }, { rt: 7, y: 62, r: -6 }, { l: 14, y: 78, r: 3 }];
/**
 * A board that chosen answers land on as die-cut stickers: each drops in with a little bounce and
 * peels off again when its chip is unpicked. Empty, it says what it's for.
 */
export function StickerBoard({ items, empty, hint }: { items: Sticker[]; empty: string; hint?: string }) {
  return (
    <div className="ob-board" aria-hidden="true">
      <AnimatePresence>
        {items.map((s, i) => { const at = SLOTS[i % SLOTS.length]; return (
          <motion.div key={s.id} className="ob-sticker" style={{ ...(at.l != null ? { left: `${at.l}%` } : { right: `${at.rt}%` }), top: `${at.y}%`, ["--tint" as any]: s.tint }}
            initial={{ opacity: 0, scale: 1.35, rotate: at.r - 14, y: -24 }} animate={{ opacity: 1, scale: 1, rotate: at.r, y: 0 }}
            exit={{ opacity: 0, scale: 0.8, rotate: at.r + 10, y: 10, transition: { duration: 0.18 } }}
            transition={{ type: "spring", visualDuration: 0.42, bounce: 0.42 }}>
            <Obj name={s.obj} size={40} /><b>{s.text}</b>
          </motion.div>
        ); })}
      </AnimatePresence>
      {items.length === 0 && <span className="ob-board-empty">{empty}</span>}
      {hint && items.length > 0 && <span className="ob-board-hint">{hint}</span>}
    </div>
  );
}

/** A dark leather wallet with real card art sliding up out of it, and the total on its face. */
export function Wallet({ total, chip }: { total: string; chip: string }) {
  const cards = ["amex-platinum", "chase-sapphire-reserve", "amex-blue-cash"];
  return (
    <div className="ob-wallet" aria-hidden="true">
      {cards.map((c, i) => (
        <motion.img key={c} className="ob-wcard" src={`/cards/${c}.webp`} alt="" width={480} height={304} draggable={false}
          style={{ zIndex: i, left: `${8 + i * 6}%` }}
          initial={{ y: 70, rotate: 0 }} animate={{ y: -(58 - i * 22), rotate: [-7, 4, -2][i] }}
          transition={{ type: "spring", visualDuration: 0.6, bounce: 0.3, delay: 0.15 + i * 0.1 }} />
      ))}
      <div className="ob-pocket">
        <b className="ob-total"><Odometer text={total} /></b>
        <motion.span className="ob-pill-green" initial={{ opacity: 0, scale: 0.9 }} animate={{ opacity: 1, scale: 1 }} transition={{ duration: 0.3, delay: 0.7 }}><Icon name="bolt" />{chip}</motion.span>
      </div>
    </div>
  );
}
