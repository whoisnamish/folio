/**
 * Haptics, after Apple's Human Interface Guidelines ("Playing haptics") and the WWDC talk
 * "Designing Audio-Haptic Experiences":
 *
 *  - Causality: a haptic only ever answers something the person did or something that just happened
 *    to their money, on the same frame as the visual change.
 *  - Harmony: the weight matches the event, using the iPhone's own vocabulary —
 *      selection  a value changed (tabs, segmented controls, switches)       UISelectionFeedbackGenerator
 *      light      a control was pressed                                       UIImpactFeedbackGenerator(.light)
 *      medium     something arrived or landed (a notification, a sheet)       UIImpactFeedbackGenerator(.medium)
 *      success    a task finished (transaction saved, messages imported)      UINotificationFeedbackGenerator(.success)
 *      warning    something needs attention (deleted, with an Undo)           (.warning)
 *      error      it failed                                                   (.error)
 *  - Utility: used sparingly, never on scrolling or typing, and switchable off in Settings.
 *
 * On the web: Android (and other browsers with the Vibration API) get short vibration patterns.
 * Safari on iPhone has no vibration API, but toggling a native <input type="checkbox" switch> plays the
 * system's own selection tick (iOS 18+), so each pulse of a pattern is one tick.
 */
export type Haptic = "selection" | "light" | "medium" | "success" | "warning" | "error";

/** Vibration patterns in ms (on, off, on…): short and crisp, like the Taptic Engine rather than a buzzer. */
const VIBRATE: Record<Haptic, number[]> = {
  selection: [6],
  light: [10],
  medium: [18],
  success: [12, 70, 20],
  warning: [20, 90, 20],
  error: [24, 60, 24, 60, 24],
};
/** The same patterns as ticks for iPhone, with the gap before each tick after the first. */
const TICKS: Record<Haptic, number[]> = {
  selection: [0], light: [0], medium: [0, 40], success: [0, 90], warning: [0, 110], error: [0, 80, 80],
};

const KEY = "folio-haptics";
export const hapticsOn = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };

let label: HTMLLabelElement | null = null;
function tick() {
  if (!label) {
    label = document.createElement("label");
    label.setAttribute("aria-hidden", "true");
    label.style.cssText = "position:fixed;left:-9999px;top:0;width:1px;height:1px;overflow:hidden;opacity:0;pointer-events:none";
    const input = document.createElement("input");
    input.type = "checkbox";
    input.setAttribute("switch", "");
    input.tabIndex = -1;
    label.appendChild(input);
    document.body.appendChild(label);
  }
  label.click();
}

const canVibrate = () => typeof navigator !== "undefined" && typeof navigator.vibrate === "function";
const reduced = () => matchMedia?.("(prefers-reduced-motion: reduce)").matches;

export function haptic(kind: Haptic) {
  if (typeof window === "undefined" || !hapticsOn()) return;
  // Reduced motion keeps confirmations (success / warning / error) but drops the decorative ticks.
  if (reduced() && (kind === "selection" || kind === "light")) return;
  try {
    if (canVibrate()) { navigator.vibrate(VIBRATE[kind]); return; }
    let at = 0;
    for (const gap of TICKS[kind]) { at += gap; if (at === 0) tick(); else setTimeout(tick, at); }
  } catch { /* haptics are a nicety */ }
}

/**
 * App-wide: a light tap when a primary or tinted button is pressed (on pointer-down, like a real
 * button), and a selection tick for segmented controls. Specific moments (saved, deleted, failed,
 * a notification arriving) call haptic() themselves.
 */
export function installHaptics() {
  if (typeof document === "undefined") return;
  document.addEventListener("pointerdown", (e) => {
    const el = (e.target as Element | null)?.closest?.("button, [role=button], a.btn");
    if (!el || (el as HTMLButtonElement).disabled) return;
    // Switching tabs or segments: a selection tick, only when it actually changes.
    if (el.closest(".segmented") || el.matches(".tabbar .tab, .side-link")) {
      if (el.getAttribute("aria-pressed") !== "true" && el.getAttribute("aria-current") !== "page") haptic("selection");
      return;
    }
    if (el.matches(".btn.primary, .btn.tinted, [data-glass-tempo] button")) haptic("light");
  }, { passive: true, capture: true });
}
