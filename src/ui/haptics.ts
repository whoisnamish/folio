/**
 * Haptics, after Apple's Human Interface Guidelines ("Playing haptics") and the WWDC talk
 * "Designing Audio-Haptic Experiences":
 *
 *  - Causality: a haptic only answers something real happening, on the same frame as the visual
 *    change: a refresh starting, a switch flipping, a task finishing (or failing).
 *    Never on scrolling. Taps only where the owner asked: the tab bar, the amount keypad, menu choices.
 *  - Harmony: the weight matches the event, using the iPhone's own vocabulary —
 *      light      a refresh starts (Groww sync, live prices)                 .sensoryFeedback(.impact(weight: .light))
 *      selection  a switch flips                                              .sensoryFeedback(.selection)
 *      success    a task finished (transaction saved, SMS imported, a        .sensoryFeedback(.success)
 *                 transaction arriving by push, a test notification sent)
 *      error      that task failed                                            .sensoryFeedback(.error)
 *  - Utility: used sparingly, never on scrolling or typing, and switchable off in Settings.
 *
 * On the web: Android (and other browsers with the Vibration API) get short vibration patterns.
 * Safari on iPhone has no vibration API, but toggling a native <input type="checkbox" switch> plays the
 * system's own selection tick (iOS 18+), so each pulse of a pattern is one tick.
 */
export type Haptic = "selection" | "light" | "success" | "error";

/** Vibration patterns in ms (on, off, on…): short and crisp, like the Taptic Engine rather than a buzzer. */
const VIBRATE: Record<Haptic, number[]> = {
  selection: [6],
  light: [10],
  success: [12, 70, 20],
  error: [24, 60, 24, 60, 24],
};
/** The same patterns as ticks for iPhone, with the gap before each tick after the first. */
const TICKS: Record<Haptic, number[]> = {
  selection: [0], light: [0], success: [0, 90], error: [0, 80, 80],
};

const KEY = "folio-haptics";
export const hapticsOn = () => { try { return localStorage.getItem(KEY) !== "0"; } catch { return true; } };

export const setHapticsOn = (on: boolean) => { try { localStorage.setItem(KEY, on ? "1" : "0"); } catch { /* private mode */ } };

let label: HTMLLabelElement | null = null;
// The hidden switch is tapped by code. Nothing else may hear that tap: to an open window it would look like a tap
// outside, and close it. (The switch still flips: only the news of it is stopped. First in line, on the window itself.)
if (typeof window !== "undefined") for (const e of ["click", "input", "change", "focusin", "focusout", "pointerdown", "mousedown"]) {
  addEventListener(e, (ev) => { if (label && ev.target instanceof Node && label.contains(ev.target)) ev.stopImmediatePropagation(); }, true);
}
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

/**
 * An iPhone only plays a tick in answer to a finger lifting or a tap, not in the middle of a press. This is for
 * things that happen mid-press: Android has already felt them, an iPhone feels them as the finger lifts.
 */
export function hapticOnLift(kind: Haptic) { if (!canVibrate()) haptic(kind); }

export function haptic(kind: Haptic) {
  if (typeof window === "undefined" || !hapticsOn()) return;
  try {
    if (canVibrate()) { navigator.vibrate(VIBRATE[kind]); return; }
    let at = 0;
    for (const gap of TICKS[kind]) { at += gap; if (at === 0) tick(); else setTimeout(tick, at); }
  } catch { /* haptics are a nicety */ }
}
