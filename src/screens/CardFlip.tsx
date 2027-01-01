/**
 * A card tapped on a phone: it slides out of the folder, turns over as it comes forward, and shows its back. What is on it
 * (the balance, this month, the latest payments) comes up in a sheet below. Closing turns it back and drops it into the folder.
 * The card and the sheet move as ready-made keyframes of transform, so drawing the list never holds them up. A tap turns the
 * card over again. On a computer a card opens CardSheet instead.
 */
import "../cardflip.css";
import { useCallback, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { cardLook, COLOURS, isPale, patternSeed } from "../../shared/cardThemes.ts";
import { api, type Account, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { dayLabel, fit, formatMoney, todayIso } from "../format.ts";
import { Art } from "../ui/CardArt.tsx";
import { IconBtn } from "../ui/controls.tsx";
import { haptic } from "../ui/haptics.ts";
import { Empty, Sheet, Skeleton, useLoad, useSheetClose } from "../ui/kit.tsx";
import { Amt, TxRow } from "../ui/parts.tsx";
import { handOff, useHideAmounts } from "../ui/prefs.ts";
import { reducedMotion, springSamples } from "../ui/spring.ts";
import { effect } from "../ui/statement.ts";
import { cardLine, markOf, WalletCard } from "../ui/WalletCard.tsx";

/** Where the card is: from its place above the sheet (px), its size, its lean, and how far it has turned (180 is its back). */
interface Pose { x: number; y: number; s: number; lean: number; turn: number }
const REST: Pose = { x: 0, y: 0, s: 1, lean: 0, turn: 180 };
const between = (a: Pose, b: Pose, p: number): Pose => ({ x: a.x + (b.x - a.x) * p, y: a.y + (b.y - a.y) * p, s: a.s + (b.s - a.s) * p, lean: a.lean + (b.lean - a.lean) * p, turn: a.turn + (b.turn - a.turn) * p });
const flyAt = (p: Pose) => `translate3d(${p.x.toFixed(2)}px, ${p.y.toFixed(2)}px, 0) rotate(${p.lean.toFixed(3)}deg) scale(${p.s.toFixed(4)})`;
const turnAt = (p: Pose) => `perspective(1200px) rotateY(${p.turn.toFixed(2)}deg)`;
const LIFT = 190;
const daysAgo = (n: number) => { const d = new Date(); d.setDate(d.getDate() - n); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`; };

/** The card's other side: the stripe, the signature panel with its code covered, the name and when it runs out. */
export function CardBack({ account: a, name }: { account: Account; name: string }) {
  const look = useMemo(() => cardLook(a.theme), [a.theme]), [h, s, l] = COLOURS[look.colour].hsl;
  const plastic = a.kind === "card" || a.kind === "wallet";
  return (
    <div className={`bcard bk ${isPale(look) ? "light" : ""}`} style={{ "--bc": `hsl(${h} ${s}% ${l}%)` } as React.CSSProperties} role="img"
      aria-label={`Back of ${a.name}. ${name}${a.expiry ? `, expires ${a.expiry}` : ""}`}>
      <Art look={look} seed={patternSeed(look, a.last4)} mark={markOf(a)} className="bc-face" />
      {plastic && <span className="bk-stripe" />}
      {a.kind === "card" && <span className="bk-sign"><i>###</i></span>}
      {a.last4 && <span className={`bk-num ${a.kind === "card" ? "" : "low"}`}>•• {a.last4}</span>}
      <span className="bk-name">{name}</span>
      {a.expiry && <span className="bk-exp"><small>Expires</small>{a.expiry}</span>}
    </div>
  );
}

export function CardFlip({ account: a, onClose }: { account: Account; onClose: () => void }) {
  const { user, go, openTxn, openAccount, version } = useApp(), [hide] = useHideAmounts();
  const fly = useRef<HTMLDivElement>(null), turn = useRef<HTMLDivElement>(null);
  const run = useRef<{ now: () => Pose; stop: () => void } | null>(null), pose = useRef<Pose>(REST);
  const taken = useRef<{ el: HTMLElement; lift: number } | null>(null);
  const left = useRef({ sheet: false, card: false }), timer = useRef(0), mounted = useRef(true);
  const from = () => document.querySelector<HTMLElement>(`[data-card="${a.id}"]`);
  const [inFolder] = useState(() => !reducedMotion() && !!from()?.closest(".f-papers"));

  const paint = (p: Pose) => { pose.current = p; if (fly.current) fly.current.style.transform = flyAt(p); if (turn.current) turn.current.style.transform = turnAt(p); };
  /** Moves to a pose from wherever the card is now, even halfway through another move. */
  const moveTo = useCallback((to: Pose, how: { damping: number; response: number; /** Counts as there once it's this close (1 is a thousandth of the way). */ near?: number }, done?: () => void) => {
    const start = run.current?.now() ?? pose.current; run.current?.stop(); run.current = null;
    const f = fly.current, t = turn.current;
    if (!f || !t || reducedMotion() || typeof f.animate !== "function") { paint(to); done?.(); return; }
    const steps = springSamples(0, 300 / (how.near ?? 1), how).map((v) => between(start, to, (v * (how.near ?? 1)) / 300)), duration = (steps.length - 1) * (1000 / 60);
    const anims = [f.animate(steps.map((p) => ({ transform: flyAt(p) })), { duration, fill: "forwards" }), t.animate(steps.map((p) => ({ transform: turnAt(p) })), { duration, fill: "forwards" })];
    const began = performance.now();
    const now = () => { const i = Math.min(1, (performance.now() - began) / duration) * (steps.length - 1), j = Math.floor(i); return between(steps[j], steps[Math.min(j + 1, steps.length - 1)], i - j); };
    const me = { now, stop: () => { paint(now()); for (const x of anims) { x.onfinish = null; x.cancel(); } } };
    run.current = me;
    anims[0].onfinish = () => { if (run.current !== me) return; run.current = null; paint(to); for (const x of anims) x.cancel(); done?.(); };
  }, []);

  /** Where the card stands on the page, as a pose of the one that flies. */
  const placeOf = (el: HTMLElement, lift: number): Pose => {
    const r = el.getBoundingClientRect(), c = fly.current!, w = c.offsetWidth, slot = c.parentElement!.getBoundingClientRect();
    return { x: r.left + r.width / 2 - (slot.left + w / 2), y: r.top + r.height / 2 - lift - (slot.top + c.offsetHeight / 2), s: el.offsetWidth / w, lean: lift ? -1.2 : 0, turn: 0 };
  };
  const putBack = () => { const t = taken.current; taken.current = null; if (!t) return; t.el.style.visibility = ""; for (const x of t.el.getAnimations()) if (x.id === "lift") x.cancel(); };

  useLayoutEffect(() => {
    mounted.current = true; const el = from();
    if (reducedMotion()) { paint(REST); return; }
    if (!el) { paint({ ...REST, y: 60, s: 0.9, turn: 0 }); moveTo(REST, { damping: 0.86, response: 0.62 }); return; }
    // Out of the folder first: the real card slides up until it's clear of the flap, then this one takes over from there.
    const flap = inFolder ? el.closest(".folder3")?.querySelector(".f-flap") : null;
    const lift = flap ? Math.max(0, el.getBoundingClientRect().bottom - flap.getBoundingClientRect().top + 2) : 0;
    const start = placeOf(el, lift);
    taken.current = { el, lift }; paint(start);
    const off = () => { el.style.visibility = "hidden"; fly.current!.style.visibility = ""; haptic("light"); moveTo(REST, { damping: 0.86, response: 0.62 }); };
    if (!lift) off();
    else {
      fly.current!.style.visibility = "hidden";
      const up = el.animate([{ translate: "0 0" }, { translate: `0 ${-lift}px` }], { id: "lift", duration: LIFT, easing: "cubic-bezier(0.45, 0, 0.7, 0.75)", fill: "forwards" });
      up.onfinish = () => { if (mounted.current && taken.current?.el === el) off(); };
    }
    return () => { mounted.current = false; clearTimeout(timer.current); run.current?.stop(); run.current = null; putBack(); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const finish = () => { if (left.current.sheet && left.current.card) onClose(); };
  /** The sheet says which way it's heading, also when a finger changes its mind halfway. */
  const aim = (open: boolean) => {
    if (open) { left.current.card = false; if (fly.current) fly.current.style.visibility = ""; if (taken.current) taken.current.el.style.visibility = "hidden"; moveTo(REST, { damping: 1, response: 0.42 }); return; }
    const t = taken.current, el = t?.el.isConnected ? t.el : null;
    const landed = () => {
      left.current.card = true;
      if (el && t) {
        putBack();
        // In the folder's own time: this window may be gone before the card has dropped all the way in.
        if (t.lift && !reducedMotion()) el.animate([{ translate: `0 ${-t.lift}px` }, { translate: "0 0" }], { duration: 260, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
      }
      if (fly.current) fly.current.style.visibility = "hidden";
      finish();
    };
    if (!el || !t) { const f = fly.current; if (f?.animate && !reducedMotion()) { f.animate([{ opacity: 1 }, { opacity: 0 }], { duration: 180, fill: "forwards" }).onfinish = landed; } else landed(); return; }
    // Still on its way up inside the folder: it simply drops back.
    if (fly.current?.style.visibility === "hidden") { const up = el.getAnimations().find((x) => x.id === "lift"); if (up) { const y = getComputedStyle(el).translate; putBack(); el.animate([{ translate: y === "none" ? "0 0" : y }, { translate: "0 0" }], { duration: 200, easing: "ease-out" }); } left.current.card = true; return finish(); }
    el.style.visibility = "hidden";
    // The lift is a fill on the real card: without it, its own place is where it will drop to.
    for (const x of el.getAnimations()) if (x.id === "lift") x.cancel();
    moveTo(placeOf(el, t.lift), { damping: 1, response: 0.36, near: 7 }, landed);
  };
  const turnOver = () => { haptic("light"); moveTo({ ...REST, turn: (run.current?.now() ?? pose.current).turn > 90 ? 0 : 180 }, { damping: 0.8, response: 0.58 }); };

  const sheet = useSheetClose(onClose);
  const month = todayIso().slice(0, 7), monthName = new Date().toLocaleDateString("en-GB", { month: "long" }), credit = /credit/i.test(a.cardType ?? "");
  const { data, error } = useLoad(() => api<{ transactions: Txn[] }>(`/transactions?account=${a.id}&from=${daysAgo(92)}`), [a.id, version]);
  const all = data?.transactions ?? [];
  const { used, moneyIn } = useMemo(() => {
    const ts = (data?.transactions ?? []).filter((t) => t.date.startsWith(month));
    return { used: ts.reduce((n, t) => n + Math.max(0, -effect(t, a.id)), 0), moneyIn: ts.reduce((n, t) => n + Math.max(0, effect(t, a.id)), 0) };
  }, [data, a.id, month]);
  const days = useMemo(() => { const m = new Map<string, Txn[]>(); for (const t of all.slice(0, 15)) m.set(t.date, [...(m.get(t.date) ?? []), t]); return [...m]; }, [data]);
  const name = user.profile?.cardName || user.name;
  // Going to another page leaves nothing to fly back to.
  const seeAll = () => { handOff("account", String(a.id)); putBack(); onClose(); go("activity"); };

  return <>
    <Sheet closeRef={sheet.ref} title={a.name} onClose={() => { left.current.sheet = true; finish(); }} variant="plain" layer="card" delay={inFolder ? LIFT : 0} onAim={aim}>
      <div className="cs-top">
        <IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} />
        <span className="xp-title truncate">{a.name}</span>
        <IconBtn icon="pencil" label="Edit card details" onClick={() => openAccount(a)} />
      </div>
      <div className="cb-bal">
        <small>{credit ? "You owe" : "Balance"}</small>
        {a.balanceMinor != null ? <b className="num" style={{ ["--fit" as string]: fit(formatMoney(a.balanceMinor, a.currency)) }}><Amt roll minor={a.balanceMinor} ccy={a.currency} hide={hide} /></b> : <b className="none">Not known yet</b>}
        {a.balanceMinor != null && <small>{cardLine(a)}</small>}
      </div>
      <div className="cb-two">
        <div><small>Used in {monthName}</small><b className="num">{data ? <Amt minor={used} ccy={a.currency} hide={hide} /> : "…"}</b></div>
        <div><small>{credit ? "Paid back" : "Money in"}</small><b className={`num ${moneyIn ? "pos" : ""}`}>{data ? <Amt minor={moneyIn} ccy={a.currency} hide={hide} /> : "…"}</b></div>
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <Skeleton h={200} />}
      {data && !days.length && <Empty icon="tray" title="Nothing in the last three months" />}
      {days.length > 0 && <section className="plane cb-list" aria-label="Latest transactions">
        {days.map(([date, ts]) => <div key={date}><div className="day-head">{dayLabel(date)}</div><div className="tx-list">{ts.map((t) => <TxRow key={t.id} t={t} bare own hide={hide} onClick={() => openTxn(t)} />)}</div></div>)}
      </section>}
      {days.length > 0 && <div className="cb-all"><button type="button" className="btn small" onClick={seeAll}>See all</button></div>}
    </Sheet>
    {createPortal(<div className="cb-stage"><div className="cb-slot"><div className="cb-fly" ref={fly}><div className="cb-turn" ref={turn} onClick={turnOver}>
      <div className="cb-side"><WalletCard account={a} masked={hide} /></div>
      <div className="cb-side back"><CardBack account={a} name={name} /></div>
    </div></div></div></div>, document.body)}
  </>;
}
