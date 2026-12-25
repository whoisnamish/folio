/** Code that loads on demand, and keeps trying: a lost connection never takes the app down with it. */
import { lazy, type ComponentType } from "react";

const wait = () => new Promise<void>((r) => { const go = () => { removeEventListener("online", go); clearTimeout(t); r(); }; const t = setTimeout(go, 5000); addEventListener("online", go); });
const RELOADED = "folio-reloaded";
export async function keepTrying<T>(load: () => Promise<T>, tries = 0): Promise<T> {
  try { return await load(); } catch {
    // Online and still missing: Folio was updated since this page was opened. One reload picks up the new version.
    if (tries >= 2 && navigator.onLine) { try { if (!sessionStorage.getItem(RELOADED)) { sessionStorage.setItem(RELOADED, "1"); location.reload(); } } catch { /* storage off */ } }
    await wait();
    return keepTrying(load, tries + 1);
  }
}
export const later = <P,>(load: () => Promise<ComponentType<P>>) => lazy(() => keepTrying(load).then((c) => ({ default: c })));
