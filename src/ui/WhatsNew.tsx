/**
 * What's new: shown once, the first time someone opens Folio after an update. A cover, a short film for each
 * new thing, what was fixed, and "You're all set", after which Folio comes into focus behind it.
 * What it says comes from shared/releases.ts. Everything moves by transform and opacity.
 */
import "../news.css";
import { useCallback, useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { api, type Account } from "../api.ts";
import { Ctx } from "../ctx.ts";
import { formatMoney } from "../format.ts";
import type { Feature, Film, News } from "../../shared/releases.ts";
import { Btn, IconBtn } from "./controls.tsx";
import { haptic } from "./haptics.ts";
import { Icon } from "./Icon.tsx";
import { useBackCloses } from "./kit.tsx";
import { newsSeen } from "./newsSeen.ts";
import { smears } from "./smear.ts";
import { reducedMotion } from "./spring.ts";
import { WalletCard } from "./WalletCard.tsx";

/** Pretend amounts in the person's own money, of a size that makes sense in it. */
const PRETEND: Record<string, [number, number, number, number]> = { JPY: [480, 620, 184200, 3000], INR: [28000, 129900, 9200000, 150000] };
interface Look { card: Account; coffee: string; shop: string; all: string; safe: string }

const Real = ({ card }: { card: Account }) => <div className="nw-real"><WalletCard account={card} peek masked /><i className="nw-sheen" /></div>;
const Logo = ({ name }: { name: string }) => <img className="nw-logo" src={`/logos/${name}`} alt="" />;

const FILMS: Record<Film, (p: Look) => React.ReactNode> = {
  /** The message arrives, one tap pastes it, and it turns into a saved payment. */
  paste: (l) => <div className="nw-sc nw-s1">
    <div className="nw-msg"><small>Your bank</small>{l.coffee} spent at STARBUCKS</div>
    <div className="nw-pill"><Icon name="chat" />Paste a message</div><i className="nw-ring" />
    <div className="nw-big"><Logo name="starbucks.svg" /><b>{l.coffee}</b><span><Icon name="check" />Starbucks, saved</span></div>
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
};
/** A version of Folio kept on the phone may be older than the news: it shows only what it can. */
export const canShow = (n: News) => n.features.some((f) => f.film in FILMS);

type Page = { kind: "cover" } | { kind: "film"; f: Feature } | { kind: "fixes" } | { kind: "set" };

export default function WhatsNew({ news, onClose }: { news: News; onClose: () => void }) {
  const { user, setUser, accounts } = useContext(Ctx)!;
  const features = news.features.filter((f) => f.film in FILMS), n = features.length;
  const pages: Page[] = [{ kind: "cover" }, ...features.map((f) => ({ kind: "film" as const, f })), ...(news.fixes.length ? [{ kind: "fixes" as const }] : []), { kind: "set" }];
  const [at, setAt] = useState(0), [held, setHeld] = useState(false);
  const page = pages[at], steps = pages.length - 2; // the cover and the end aren't steps
  const box = useRef<HTMLDivElement>(null), dim = useRef<HTMLDivElement>(null), leaving = useRef(false);

  const ccy = user.baseCurrency, p = PRETEND[ccy] ?? [480, 1990, 184200, 3000], m = (v: number) => formatMoney(v, ccy).replace(/[.,]00(?=\D*$)/, "");
  const cards = accounts.filter((a) => a.kind === "card");
  const look: Look = {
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
  const lastStep = at === steps;
  const hold = { onPointerDown: () => setHeld(true), onPointerUp: () => setHeld(false), onPointerLeave: () => setHeld(false), onPointerCancel: () => setHeld(false) };
  const tint = page.kind === "film" ? ({ paste: 1, card: 2, safe: 3 } as const)[page.f.film] : page.kind === "fixes" ? 4 : 0;
  return createPortal(<div className="nw">
    <div ref={dim} className="nw-dim" onClick={() => close()} />
    <div ref={box} className={`nw-card ${held ? "held" : ""}`} role="dialog" aria-modal="true" aria-label="What's new" tabIndex={-1}>
      {[0, 1, 2, 3, 4].map((i) => <div key={i} className={`nw-bg nw-bg${i} ${i === tint ? "on" : ""}`}><i /><i /></div>)}<div className="nw-dots" />
      {page.kind === "cover" && <div className="nw-face" key="cover">
        <div className="nw-stage" aria-hidden="true"><div className="nw-h-card"><Real card={look.card} /></div>{features.some((f) => f.film === "paste") && <div className="nw-h-msg"><Icon name="chat" />{look.coffee} at Starbucks</div>}{features.some((f) => f.film === "safe") && <div className="nw-h-safe"><small>Safe to spend</small><b>{look.safe}</b></div>}</div>
        <div className="nw-shut"><IconBtn icon="x" label="Close" onClick={() => close()} /></div>
        <div className="nw-cap"><span className="nw-tag">New in Folio</span><h2>{n === 1 ? "Something new for you" : `${n} new things for you`}</h2>{news.fixes.length > 0 && <small>And {news.fixes.length === 1 ? "one thing" : `${news.fixes.length} things`} fixed.</small>}</div>
        <footer><Btn className="btn primary block" onClick={next}>Show me</Btn></footer>
      </div>}
      {(page.kind === "film" || page.kind === "fixes") && <div className="nw-face" key="steps">
        <div className="nw-segs" aria-hidden="true">{Array.from({ length: steps }, (_, i) => <span key={i} className={i + 1 < at ? "done" : ""}>{i + 1 === at && <i key={at} onAnimationEnd={() => !lastStep && next()} />}</span>)}</div>
        {page.kind === "film" ? <>
          <div className="nw-stage" key={at} aria-hidden="true" {...hold}>{FILMS[page.f.film](look)}</div>
          <div className="nw-cap" key={`c${at}`} aria-live="polite"><h2>{page.f.title}</h2><small>{page.f.line}</small></div>
        </> : <div className="nw-fixes" key={at} {...hold}><h2>Fixed for you</h2><ul>{news.fixes.map((x, i) => <li key={x} style={{ ["--n" as any]: i }}><i><Icon name="check" /></i>{x}</li>)}</ul></div>}
        <footer><IconBtn icon="back" label="Back" onClick={() => setAt(at - 1)} /><Btn className="btn primary block" onClick={next}>{lastStep ? "Done" : "Next"}</Btn></footer>
      </div>}
      {page.kind === "set" && <div className="nw-face nw-set" key="set" role="status" onClick={() => close(true)}><b aria-hidden="true">🎉</b><h2>You're all set</h2></div>}
    </div>
  </div>, document.body);
}
