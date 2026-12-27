import { useEffect, useLayoutEffect, useMemo, useRef } from "react";
import { COLOURS, cardLook, isPale, patternSeed } from "../../shared/cardThemes.ts";
import type { Account } from "../api.ts";
import { fmtDate, formatMoney } from "../format.ts";
import { bringToLife } from "./cardLife.ts";
import { AXIS, ICICI, MASTERCARD, VISA } from "./cardMarks.ts";
import { cardLayers, cardPicture, type Picture } from "./cardPicture.ts";
import { Icon } from "./Icon.tsx";
import { reducedMotion } from "./spring.ts";

const short = (d: Date) => d.toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const onDay = (y: number, m: number, day: number) => new Date(y, m, Math.min(day, new Date(y, m + 1, 0).getDate()));

/** The billing cycle that contains `today`, closing on the statement day, and the payment due after it. */
export function billingCycle(statementDay: number, dueDay: number | null | undefined, today = new Date()) {
  const y = today.getFullYear(), m = today.getMonth();
  const thisClose = onDay(y, m, statementDay);
  const end = today.getDate() <= thisClose.getDate() ? thisClose : onDay(y, m + 1, statementDay);
  const start = onDay(end.getFullYear(), end.getMonth() - 1, statementDay);
  start.setDate(start.getDate() + 1);
  let due: Date | null = null;
  if (dueDay) { due = onDay(end.getFullYear(), end.getMonth(), dueDay); if (due <= end) due = onDay(end.getFullYear(), end.getMonth() + 1, dueDay); }
  return { start, end, due };
}

/** The line under a card's balance: billing cycle (credit), last top-up (prepaid), or when the balance was updated. */
export function cardLine(a: Account, today = new Date()): string {
  const has = a.balanceMinor != null;
  const prepaid = /prepaid|forex/i.test(a.cardType ?? "") || a.kind === "wallet";
  let mode = a.cardLine ?? "auto";
  if (mode === "auto") mode = a.statementDay ? "cycle" : prepaid && a.lastTopup ? "topup" : "updated";
  if (mode === "cycle") {
    if (!a.statementDay) return "Set a statement day to show the cycle";
    const c = billingCycle(a.statementDay, a.dueDay, today);
    return `Cycle ${short(c.start)} – ${short(c.end)}${c.due ? ` · Due ${short(c.due)}` : ""}`;
  }
  if (mode === "topup") return a.lastTopup ? `Last top-up ${fmtDate(a.lastTopup, { day: "numeric", month: "short" })}` : "No top-up recorded yet";
  return has && a.balanceAsOf
    ? `Updated ${fmtDate(a.balanceAsOf.slice(0, 10), { day: "numeric", month: "short" })} · ${a.balanceSource === "sms" ? "from bank message" : "entered by you"}`
    : "No balance reported yet";
}

const kindLabel = (a: Account) => a.cardType ?? (a.kind === "wallet" ? "Prepaid wallet" : a.kind === "cash" ? "Cash" : a.kind === "bank" ? "Bank account" : "Card");
/** The word on the card itself: "Privilege", not "Privilege Credit Card". */
const shortKind = (a: Account) => { const k = kindLabel(a); if (a.kind === "cash") return ""; return k.replace(/\s+(credit|debit|prepaid)?\s*cards?$/i, "") || k; };

/** Who runs the card: the real mark for Visa and Mastercard, a plain word for the rest, else the currency. */
function Network({ a }: { a: Account }) {
  const t = a.cardType ?? "";
  const mark = /visa/i.test(t) || (markOf(a) === "axis" && /privilege/i.test(t)) || (markOf(a) === "icici" && /forex/i.test(t)) ? VISA : /master/i.test(t) ? MASTERCARD : null;
  if (mark) return <svg className={`bc-net ${mark === VISA ? "visa" : ""}`} viewBox="0 0 24 24" aria-hidden="true"><path d={mark} /></svg>;
  return <span className="bc-net word">{/amex|american/i.test(t) ? "Amex" : /rupay/i.test(t) ? "RuPay" : a.currency}</span>;
}
export const markOf = (a: Account) => /\baxis\b/i.test(a.bank ?? "") ? "axis" : /\bicici\b/i.test(a.bank ?? "") ? "icici" : undefined;
/** The bank's own mark where Folio has it, otherwise a fitting icon. */
function Mark({ a }: { a: Account }) {
  const m = markOf(a), d = m === "axis" ? AXIS : m ? ICICI : null;
  if (d) return <svg className="bc-mark" viewBox="0 0 24 24" aria-hidden="true"><path d={d} fill="currentColor" /></svg>;
  return <Icon className="bc-mark" name={a.kind === "cash" ? "cash" : /suica|pasmo|icoca|transit/i.test(`${a.bank} ${a.name}`) ? "train" : a.kind === "wallet" ? "wallet" : a.kind === "bank" || a.bank ? "bank" : "card"} />;
}

const show = (canvas: HTMLCanvasElement, p: Picture) => { canvas.width = p.width; canvas.height = p.height; canvas.getContext("2d")!.drawImage(p, 0, 0); };
const frame = () => new Promise((r) => requestAnimationFrame(r));

/**
 * A payment card. Shows the last four digits only, never a full number or CVV.
 * `peek` keeps the face clean for stacked presentations. `live` is for the one card in front: it sways a little by itself
 * and tilts under a finger.
 */
export function WalletCard({ account: a, onClick, peek = false, masked = false, mini = false, live = false }: { account: Account; onClick?: () => void; peek?: boolean; masked?: boolean; mini?: boolean; live?: boolean }) {
  const root = useRef<HTMLElement | null>(null), face = useRef<HTMLCanvasElement>(null), depths = useRef<HTMLSpanElement>(null);
  const look = useMemo(() => cardLook(a.theme), [a.theme]), seed = patternSeed(look, a.last4), mark = markOf(a);
  useLayoutEffect(() => {
    let on = true;
    const p = cardPicture(look, seed, mini ? 200 : 880, mark);
    const put = (q: Picture) => {
      const el = face.current; if (!on || !el) return;
      // A card that changes its look melts from the old one into the new.
      if (live && el.dataset.on && !reducedMotion() && typeof el.animate === "function") {
        const old = document.createElement("canvas"); old.className = "bc-face"; show(old, el); el.after(old);
        old.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 320, easing: "ease-out", fill: "forwards" }).onfinish = () => { old.remove(); old.width = old.height = 0; };
      }
      show(el, q); el.dataset.on = "1";
    };
    if (p instanceof Promise) p.then(put); else put(p);
    return () => { on = false; };
  }, [look, seed, mini, mark, live]);
  useEffect(() => {
    const el = root.current, into = depths.current;
    if (!live || !el || !into || reducedMotion() || typeof el.animate !== "function") return;
    let on = true, stop = () => {};
    // Once whatever brought it here has settled: the pieces go up one a frame, then it starts to move.
    const t = setTimeout(async () => {
      const layers = await cardLayers(look, seed, 880, mark);
      const back = document.createElement("canvas"), all = document.createElement("span"), at = new Map<number, HTMLElement>();
      for (const l of layers) {
        if (on) {
          const c = l.depth < 0 ? back : document.createElement("canvas");
          show(c, l.picture);
          if (l.depth < 0) all.append(back);
          else {
            let s = at.get(l.depth);
            if (!s) { s = document.createElement("span"); s.className = "bc-depth"; s.dataset.depth = String(l.depth); at.set(l.depth, s); all.append(s); }
            s.append(c);
          }
        }
        if ("close" in l.picture) l.picture.close();
        if (on) await frame();
      }
      if (!on) return;
      into.replaceChildren(all);
      all.animate([{ opacity: 0 }, { opacity: 1 }], { duration: 500, easing: "ease-out" });
      stop = bringToLife(el);
    }, 420);
    return () => {
      on = false; clearTimeout(t); stop();
      // iPhones keep a canvas's memory until it's emptied.
      for (const c of into.querySelectorAll("canvas")) c.width = c.height = 0;
      into.replaceChildren();
    };
  }, [live, look, seed, mark]);

  const has = a.balanceMinor != null;
  const label = `${a.bank ?? a.name} ${kindLabel(a)}${a.last4 ? ` ending ${a.last4}` : ""}${has && !masked ? `, ${formatMoney(a.balanceMinor!, a.currency)}` : ""}`;
  const cls = `bcard ${isPale(look) ? "light" : ""} ${peek ? "peek" : ""} ${mini ? "mini" : ""}`;
  const [h, s, l] = COLOURS[look.colour].hsl, style = { "--bc": `hsl(${h} ${s}% ${l}%)` } as React.CSSProperties;
  const body = <>
    <canvas ref={face} className="bc-face" aria-hidden="true" />
    <span ref={depths} className="bc-depths" aria-hidden="true" />
    {live && <span className="bc-light" aria-hidden="true" />}
    <span className="bc-brand"><Mark a={a} />{!mini && <span>{a.bank ?? a.name}</span>}</span>
    {!mini && <>
      <span className="bc-kind">{shortKind(a)}</span>
      {a.last4 && <span className="bc-num">•• {a.last4}</span>}
      {a.kind !== "cash" && <Network a={a} />}
    </>}
  </>;
  return onClick
    ? <button ref={root as React.RefObject<HTMLButtonElement>} type="button" className={cls} style={style} onClick={onClick} aria-label={label}>{body}</button>
    : <div ref={root as React.RefObject<HTMLDivElement>} className={cls} style={style} role="img" aria-label={label}>{body}</div>;
}
