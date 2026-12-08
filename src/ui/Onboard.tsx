import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Icon } from "./Icon.tsx";
import { LogoMark } from "./Logo.tsx";

/**
 * Onboarding visuals: for each setup step, a small scene of frosted-glass pieces that float in one
 * after another and then drift gently, as in the reference. Purely decorative (aria-hidden).
 */
type Piece = { x: string; y: string; r?: number; w?: number; delay?: number; body: React.ReactNode; tone?: "light" | "dark" | "mint" };
const chip = (icon: string, label: string, sub?: string) => (
  <span className="ob-chip"><span className="ob-ic"><Icon name={icon} /></span><span><b>{label}</b>{sub && <small>{sub}</small>}</span></span>
);
const SCENES: Record<string, Piece[]> = {
  hello: [
    { x: "50%", y: "46%", w: 132, body: <span className="ob-logo"><LogoMark size={92} /></span>, tone: "light" },
    { x: "27%", y: "16%", r: -8, delay: 0.15, body: chip("in", "Money in", "Scholarship received") },
    { x: "74%", y: "22%", r: 7, delay: 0.25, body: chip("pie", "Budget", "¥41,000 left") },
    { x: "27%", y: "84%", r: 6, delay: 0.35, body: chip("card", "Cards", "Balances from SMS") },
    { x: "73%", y: "80%", r: -6, delay: 0.45, body: chip("trend", "Invest", "Live prices") },
  ],
  goals: [
    { x: "30%", y: "30%", r: -6, body: chip("pie", "Stick to a budget"), tone: "dark" },
    { x: "64%", y: "50%", r: 5, delay: 0.12, body: chip("list", "See where it goes") },
    { x: "34%", y: "72%", r: -3, delay: 0.24, body: chip("cap", "Track a scholarship"), tone: "mint" },
  ],
  currency: [
    { x: "30%", y: "34%", r: -8, body: <span className="ob-coin">¥</span>, tone: "dark" },
    { x: "68%", y: "28%", r: 6, delay: 0.12, body: <span className="ob-coin">₹</span>, tone: "mint" },
    { x: "52%", y: "70%", r: -4, delay: 0.24, body: <span className="ob-coin">$</span> },
  ],
  income: [
    { x: "34%", y: "30%", r: -6, body: chip("cap", "Scholarship", "Monthly"), tone: "dark" },
    { x: "64%", y: "52%", r: 5, delay: 0.12, body: chip("heart", "Family", "Allowance") },
    { x: "36%", y: "76%", r: -3, delay: 0.24, body: chip("bag", "Part-time", "Paid weekly"), tone: "mint" },
  ],
  budget: [
    { x: "50%", y: "50%", w: 170, body: <span className="ob-ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" /><circle cx="50" cy="50" r="40" className="on" pathLength={1} /></svg><b>68%</b></span>, tone: "light" },
    { x: "26%", y: "18%", r: -7, delay: 0.2, body: chip("calendar", "12 days left") },
    { x: "74%", y: "84%", r: 6, delay: 0.3, body: chip("check", "On track"), tone: "mint" },
  ],
  cards: [
    { x: "44%", y: "42%", r: -9, w: 220, body: <span className="ob-card dark"><i /><b>•••• 4821</b></span> },
    { x: "58%", y: "58%", r: 4, w: 220, delay: 0.15, body: <span className="ob-card mint"><i /><b>•••• 3390</b></span> },
  ],
  import: [
    { x: "36%", y: "30%", r: -4, body: <span className="ob-sms">JPY 680 at STARBUCKS COFFEE, card XX3390</span> },
    { x: "62%", y: "54%", r: 3, delay: 0.15, body: <span className="ob-sms">Available balance JPY 77,618</span> },
    { x: "40%", y: "78%", r: -2, delay: 0.3, body: chip("check", "Read 2 messages", "Starbucks · balance updated"), tone: "mint" },
  ],
};

export function Scene({ step }: { step: string }) {
  const reduce = useReducedMotion();
  const pieces = SCENES[step] ?? SCENES.hello;
  return (
    <div className="ob-scene" aria-hidden="true">
      <AnimatePresence mode="popLayout">
        {pieces.map((p, i) => (
          <motion.div key={`${step}-${i}`} className={`ob-piece ${p.tone ?? "light"}`}
            style={{ left: p.x, top: p.y, width: p.w, ["--r" as any]: `${p.r ?? 0}deg`, ["--bob" as any]: `${3.6 + (i % 3) * 0.7}s` }}
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 26, scale: 0.86, filter: "blur(6px)" }}
            animate={{ opacity: 1, y: 0, scale: 1, filter: "blur(0px)" }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -16, scale: 0.94, filter: "blur(4px)" }}
            transition={{ type: "spring", visualDuration: 0.55, bounce: 0.18, delay: reduce ? 0 : (p.delay ?? 0) }}>
            <div className="ob-float">{p.body}</div>
          </motion.div>
        ))}
      </AnimatePresence>
    </div>
  );
}

/** Progress as dots: the current one stretches into a pill (springs between steps). */
export function Dots({ n, at }: { n: number; at: number }) {
  return (
    <div className="ob-dots" role="progressbar" aria-valuemin={1} aria-valuemax={n} aria-valuenow={at + 1} aria-label={`Step ${at + 1} of ${n}`}>
      {Array.from({ length: n }, (_, i) => <motion.i key={i} animate={{ width: i === at ? 22 : 7, opacity: i <= at ? 1 : 0.35 }} transition={{ type: "spring", visualDuration: 0.35, bounce: 0 }} />)}
    </div>
  );
}
