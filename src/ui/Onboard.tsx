import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import { Icon } from "./Icon.tsx";
import { LogoMark } from "./Logo.tsx";
import { MerchantMark } from "./MerchantMark.tsx";

/**
 * Onboarding visuals: for each setup step, a small scene of frosted-glass pieces that float in one
 * after another and then drift gently, as in the reference. Purely decorative (aria-hidden).
 */
type Piece = { x: string; y: string; r?: number; w?: number; delay?: number; body: React.ReactNode; tone?: "light" | "dark" | "mint" };
const chip = (icon: string, label: string, sub?: string) => (
  <span className="ob-chip"><span className="ob-ic" data-icon={icon}><Icon name={icon} /></span><span><b>{label}</b>{sub && <small>{sub}</small>}</span></span>
);
/** A shop as a home-screen app icon (its colours and mark, drawn, with a glass sheen). */
const app = (name: string, size = 52) => <span className="ob-app"><MerchantMark name={name} size={size} /></span>;
/** Payment cards by network, drawn (no logo files). */
const card = (kind: "amex" | "visa" | "mc" | "jcb" | "dark" | "mint", last: string) => (
  <span className={`ob-card ${kind}`}>
    {kind === "amex" ? <em className="net">AMERICAN<br />EXPRESS</em> : kind === "visa" ? <em className="net visa">VISA</em> : kind === "mc" ? <em className="net mc"><s /><s /></em> : kind === "jcb" ? <em className="net jcb"><u>J</u><u>C</u><u>B</u></em> : null}
    <i /><b>•••• {last}</b>
  </span>
);
/** Issuers' own card art (public/cards), as the real cards look. */
const real = (file: string, name: string) => <img className="ob-real" src={`/cards/${file}.webp`} alt={name} width={480} height={304} decoding="async" draggable={false} />;
const SCENES: Record<string, Piece[]> = {
  hello: [
    { x: "50%", y: "47%", w: 132, body: <span className="ob-logo"><LogoMark size={92} /></span>, tone: "light" },
    { x: "24%", y: "15%", r: -8, delay: 0.12, body: chip("in", "Money in", "Scholarship received") },
    { x: "77%", y: "20%", r: 7, delay: 0.2, body: chip("pie", "Budget", "¥41,000 left") },
    { x: "16%", y: "50%", r: -10, delay: 0.28, body: app("Amazon", 46) },
    { x: "85%", y: "52%", r: 9, delay: 0.34, body: app("Starbucks", 46) },
    { x: "26%", y: "85%", r: 6, delay: 0.4, body: chip("card", "Cards", "Balances from SMS") },
    { x: "74%", y: "82%", r: -6, delay: 0.48, body: chip("trend", "Invest", "Live prices") },
  ],
  goals: [
    { x: "32%", y: "24%", r: -6, body: chip("pie", "Stick to a budget"), tone: "dark" },
    { x: "66%", y: "46%", r: 5, delay: 0.1, body: chip("list", "See where it goes") },
    { x: "34%", y: "70%", r: -3, delay: 0.2, body: chip("cap", "Track a scholarship"), tone: "mint" },
    { x: "80%", y: "18%", r: 10, delay: 0.28, body: app("Uniqlo", 44) },
    { x: "18%", y: "46%", r: -8, delay: 0.34, body: app("Netflix", 42) },
    { x: "76%", y: "80%", r: 7, delay: 0.4, body: app("Spotify", 44) },
  ],
  currency: [
    { x: "28%", y: "30%", r: -8, body: <span className="ob-coin">¥</span>, tone: "dark" },
    { x: "70%", y: "24%", r: 6, delay: 0.1, body: <span className="ob-coin">₹</span>, tone: "mint" },
    { x: "50%", y: "58%", r: -4, delay: 0.18, body: <span className="ob-coin">$</span> },
    { x: "22%", y: "78%", r: 8, delay: 0.26, body: <span className="ob-coin">€</span> },
    { x: "78%", y: "76%", r: -7, delay: 0.32, body: <span className="ob-coin">£</span>, tone: "dark" },
  ],
  income: [
    { x: "34%", y: "26%", r: -6, body: chip("cap", "Scholarship", "Monthly"), tone: "dark" },
    { x: "66%", y: "50%", r: 5, delay: 0.1, body: chip("heart", "Family", "Allowance") },
    { x: "34%", y: "76%", r: -3, delay: 0.2, body: chip("bag", "Part-time", "Paid weekly"), tone: "mint" },
    { x: "82%", y: "20%", r: 9, delay: 0.28, body: app("7-Eleven", 44) },
    { x: "84%", y: "82%", r: -8, delay: 0.34, body: app("Lawson", 42) },
  ],
  budget: [
    { x: "50%", y: "50%", w: 170, body: <span className="ob-ring"><svg viewBox="0 0 100 100"><circle cx="50" cy="50" r="40" /><circle cx="50" cy="50" r="40" className="on" pathLength={1} /></svg><b>68%</b></span>, tone: "light" },
    { x: "24%", y: "17%", r: -7, delay: 0.18, body: chip("calendar", "12 days left") },
    { x: "76%", y: "85%", r: 6, delay: 0.26, body: chip("check", "On track"), tone: "mint" },
    { x: "82%", y: "22%", r: 8, delay: 0.32, body: app("McDonald's", 44) },
    { x: "18%", y: "78%", r: -9, delay: 0.38, body: app("Don Quijote", 44) },
  ],
  cards: [
    { x: "32%", y: "30%", r: -13, w: 210, body: real("amex-platinum", "American Express Platinum") },
    { x: "68%", y: "33%", r: 9, w: 210, delay: 0.1, body: real("chase-sapphire-reserve", "Chase Sapphire Reserve") },
    { x: "38%", y: "67%", r: -5, w: 210, delay: 0.2, body: real("amex-gold", "American Express Gold") },
    { x: "69%", y: "74%", r: 7, w: 210, delay: 0.3, body: real("amex-blue-cash", "American Express Blue Cash Preferred") },
  ],
  import: [
    { x: "36%", y: "26%", r: -4, body: <span className="ob-sms">JPY 680 at STARBUCKS COFFEE, card XX3390</span> },
    { x: "62%", y: "52%", r: 3, delay: 0.12, body: <span className="ob-sms">Available balance JPY 77,618</span> },
    { x: "40%", y: "78%", r: -2, delay: 0.24, body: chip("check", "Read 2 messages", "Starbucks · balance updated"), tone: "mint" },
    { x: "84%", y: "18%", r: 9, delay: 0.3, body: app("Suica", 44) },
    { x: "16%", y: "56%", r: -8, delay: 0.36, body: app("Starbucks", 42) },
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
            initial={reduce ? { opacity: 0 } : { opacity: 0, y: 18, scale: 0.95 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={reduce ? { opacity: 0 } : { opacity: 0, y: -12, scale: 0.95, transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } }}
            transition={{ type: "spring", visualDuration: 0.3, bounce: 0.15, delay: reduce ? 0 : i * 0.07 }}>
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
