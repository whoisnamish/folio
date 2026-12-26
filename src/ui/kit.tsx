import { saved } from "../saved.ts";
import { Btn, IconBtn, TextInput } from "./controls.tsx";
import { Suspense, useCallback, useEffect, useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { createPortal } from "react-dom";
import { project, reducedMotion, rubberband, spring, springSamples, SPRING, VelocityTracker, type SpringHandle } from "./spring.ts";
import { bringGlass, lazyGlass, STILL } from "./calm.ts";
import { Icon } from "./Icon.tsx";

/** Load data, re-running when `deps` change. Keeps the previous data visible while refreshing. */
/**
 * Last result per loader, so a screen you return to renders at once (no skeleton, no height jump)
 * and refreshes in the background. Scoped to the signed-in user and cleared when that changes.
 */
const loadCache = new Map<string, unknown>();
let cacheOwner: number | null | undefined;
export function setCacheOwner(id: number | null | undefined) {
  if (id !== cacheOwner) { loadCache.clear(); cacheOwner = id; }
}
/**
 * `saved`: start from the copy kept on this device. `then`: when the first answer says `updating` (saved
 * prices, shown at once), this asks again and waits for the new ones.
 */
export function useLoad<T>(fn: () => Promise<T>, deps: unknown[], more: { saved?: string; then?: () => Promise<T> } = {}) {
  const src = fn.toString();
  const exact = src + JSON.stringify(deps);
  // Same loader and arguments, ignoring the numeric refresh counter ("version").
  const loose = src + JSON.stringify(deps.filter((d) => typeof d !== "number"));
  const [data, setData] = useState<T | null>(() => (loadCache.get(exact) ?? loadCache.get(loose) ?? (more.saved ? saved(more.saved) : null) ?? null) as T | null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const seq = useRef(0);
  const reload = useCallback(() => {
    const n = ++seq.current;
    setLoading(true);
    const show = (d: T) => {
      loadCache.set(exact, d); loadCache.set(loose, d);
      // The same answer again changes nothing on screen, so nothing is drawn again.
      if (n === seq.current) { setData((old) => (old && JSON.stringify(old) === JSON.stringify(d) ? old : d)); setError(null); }
    };
    fn().then((d) => { show(d); if ((d as any)?.updating && more.then) more.then().then(show).catch(() => {}); })
      // No connection, but there is a copy from a moment ago: that is worth more than an error.
      .catch((e) => { if (n !== seq.current) return; const had = loadCache.get(loose) ?? (more.saved ? saved(more.saved) : null); if (e.status === 0 && had) setData(had as T); else setError(e.message); })
      .finally(() => { if (n === seq.current) setLoading(false); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
  useEffect(reload, [reload]);
  return { data, error, loading, reload };
}

/**
 * Bottom sheet driven by springs: it opens and closes from wherever it is on screen, follows the
 * finger 1:1 with a rubber band at the top, and decides dismissal from where a flick is heading.
 * On wide screens it is a centred dialog. Escape, the backdrop and Cancel all close it.
 */
/** Whether the most recent input was the keyboard (focus is only restored visibly for keyboard users). */
let lastInputWasKeyboard = false;
export const usedKeyboard = () => lastInputWasKeyboard;
if (typeof window !== "undefined") {
  window.addEventListener("keydown", (e) => { if (e.key === "Tab" || e.key === "Enter" || e.key === " " || e.key === "Escape") lastInputWasKeyboard = true; }, true);
  window.addEventListener("pointerdown", () => { lastInputWasKeyboard = false; }, true);
}
export function Sheet({ title, onClose, children, action, cancelLabel = "Cancel", variant = "sheet", closeRef, layer = "sheet" }: {
  title: string; onClose: () => void; children: ReactNode | ((close: () => void) => ReactNode); action?: ReactNode; cancelLabel?: string; variant?: "sheet" | "action" | "plain";
  /** Filled with a function that closes the sheet with its exit animation. */
  closeRef?: React.MutableRefObject<(() => void) | null>;
  /** A fixed name for this kind of sheet, for styles. */
  layer?: string;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const backdrop = useRef<HTMLDivElement>(null);
  // What had focus when the sheet was asked for, read during the first render: by the time effects
  // run, an autoFocus field inside the sheet has already taken focus, and restoring to that (gone
  // once the sheet closes) would drop focus on <body>.
  const opener = useRef<HTMLElement | null | undefined>(undefined);
  if (opener.current === undefined) opener.current = typeof document !== "undefined" ? (document.activeElement as HTMLElement | null) : null;
  // While any sheet is open, <html data-sheet> lets layers hidden under the dimmed backdrop stop working.
  useEffect(() => {
    const r = document.documentElement;
    r.dataset.sheet = String((Number(r.dataset.sheet) || 0) + 1);
    return () => { const n = (Number(r.dataset.sheet) || 1) - 1; if (n) r.dataset.sheet = String(n); else delete r.dataset.sheet; };
  }, []);
  const anim = useRef<SpringHandle | null>(null);
  const y = useRef(0); // sheet offset in px (0 = open); on desktop the open progress is derived from it
  const drag = useRef<{ start: number; tracker: VelocityTracker } | null>(null);
  const closing = useRef(false);
  const desktop = useMedia("(min-width: 700px)");
  const height = () => ref.current?.offsetHeight || 600;

  const paint = useCallback((v: number) => {
    y.current = v;
    const el = ref.current, h = height();
    if (!el) return;
    const p = Math.max(0, Math.min(1, 1 - v / h)); // 1 = fully open
    if (reducedMotion()) el.style.transform = "none";
    else if (desktop) el.style.transform = `translateY(${(1 - p) * 28}px) scale(${0.96 + 0.04 * p})`;
    else el.style.transform = `translate3d(0, ${v}px, 0)`;
    if (desktop || reducedMotion()) el.style.opacity = String(p);
    if (backdrop.current) {
      backdrop.current.style.opacity = String(p);
    }
  }, [desktop]);

  // The spring is precomputed and played as compositor keyframes (smooth even while React is busy).
  // Grabbing mid-flight reads the exact on-screen position from the elapsed time and takes over.
  const frameStyle = useCallback((v: number) => {
    const h = height(), p = Math.max(0, Math.min(1, 1 - v / h));
    const sheet: Keyframe = desktop ? { transform: `translateY(${(1 - p) * 28}px) scale(${0.96 + 0.04 * p})`, opacity: p } : { transform: `translate3d(0, ${v}px, 0)` };
    return { sheet, backdrop: { opacity: p } as Keyframe };
  }, [desktop]);
  const animateTo = useCallback((target: number, velocity = 0, done?: () => void) => {
    anim.current?.stop();
    const opts = target === 0 && Math.abs(velocity) > 400 ? SPRING.momentum : SPRING.sheet;
    const el = ref.current;
    if (!el || reducedMotion() || typeof el.animate !== "function") { anim.current = spring(y.current, target, { ...opts, velocity }, paint, done); return; }
    const samples = springSamples(y.current, target, { ...opts, velocity });
    const frames = samples.map(frameStyle);
    const duration = (samples.length - 1) * (1000 / 60) || 1;
    const a1 = el.animate(frames.map((f) => f.sheet), { duration, easing: "linear", fill: "forwards" });
    const a2 = backdrop.current?.animate(frames.map((f) => f.backdrop), { duration, easing: "linear", fill: "forwards" });
    const start = performance.now();
    let live = true;
    const at = () => { const i = Math.min(samples.length - 1, ((performance.now() - start) / duration) * (samples.length - 1)); const j = Math.floor(i), t = i - j; return { j, x: samples[j] + ((samples[Math.min(j + 1, samples.length - 1)] - samples[j]) * t) }; };
    const finish = () => { if (!live) return; live = false; paint(target); a1.cancel(); a2?.cancel(); done?.(); };
    a1.onfinish = finish;
    anim.current = {
      stop() { if (!live) return; live = false; const { x } = at(); paint(x); a1.cancel(); a2?.cancel(); },
      get value() { return at().x; },
      get velocity() { const { j } = at(); return ((samples[Math.min(j + 1, samples.length - 1)] - samples[j]) * 60); },
    };
  }, [paint, frameStyle]);

  const close = useCallback((velocity = 0) => {
    closing.current = true;
    animateTo(height(), velocity, onClose);
  }, [animateTo, onClose]);
  if (closeRef) closeRef.current = () => close();

  useLayoutEffect(() => {
    paint(height()); // start off-screen, then spring in
    // Start the spring once the sheet's first frame is painted, so mounting its contents
    // doesn't eat the opening frames (which read as a stutter at the start of the motion).
    let raf = requestAnimationFrame(() => { raf = requestAnimationFrame(() => { if (!drag.current && !closing.current) animateTo(0); }); });
    const prev = opener.current?.isConnected ? opener.current : null;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") { close(); return; }
      const el = ref.current; if (e.key !== "Tab" || !el) return;
      // Tab goes round inside the sheet. A menu or dialog open above it keeps its own.
      const at = document.activeElement; if (at && at !== document.body && !el.contains(at)) return;
      const all = [...el.querySelectorAll<HTMLElement>('button, a[href], input, select, textarea, [tabindex="0"]')].filter((x) => !(x as HTMLButtonElement).disabled && x.tabIndex >= 0 && x.getClientRects().length);
      if (!all.length) return;
      const first = all[0], last = all[all.length - 1];
      if (e.shiftKey ? at === first || at === el : at === last) { e.preventDefault(); (e.shiftKey ? last : first).focus(); }
    };
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    ref.current?.focus({ preventScroll: true });
    return () => {
      cancelAnimationFrame(raf); anim.current?.stop(); document.removeEventListener("keydown", onKey); document.body.style.overflow = "";
      // Keyboard users get focus back where they were; after a tap or click no focus ring is left behind.
      if (lastInputWasKeyboard) prev?.focus?.({ preventScroll: true }); else prev?.blur?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Grab anywhere on the header (or the grabber), even mid-animation: motion stops and follows the finger.
  const down = (e: React.PointerEvent) => {
    if (desktop || reducedMotion() || (e.target as HTMLElement).closest("button, a, input, select, textarea")) return;
    anim.current?.stop();
    closing.current = false;
    drag.current = { start: e.clientY - y.current, tracker: new VelocityTracker() };
    drag.current.tracker.add(y.current);
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  };
  const move = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const raw = e.clientY - d.start;
    const v = raw < 0 ? rubberband(raw, height()) : raw; // resist above the open position
    d.tracker.add(v);
    paint(v);
  };
  // Pull down anywhere in the sheet, as on iOS: while its content is scrolled to the top, a downward
  // pull moves the whole sheet (1:1, rubber-banded upward), and a flick or a pull past halfway
  // closes it. Scrolled down, the same gesture just scrolls. Sideways swipes (chips, carousels) and
  // text fields are left alone. Touch only: on desktop the sheet is a centred dialog.
  const body = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = body.current;
    if (!el || desktop) return;
    let y0 = 0, x0 = 0, atTop = false, pulling = false, decided = false;
    const start = (e: TouchEvent) => {
      if (e.touches.length !== 1 || (e.target as HTMLElement).closest("input, textarea, select, [data-no-pull]")) { decided = true; return; }
      y0 = e.touches[0].clientY; x0 = e.touches[0].clientX; atTop = el.scrollTop <= 0; pulling = false; decided = false;
    };
    const moveT = (e: TouchEvent) => {
      const t = e.touches[0], dy = t.clientY - y0, dx = t.clientX - x0;
      if (!decided) {
        if (Math.abs(dy) < 6 && Math.abs(dx) < 6) return;
        decided = true;
        // Only a mostly vertical pull downward, starting with the content at its top.
        if (!(atTop && el.scrollTop <= 0 && dy > 0 && Math.abs(dy) > Math.abs(dx) * 1.2) || reducedMotion()) return;
        pulling = true;
        anim.current?.stop();
        closing.current = false;
        drag.current = { start: y0 - y.current, tracker: new VelocityTracker() };
        drag.current.tracker.add(y.current);
      }
      if (!pulling || !drag.current) return;
      e.preventDefault(); // the sheet moves, not the content
      const raw = t.clientY - drag.current.start;
      const v = raw < 0 ? rubberband(raw, height()) : raw;
      drag.current.tracker.add(v);
      paint(v);
    };
    const end = () => { if (pulling) up(); pulling = false; decided = false; };
    el.addEventListener("touchstart", start, { passive: true });
    el.addEventListener("touchmove", moveT, { passive: false });
    el.addEventListener("touchend", end);
    el.addEventListener("touchcancel", end);
    return () => { el.removeEventListener("touchstart", start); el.removeEventListener("touchmove", moveT); el.removeEventListener("touchend", end); el.removeEventListener("touchcancel", end); };
  });

  const up = () => {
    const d = drag.current;
    if (!d) return;
    drag.current = null;
    const velocity = d.tracker.get();
    // A real flick decides by its direction; a slow drag by where its momentum would carry it.
    // On a tall sheet half its height is a long way to pull: a third, or 220 px, whichever is less, is enough.
    const dismiss = Math.abs(velocity) > 350 ? velocity > 0 : y.current + project(velocity) > Math.min(height() / 3, 220);
    if (dismiss) close(velocity);
    else animateTo(0, velocity);
  };

  // Rendered at the document root: an animated ancestor would otherwise trap a fixed overlay inside it.
  return createPortal(
    <div className="sheet-backdrop" onMouseDown={(e) => e.target === e.currentTarget && close()}>
      <div className="scrim" ref={backdrop} aria-hidden="true" />
      <div className={`sheet ${variant === "sheet" ? "" : variant}`} role="dialog" aria-modal="true" aria-label={title} data-layer={layer} tabIndex={-1} ref={ref} style={{ outline: "none" }}>
        {variant === "sheet" ? (
          <div className="sheet-head" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
            <IconBtn icon="x" label={cancelLabel} data-tap="sheet-close" onClick={() => close()} />
            <span className="sheet-title">{title}</span>
            <span className="sheet-act">{action}</span>
          </div>
        ) : <div className="sheet-grab" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up} />}
        <div className="sheet-body" ref={body}>{typeof children === "function" ? children(() => close()) : children}</div>
      </div>
    </div>,
    document.body,
  );
}

// ---------- action sheet: in-app replacement for confirm() / prompt() ----------
export interface ConfirmOptions { title: string; message?: string; confirm: string; destructive?: boolean; requireText?: string   /** Also ask for the account password; it's handed to onPassword when confirmed. */
  password?: { hint: string; onPassword: (pw: string) => void };
}
let openConfirm: (o: ConfirmOptions) => Promise<boolean> = async () => false;
/** Ask before a destructive, non-undoable action. Resolves true only on an explicit confirm. */
export const confirmAction = (o: ConfirmOptions) => openConfirm(o);
const ConfirmDialog = lazyGlass(() => import("./ConfirmDialog.tsx").then((m) => m.default));
export function ConfirmHost() {
  const [req, setReq] = useState<(ConfirmOptions & { resolve: (v: boolean) => void }) | null>(null);
  useEffect(() => { openConfirm = (o) => new Promise((resolve) => { bringGlass(); setReq({ ...o, resolve }); }); }, []);
  if (!req) return null;
  return <Suspense fallback={null}><ConfirmDialog req={req} answer={(yes, pw) => { if (yes) req.password?.onPassword(pw); req.resolve(yes); setReq(null); }} /></Suspense>;
}

export const currentTheme = (): "light" | "dark" => {
  const t = document.documentElement.dataset.theme;
  return t === "light" || t === "dark" ? t : matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
};
/** Where the last press happened, so a change can grow from the control that made it. */
let lastPress: { x: number; y: number } | null = null;
if (typeof window !== "undefined") addEventListener("pointerdown", (e) => { lastPress = { x: e.clientX, y: e.clientY }; }, { capture: true, passive: true });

/**
 * Switch light/dark: the new appearance spreads as a circle from the control that was pressed (or from
 * `origin`), over the old one. A View Transition snapshot is clipped, so it is composited, not repainted.
 * Reduce Motion: a short cross-fade.
 */
export function setTheme(t: "system" | "light" | "dark", origin?: { x: number; y: number }) {
  const apply = () => applyTheme(t);
  const vt = (document as any).startViewTransition;
  if (!vt) return apply();
  const root = document.documentElement;
  if (reducedMotion()) { vt.call(document, apply); return; }
  const { x, y } = origin ?? lastPress ?? { x: innerWidth / 2, y: 0 };
  const radius = Math.hypot(Math.max(x, innerWidth - x), Math.max(y, innerHeight - y));
  root.dataset.themeSwitch = "";
  const tr = vt.call(document, apply);
  tr.ready.then(() => root.animate(
    { clipPath: [`circle(0px at ${x}px ${y}px)`, `circle(${radius}px at ${x}px ${y}px)`] },
    { duration: 700, easing: "cubic-bezier(0.45, 0, 0.15, 1)", pseudoElement: "::view-transition-new(root)" },
  )).catch(() => {});
  tr.finished.finally(() => delete root.dataset.themeSwitch);
}
function applyTheme(t: "system" | "light" | "dark") {
  if (t === "system") { localStorage.removeItem("folio-theme"); delete document.documentElement.dataset.theme; }
  else { localStorage.setItem("folio-theme", t); document.documentElement.dataset.theme = t; }
  // Announce only once the change has applied (it runs inside the cross-fade callback).
  window.dispatchEvent(new Event("folio:theme"));
}
export function ThemeToggle() {
  const [t, setT] = useState(currentTheme);
  useEffect(() => { const f = () => setT(currentTheme()); window.addEventListener("folio:theme", f); return () => window.removeEventListener("folio:theme", f); }, []);
  return <button className="icon-btn" aria-label={t === "dark" ? "Switch to light mode" : "Switch to dark mode"} onClick={(e) => { const r = e.currentTarget.getBoundingClientRect(); setTheme(t === "dark" ? "light" : "dark", { x: r.left + r.width / 2, y: r.top + r.height / 2 }); }}><Icon name={t === "dark" ? "sun" : "moon"} /></button>;
}
/** Ambient background animation (Settings → Appearance); on unless turned off on this device. */
/** The mesh background drifts only when turned on (it is still by default, which keeps scrolling cheap). */
export const backgroundOn = () => { try { return localStorage.getItem("folio-bg") === "on"; } catch { return false; } };
export function setBackground(on: boolean) {
  try { localStorage.setItem("folio-bg", on ? "on" : "off"); } catch { /* storage off */ }
  window.dispatchEvent(new Event("folio:bg"));
}
/** Makes an open window a step the phone's Back undoes. */
export function useBackCloses(open: boolean, close: () => void) {
  const c = useRef(close); c.current = close;
  useEffect(() => {
    if (!open) return;
    history.pushState({ folio: "window" }, "");
    let went = false; const back = () => { went = true; c.current(); };
    addEventListener("popstate", back);
    return () => { removeEventListener("popstate", back); if (!went && history.state?.folio === "window") history.back(); };
  }, [open]);
}
export function useBackground() {
  const [on, setOn] = useState(backgroundOn);
  useEffect(() => { const f = () => setOn(backgroundOn()); window.addEventListener("folio:bg", f); return () => window.removeEventListener("folio:bg", f); }, []);
  return on;
}
export function useMedia(q: string) {
  const [m, setM] = useState(() => matchMedia(q).matches);
  useEffect(() => { const mq = matchMedia(q), f = () => setM(mq.matches); mq.addEventListener("change", f); return () => mq.removeEventListener("change", f); }, [q]);
  return m;
}

/** Circular progress with content in the middle. */
export function Ring({ pct, size = 128, tone = "", children }: { pct: number; size?: number; tone?: string; children?: ReactNode }) {
  const r = 44, c = 2 * Math.PI * r, v = Math.max(0, Math.min(100, pct));
  return (
    <div className={`ring ${tone}`} style={{ width: size, height: size }} role="progressbar" aria-valuenow={Math.round(v)} aria-valuemin={0} aria-valuemax={100} aria-label="Budget used" aria-valuetext={`${Math.round(pct)}%`}>
      <svg viewBox="0 0 100 100"><circle cx="50" cy="50" r={r} className="track" /><circle cx="50" cy="50" r={r} className="bar" strokeDasharray={`${(v / 100) * c} ${c}`} transform="rotate(-90 50 50)" /></svg>
      <div className="ring-c">{children}</div>
    </div>
  );
}

/** Two to four choices where one is on: the highlight slides between them as glass, and rests flat. */
const GlassTabs = lazyGlass<any>(() => import("@/components/liquid-glass/glass-tabs").then((m) => m.GlassTabs));
export function Segmented<T extends string>({ value, onChange, options, label }: { value: T; onChange: (v: T) => void; options: { value: T; label: string }[]; label: string }) {
  const plain = (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => <button key={o.value} type="button" aria-pressed={value === o.value} onClick={() => onChange(o.value)}>{o.label}</button>)}
    </div>
  );
  if (STILL) return plain;
  const T = GlassTabs as any;
  return <Suspense fallback={plain}><T aria-label={label} value={value} onValueChange={onChange} options={options} surface="liquid" className="seg-glass" /></Suspense>;
}

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return <label className="field"><span>{label}</span>{children}</label>;
}

export function Empty({ icon, title, children }: { icon: string; title: string; children?: ReactNode }) {
  return <div className="empty"><Icon name={icon} /><div className="headline" style={{ color: "var(--label)" }}>{title}</div>{children}</div>;
}

export function Notice({ kind = "info", children }: { kind?: "info" | "warning" | "over"; children: ReactNode }) {
  return <div className={`notice ${kind === "info" ? "" : kind}`} role={kind === "info" ? undefined : "status"}><Icon name={kind === "info" ? "info" : "warn"} /><div>{children}</div></div>;
}

export function Provenance({ kind }: { kind: "verified" | "estimate" | "ai" | "none" }) {
  if (kind === "none") return null;
  const map = { verified: ["check", "Verified from your records"], estimate: ["info", "Estimate"], ai: ["spark", "AI-generated"] } as const;
  return <span className={`badge ${kind}`}><Icon name={map[kind][0]} />{map[kind][1]}</span>;
}

type ToastAction = { label: string; onClick: () => void };
export type ToastKind = "delete";
let pushToast: (m: string, action?: ToastAction, ms?: number, kind?: ToastKind) => void = () => {};
/** A short status message. With an action (e.g. Undo) it stays a little longer. */
export const toast = (m: string, action?: ToastAction, ms?: number, kind?: ToastKind) => (glass ?? pushToast)(m, action, ms, kind);
/** The liquid-glass toaster takes over once it has loaded (ui/GlassNews.tsx); until then, and without it, the plain one shows. */
let glass: typeof pushToast | null = null;
export const setGlassToaster = (f: typeof pushToast | null) => { glass = f; };
export function ToastHost() {
  const [msg, setMsg] = useState<{ text: string; action?: ToastAction; key: number; kind?: ToastKind } | null>(null);
  useEffect(() => {
    let t: ReturnType<typeof setTimeout>;
    pushToast = (text, action, ms, kind) => { setMsg({ text, action, kind, key: Date.now() }); clearTimeout(t); t = setTimeout(() => setMsg(null), ms ?? (action ? 5000 : 3000)); };
    return () => clearTimeout(t);
  }, []);
  if (!msg) return null;
  return (
    <div className={`toast ${msg.kind ?? ""}`} role="status" key={msg.key}>
      <span>{msg.text}</span>
      {msg.action && <button className="toast-action" onClick={() => { msg.action!.onClick(); setMsg(null); }}>{msg.action.label}</button>}
    </div>
  );
}

/** For components that render a Sheet: `dismiss()` closes it with its exit animation. */
export function useSheetClose(onClose: () => void) {
  const ref = useRef<(() => void) | null>(null);
  return { ref, dismiss: () => (ref.current ?? onClose)() };
}

/** Rows hidden while an undoable delete is pending. */
const hidden = new Set<number>();
const hiddenSubs = new Set<() => void>();
export const hideRow = (id: number, on: boolean) => { if (on) hidden.add(id); else hidden.delete(id); hiddenSubs.forEach((f) => f()); };
export function useHidden(id: number) {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); hiddenSubs.add(f); return () => { hiddenSubs.delete(f); }; }, []);
  return hidden.has(id);
}

/** Keeps a list honest while rows wait out their undo: true for the ones that are gone for now. */
export function useHiddenRows() {
  const [, force] = useState(0);
  useEffect(() => { const f = () => force((n) => n + 1); hiddenSubs.add(f); return () => { hiddenSubs.delete(f); }; }, []);
  return (id: number) => hidden.has(id);
}

export function Skeleton({ h = 120 }: { h?: number }) { return <div className="skeleton" style={{ height: h }} aria-hidden="true" />; }

export function MonthNav({ month, onChange, max }: { month: string; onChange: (m: string) => void; max: string }) {
  const shift = (by: number) => { const d = new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
  const small = useMedia("(max-width: 360px)");
  const label = new Date(Number(month.slice(0, 4)), Number(month.slice(5)) - 1, 1).toLocaleDateString("en-GB", { month: small ? "short" : "long", year: "numeric" });
  return (
    <div className="row" style={{ gap: 6 }}>
      <button className="icon-btn" aria-label="Previous month" onClick={() => onChange(shift(-1))}><Icon name="back" /></button>
      <span className="headline num" style={{ minWidth: small ? 72 : 132, textAlign: "center", whiteSpace: "nowrap" }} aria-live="polite">{label}</span>
      <button className="icon-btn" aria-label="Next month" disabled={month >= max} style={{ opacity: month >= max ? 0.35 : 1 }} onClick={() => onChange(shift(1))}><Icon name="chevron" /></button>
    </div>
  );
}

/**
 * Leave a full-screen overlay gracefully: it plays its exit (class "leaving"), the page behind settles in
 * (<html data-arrive>), and `then` runs once the exit has finished (with a timer as a backstop).
 */
export function useLeave(settle = true) {
  const [leaving, setLeaving] = useState(false);
  const next = useRef<(() => void) | null>(null);
  const timer = useRef(0);
  const done = () => {
    if (!next.current) return;
    const fn = next.current; next.current = null; clearTimeout(timer.current);
    fn();
    setTimeout(() => delete document.documentElement.dataset.arrive, 900);
  };
  const leave = (then: () => void) => {
    if (next.current) return;
    next.current = then; setLeaving(true);
    // The page settles in behind an opaque overlay; behind a frosted one it stays still (moving it would
    // re-blur the glass every frame).
    if (settle) document.documentElement.dataset.arrive = "";
    timer.current = window.setTimeout(done, 800);
  };
  const onAnimationEnd = (e: React.AnimationEvent) => { if (e.target === e.currentTarget) done(); };
  return { leaving, leave, onAnimationEnd };
}
