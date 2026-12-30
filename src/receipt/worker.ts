/** Reads a receipt away from the screen, so nothing on it stutters. The picture and its words stay on this device. */
import * as ort from "onnxruntime-web/wasm";
import wasm from "onnxruntime-web/ort-wasm-simd-threaded.wasm?url";
import glue from "onnxruntime-web/ort-wasm-simd-threaded.mjs?url";
import findUrl from "./models/find.ort?url";
import readUrl from "./models/read.onnx?url";
import lettersUrl from "./models/letters.txt?url";
import { readPicture, type Models, type Page } from "./read.ts";

export type Said = { id: number } & ({ getting: number } | { reading: number } | { rows: Page["rows"]; picture: Blob; shape: number } | { failed: "download" | "picture" | "reading" });
const say = (m: Said) => postMessage(m);
class Failed extends Error { constructor(public why: "download" | "picture" | "reading") { super(why); } }

/** How far the download is, for whoever is waiting. Sizes are those of the files themselves: what travels is packed smaller. */
const SIZES = { [findUrl]: 4_896_928, [readUrl]: 16_559_278 } as Record<string, number>, WHOLE = Object.values(SIZES).reduce((a, b) => a + b, 0);
let got = 0, tell: (n: number) => void = () => {};
async function bytes(url: string) {
  const res = await fetch(url); if (!res.ok || !res.body) throw new Failed("download");
  const parts: Uint8Array[] = [], from = res.body.getReader(); let n = 0;
  for (;;) { const { done, value } = await from.read(); if (done) break; parts.push(value); n += value.length; got += value.length; tell(Math.min(1, got / WHOLE)); }
  const out = new Uint8Array(n); let at = 0; for (const p of parts) { out.set(p, at); at += p.length; }
  return out;
}
let models: Promise<Models> | null = null;
async function load(): Promise<Models> {
  ort.env.wasm.wasmPaths = { wasm: new URL(wasm, location.href).href, mjs: new URL(glue, location.href).href }; ort.env.wasm.numThreads = 1;
  got = 0;
  const [f, r, letters] = await Promise.all([bytes(findUrl), bytes(readUrl), fetch(lettersUrl).then((x) => (x.ok ? x.text() : Promise.reject(new Failed("download"))))]).catch(() => { throw new Failed("download"); });
  const find = await ort.InferenceSession.create(f), read = await ort.InferenceSession.create(r), run = async (s: ort.InferenceSession, input: Float32Array, dims: number[]) => {
    const t = new ort.Tensor("float32", input, dims), out = (await s.run({ [s.inputNames[0]]: t }))[s.outputNames[0]];
    return out;
  };
  return {
    letters: letters.replace(/\r/g, "").replace(/\n$/, "").split("\n").slice(1), // the first stands for "no letter"
    find: async (i, w, h) => (await run(find, i, [1, 3, h, w])).data as Float32Array,
    read: async (i, w) => { const o = await run(read, i, [1, 3, 48, w]); return { data: o.data as Float32Array, steps: o.dims[1], letters: o.dims[2] }; },
  };
}

onmessage = async (e: MessageEvent<{ id: number; file?: Blob }>) => {
  const { id, file } = e.data;
  if (!file) { models ??= load(); models.catch(() => { models = null; }); return; } // a picture is on its way: get ready

  try {
    tell = (n) => say({ id, getting: n }); if (got) tell(Math.min(1, got / WHOLE));
    models ??= load();
    const m = await models.catch((x) => { models = null; throw x; });
    let px: ImageData;
    try {
      const pic = await createImageBitmap(file, { imageOrientation: "from-image" }), k = Math.min(1, 3200 / Math.max(pic.width, pic.height)), c = new OffscreenCanvas(Math.round(pic.width * k), Math.round(pic.height * k)), x = c.getContext("2d", { willReadFrequently: true })!;
      x.imageSmoothingQuality = "high"; x.drawImage(pic, 0, 0, c.width, c.height); pic.close(); px = x.getImageData(0, 0, c.width, c.height); c.width = 0;
    } catch { throw new Failed("picture"); }
    const page = await readPicture(px, m, (n) => say({ id, reading: n })), c = new OffscreenCanvas(page.picture.width, page.picture.height);
    c.getContext("2d")!.putImageData(new ImageData(new Uint8ClampedArray(page.picture.data), c.width, c.height), 0, 0);
    say({ id, rows: page.rows, picture: await c.convertToBlob({ type: "image/jpeg", quality: 0.86 }), shape: c.width / c.height });
  } catch (x) { say({ id, failed: x instanceof Failed ? x.why : "reading" }); }
};
