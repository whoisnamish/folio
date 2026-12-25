/**
 * The last Home, kept on this device so opening Folio again shows it at once while fresh numbers load.
 * Only what Home draws: bank messages and shop descriptors are left out. It lasts three days, belongs to
 * the person signed in, and is wiped on signing out, when a session ends, or when someone else signs in.
 */
const KEY = "folio-copy", KEEP = new Set(["/me", "/accounts", "/categories", "/home", "/overview?months=7", "/transactions?"]), DAYS = 3;
/** Who is signed in on this device. Another tab noticing a different person starts again (App.tsx). */
export const WHO = "folio-who";
const PRIVATE = new Set(["rawSms", "rawDescriptor"]);
interface Copy { v: string; at: number; owner: number; data: Record<string, any> }

let copy: Copy | null = null;
let timer: ReturnType<typeof setTimeout> | undefined;
/** A copy made by another version of Folio may not fit this one's screens. */
const VERSION = import.meta.url.split("/").pop() ?? "";
try {
  if (localStorage.getItem("folio-signed-in") === "1") {
    const c = JSON.parse(localStorage.getItem(KEY) ?? "null") as Copy | null;
    if (c && localStorage.getItem(WHO) === String(c.owner) && c.v === VERSION && Date.now() - c.at < DAYS * 864e5 && c.data["/me"]?.user?.id === c.owner && c.data["/me"].user.onboarded && c.data["/home"]) copy = c;
  }
  if (!copy) localStorage.removeItem(KEY);
} catch { /* storage off, or not ours to read */ }

export const saved = (path: string) => copy?.data[path];
/** Whether this launch started from the copy. */
export const fromCopy = !!copy;

function write() {
  timer = undefined;
  try { const who = localStorage.getItem(WHO); if (copy && who !== String(copy.owner)) { copy = null; return; } } catch { return; } // signed out, or someone else, since: nothing of theirs is written
  try { if (copy) localStorage.setItem(KEY, JSON.stringify(copy, (k, v) => (PRIVATE.has(k) ? null : v))); } catch { try { localStorage.removeItem(KEY); } catch { /* storage off */ } }
}
export function keep(path: string, data: any) {
  if (!KEEP.has(path)) return;
  if (path === "/me") { const id = data?.user?.id; if (!id) return; if (copy?.owner !== id) { clearTimeout(timer); timer = undefined; try { localStorage.removeItem(KEY); } catch { /* storage off */ } copy = { v: VERSION, at: 0, owner: id, data: {} }; }
    try { localStorage.setItem(WHO, String(id)); } catch { /* storage off */ } }
  if (!copy) return; // nobody is known to be signed in
  copy.data[path] = path === "/transactions?" ? { ...data, transactions: (data?.transactions ?? []).slice(0, 60) } : data; copy.at = Date.now();
  // Written once things are quiet, never in the middle of drawing.
  clearTimeout(timer);
  timer = setTimeout(() => { const idle = (window as any).requestIdleCallback; if (idle) idle(() => { if (timer) write(); }, { timeout: 2000 }); else write(); }, 1500);
}
export function wipe() { copy = null; clearTimeout(timer); timer = undefined; try { localStorage.removeItem(KEY); localStorage.removeItem(WHO); } catch { /* storage off */ } }
