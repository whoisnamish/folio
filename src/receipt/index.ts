/** A picture of a receipt in, what it says out. Everything happens on this device; the picture is never sent or kept. */
import { parseReceipt, type Receipt } from "../../shared/receipt.ts";
import type { Said } from "./worker.ts";
import type { Spot } from "./read.ts";

/** `picture` is the paper, upright; `spots` are where the shop, the date and the total stand on it. */
export interface Read extends Receipt { picture: Blob; shape: number; spots: { shop?: Spot; date?: Spot; amount?: Spot } }
export type Step = { getting: number } | { reading: number };
export class ReceiptError extends Error { constructor(public why: "download" | "picture" | "reading") { super(why); } }
/** The reader takes a good deal of memory, so it goes once it has been idle for a while. */
const IDLE = 60_000;
let worker: Worker | null = null, rest = 0, last = 0, busy = 0;

const wake = () => { clearTimeout(rest); return (worker ??= new Worker(new URL("./worker.ts", import.meta.url), { type: "module" })); };
const letGo = () => { if (!busy) rest = window.setTimeout(() => { worker?.terminate(); worker = null; }, IDLE); };
/** Someone is taking a picture: the reader is fetched meanwhile. */
export function getReady() { wake().postMessage({ id: 0 }); letGo(); }

export async function readReceipt(file: Blob, about: { today: string; base: string; mine: string[] }, step?: (s: Step) => void, stop?: AbortSignal): Promise<Read> {
  busy++;
  const w = wake(), id = ++last;
  let hear: (e: MessageEvent<Said>) => void = () => {}, broke: () => void = () => {}, halt: () => void = () => {};
  const drop = () => { w.terminate(); if (worker === w) worker = null; };
  try {
    const page = await new Promise<Extract<Said, { rows: unknown }>>((yes, no) => {
      hear = ({ data: d }) => { if (d.id !== id) return; if ("rows" in d) yes(d); else if ("failed" in d) no(new ReceiptError(d.failed)); else step?.(d); };
      broke = () => { drop(); no(new ReceiptError("reading")); };
      halt = () => { drop(); no(new DOMException("Stopped", "AbortError")); };
      if (stop?.aborted) return halt();
      w.addEventListener("message", hear); w.addEventListener("error", broke); stop?.addEventListener("abort", halt);
      w.postMessage({ id, file });
    });
    const r = parseReceipt(page.rows.map((x) => x.text), about.today, about.base, about.mine), on = (i?: number) => (i === undefined ? [] : page.rows[i]?.spots ?? []);
    const total = on(r.at.amount), plain = (s: string) => s.normalize("NFKC").replace(/[^\d.]/g, "").replace(/^\.|\.$/g, "");
    const short = (s: string) => s.replace(/\.00$/, "");
    return { ...r, ...(r.amount ? { amount: short(r.amount) } : {}), others: r.others.map(short), picture: page.picture, shape: page.shape, spots: {
      shop: on(r.at.shop)[0], date: on(r.at.date).find((s) => /\d\s?[年月日/.\-]\s?\d|\d[\s-]?[A-Za-z]{3}|[A-Za-z]{3}[a-z]*\.?\s?\d/.test(s.text.normalize("NFKC")) && !/^\D*\d+$/.test(s.text)),
      amount: total.find((s) => Number(plain(s.text)) === Number(r.amount)) ?? total[total.length - 1],
    } };
  } finally {
    w.removeEventListener("message", hear); w.removeEventListener("error", broke); stop?.removeEventListener("abort", halt);
    busy--; letGo();
  }
}
