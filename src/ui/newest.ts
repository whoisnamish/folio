/**
 * Always the newest Folio. It opens from the copy on this device, which can be older than what's live, and on a phone it
 * can stay open for days. The service worker says which build is newest, after each launch and each return, and Folio
 * moves to it only when nobody would notice: nothing touched yet since then, and nothing open. Otherwise it waits for the next return.
 */
const mine = [...document.querySelectorAll<HTMLElement>('script[type="module"][src], link[rel="stylesheet"][href]')]
  .map((e) => new URL(e.getAttribute("src") ?? e.getAttribute("href")!, location.href).pathname).filter((p) => p.startsWith("/assets/"));
const LAST = "folio-moved";
const here = "serviceWorker" in navigator && mine.length > 0;
let old = false, heard = () => {};
// Listened to from the first moment: the answer can come before the first screen is up.
if (here) navigator.serviceWorker.addEventListener("message", (e: MessageEvent) => {
  if (e.data?.type !== "folio-build" || !Array.isArray(e.data.files)) return;
  old = mine.some((f) => !e.data.files.includes(f)); heard();
});

export function keepNewest(free: () => boolean) {
  if (!here) return () => {};
  let touched = false, asked = Date.now(), wait = 0;
  const ask = () => { asked = Date.now(); navigator.serviceWorker.controller?.postMessage({ type: "folio-check" }); };
  const move = () => {
    clearTimeout(wait);
    if (!old || touched || document.visibilityState !== "visible") return;
    if (!free()) { wait = window.setTimeout(move, 400); return; } // still starting up
    // Never twice in a row, should two servers disagree for a minute while an update goes out.
    try { if (Date.now() - Number(sessionStorage.getItem(LAST) ?? 0) < 60_000) return; sessionStorage.setItem(LAST, String(Date.now())); } catch { return; }
    location.reload();
  };
  const back = () => {
    if (document.visibilityState !== "visible") return;
    touched = false; move();
    if (Date.now() - asked > 60_000) { ask(); }
  };
  const touch = () => { touched = true; };
  heard = move; move();
  const first = setTimeout(ask, 1200); // the one sent as this page was opening can go out before there is a page to hear it
  document.addEventListener("visibilitychange", back);
  addEventListener("pointerdown", touch, true); addEventListener("keydown", touch, true);
  return () => { heard = () => {}; clearTimeout(wait); clearTimeout(first); document.removeEventListener("visibilitychange", back); removeEventListener("pointerdown", touch, true); removeEventListener("keydown", touch, true); };
}
