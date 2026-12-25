/**
 * Anonymous tap counts for the heat map. Each tap becomes "this screen, this control, this spot on a
 * grid" and is sent in batches. Never recorded: amounts, shops, text, or who tapped. Controls are named
 * by a data-tap attribute or their CSS class, never by what they say (labels can contain a shop's name).
 * Off switch in Settings, and off when the browser asks not to be tracked.
 */
import { api } from "../api.ts";

const KEY = "folio-taps";
const askedNot = () => typeof navigator !== "undefined" && ((navigator as any).globalPrivacyControl === true || navigator.doNotTrack === "1");
export const tapsOn = () => { try { return localStorage.getItem(KEY) !== "0" && !askedNot(); } catch { return false; } };
export const setTaps = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* storage off */ } if (!on) queue = []; };

interface Tap { screen: string; layer: string; el: string; x: number; y: number }
let queue: Tap[] = [];
let screen = "home";
export const setTapScreen = (s: string) => { screen = s; };
export const TAP_GRID = { cols: 20, row: 24 };

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9-]/g, "").replace(/^[^a-z]+/, "").slice(0, 40);
const nameOf = (t: Element): string => {
  const tab = t.closest(".dock [role=tab]"); // the bar's own fixed words: Home, Activity…
  if (tab) return slug(`tab-${tab.textContent ?? ""}`);
  const c = t.closest<HTMLElement>("[data-tap], button, a, select, input, textarea, label, [role=button], [role=menuitem]");
  if (!c) return "nothing"; // a tap on something that isn't a control: people expected it to do something
  return slug(c.dataset.tap ?? "") || slug([...c.classList].find((x) => !/^(lq-|rise|d\d|row|grow|on$)/.test(x)) ?? "") || c.tagName.toLowerCase();
};
/** Which surface a point is on, and the point as a place on that surface (so scrolling doesn't smear it). */
function place(t: Element, cx: number, cy: number) {
  const col = (v: number, w: number) => Math.max(0, Math.min(TAP_GRID.cols - 1, Math.floor((v / w) * TAP_GRID.cols)));
  const sheet = t.closest<HTMLElement>(".sheet");
  if (sheet) {
    const r = sheet.getBoundingClientRect(), scroll = sheet.querySelector(".sheet-body")?.scrollTop ?? 0;
    return { layer: slug(sheet.dataset.layer ?? "") || "sheet", x: col(cx - r.left, r.width), y: Math.max(0, Math.floor((cy - r.top + scroll) / TAP_GRID.row)) };
  }
  if (t.closest(".dock, .toast, .topbar, .side")) return { layer: "bar", x: col(cx, innerWidth), y: Math.max(0, Math.floor((innerHeight - cy) / TAP_GRID.row)) };
  return { layer: "page", x: col(cx, innerWidth), y: Math.max(0, Math.floor((cy + scrollY) / TAP_GRID.row)) };
}
export function countTap(target: Element, x: number, y: number, el = nameOf(target)) {
  if (!tapsOn() || document.documentElement.dataset.heat) return;
  queue.push({ screen, el, ...place(target, x, y) });
  if (queue.length >= 40) flush();
}
function flush() {
  if (!queue.length) return;
  const taps = queue.splice(0, 100);
  fetch("/api/taps", { method: "POST", keepalive: true, credentials: "same-origin", headers: { "Content-Type": "application/json", "X-Folio": "1" }, body: JSON.stringify({ device: innerWidth >= 900 ? "desktop" : "phone", taps }) }).catch(() => {});
}
/** Starts counting (signed-in screens only). Returns a function that stops it. */
export function startTaps() {
  const click = (e: MouseEvent) => { if (e.isTrusted && (e.clientX || e.clientY)) countTap(e.target as Element, e.clientX, e.clientY); };
  const hide = () => { if (document.visibilityState === "hidden") flush(); };
  addEventListener("click", click, true); document.addEventListener("visibilitychange", hide); addEventListener("pagehide", flush);
  const t = setInterval(flush, 20000);
  return () => { removeEventListener("click", click, true); document.removeEventListener("visibilitychange", hide); removeEventListener("pagehide", flush); clearInterval(t); queue = []; };
}
export const loadHeat = (device: "phone" | "desktop", days: number) => api<{ spots: { screen: string; layer: string; x: number; y: number; n: number }[]; controls: { screen: string; layer: string; el: string; n: number }[] }>(`/taps?device=${device}&days=${days}`);
