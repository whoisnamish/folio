/**
 * The guide. A spotlight glides between parts of the app, dims everything else and outlines the current one; a panel explains it.
 *  - "first", straight after setting up: two or three stops, in words that fit what matters to them. Trying the + for real is
 *    one of them; the guide steps aside for it (`aside`) and carries on afterwards.
 *  - "replay", from Get help: the whole app.
 * Progress is saved to the account (tour_step), so a reload resumes where the user left off.
 */
import { Btn } from "../ui/controls.tsx";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { motion, useSpring, useTransform, type MotionValue } from "motion/react";
import type { Focus } from "../../shared/focus.ts";
import { api } from "../api.ts";
import { useApp, type Tab } from "../ctx.ts";
import { Typed } from "../ui/Typed.tsx";
import { reducedMotion } from "../ui/spring.ts";
import { useLeave } from "../ui/kit.tsx";

interface Step { id: string; tab: Tab; planView?: "budget" | "income"; only?: "desktop" | "phone"; title: string; body: string }
const ALL_STEPS: Step[] = [
  { id: "cards", tab: "home", title: "Your cards, in one folder", body: "Your cards sit in the folder with your balance on the front. Tap a card behind to bring it forward; tap the front card to open its month, balance and transactions." },
  { id: "summary", tab: "home", only: "desktop", title: "The month at a glance", body: "Total balance, money in, money out and your portfolio, each with its trend. Tap the eye to hide amounts, or the currency pill to see everything in rupees or dollars." },
  { id: "add", tab: "home", only: "phone", title: "Add anything in two taps", body: "Tap +, type the amount and save. Your card is already picked, and shops you use often are one tap to add again." },
  { id: "money", tab: "home", only: "desktop", title: "Where your money moves", body: "Each month, money in rises above the line and spending hangs below it, coloured by category. Outlined bars are income you're still expecting, like your next scholarship payment." },
  { id: "budget", tab: "home", only: "phone", title: "Your budget, day by day", body: "What's left this month, a sensible daily limit, and your next expected income. Tap it to open your budget." },
  { id: "balances", tab: "home", only: "desktop", title: "Cash, Suica and prepaid cards", body: "The money sitting in each account, how your total splits between them, and when each was last updated." },
  { id: "transactions", tab: "home", title: "Every transaction, understood", body: "Paste or share your bank SMS and Folio reads the merchant, amount, card and category. Tap any transaction for its details, swipe it to delete or recategorise, or press and hold for everything else." },
  { id: "cardstage", tab: "cards", title: "Each card in detail", body: "Swipe between your cards, see what each one spent and took in this month, and open a card for its full history." },
  { id: "income", tab: "plan", planView: "income", title: "Income and scholarships", body: "Record scholarships, allowances and family transfers with the dates you expect them. Only money you mark as received is counted, never what's merely expected." },
  { id: "invest", tab: "invest", title: "Your investments", body: "Add the shares you own to see today's value, gains and losses. Market shows the indices, the day's movers and any NSE share." },
  { id: "profile", tab: "settings", title: "Profile and settings", body: "Notifications, automation, statements and privacy live here. You can replay this tour from Get help at any time." },
];
const FIRST: Record<Focus, [string, string]> = {
  track: ["This is your Folio", "Every payment lands here. The number is what went out this month."],
  budget: ["This is your Folio", "Every payment lands here. Under it: what you can still spend."],
  save: ["This is your Folio", "The number is what you've put aside so far."],
  cards: ["Your cards live here", "Tap one to see its month, its bill and its payments."],
  invest: ["Your shares live here", "Tap the folder for today's prices."],
};
const firstSteps = (focus: Focus, desktop: boolean, places: boolean): Step[] => [
  { id: "cards", tab: "home", title: FIRST[focus][0], body: FIRST[focus][1] },
  ...(desktop || focus === "invest" ? [] : [{ id: "add", tab: "home" as Tab, title: "Add one yourself", body: places ? "Type the amount, tap a place, save. Try it now." : "Type the amount, say where, save. Try it now." }]),
  { id: "todo", tab: "home" as Tab, title: "What's left", body: "Do these whenever you like. The list goes away once it's done." },
];
/** The spotlight glides between targets on a spring (no overshoot to speak of), and keeps its velocity
 *  when the target changes mid-flight — e.g. while the page scrolls the next section into view. */
const GLIDE = { visualDuration: 0.5, bounce: 0 };
/** Moves a group of springs to new values: the first placement (or Reduce Motion) jumps, later ones glide. */
function drive(pairs: [MotionValue<number>, number][], jump: boolean) {
  for (const [mv, v] of pairs) jump ? mv.jump(v) : mv.set(v);
}
const PAD = 8;

type Rect = { top: number; left: number; width: number; height: number; radius: number };

export function Tour({ tab, mode, start, aside = false, onClose }: { tab: Tab; mode: "first" | "replay"; start: number; /** Something else is open on top: wait. */ aside?: boolean; onClose: () => void }) {
  const { user, setUser, go } = useApp();
  // Only the parts this person said they care about in setup (everything, for accounts set up before it).
  const goals = user.profile?.goals ?? [], incomes = user.profile?.incomes ?? [], answered = !!user.profile?.setupDone;
  const isDesktop = typeof matchMedia !== "undefined" && matchMedia("(min-width: 900px)").matches;
  const short = mode === "first";
  const STEPS = short ? firstSteps(user.profile?.focus ?? "track", isDesktop, !!user.profile?.places?.length) : ALL_STEPS.filter((x) => (!x.only || (x.only === "desktop") === isDesktop)).filter((x) =>
    x.id === "income" ? !answered || goals.includes("scholarship") || incomes.some((i) => i !== "none")
    : x.id === "invest" ? !answered || goals.includes("investing") : true);
  const [step, setStep] = useState(Math.min(Math.max(start - 1, 0), STEPS.length - 1));
  const [rect, setRect] = useState<Rect | null>(null);
  const [panelPos, setPanelPos] = useState<{ top: number; left: number } | null>(null);
  const panel = useRef<HTMLDivElement>(null);
  const target = useRef<Element | null>(null);
  // Spotlight geometry and panel position as springs (transform for position; GPU-composited).
  const sx = useSpring(0, GLIDE), sy = useSpring(0, GLIDE), sw = useSpring(0, GLIDE), sh = useSpring(0, GLIDE), sr = useSpring(20, GLIDE);
  const px = useSpring(0, GLIDE), py = useSpring(0, GLIDE);
  const spotPlaced = useRef(false), panelPlaced = useRef(false);
  useEffect(() => {
    if (!rect) { drive([[sx, innerWidth / 2], [sy, innerHeight / 2], [sw, 0], [sh, 0]], !spotPlaced.current || reducedMotion()); return; }
    drive([[sx, rect.left], [sy, rect.top], [sw, rect.width], [sh, rect.height], [sr, rect.radius]], !spotPlaced.current || reducedMotion());
    spotPlaced.current = true;
  }, [rect]);
  useEffect(() => {
    if (!panelPos) return;
    drive([[px, panelPos.left], [py, panelPos.top]], !panelPlaced.current || reducedMotion());
    panelPlaced.current = true;
  }, [panelPos]);

  const save = useCallback((body: object) => {
    if (mode !== "first") return; // replaying never changes saved progress
    api("/me", { method: "PATCH", body }).then((r) => { if ((body as any).onboarded) setUser(r.user); }).catch(() => {});
  }, [mode, setUser]);

  // ---- measure the current target and keep the spotlight on it while scrolling / resizing
  // While the page scrolls a section into view, the spotlight is already gliding to where that section
  // will end up; following it mid-scroll would make the light swing past and come back.
  const scrollTarget = useRef<number | null>(null);
  const measure = useCallback(() => {
    const el = target.current;
    if (!el) return;
    const r0 = el.getBoundingClientRect();
    const shift = scrollTarget.current === null ? 0 : scrollTarget.current - scrollY;
    const r = { top: r0.top - shift, left: r0.left, width: r0.width, height: r0.height };
    const radius = parseFloat(getComputedStyle(el).borderTopLeftRadius) || 20;
    // Very tall sections: spotlight their top part so the explanation still fits beside it.
    const height = Math.min(r.height, innerHeight * 0.5);
    setRect({ top: r.top - PAD, left: r.left - PAD, width: r.width + PAD * 2, height: height + PAD * 2, radius: radius + PAD });
  }, []);

  useLayoutEffect(() => {
    const s = STEPS[step];
    let cancelled = false, raf = 0;
    target.current = null;
    if (s.planView) try { sessionStorage.setItem("folio-plan", s.planView); } catch { /* storage off */ }
    if (tab !== s.tab) go(s.tab);
    // Screens load their data first; wait for the component to exist (up to 4 s).
    const t0 = performance.now();
    const find = () => {
      if (cancelled) return;
      const el = document.querySelector(`[data-tour="${s.id}"]`);
      if (!el && performance.now() - t0 < 4000) { raf = requestAnimationFrame(find); return; }
      target.current = el;
      if (!el) { setRect(null); return; }
      const r = el.getBoundingClientRect();
      const fits = r.top >= 72 && r.top + Math.min(r.height, innerHeight * 0.5) <= innerHeight - 260;
      if (!fits) {
        const max = document.documentElement.scrollHeight - innerHeight;
        const y = Math.round(Math.min(max, Math.max(0, scrollY + r.top - Math.max(72, (innerHeight - Math.min(r.height, innerHeight * 0.5) - 260) / 2))));
        if (Math.abs(y - scrollY) > 1) {
          scrollTarget.current = y;
          const settle = () => { scrollTarget.current = null; removeEventListener("scrollend", settle); clearTimeout(t); measure(); };
          const t = setTimeout(settle, 900); // browsers without scrollend
          addEventListener("scrollend", settle);
          scrollTo({ top: y, behavior: reducedMotion() ? "auto" : "smooth" });
        }
      }
      measure();
    };
    raf = requestAnimationFrame(find);
    return () => { cancelled = true; cancelAnimationFrame(raf); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step]);

  useEffect(() => {
    let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(measure); };
    addEventListener("scroll", on, { passive: true });
    addEventListener("resize", on);
    const ro = new ResizeObserver(on);
    if (target.current) ro.observe(target.current);
    const poll = setInterval(on, 400); // content inside the target may still be loading
    return () => { removeEventListener("scroll", on); removeEventListener("resize", on); ro.disconnect(); clearInterval(poll); cancelAnimationFrame(raf); };
  }, [step, measure, rect === null]);

  // ---- place the explanation below the spotlight, or above it, whichever has room
  useLayoutEffect(() => {
    const ph = panel.current?.offsetHeight ?? 240, pw = Math.min(420, innerWidth - 32);
    if (!rect) { setPanelPos({ top: (innerHeight - ph) / 2, left: (innerWidth - pw) / 2 }); return; }
    const below = rect.top + rect.height + 16, above = rect.top - 16 - ph;
    const top = below + ph <= innerHeight - 16 ? below : above >= 16 ? above : innerHeight - ph - 16;
    const left = Math.min(Math.max(16, rect.left + rect.width / 2 - pw / 2), innerWidth - pw - 16);
    setPanelPos({ top, left });
  }, [rect, step]);

  useEffect(() => { panel.current?.focus({ preventScroll: true }); }, [step]);

  // ---- navigation
  const next = () => {
    if (step < STEPS.length - 1) { setStep(step + 1); save({ tourStep: step + 2 }); }
    else skip();
  };
  const back = () => { if (step > 0) { setStep(step - 1); save({ tourStep: step }); } };
  // Leaving fades the tour away while the page settles in, rather than removing it at once.
  const exit = useLeave(false);
  const skip = () => { save({ onboarded: true, tourStep: 0 }); go("home"); exit.leave(onClose); };
  // The + was tried: on to the next stop as soon as its window is gone.
  const tried = useRef(false);
  useEffect(() => { if (aside) { tried.current = true; return; } if (!tried.current) return; tried.current = false; const t = setTimeout(() => { if (STEPS[step]?.id === "add") next(); }, 350); return () => clearTimeout(t); }, [aside]);
  const leaveCls = exit.leaving ? " leaving" : "";

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (aside) return;
      if (e.key === "ArrowRight") next();
      else if (e.key === "ArrowLeft") back();
      else if (e.key === "Escape") skip();
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  });

  // ---- render
  const s = STEPS[step], last = step === STEPS.length - 1;
  if (aside) return null;
  return (
    <div className={`tour-layer${leaveCls}`} role="dialog" aria-modal="true" aria-label={`Tour: ${s.title}`} onAnimationEnd={exit.onAnimationEnd}>
      {/* Blocks the app underneath; the spotlight's shadow does the dimming. */}
      <div className="tour-catch" onClick={(e) => { // the + under the light is the real one
        if (s.id === "add" && short && rect && e.clientX > rect.left && e.clientX < rect.left + rect.width && e.clientY > rect.top && e.clientY < rect.top + rect.height) document.querySelector<HTMLElement>('[data-tour="add"]')?.click();
      }} />
      <Dim x={sx} y={sy} w={sw} h={sh} radius={rect?.radius ?? 20} />
      <motion.div className={`tour-spot ${rect ? "" : "none"}`} style={{ x: sx, y: sy, width: sw, height: sh, borderRadius: sr }} aria-hidden="true" />
      <motion.div className="tour-panel" ref={panel} tabIndex={-1} style={{ x: px, y: py, opacity: panelPos ? 1 : 0 }}>
        <div className="between">
          <span className="eyebrow">Step {step + 1} of {STEPS.length}</span>
          <Btn className="btn plain small" style={{ minHeight: 28 }} onClick={skip}>{short ? "Skip" : "Skip tour"}</Btn>
        </div>
        <div className="tour-copy" key={s.id} aria-live="polite">
          <h1 className="tour-title"><Typed text={s.title} speed={20} delay={60} /></h1>
          <p className="tour-body tour-fade">{s.body}</p>
        </div>
        <div className="tour-foot">
          <div className="ob-dots" aria-hidden="true">{STEPS.map((x, i) => <i key={x.id} className={i === step ? "on" : i < step ? "done" : ""} />)}</div>
          <div className="row" style={{ gap: 8 }}>
            <Btn className="btn gray small" onClick={back} disabled={step === 0}>Back</Btn>
            <Btn className="btn primary small" onClick={next} autoFocus>{last ? (short ? "Done" : "Finish") : "Next"}</Btn>
          </div>
        </div>
      </motion.div>
    </div>
  );
}

/**
 * The dimming around the spotlight, built from four panels and four rounded corner pieces that are only
 * moved and stretched with transforms. A shadow-based dim (one huge box-shadow) has to repaint the whole
 * screen on every frame the spotlight changes size; transforms are composited on the GPU with no repaint.
 * The pieces sit in one group with the dim's opacity, so where they meet nothing doubles up.
 */
function Dim({ x, y, w, h, radius }: { x: MotionValue<number>; y: MotionValue<number>; w: MotionValue<number>; h: MotionValue<number>; radius: number }) {
  const W = typeof window === "undefined" ? 1 : window.innerWidth, H = typeof window === "undefined" ? 1 : window.innerHeight;
  const right = useTransform(() => x.get() + w.get()), bottom = useTransform(() => y.get() + h.get());
  const top = { scaleY: useTransform(() => Math.max(0, y.get()) / H) };
  const below = { y: bottom, scaleY: useTransform(() => Math.max(0, H - bottom.get()) / H) };
  const left = { y, scaleY: useTransform(() => Math.max(0, h.get()) / H), scaleX: useTransform(() => Math.max(0, x.get()) / W) };
  const rightSide = { x: right, y, scaleY: useTransform(() => Math.max(0, h.get()) / H), scaleX: useTransform(() => Math.max(0, W - right.get()) / W) };
  const r = Math.max(0, radius);
  const corner = (cx: MotionValue<number>, cy: MotionValue<number>, at: string) => (
    <motion.i className="dim-corner" style={{ x: cx, y: cy, width: r, height: r, background: `radial-gradient(circle at ${at}, transparent ${r - 0.5}px, #000 ${r}px)` }} />
  );
  return (
    <div className="tour-dim" aria-hidden="true">
      <motion.i className="dim-panel" style={top} />
      <motion.i className="dim-panel" style={below} />
      <motion.i className="dim-panel" style={left} />
      <motion.i className="dim-panel" style={rightSide} />
      {corner(x, y, "100% 100%")}
      {corner(useTransform(() => right.get() - r), y, "0 100%")}
      {corner(x, useTransform(() => bottom.get() - r), "100% 0")}
      {corner(useTransform(() => right.get() - r), useTransform(() => bottom.get() - r), "0 0")}
    </div>
  );
}
