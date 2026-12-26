/**
 * Push notifications on this device. On iPhone they need iOS 16.4+ and Folio opened from its Home Screen
 * icon (Safari tabs can't receive them); permission is asked only after the person taps to turn them on.
 */
import { api } from "../api.ts";

export type PushState = "unsupported" | "needs-home-screen" | "denied" | "off" | "on";

export const isIOS = () => /iP(hone|ad|od)/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
export const standalone = () => matchMedia("(display-mode: standalone)").matches || (navigator as any).standalone === true;

export function registerWorker() {
  if (!("serviceWorker" in navigator) || location.port === "5173") return; // not under the Vite dev server
  addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));
}

export async function pushState(): Promise<PushState> {
  if (isIOS() && !standalone()) return "needs-home-screen";
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return "unsupported";
  if (Notification.permission === "denied") return "denied";
  const reg = await navigator.serviceWorker.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  return sub && Notification.permission === "granted" ? "on" : "off";
}

function keyBytes(base64url: string) {
  const s = atob(base64url.replace(/-/g, "+").replace(/_/g, "/") + "=".repeat((4 - (base64url.length % 4)) % 4));
  return Uint8Array.from(s, (c) => c.charCodeAt(0));
}

const sameKey = (sub: PushSubscription, publicKey: string) => {
  const k = sub.options?.applicationServerKey;
  if (!k) return true; // can't tell: keep it
  const a = new Uint8Array(k), b = keyBytes(publicKey);
  return a.length === b.length && a.every((x, i) => x === b[i]);
};
/** Set when the person turns notifications off here, so the next launch doesn't turn them back on. */
const OFF = "folio-push-off";
const turnedOff = (off: boolean) => { try { if (off) localStorage.setItem(OFF, "1"); else localStorage.removeItem(OFF); } catch { /* storage off */ } };
const isOff = () => { try { return localStorage.getItem(OFF) === "1"; } catch { return false; } };
const tz = () => Intl.DateTimeFormat().resolvedOptions().timeZone;

/**
 * On every launch, when notifications are allowed: make sure this device has a live subscription under
 * Folio's current key, and that the server has it. A Home Screen app that was removed and added again,
 * or a subscription the browser replaced, otherwise goes quiet with nothing to show for it.
 */
export async function syncPush(): Promise<PushSubscription | null> {
  if (!("serviceWorker" in navigator) || !("PushManager" in window) || !("Notification" in window)) return null;
  if (Notification.permission !== "granted" || isOff() || (isIOS() && !standalone())) return null;
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const { publicKey } = await api("/push/key");
  let sub = await reg.pushManager.getSubscription();
  if (sub && !sameKey(sub, publicKey)) { await sub.unsubscribe().catch(() => {}); sub = null; }
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await api("/push/subscribe", { body: { subscription: sub.toJSON(), tz: tz() } });
  return sub;
}

export interface TestResult { ok: boolean; devices: { service: string; since: string; thisDevice: boolean; ok: boolean; status?: number; reason?: string; removed?: boolean }[] }
/** Re-registers this device, then asks the server to push a test to every device on the account. */
export async function sendTest(): Promise<TestResult> {
  const sub = await syncPush().catch(() => null);
  return api("/push/test", { body: { endpoint: sub?.endpoint ?? "" } });
}
/** Shows a notification straight from this device, with no server involved: tells apart "the phone
 *  won't show Folio's notifications" from "the server can't reach the phone". */
export async function showLocal() {
  const reg = await navigator.serviceWorker.ready;
  await reg.showNotification("Folio on this device 🔔", { body: "This one came from the phone itself, not the server.", icon: "/icons/folio-192.png", tag: `local:${Date.now()}` });
}

/** Must be called from a tap: asks permission, subscribes this device, and registers it with Folio. */
export async function enablePush(): Promise<PushState> {
  const permission = await Notification.requestPermission();
  if (permission !== "granted") return permission === "denied" ? "denied" : "off";
  turnedOff(false);
  const reg = (await navigator.serviceWorker.getRegistration()) ?? (await navigator.serviceWorker.register("/sw.js"));
  await navigator.serviceWorker.ready;
  const { publicKey } = await api("/push/key");
  let sub = await reg.pushManager.getSubscription();
  if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: keyBytes(publicKey) });
  await api("/push/subscribe", { body: { subscription: sub.toJSON(), tz: tz() } });
  return "on";
}

/** Stops this device hearing about the account that's signed in (used on signing out). */
export async function forgetPush() {
  const reg = await navigator.serviceWorker?.getRegistration();
  const sub = await reg?.pushManager.getSubscription();
  if (sub) { await api("/push/unsubscribe", { body: { endpoint: sub.endpoint } }).catch(() => {}); await sub.unsubscribe(); }
}

export async function disablePush(): Promise<PushState> {
  turnedOff(true);
  await forgetPush();
  return "off";
}
