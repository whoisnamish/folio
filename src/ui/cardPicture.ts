/** Asks the worker for a card's pictures and remembers the finished ones. Without a worker, they're drawn here in a quiet moment. */
import type { CardLook } from "../../shared/cardThemes.ts";
import { paintCard, type PaintJob } from "./cardPaint.ts";

export type Picture = ImageBitmap | HTMLCanvasElement;
export type Layer = { depth: number; picture: Picture };
let worker: Worker | null | undefined, next = 0;
const waiting = new Map<number, { job: PaintJob; done: (l: Layer[]) => void }>();

const drawHere = (job: PaintJob, done: (l: Layer[]) => void) => {
  const go = () => done(paintCard(job, (w, h) => Object.assign(document.createElement("canvas"), { width: w, height: h })));
  if ("requestIdleCallback" in window) requestIdleCallback(go, { timeout: 800 }); else setTimeout(go, 120);
};
function getWorker() {
  if (worker !== undefined) return worker;
  try {
    if (typeof OffscreenCanvas === "undefined" || !new OffscreenCanvas(1, 1).getContext("2d")) throw 0;
    const w = new Worker(new URL("./cardWorker.ts", import.meta.url), { type: "module" });
    w.onmessage = (e) => { const p = waiting.get(e.data.id); waiting.delete(e.data.id); p?.done(e.data.pictures); };
    w.onerror = () => { worker = null; w.terminate(); for (const p of waiting.values()) drawHere(p.job, p.done); waiting.clear(); };
    worker = w;
  } catch { worker = null; }
  return worker;
}
const ask = (job: PaintJob) => new Promise<Layer[]>((done) => {
  const w = getWorker();
  if (!w) return drawHere(job, done);
  waiting.set(++next, { job, done }); w.postMessage({ id: next, ...job });
});

const kept = new Map<string, Picture | Promise<Picture>>();
/** The finished picture: ready at once if this card has been seen, otherwise shortly. */
export function cardPicture(look: CardLook, seed: number, width: number, mark?: PaintJob["mark"]): Picture | Promise<Picture> {
  const key = JSON.stringify([look, seed, width, look.press === "logo" && mark]), had = kept.get(key);
  if (had) return had;
  const wait = ask({ look, seed, width, mark, layers: false }).then(([l]) => { if (kept.has(key)) kept.set(key, l.picture); return l.picture; });
  kept.set(key, wait);
  // Typing the last four digits makes new ones; only the latest are worth keeping.
  if (kept.size > 60) kept.delete(kept.keys().next().value!);
  return wait;
}
/** The same card in separate pieces, for the one that moves. Not kept: they're big. */
export const cardLayers = (look: CardLook, seed: number, width: number, mark?: PaintJob["mark"]) => ask({ look, seed, width, mark, layers: true });
