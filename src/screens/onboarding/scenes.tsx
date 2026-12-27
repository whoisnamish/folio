/** The moving picture of each onboarding page. All of it moves by transform and opacity. */
import { useEffect, useLayoutEffect, useRef, type ReactNode } from "react";
import type { Focus, GoalKind, Pay } from "../../../shared/focus.ts";
import type { Account } from "../../api.ts";
import { Icon } from "../../ui/Icon.tsx";
import { logoFor } from "../../ui/logos.ts";
import { reducedMotion } from "../../ui/spring.ts";
import { WalletCard } from "../../ui/WalletCard.tsx";
import { at, CARD_A, CARD_B, CARD_C, FolderScene, GOALS, Loop, money, myCard, PATHS, Payment, pretend, Roll, Scene, ShopLogo, shopsFor, Sparks, Tag, TickDot, Waves } from "./pieces.tsx";

/* ---------- the first page: payments circle the folder and drop in, one by one ---------- */
export function IntoFolder({ ccy }: { ccy: string }) {
  const fold = useRef<HTMLDivElement>(null), front = useRef<HTMLSpanElement>(null), shops = shopsFor(ccy).slice(0, 8);
  useLayoutEffect(() => {
    const f = fold.current!, els = [...f.querySelectorAll<HTMLElement>(".wl-fly")], still = reducedMotion(), W = 342, MID = W / 2;
    const its = els.map((d, i) => ({ d, i, dive: -1, s: 0, hit: false, x0: 0, y0: 0, c0: 1, z: -1 }));
    let sum = 0, shown = 0, rolling = 0, next = 1700, raf = 0, from = 0, start = 0;
    const write = (v: number) => { front.current!.textContent = money(v, ccy); };
    const place = (o: (typeof its)[number], x: number, y: number, c: number, a: number, z: number) => { o.d.style.transform = `translate3d(${x - 26}px, ${y - 26}px, 0) scale(${c})`; o.d.style.opacity = String(a); if (z !== o.z) { o.z = z; o.d.style.zIndex = String(z); } };
    let t0 = 0;
    const frame = (now: number) => {
      t0 ||= now; const t = still ? 3000 : now - t0;
      if (t > next && !still) { next = t + 1700; const o = its.filter((q) => q.dive < 0).sort((a, b) => b.s - a.s)[0]; if (o) { o.dive = t; o.hit = false; o.x0 = -1; } }
      for (const o of its) {
        const a = (o.i / 8) * 2 * Math.PI + t / 4200, s = Math.sin(a), x = MID + Math.cos(a) * 160, y = -30 + s * 46 + Math.sin(t / 900 + o.i) * 4, c = 0.82 + s * 0.24, came = Math.min(1, Math.max(0, (t - 200 - o.i * 90) / 500)), far = s < 0 ? 0.62 + 0.38 * (1 + s) : 1, z = s < 0 ? 0 : 7;
        o.s = s;
        if (o.dive < 0) { place(o, x, y, c * (1 - (1 - came) ** 3), came * far, z); continue; }
        const q = Math.min(1, (t - o.dive) / 900); if (o.x0 < 0) { o.x0 = x; o.y0 = y; o.c0 = c; }
        if (t - o.dive > 1000) { const r = Math.min(1, (t - o.dive - 1000) / 500); place(o, x, y, c * r, r * far, z); if (r >= 1) o.dive = -1; continue; }
        const up = q < 0.4 ? o.y0 - 80 * Math.sin((q / 0.4) * (Math.PI / 2)) : o.y0 - 80 + (290 - o.y0) * ((q - 0.4) / 0.6) ** 2;
        place(o, o.x0 + (MID - o.x0) * Math.min(1, q * 1.8), up, o.c0 * (1 - 0.35 * q), q > 0.9 ? (1 - q) * 10 : 1, q < 0.4 ? 7 : 4);
        if (q >= 1 && !o.hit) { o.hit = true; from = shown; sum += pretend(shops[o.i].yen, ccy); rolling = 1; start = t; f.animate([{ scale: "1" }, { scale: "1.022" }, { scale: "1" }], { duration: 260 }); }
      }
      if (rolling) { const k = Math.min(1, (t - start) / 500); shown = from + (sum - from) * (1 - (1 - k) ** 4); write(shown); if (k >= 1) rolling = 0; }
      if (!still) raf = requestAnimationFrame(frame);
    };
    write(0); if (still) frame(1); else raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [ccy]);
  return <Scene height={560}>
    <FolderScene top={196} fold={fold} label="Spent this month" value={<span ref={front} />} className="a-up">
      {shops.map((s) => <span key={s.name} className="wl-fly"><ShopLogo name={s.name} /></span>)}
    </FolderScene>
  </Scene>;
}

/* ---------- a film for each thing that can matter ---------- */
const CHART = "M0 90 C20 70 50 76 80 58 S130 70 160 48 S220 40 250 24 S280 22 300 10";
export const CHARTS = [CHART, "M0 96 C30 90 40 60 70 70 S110 100 140 74 S190 30 220 44 S270 20 300 8", "M0 60 C30 80 50 92 80 80 S120 40 150 52 S200 70 230 40 S270 30 300 14", "M0 100 C40 96 60 84 90 86 S150 60 180 62 S240 30 300 20"];
export function Line({ d, top }: { d: string; top: number }) {
  return <div className="wl-line" style={{ top }}><svg width="300" height="190" viewBox="0 0 300 134" preserveAspectRatio="none">
    <defs><linearGradient id="wl-lg" x1="0" y1="0" x2="0" y2="1"><stop stopColor="#fff" stopOpacity="0.3" /><stop offset="1" stopColor="#fff" stopOpacity="0" /></linearGradient></defs>
    <path d={`${d}V134H0Z`} fill="url(#wl-lg)" /><path d={d} fill="none" stroke="#fff" strokeWidth="3.5" strokeLinecap="round" vectorEffect="non-scaling-stroke" />
  </svg><i /></div>;
}
const CardFall = () => <div className="abs" style={{ left: 57, top: 34, width: 276 }}>
  {([[CARD_A, -13, -26, 18], [CARD_B, 8, 18, 28], [CARD_C, -2, 0, 40]] as const).map(([c, r, x, y], i) => <div key={i} className="abs a-drop" style={at(0.1 + i * 0.16, { width: 276 })}><div style={{ transform: `translate(${x}px, ${y}px) rotate(${r}deg)` }}><WalletCard account={c} peek /></div></div>)}
</div>;
export function FocusFilm({ focus, ccy }: { focus: Focus; ccy: string }) {
  const s = shopsFor(ccy), day = pretend(4000, ccy), a = pretend(s[0].yen, ccy), b = pretend(s[1].yen, ccy);
  const film: Record<Focus, ReactNode> = {
    track: <>{[0, 1, 2].map((i) => <Payment key={i} shop={s[i]} ccy={ccy} className="abs a-land" style={at(0.15 + i * 0.45, { left: 45, top: 30 + i * 76 })} />)}<Tag icon="check" style={at(1.9, { right: 30, top: 266 })}>Sorted for you</Tag></>,
    budget: <><div className="wl-mid a-up" style={at(0.1, { top: 30 })}><small>Left today</small><div className="wl-big"><RollDown ccy={ccy} steps={[day, day - a, day - a - b]} /></div></div>
      <div className="wl-bar a-fade" style={at(0.3, { top: 140 })}><i style={{ ["--p1" as string]: (day - a) / day, ["--p2" as string]: (day - a - b) / day }} /></div>
      {[0, 1].map((i) => <Payment key={i} shop={s[i]} ccy={ccy} className="abs a-land" style={at(0.9 + i * 0.95, { left: 45, top: 178 + i * 74 })} />)}</>,
    save: <><div className="wl-cols" style={{ top: 78, height: 200, marginLeft: -132 }}>{[0.22, 0.36, 0.5, 0.66, 0.82, 1].map((h, i) => <span key={i} style={{ height: `${h * 100}%` }}><i className="a-grow" style={at(0.2 + i * 0.2)} /></span>)}</div><Tag icon="plane" style={at(1.6, { right: 42, top: 24 })}>You're there</Tag></>,
    cards: <><CardFall /><Tag icon="calendar" style={at(1.2, { right: 28, top: 14 })}>Bill in 3 days</Tag></>,
    invest: <><Line d={CHART} top={64} /><Tag icon="trend" style={at(1.5, { right: 34, top: 20 })}>Up today</Tag></>,
  };
  return <Scene height={330}><Loop key={focus}>{film[focus]}</Loop></Scene>;
}
function RollDown({ ccy, steps }: { ccy: string; steps: number[] }) {
  const el = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    if (reducedMotion()) { el.current!.textContent = money(steps[2], ccy); return; }
    let raf = 0; const run = (from: number, to: number) => { const t0 = performance.now(); const f = (t: number) => { const k = Math.min(1, Math.max(0, (t - t0) / 500)); if (el.current) el.current.textContent = money(from + (to - from) * (1 - (1 - k) ** 4), ccy); if (k < 1) raf = requestAnimationFrame(f); }; raf = requestAnimationFrame(f); };
    const a = setTimeout(() => run(steps[0], steps[1]), 1150), b = setTimeout(() => run(steps[1], steps[2]), 2150);
    return () => { clearTimeout(a); clearTimeout(b); cancelAnimationFrame(raf); };
  }, []);
  return <span ref={el}>{money(steps[0], ccy)}</span>;
}

/* ---------- how they pay ---------- */
export function PayFilm({ pay, ccy }: { pay: Pay; ccy: string }) {
  const s = shopsFor(ccy), text = s[1], m = money(pretend(text.yen, ccy), ccy), coffee = pretend(s[0].yen, ccy);
  const film: Record<Pay, ReactNode> = {
    apple: <><div className="wl-reader a-up" style={at(0.05, { left: 200, top: 130 })}><Icon name="nfc" /></div><Waves x={262} y={166} delay={1.05} />
      <div className="abs a-tapin" style={{ left: 74, top: 4 }}><div className="wl-hand"><div className="wl-hand-card"><WalletCard account={CARD_C} peek mini /></div><TickDot size={44} className="a-pop" style={at(1.25)} /></div></div>
      <Payment shop={s[0]} ccy={ccy} className="abs a-land" style={at(1.9, { left: 45, top: 246 })} /></>,
    text: <><div className="wl-bub abs a-pop" style={at(0.2, { left: 40, top: 34 })}><Icon name="chat" />{m} spent at {text.name.toUpperCase()}</div><Waves x={195} y={150} delay={1.1} /><Payment shop={text} ccy={ccy} className="abs a-land" style={at(1.4, { left: 45, top: 134 })} /><Tag icon="check" style={at(2.1, { left: 132, top: 232 })}>Written down</Tag></>,
    cash: <><div className="wl-mid" style={{ top: 14 }}><div className="wl-big"><Roll from={0} to={coffee} delay={0.5} ms={500} ccy={ccy} /></div></div><div className="wl-keys">{[4, 5, 6, 7, 8, 9].map((n) => <b key={n} className={n === 4 || n === 8 ? "a-press" : ""} style={at(n === 4 ? 0.4 : 0.7)}>{n}</b>)}</div><Payment shop={s[0]} ccy={ccy} sub="Cash" className="abs a-land" style={at(1.5, { left: 45, top: 240 })} /></>,
  };
  return <Scene height={330}><Loop key={pay}>{film[pay]}</Loop></Scene>;
}

/* ---------- making it theirs ---------- */
/** The shops they pick fly out of the grid and into the folder. */
export function PlacesScene({ picked }: { picked: string[] }) {
  const fold = useRef<HTMLDivElement>(null), before = useRef(picked);
  useLayoutEffect(() => {
    const f = fold.current!, fresh = picked.find((p) => !before.current.includes(p)); before.current = picked;
    const from = fresh && document.querySelector<HTMLElement>(`[data-place="${CSS.escape(fresh)}"] img`);
    if (!from || reducedMotion()) return;
    const k = f.getBoundingClientRect().width / f.offsetWidth, q = f.getBoundingClientRect(), r = from.getBoundingClientRect(), x = (r.left - q.left) / k, y = (r.top - q.top) / k, c = from.cloneNode() as HTMLElement;
    c.classList.add("wl-fly"); c.style.zIndex = "7"; f.append(c);
    c.animate([{ transform: `translate(${x}px, ${y}px)` }, { transform: `translate(${(x + 145) / 2}px, -70px) scale(1.25)` }], { duration: 420, easing: "cubic-bezier(0.2, 0.8, 0.3, 1)", fill: "both" }).onfinish = () => {
      c.style.zIndex = "4";
      c.animate([{ transform: `translate(${(x + 145) / 2}px, -70px) scale(1.25)` }, { transform: "translate(145px, 190px) scale(0.7)" }], { duration: 300, easing: "cubic-bezier(0.5, 0, 0.9, 0.6)", fill: "both" }).onfinish = () => { c.remove(); f.animate([{ scale: "1" }, { scale: "1.025" }, { scale: "1" }], { duration: 240 }); };
    };
  }, [picked]);
  return <Scene height={440}><FolderScene top={92} fold={fold} label="Your places" value={picked.length ? String(picked.length) : <span className="wl-hint">Tap to add</span>} className="a-up" /></Scene>;
}
const WEEK = [0.8, 0.7, 0.85, 0.75, 0.95, 1, 0.9];
export function BudgetScene({ value, share, ccy }: { value: number; /** How far along the slider, 0 to 1. */ share: number; ccy: string }) {
  return <Scene height={410}>
    <div className="wl-mid" style={{ top: 24 }}><div className="wl-big">{money(value, ccy)}</div><small>about {money(value / 30, ccy)} a day</small></div>
    <div className="wl-cols" style={{ top: 158, height: 190, marginLeft: -155 }}>{WEEK.map((h, i) => <span key={i} style={{ height: "100%" }}><i className="live" style={{ transform: `scaleY(${(0.4 + share * 0.6) * h})` }} /></span>)}</div>
    <div className="wl-days">{[..."MTWTFSS"].map((d, i) => <span key={i}>{d}</span>)}</div>
  </Scene>;
}
export function GoalScene({ value, share, kind, ccy }: { value: number; share: number; kind: GoalKind; ccy: string }) {
  const h = 0.45 + share * 0.55;
  return <Scene height={380}>
    <div className="wl-mid" style={{ top: 10 }}><div className="wl-big">{money(value, ccy)}</div><small>{money(Math.ceil(value / 6), ccy)} a month, for 6 months</small></div>
    <div className="wl-cols" style={{ top: 176, height: 190, marginLeft: -143, gap: 16 }}>{[1, 2, 3, 4, 5, 6].map((n) => <span key={n} style={{ height: "100%" }}><i className="live" style={{ transform: `scaleY(${(h * n) / 6})` }} /></span>)}</div>
    <i className="wl-goal" style={{ transform: `translateY(${(1 - h) * 190}px)` }}><span key={kind} className="a-pop"><Icon name={GOALS[kind].icon} /></span></i>
  </Scene>;
}
/** The card they are making. It turns over when its look changes. */
export function CardScene({ card }: { card: { bank: string; last4: string; theme: string } }) {
  const el = useRef<HTMLDivElement>(null), was = useRef(card.theme);
  useLayoutEffect(() => {
    if (was.current === card.theme) return; was.current = card.theme;
    if (!reducedMotion()) el.current?.animate([{ transform: "perspective(900px) rotateY(-80deg)" }, { transform: "perspective(900px) rotateY(0)" }], { duration: 420, easing: "cubic-bezier(0.22, 1.2, 0.36, 1)" });
  }, [card.theme]);
  return <Scene height={330}><div className="abs a-flip" style={{ left: 40, top: 62, width: 310 }}><div className="wl-hover"><div ref={el}><WalletCard account={myCard(card)} live /></div></div></div></Scene>;
}
export function ShareScene({ name, at: i }: { name: string; at: number }) {
  return <Scene height={380}><div key={name} className="wl-mid a-up" style={{ top: 22 }}><small>Example chart</small><div className="wl-name">{name}</div></div><Line key={`l${name}`} d={CHARTS[i % CHARTS.length]} top={138} /></Scene>;
}

/* ---------- it goes into the folder, and the folder is locked ---------- */
export function LockScene({ focus, label, value, card, places, ccy }: { focus: Focus; label: string; value: ReactNode; card?: Account; places: string[]; ccy: string }) {
  const things = focus === "cards" ? [] : focus === "track" ? (places.length ? places : shopsFor(ccy).map((s) => s.name)).slice(0, 3).map((n) => <ShopLogo key={n} name={n} />) : [<i key="i" className="wl-disc"><Icon name={PATHS[focus].icon} /></i>];
  const spread = things.length > 1;
  return <Scene height={470}>
    <Waves x={195} y={300} delay={1.75} />
    <FolderScene top={118} label={label} value={value} front={card} className="a-up">
      {things.map((t, i) => <span key={i} className="wl-fall" style={at(0.35 + i * 0.14, { left: spread ? 61 + i * 84 : 145 })}>{t}</span>)}
      <i className="wl-lock a-drop" style={at(1.6)}><Icon name="lock" /></i>
    </FolderScene>
  </Scene>;
}

/* ---------- waiting for a payment, and the first one ---------- */
export const Listening = ({ card }: { card?: Account }) => <Scene height={480}><Waves x={195} y={270} forever /><FolderScene top={100} label="Listening" value="Ready" front={card} className="a-up" /></Scene>;
export function FirstPayment({ shop, amount, from, icon }: { shop: string; amount: ReactNode; from: string; icon: string }) {
  return <Scene height={500}>
    <Waves x={195} y={136} delay={0.5} /><Sparks />
    <div className="wl-mid wl-first" style={{ top: 80 }}>
      <div className="wl-first-logo a-drop" style={at(0.1)}>{/* a shop without a logo gets a fitting icon */}
        <LogoOr name={shop} /><TickDot size={40} className="a-pop" style={at(1.35, { position: "absolute", right: -6, bottom: -2 })} /></div>
      <div className="wl-big huge a-up" style={at(0.6)}>{amount}</div><b className="a-up" style={at(0.8)}>{shop}</b>
      <span className="wl-tag a-pop" style={at(1.6, { position: "static" })}><Icon name={icon} />{from}</span>
    </div>
  </Scene>;
}
const LogoOr = ({ name }: { name: string }) => logoFor(name) ? <ShopLogo name={name} className="xl" /> : <i className="wl-disc xl"><Icon name="bag" /></i>;
