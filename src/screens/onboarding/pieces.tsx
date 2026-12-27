/** The things the onboarding is made of: the background, the folder with its cards, the pretend payments, numbers that roll. */
import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode, type Ref } from "react";
import { PRESETS, themeOf, type CardLook } from "../../../shared/cardThemes.ts";
import { CURRENCIES, toMinor } from "../../../shared/money.ts";
import type { Focus, GoalKind, Pay } from "../../../shared/focus.ts";
import type { Account } from "../../api.ts";
import { formatMoney } from "../../format.ts";
import { Art } from "../../ui/CardArt.tsx";
import { FLAP } from "../../ui/Folder.tsx";
import { Icon } from "../../ui/Icon.tsx";
import { logoFor } from "../../ui/logos.ts";
import { reducedMotion } from "../../ui/spring.ts";
import { WalletCard } from "../../ui/WalletCard.tsx";

/* ---------- money ---------- */
/** How much one yen of a pretend price is, roughly, so a coffee costs what a coffee costs. */
const PER_YEN: Record<string, number> = { JPY: 1, INR: 0.6, KRW: 9, THB: 0.22, CNY: 0.05, HKD: 0.052, AED: 0.025, USD: 0.0085, EUR: 0.008, GBP: 0.007, SGD: 0.0095, AUD: 0.0105, CAD: 0.0105, CHF: 0.0085 };
export const pretend = (yen: number, ccy: string) => { const v = yen * (PER_YEN[ccy] ?? 0.0085), step = v >= 1000 ? 10 : v >= 100 ? 5 : 1; return Math.max(1, Math.round(v / step) * step); };
export const money = (v: number, ccy: string) => formatMoney(toMinor(String(Math.round(v)), ccy) ?? 0, ccy).replace(/[.,]00(?=\D*$)/, "");
/** Monthly amounts someone can choose from, in steps they'd say out loud. */
export const range = (ccy: string, what: "budget" | "save") => {
  const k = ccy === "JPY" ? 1 : ccy === "INR" ? 0.4 : ccy === "KRW" ? 10 : (PER_YEN[ccy] ?? 0.0085) * 1.18, nice = (n: number) => { const p = 10 ** Math.floor(Math.log10(n)); return Math.round(n / p) * p; };
  const [min, max, step, start] = what === "budget" ? [30000, 300000, 5000, 120000] : [20000, 500000, 10000, 80000];
  const s = nice(step * k), f = (n: number) => Math.max(s, Math.round((n * k) / s) * s);
  return { min: f(min), max: f(max), step: s, start: f(start) };
};
/** A first guess at someone's currency from their clock. They can change it. */
export function guessCurrency() {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone ?? "";
  const m: [RegExp, string][] = [[/Tokyo/, "JPY"], [/Kolkata|Calcutta/, "INR"], [/London/, "GBP"], [/Singapore/, "SGD"], [/Dubai/, "AED"], [/Seoul/, "KRW"], [/Bangkok/, "THB"], [/Hong_Kong/, "HKD"], [/Shanghai/, "CNY"], [/Zurich/, "CHF"], [/^Australia\//, "AUD"], [/Toronto|Vancouver|Montreal|Edmonton|Winnipeg|Halifax/, "CAD"], [/^Europe\//, "EUR"], [/^America\//, "USD"]];
  const c = m.find(([re]) => re.test(tz))?.[1] ?? "USD";
  return CURRENCIES.includes(c) ? c : "USD";
}

/* ---------- what can be chosen ---------- */
export const PATHS: Record<Focus, { icon: string; label: string }> = {
  track: { icon: "search", label: "See where it goes" }, budget: { icon: "pie", label: "Spend less" }, save: { icon: "plant", label: "Save for something" },
  cards: { icon: "card", label: "Keep my cards in order" }, invest: { icon: "trend", label: "Follow my shares" },
};
export const PAYMENTS: Record<Pay, { icon: string; label: string }> = { apple: { icon: "phone", label: "Apple Pay" }, text: { icon: "chat", label: "Bank texts" }, cash: { icon: "cash", label: "Mostly cash" } };
export const GOALS: Record<GoalKind, { icon: string; label: string }> = { trip: { icon: "plane", label: "A trip" }, laptop: { icon: "laptop", label: "A laptop" }, cushion: { icon: "umbrella", label: "A cushion" } };
export const SHARES = [["Infosys", "NSE:INFY"], ["Reliance", "NSE:RELIANCE"], ["HDFC Bank", "NSE:HDFCBANK"], ["TCS", "NSE:TCS"], ["Apple", "NASDAQ:AAPL"], ["Nvidia", "NASDAQ:NVDA"], ["Toyota", "NYSE:TM"], ["Sony", "NYSE:SONY"]] as const;
export const shareName = (symbol: string) => SHARES.find((s) => s[1] === symbol)?.[0] ?? symbol.split(":").pop()!;

interface Shop { name: string; yen: number; kind: string }
const S = (name: string, yen: number, kind: string): Shop => ({ name, yen, kind });
const STARBUCKS = S("Starbucks", 480, "Coffee"), LAWSON = S("Lawson", 620, "Groceries"), UNIQLO = S("Uniqlo", 2990, "Shopping"), MC = S("McDonald's", 750, "Eating out"), NETFLIX = S("Netflix", 1490, "Subscriptions"), SPOTIFY = S("Spotify", 980, "Subscriptions"),
  SEVEN = S("7-Eleven", 340, "Groceries"), AMAZON = S("Amazon", 1840, "Shopping"), IKEA = S("Ikea", 3490, "Home"), UBER = S("Uber", 1200, "Travel");
export const shopsFor = (ccy: string): Shop[] => ccy === "JPY" ? [STARBUCKS, LAWSON, UNIQLO, MC, NETFLIX, SPOTIFY, SEVEN, AMAZON, S("Sushiro", 1650, "Eating out"), S("Don Quijote", 1280, "Shopping")]
  : ccy === "INR" ? [STARBUCKS, S("Zomato", 620, "Eating out"), UNIQLO, MC, NETFLIX, SPOTIFY, UBER, AMAZON, S("Swiggy", 540, "Eating out"), IKEA]
  : [STARBUCKS, S("Uber Eats", 1620, "Eating out"), UNIQLO, MC, NETFLIX, SPOTIFY, UBER, AMAZON, SEVEN, IKEA];
export const ShopLogo = ({ name, className = "" }: { name: string; className?: string }) => <img className={`wl-logo ${logoFor(name)?.kind === "plate" ? "plate" : ""} ${className}`} src={logoFor(name)?.src} alt="" draggable={false} />;

/* ---------- cards ---------- */
const preset = (name: string) => PRESETS.find((p) => p.name === name)!.look;
export const CARD_LOOKS = ["Rosette", "Dunes", "Orbit", "Scales", "Silk", "Lagoon"].map((n, i) => ({ name: n, look: preset(n), theme: themeOf(preset(n), 8063 + i * 977) }));
const face = (id: number, bank: string, last4: string | null, theme: string, cardType: string): Account => ({ id, kind: "card", bank, name: bank, cardType, last4, currency: "", balanceMinor: null, balanceAsOf: null, balanceSource: null, theme });
const PRETEND: Account[] = [face(-1, "Travel", "3180", CARD_LOOKS[1].theme, "Mastercard"), face(-2, "Savings", "7742", CARD_LOOKS[2].theme, "Visa"), face(-3, "Everyday", "2046", CARD_LOOKS[0].theme, "Visa")];
export const myCard = (c: { bank: string; last4: string; theme: string }) => face(-4, c.bank.trim() || "Your card", c.last4 || null, c.theme, "Visa");
export const [CARD_A, CARD_B, CARD_C] = PRETEND;

/** The folder, just as it stands on Home: two cards behind, one in front, and the flap with a number on it. */
export function FolderScene({ label, value, front = CARD_C, cards = [CARD_A, CARD_B, front], top, fold, children, className = "" }: { label: ReactNode; value: ReactNode; front?: Account; /** Everything in the folder, the front one last. */ cards?: Account[]; top: number; fold?: Ref<HTMLDivElement>; children?: ReactNode; className?: string }) {
  return (
    <div ref={fold} className={`folder3 m-folder wl-folder ${className}`} style={{ top }}>
      <div className="f-back" />
      <div className="f-papers">
        {cards.map((a, i) => <div key={i} className={`f-paper ${["p1", "p2", "front"][i + 3 - cards.length]}`}><WalletCard account={a} peek /></div>)}
      </div>
      {children}
      <div className="f-flap">
        <svg className="f-rim" viewBox="0 0 100 64" preserveAspectRatio="none"><path d={FLAP} /></svg>
        <div className="f-body"><div className="k">{label}</div><div className="v">{value}</div></div>
      </div>
    </div>
  );
}

/* ---------- the background: black, a card's pressed texture, and a breath of light ---------- */
const TEXTURE: Record<Focus | "start", CardLook> = {
  start: { lines: null, press: "dunes", colour: "ink", foil: "gold" }, track: { lines: null, press: "dunes", colour: "ink", foil: "gold" }, budget: { lines: null, press: "folds", colour: "ink", foil: "gold" },
  save: { lines: null, press: "ripple", colour: "ink", foil: "gold" }, cards: { lines: null, press: "facets", colour: "ink", foil: "gold" }, invest: { lines: null, press: "folds", colour: "ink", foil: "gold" },
};
export function Backdrop({ of }: { of: Focus | "start" }) {
  const look = TEXTURE[of];
  return <div className={`wl-bg ${of}`} aria-hidden="true"><i className="wl-tint" /><Art key={look.press} look={look} seed={8063} className="wl-tex" /><i className="wl-shade" /></div>;
}

/* ---------- pretend payments, tags, waves ---------- */
export const at = (delay: number, more?: CSSProperties): CSSProperties => ({ ["--d" as string]: `${delay}s`, ...more });
export function Payment({ shop, ccy, amount, sub, style, className = "" }: { shop: Shop; ccy: string; amount?: string; sub?: string; style?: CSSProperties; className?: string }) {
  return <div className={`wl-pay ${className}`} style={style}><ShopLogo name={shop.name} /><span><b>{shop.name}</b><small>{sub ?? shop.kind}</small></span><em>{amount ?? money(pretend(shop.yen, ccy), ccy)}</em></div>;
}
export const Tag = ({ icon, children, style }: { icon: string; children: ReactNode; style: CSSProperties }) => <div className="wl-tag a-pop" style={style}><Icon name={icon} />{children}</div>;
export const Waves = ({ x, y, delay = 0, forever }: { x: number; y: number; delay?: number; forever?: boolean }) => <>{[0, 1, 2].map((i) => <i key={i} className={`wl-wave ${forever ? "on" : ""}`} style={at(delay + i * (forever ? 1 : 0.22), { left: x, top: y })} />)}</>;
export const TickDot = ({ size = 32, style, className = "" }: { size?: number; style?: CSSProperties; className?: string }) => <i className={`wl-tick ${className}`} style={{ width: size, height: size, ...style }}><Icon name="check" /></i>;
export const Sparks = () => <>{Array.from({ length: 14 }, (_, i) => { const a = (i / 14) * 2 * Math.PI; return <i key={i} className="wl-spark" style={{ background: ["#fff", "#ffd27a", "#8fe3bb"][i % 3], ["--x" as string]: `${Math.round(Math.cos(a) * 165)}px`, ["--y" as string]: `${Math.round(Math.sin(a) * 150)}px` }} />; })}</>;

/** A number that runs to its new value. It writes the words itself, so nothing around it is drawn again. */
export function Roll({ to, from, delay = 0, ms = 600, ccy, className }: { to: number; from?: number; delay?: number; ms?: number; ccy: string; className?: string }) {
  const el = useRef<HTMLSpanElement>(null), now = useRef(from ?? to);
  useLayoutEffect(() => {
    const e = el.current!, a = now.current, still = reducedMotion() || a === to, put = (v: number) => { now.current = v; e.textContent = money(v, ccy); };
    put(still ? to : a); if (still) return;
    let raf = 0; const t0 = performance.now() + delay * 1000;
    const step = (t: number) => { const k = Math.min(1, Math.max(0, (t - t0) / ms)); if (k > 0) put(a + (to - a) * (1 - (1 - k) ** 4)); if (k < 1) raf = requestAnimationFrame(step); };
    raf = requestAnimationFrame(step); return () => cancelAnimationFrame(raf);
  }, [to, ccy]);
  return <span ref={el} className={className} />;
}

/** Everything in a scene is placed on a 390 wide board, which is made to fit whatever room there is. */
export function Scene({ height, children, className = "", inner }: { height: number; children: ReactNode; className?: string; inner?: Ref<HTMLDivElement> }) {
  const box = useRef<HTMLDivElement>(null), [k, setK] = useState(0);
  useLayoutEffect(() => {
    const el = box.current!, fit = () => { const v = Math.min(1.12, el.clientWidth / 390, el.clientHeight / height); setK((old) => (Math.abs(old - v) > 0.004 ? v : old)); };
    fit(); const o = new ResizeObserver(fit); o.observe(el); return () => o.disconnect();
  }, [height]);
  return <div ref={box} className={`wl-stage ${className}`} aria-hidden="true"><div ref={inner} className="wl-board" style={{ height, transform: `translate(-50%, -50%) scale(${k})`, visibility: k ? undefined : "hidden" }}>{children}</div></div>;
}
/** A short film that plays again after a rest. */
export function Loop({ every = 4800, children }: { every?: number; children: ReactNode }) {
  const [n, setN] = useState(0), box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (reducedMotion()) return;
    let t = 0; const i = setInterval(() => { if (document.hidden) return; const a = box.current?.animate([{ opacity: 1, transform: "none" }, { opacity: 0, transform: "scale(0.96)" }], { duration: 260, easing: "ease-in", fill: "forwards" }); t = window.setTimeout(() => { setN((v) => v + 1); a?.cancel(); }, 260); }, every);
    return () => { clearInterval(i); clearTimeout(t); };
  }, [every]);
  return <div ref={box} className="wl-loop"><div key={n}>{children}</div></div>;
}
