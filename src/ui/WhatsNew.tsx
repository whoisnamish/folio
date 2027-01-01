/**
 * What's new: shown once, the first time someone opens Folio after an update. A cover, a short film for each
 * new thing, the rest as lines, and "You're all set", after which Folio comes into focus behind it.
 * What it says comes from shared/releases.ts. Everything moves by transform and opacity.
 */
import "../news.css";
import { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Account } from "../api.ts";
import { Ctx } from "../ctx.ts";
import { formatMoney, shiftMonth, todayIso } from "../format.ts";
import type { Feature, Film, News } from "../../shared/releases.ts";
import { Btn, IconBtn } from "./controls.tsx";
import { haptic } from "./haptics.ts";
import { FLAP } from "./Folder.tsx";
import { Icon } from "./Icon.tsx";
import { useBackCloses } from "./kit.tsx";
import { newsSeen } from "./newsSeen.ts";
import { smears } from "./smear.ts";
import { reducedMotion } from "./spring.ts";
import { cardLook, patternSeed, COLOURS, PRESETS } from "../../shared/cardThemes.ts";
import { Art, PAGE_LOOKS } from "./CardArt.tsx";
import { MonthFaces } from "./MonthCard.tsx";
import { WalletCard } from "./WalletCard.tsx";

/** Pretend amounts in the person's own money, of a size that makes sense in it. */
const PRETEND: Record<string, [number, number, number, number]> = { JPY: [480, 620, 184200, 3000], INR: [28000, 129900, 9200000, 150000] };
interface Look { ccy: string; minor: number; card: Account; coffee: string; shop: string; all: string; safe: string }

const Real = ({ card }: { card: Account }) => <div className="nw-real"><WalletCard account={card} peek masked /><i className="nw-sheen" /></div>;
const Logo = ({ name }: { name: string }) => <img className="nw-logo" src={`/logos/${name}`} alt="" />;

/** A small copy of a page, so the new look is seen and not only read about. */
const Mini = ({ art, children }: { art: React.ReactNode; children: React.ReactNode }) => <div className="nw-sc"><div className="nw-mini">{art}<div className="nw-mini-in">{children}</div></div></div>;
const Dots = () => <div className="nw-dots3">{([["home", "#9aa7a6"], ["bag", "#ea78a6"], ["bus", "#5b8fe0"]] as const).map(([icon, c], i) => <span key={icon} style={{ ["--c" as string]: c, ["--n" as string]: i }}><Icon name={icon} /></span>)}</div>;

/** How long each recording runs: its step on top fills up over the same time. */
const RUNS: Partial<Record<Film, number>> = { split: 16700, flip: 7800, month: 8000 };
/** A recording of Folio itself, as it looks on a phone. A phone saving its battery doesn't start it: then a tap does. */
function Recorded({ name }: { name: string }) {
  const el = useRef<HTMLVideoElement>(null), { held, onRun } = useContext(Run);
  useEffect(() => { const v = el.current!; if (held) v.pause(); else if (!v.ended && !(reducedMotion() && !v.currentTime)) v.play().catch(() => {}); }, [held]);
  return <div className="nw-sc"><div className="nw-mini nw-rec"><video ref={el} src={`/films/${name}.mp4`} poster={`/films/${name}.webp`} muted playsInline preload="auto" disablePictureInPicture onPlaying={() => onRun(true)} onWaiting={() => onRun(false)} onClick={() => { void el.current!.play().catch(() => {}); }} /></div></div>;
}
/** Last month's card with pretend amounts, in the person's own money. */
function MonthFilm({ l }: { l: Look }) {
  const { held } = useContext(Run), [over, setOver] = useState(false), v = l.minor;
  useEffect(() => { if (held || over) return; const t = setTimeout(() => setOver(true), 2000); return () => clearTimeout(t); }, [held, over]);
  return <div className="nw-sc"><div className="nw-mc"><div><MonthFaces over={over} m={{ month: shiftMonth(todayIso().slice(0, 7), -1), currency: l.ccy, spentMinor: v, about: false, beforeMinor: Math.round(v * 1.08), leftMinor: Math.round(v * 0.12), top: { name: "Food", icon: "cup", spentMinor: Math.round(v * 0.34) }, place: { name: "Starbucks", visits: 11, spentMinor: Math.round(v * 0.04) }, keptMinor: Math.round(v * 0.26) }} /></div></div></div>;
}
const Run = createContext<{ held: boolean; onRun: (on: boolean) => void }>({ held: false, onRun: () => {} });

const PAGES = [["Automation", "bolt", "Scales"], ["Security", "lock", "Rosette"], ["Notifications", "bell", "Dunes"]] as const;
const STUDIO = ["Rosette", "Bloom", "Lagoon", "Night"];
const FILMS: Record<Film, (p: Look) => React.ReactNode> = {
  /** The message arrives, one tap pastes it, and it turns into a saved payment. */
  paste: (l) => <div className="nw-sc nw-s1">
    <div className="nw-msg"><small>Your bank</small>{l.coffee} spent at STARBUCKS</div>
    <div className="nw-pill"><Icon name="chat" />Paste a message</div><i className="nw-ring" />
    <div className="nw-big"><Logo name="starbucks.svg" /><b>{l.coffee}</b><span><Icon name="check" />Starbucks, saved</span></div>
  </div>,
  /** The paper is read, what matters on it lights up, and it's filled in below. */
  receipt: (l) => <div className="nw-sc nw-rc">
    <div className="nw-rc-paper"><b className="lit" style={{ ["--n" as string]: 0 }}>LAWSON</b>{[70, 84, 58, 76].map((w, i) => <span key={i}><i style={{ width: `${w - 22}%` }} /><i style={{ width: "16%" }} /></span>)}
      <p>Total<b className="lit" style={{ ["--n" as string]: 1 }}>{l.coffee}</b></p><span><i style={{ width: "38%" }} /><i style={{ width: "20%" }} /></span><em /></div>
    <div className="nw-land"><Logo name="lawson.png" /><span><b>Lawson</b><small>Paid with cash</small></span><em>−{l.coffee}</em><i className="nw-tick"><Icon name="check" /></i></div>
  </div>,
  /** The card swings in, it is tapped to pay, and the payment lands on it. */
  card: (l) => <div className="nw-sc nw-s2">
    <i className="nw-wave" /><i className="nw-wave w2" /><i className="nw-wave w3" />
    <div className="nw-swing"><Real card={l.card} /></div>
    <div className="nw-land"><Logo name="uniqlo.png" /><span><b>Uniqlo</b><small>{l.card.name}</small></span><em>−{l.shop}</em><i className="nw-tick"><Icon name="check" /></i></div>
  </div>,
  /** Everything there is, then what's spoken for drops away, and one number is left. */
  safe: (l) => <div className="nw-sc nw-s3">
    <i className="nw-halo" />
    <div className="nw-roll"><p className="a"><small>In your accounts</small><b>{l.all}</b></p><p className="z"><small>Safe to spend</small><b>{l.safe}</b><small>every day</small></p></div>
    <div className="nw-off"><span><Icon name="home" />Rent</span><span><Icon name="bolt" />Bills</span><span><Icon name="heart" />Savings</span></div>
  </div>,
  /** The card's picture fades in, the shop lands on it, then what was paid. */
  payment: (l) => { const look = cardLook(l.card.theme); return <Mini art={<Art look={look} seed={patternSeed(look, l.card.last4)} className="nw-art" />}>
    <img className="nw-drop" src="/logos/starbucks.svg" alt="" /><b className="nw-num">{l.coffee}</b><small className="nw-say">Starbucks</small>
    <p className="nw-kv"><span>Paid with</span><span>{l.card.name}</span></p>
  </Mini>; },
  /** The number, the gold bar filling up, and the kinds of spending popping in. */
  budget: (l) => <Mini art={<Art look={PAGE_LOOKS.gold} seed={PAGE_LOOKS.gold.seed} className="nw-art" />}>
    <b className="nw-num up">{l.safe}</b><small className="nw-say">left this month</small><div className="nw-bar"><i /></div><Dots />
  </Mini>,
  /** Payments drop into the folder, one after another. */
  start: (l) => <div className="nw-sc nw-start"><div className="folder3 m-folder"><div className="f-back" /><div className="f-papers"><div className="f-paper front"><Real card={l.card} /></div></div>
    {["starbucks.svg", "lawson.png", "uniqlo.png"].map((n, i) => <span key={n} style={{ ["--n" as string]: i }}><Logo name={n} /></span>)}
    <div className="f-flap"><svg className="f-rim" viewBox="0 0 100 64" preserveAspectRatio="none"><path d={FLAP} /></svg><div className="f-body"><div className="k">Welcome to</div><div className="v">Folio</div></div></div></div></div>,
  /** One settings page after another, each with its own picture. */
  settings: () => <Mini art={PAGES.map(([name, , look], i) => <Art key={name} look={PRESETS.find((p) => p.name === look)!.look} seed={5527} className={`nw-art nw-pg n${i}`} />)}>
    {PAGES.map(([name, icon], i) => <span key={name} className={`nw-pg-say n${i}`}><i><Icon name={icon} /></i><b>{name}</b></span>)}
    <div className="nw-pg-rows">{[0, 1, 2].map((i) => <span key={i} style={{ ["--n" as string]: i }}><i /><em /><u /></span>)}</div>
  </Mini>,
  /** One card turns into another, and another, as its dots are tapped. */
  studio: () => <div className="nw-sc nw-st">
    <div className="nw-st-card">{STUDIO.map((n, i) => { const p = PRESETS.find((x) => x.name === n)!; return <Art key={n} look={p.look} seed={8063 + i * 977} className={`nw-st-art n${i}`} />; })}<i /></div>
    <div className="nw-st-dots">{STUDIO.map((n, i) => { const [h, s, l] = COLOURS[PRESETS.find((x) => x.name === n)!.look.colour].hsl; return <span key={n} style={{ ["--n" as string]: i, background: `hsl(${h} ${s}% ${l + 8}%)` }} />; })}</div>
  </div>,
  /** The month fills up with the shops, day by day. */
  activity: (l) => <Mini art={<Art look={PAGE_LOOKS.spent} seed={PAGE_LOOKS.spent.seed} className="nw-art" />}>
    <b className="nw-num month">{l.all}</b><small className="nw-say">spent this month</small>
    <div className="nw-month">{["", "lawson.png", "", "starbucks.svg", "uniqlo.png", "", "netflix.svg", "amazon.png", "", "sushiro.png", "spotify.svg", "mcdonalds.svg", "starbucks.svg", "", "lawson.png"].map((f, i) => <span key={i} style={{ ["--n" as string]: i }}>{f ? <img src={`/logos/${f}`} alt="" /> : i + 1}</span>)}</div>
  </Mini>,
  /** The coming days light up one by one, bills on theirs, until the money doesn't reach. */
  ahead: () => <Mini art={<Art look={PAGE_LOOKS.pay} seed={PAGE_LOOKS.pay.seed} className="nw-art" />}>
    <b className="nw-num month">20 January</b><small className="nw-say">is when money runs out</small>
    <div className="nw-month nw-ah">{Array.from({ length: 15 }, (_, i) => { const n = i + 9, face = ({ 11: "netflix.svg", 16: "spotify.svg" } as Record<number, string>)[n], icon = ({ 9: "home", 14: "bolt", 23: "cap" } as Record<number, string>)[n];
      return <span key={i} className={icon ? "mark" : n >= 20 ? "no" : n >= 17 ? "low" : "ok"} style={{ ["--n" as string]: i }}>{face ? <img src={`/logos/${face}`} alt="" /> : icon ? <Icon name={icon} /> : n}</span>; })}</div>
  </Mini>,
  /** The card itself, turning over. */
  monthcard: (l) => <MonthFilm l={l} />,
  /** The real thing, recorded: from Home to the coin, and the money coming back. */
  split: () => <Recorded name="split" />,
  flip: () => <Recorded name="flip" />,
  month: () => <Recorded name="month" />,
  income: (l) => <Mini art={<Art look={PAGE_LOOKS.pay} seed={PAGE_LOOKS.pay.seed} className="nw-art" />}>
    <span className="nw-drop work"><Icon name="briefcase" /></span><b className="nw-num">{l.all}</b><small className="nw-say">came in from work</small><div className="nw-bar kept"><i /></div><small className="nw-say late">You kept a third of it</small>
  </Mini>,
};
/** A version of Folio kept on the phone may be older than the news: it shows only what it can. */
export const canShow = (n: News) => n.features.some((f) => f.film in FILMS) || (n.lines?.length ?? 0) + n.fixes.length > 0;

interface Line { text: string; icon: string }
type Page = { kind: "cover" } | { kind: "film"; f: Feature } | { kind: "lines"; title: string; items: Line[] } | { kind: "set" };
const FIT = 7; // lines on one page
/** Everything without a film: one page when it fits, else what's new first and then what was fixed. */
function linePages(lines: string[], fixes: string[]): Page[] {
  const a = lines.map((text) => ({ text, icon: "spark" })), b = fixes.map((text) => ({ text, icon: "check" }));
  const cut = (title: string, items: Line[]): Page[] => { const each = Math.ceil(items.length / Math.ceil(items.length / FIT)) || 1; return Array.from({ length: Math.ceil(items.length / each) }, (_, i) => ({ kind: "lines", title, items: items.slice(i * each, (i + 1) * each) })); };
  if (a.length && a.length + b.length <= FIT) return [{ kind: "lines", title: "What's new", items: [...a, ...b] }];
  return [...cut("Also new", a), ...cut("Fixed for you", b)];
}

export default function WhatsNew({ news, onClose }: { news: News; onClose: () => void }) {
  const { user, setUser, accounts } = useContext(Ctx)!;
  const features = news.features.filter((f) => f.film in FILMS), n = features.length;
  const lines = news.lines ?? [], cover = n > 0 ? 1 : 0; // without a film there is no cover either: straight to the lines
  const pages: Page[] = [...(cover ? [{ kind: "cover" as const }] : []), ...features.map((f) => ({ kind: "film" as const, f })), ...linePages(lines, news.fixes), { kind: "set" }];
  const [at, setAt] = useState(0), [held, setHeld] = useState(false), [running, setRunning] = useState(false);
  const page = pages[at], steps = pages.length - 1 - cover, step = at + 1 - cover; // the cover and the end aren't steps
  const box = useRef<HTMLDivElement>(null), dim = useRef<HTMLDivElement>(null), leaving = useRef(false);

  const ccy = user.baseCurrency, p = PRETEND[ccy] ?? [480, 1990, 184200, 3000], m = (v: number) => formatMoney(v, ccy).replace(/[.,]00(?=\D*$)/, "");
  const cards = accounts.filter((a) => a.kind === "card");
  const look: Look = { ccy, minor: p[2],
    card: cards.find((a) => /^(axis|icici|amex|chase)/.test(a.theme)) ?? cards[0] ?? ({ id: 0, kind: "card", bank: "Your bank", name: "Your card", cardType: "Card", last4: null, currency: ccy, balanceMinor: null, theme: "plum" } as Account),
    coffee: m(p[0]), shop: m(p[1]), all: m(p[2]), safe: m(p[3]),
  };

  // Seen once they've started it or closed it. Folio being shut while it was still arriving doesn't count: it comes back.
  const told = useRef(false);
  const seen = useCallback(() => {
    if (told.current) return; told.current = true;
    newsSeen(user.id, news.id);
    api("/me", { method: "PATCH", body: { profile: { newsSeen: news.id } } }).then((r) => setUser(r.user)).catch(() => {});
  }, []);
  useEffect(() => { box.current?.focus({ preventScroll: true }); }, []);
  useEffect(() => { if (at > 0) seen(); }, [at]);

  const close = useCallback((finished = false) => {
    if (leaving.current) return; leaving.current = true; seen();
    const el = box.current, still = reducedMotion() || !el?.animate, ms = still ? 160 : finished ? 460 : 240;
    dim.current?.animate?.([{ opacity: 1 }, { opacity: 0 }], { duration: ms, easing: "ease-out", fill: "forwards" });
    if (still || !finished) el?.animate?.([{ opacity: 1 }, { opacity: 0, transform: still ? "none" : "translateY(40px) scale(0.96)" }], { duration: ms, easing: "ease-in", fill: "forwards" });
    else {
      // Flying through it: the pane rushes past, out of focus, and Folio comes into focus behind it.
      const b = smears(), f = (px: number) => (b ? { filter: `blur(${px}px)` } : {});
      el.animate([{ opacity: 1, transform: "none", ...f(0) }, { opacity: 0, transform: "scale(1.5)", ...f(16) }], { duration: ms, easing: "cubic-bezier(0.5, 0, 0.75, 0.3)", fill: "forwards" });
      document.querySelector(".screen")?.animate([{ transform: "scale(0.94)", transformOrigin: "50% 300px", ...f(8) }, { transform: "none", transformOrigin: "50% 300px", ...f(0) }], { duration: 620, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
    }
    setTimeout(onClose, ms);
  }, [onClose]);
  useBackCloses(true, () => close());
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [close]);
  // The end needs no tap: a moment to read it, and Folio opens.
  useEffect(() => { if (page.kind !== "set") return; haptic("success"); const t = setTimeout(() => close(true), 1700); return () => clearTimeout(t); }, [page.kind]);

  const next = () => setAt((i) => Math.min(pages.length - 1, i + 1));
  const lastStep = step === steps, ms = page.kind === "film" ? RUNS[page.f.film] : undefined;
  useEffect(() => setRunning(false), [at]);
  const hold = { onPointerDown: () => setHeld(true), onPointerUp: () => setHeld(false), onPointerLeave: () => setHeld(false), onPointerCancel: () => setHeld(false) };
  const tint = page.kind === "film" ? ({ paste: 1, card: 2, safe: 3, payment: 2, budget: 3, income: 1, activity: 3, studio: 2, start: 1, settings: 2, receipt: 3, ahead: 1, split: 3, flip: 2, month: 1, monthcard: 0 } as const)[page.f.film] : page.kind === "lines" && cover ? 4 : 0;
  return createPortal(<div className="nw">
    <div ref={dim} className="nw-dim" onClick={() => close()} />
    <div ref={box} className={`nw-card ${held ? "held" : ""}`} role="dialog" aria-modal="true" aria-label="What's new" tabIndex={-1}>
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className={`nw-bg nw-bg${i} ${i === tint ? "on" : ""}`}><i /><i /></div>)}<div className="nw-dots" />
      {page.kind === "cover" && <div className="nw-face" key="cover">
        <div className="nw-stage" aria-hidden="true"><div className="nw-h-card"><Real card={look.card} /></div>{features.some((f) => f.film === "paste") && <div className="nw-h-msg"><Icon name="chat" />{look.coffee} at Starbucks</div>}{features.some((f) => f.film === "safe") && <div className="nw-h-safe"><small>Safe to spend</small><b>{look.safe}</b></div>}</div>
        <div className="nw-shut"><IconBtn icon="x" label="Close" onClick={() => close()} /></div>
        <div className="nw-cap"><span className="nw-tag">New in Folio</span><h2>{n + lines.length === 1 ? "Something new for you" : `${n + lines.length} new things for you`}</h2>{news.fixes.length > 0 && <small>And {news.fixes.length === 1 ? "one thing" : `${news.fixes.length} things`} fixed.</small>}</div>
        <footer><Btn className="btn primary block" onClick={next}>Show me</Btn></footer>
      </div>}
      {(page.kind === "film" || page.kind === "lines") && <div className="nw-face" key="steps">
        <div className="nw-segs" aria-hidden="true">{steps > 1 && Array.from({ length: steps }, (_, i) => <span key={i} className={i + 1 < step ? "done" : ""}>{i + 1 === step && <i key={at} style={ms ? { animationDuration: `${ms}ms`, animationPlayState: running && !held ? "running" : "paused" } : undefined} onAnimationEnd={() => !lastStep && next()} />}</span>)}</div>
        {page.kind === "film" ? <>
          <div className="nw-stage" key={at} aria-hidden="true" {...hold}><Run.Provider value={{ held, onRun: setRunning }}>{FILMS[page.f.film](look)}</Run.Provider></div>
          <div className="nw-cap" key={`c${at}`} aria-live="polite"><h2>{page.f.title}</h2><small>{page.f.line}</small></div>
        </> : <div className="nw-fixes" key={at} {...hold}><h2>{page.title}</h2><ul>{page.items.map((x, i) => <li key={x.text} style={{ ["--n" as any]: i }}><span><i><Icon name={x.icon} /></i>{x.text}</span></li>)}</ul></div>}
        <footer>{at > 0 && <IconBtn icon="back" label="Back" onClick={() => setAt(at - 1)} />}<Btn className="btn primary block" onClick={next}>{lastStep ? "Done" : "Next"}</Btn></footer>
      </div>}
      {page.kind === "set" && <div className="nw-face nw-set" key="set" role="status" onClick={() => close(true)}><b aria-hidden="true">🎉</b><h2>You're all set</h2></div>}
    </div>
  </div>, document.body);
}
