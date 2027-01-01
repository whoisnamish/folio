/**
 * The month's card: the first time Folio is opened in a new month, last month arrives as an engraved card and turns over to
 * say how it went. Once on every device; after that it opens from the month's name in Activity.
 * Every month has an engraving of its own. Only transform and opacity move.
 */
import "../month.css";
import { useCallback, useEffect, useLayoutEffect, useRef, useState, type PointerEvent, type ReactNode } from "react";
import { createPortal } from "react-dom";
import type { MonthEnd } from "../../server/services/monthEnd.ts";
import type { CardLook } from "../../shared/cardThemes.ts";
import { formatMoney, shiftMonth } from "../format.ts";
import { cardPicture, type Picture } from "./cardPicture.ts";
import { Btn } from "./controls.tsx";
import { haptic } from "./haptics.ts";
import { Icon } from "./Icon.tsx";
import { useBackCloses } from "./kit.tsx";
import { MerchantMark } from "./MerchantMark.tsx";
import { reducedMotion } from "./spring.ts";

/** January to December. All dark, so the words on them are always white. */
const LOOKS: (CardLook & { seed: number })[] = ([
  ["rosette", null, "navy", "ice", 5527], ["weave", null, "wine", "rose", 2210], ["rays", "folds", "forest", "gold", 3003], ["petals", null, "plum", "pearl", 1842],
  ["orbit", "glow", "forest", "pearl", 1212], ["waves", "dunes", "teal", "ice", 410], ["contours", "dunes", "navy", "gold", 6120], ["scales", null, "teal", "gold", 7301],
  ["rays", null, "wine", "rose", 4210], ["contours", "dunes", "clay", "gold", 977], ["orbit", null, "slate", "copper", 2931], ["petals", null, "ink", "gold", 1231],
] as const).map(([lines, press, colour, foil, seed]) => ({ lines, press, colour, foil, seed }));
const lookOf = (month: string) => LOOKS[Number(month.slice(5)) - 1];
const WIDE = 1400; // the card stands upright, so its picture is cut from a bigger one
/** Has the picture ready before the card sets off. */
export const readyMonth = (month: string) => { const l = lookOf(month); return Promise.resolve(cardPicture(l, l.seed, WIDE)); };

function Engraving({ month }: { month: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    let on = true; const c = ref.current!, l = lookOf(month);
    const put = (p: Picture) => { if (!on) return; c.width = p.width; c.height = p.height; c.getContext("2d")!.drawImage(p, 0, 0); };
    const p = cardPicture(l, l.seed, WIDE); if (p instanceof Promise) void p.then(put); else put(p);
    return () => { on = false; c.width = c.height = 0; };
  }, [month]);
  return <canvas ref={ref} className="mc-art" aria-hidden="true" />;
}

const long = (m: string) => new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1, 1).toLocaleDateString("en-GB", { month: "long" });
const Row = ({ mark, name, sub, value }: { mark: ReactNode; name: string; sub: string; value: string }) => <li>{mark}<span className="mc-t">{name}<small>{sub}</small></span><b>{value}</b></li>;
const Ic = ({ name }: { name: string }) => <i className="mc-ic"><Icon name={name} /></i>;

/** Both sides of it. What's new shows the same ones. */
export function MonthFaces({ m, over, onTurn, children }: { m: MonthEnd; over: boolean; onTurn?: () => void; children?: ReactNode }) {
  const money = (v: number) => formatMoney(Math.abs(v), m.currency).replace(/[.,]00(?=\D*$)/, ""), name = long(m.month), diff = m.beforeMinor == null ? null : m.spentMinor - m.beforeMinor, before = long(shiftMonth(m.month, -1));
  return <div className={`mc-card ${over ? "over" : ""}`}>
    <button type="button" className="mc-face mc-front" inert={over} tabIndex={over ? -1 : 0} onClick={onTurn} aria-label={`${name}. Turn the card over`}><Engraving month={m.month} /><i className="mc-veil" /><b>{name}</b><small>Here's how it went</small></button>
    <div className="mc-face mc-back" inert={!over} onClick={(e) => { if (!(e.target as Element).closest("button")) onTurn?.(); }}><Engraving month={m.month} /><i className="mc-veil" />
      <small className="mc-k">Spent in {name}{m.about && ", about"}</small>
      <b className="mc-big" style={{ ["--fit" as string]: Math.min(1, 9 / money(m.spentMinor).length) }}>{money(m.spentMinor)}</b>
      {diff != null && <small className={`mc-diff ${diff < 0 ? "less" : ""}`}>{diff === 0 ? `The same as ${before}` : `${money(diff)} ${diff < 0 ? "less" : "more"} than ${before}`}</small>}
      <ul>
        {m.leftMinor != null && <Row mark={<Ic name="pie" />} name={m.leftMinor < 0 ? "Over budget" : "Budget left"} sub={m.leftMinor < 0 ? "More than planned" : "You stayed under"} value={money(m.leftMinor)} />}
        {m.top && <Row mark={<Ic name={m.top.icon} />} name={m.top.name} sub="Most of it" value={money(m.top.spentMinor)} />}
        {m.place && <Row mark={<MerchantMark name={m.place.name} size={36} />} name={m.place.name} sub={`${m.place.visits} visits`} value={money(m.place.spentMinor)} />}
        {m.keptMinor != null && <Row mark={<Ic name="wallet" />} name={m.keptMinor < 0 ? "More out than in" : "Kept"} sub={m.keptMinor < 0 ? "Beyond what came in" : "Of what came in"} value={money(m.keptMinor)} />}
      </ul>
      {children}
    </div>
  </div>;
}

/** `first`: it came by itself. Otherwise it was asked for, and starts on the side that was. */
export default function MonthCard({ m, first, onClose }: { m: MonthEnd; first: boolean; onClose: () => void }) {
  const [over, setOver] = useState(() => !first || reducedMotion());
  const dim = useRef<HTMLDivElement>(null), box = useRef<HTMLDivElement>(null), leaving = useRef(false), touched = useRef(false);
  const close = useCallback((from = 0) => {
    if (leaving.current) return; leaving.current = true;
    const ms = reducedMotion() ? 140 : 260;
    dim.current?.animate?.([{ opacity: getComputedStyle(dim.current).opacity }, { opacity: 0 }], { duration: ms, easing: "ease-out", fill: "forwards" });
    box.current?.animate?.(reducedMotion() ? [{ opacity: 1 }, { opacity: 0 }] : [{ transform: `translateY(${from}px)`, opacity: 1 }, { transform: `translateY(${from + 260}px) scale(0.92)`, opacity: 0 }], { duration: ms, easing: from ? "ease-out" : "ease-in", fill: "forwards" });
    setTimeout(onClose, ms);
  }, [onClose]);
  useBackCloses(true, () => close());
  useEffect(() => { box.current?.focus({ preventScroll: true }); const k = (e: KeyboardEvent) => { if (e.key === "Escape") close(); }; addEventListener("keydown", k); return () => removeEventListener("keydown", k); }, [close]);
  // It turns over by itself, unless they already have.
  useEffect(() => { if (over) return; const t = setTimeout(() => { if (!touched.current) { haptic("selection"); setOver(true); } }, 2000); return () => clearTimeout(t); }, []);
  // Pulled down, it follows the finger and leaves; upwards it gives only a little.
  const pull = useRef<{ id: number; y: number; at: number; dy: number; on: boolean } | null>(null), dragged = useRef(false);
  const down = (e: PointerEvent) => { dragged.current = false; if (e.isPrimary && e.button === 0) pull.current = { id: e.pointerId, y: e.clientY, at: e.timeStamp, dy: 0, on: false }; };
  const move = (e: PointerEvent) => {
    const p = pull.current; if (!p || p.id !== e.pointerId || leaving.current) return;
    const d = e.clientY - p.y; if (!p.on) { if (Math.abs(d) < 8) return; p.on = dragged.current = touched.current = true; box.current!.setPointerCapture?.(e.pointerId); }
    p.dy = d > 0 ? d : d / 5; box.current!.style.transition = "none"; box.current!.style.transform = `translateY(${p.dy}px)`; dim.current!.style.opacity = String(Math.max(0.3, 1 - Math.max(0, d) / 600));
  };
  const up = (e: PointerEvent) => {
    const p = pull.current; pull.current = null; if (!p?.on) return;
    if (e.type === "pointerup" && (p.dy > 120 || (p.dy > 30 && p.dy / Math.max(1, e.timeStamp - p.at) > 0.55))) return close(p.dy);
    box.current!.style.transition = ""; box.current!.style.transform = ""; dim.current!.style.opacity = "";
  };
  const turn = () => { if (dragged.current) return; touched.current = true; haptic("selection"); setOver((o) => !o); };
  const now = long(shiftMonth(m.month, 1));
  return createPortal(<div className="mc">
    <div ref={dim} className="mc-dim" onClick={() => close()} />
    <div ref={box} className="mc-box" role="dialog" aria-modal="true" aria-label={`How ${long(m.month)} went`} tabIndex={-1} onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <div className="mc-come"><MonthFaces m={m} over={over} onTurn={turn}><Btn className="btn primary block" onClick={() => close()}>{first ? `Start ${now}` : "Done"}</Btn></MonthFaces></div>
    </div>
  </div>, document.body);
}
