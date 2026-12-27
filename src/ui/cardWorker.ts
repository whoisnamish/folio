import { paintCard, type PaintJob } from "./cardPaint.ts";

onmessage = (e: MessageEvent<PaintJob & { id: number }>) => {
  const { id, ...job } = e.data;
  const pictures = paintCard(job, (w, h) => new OffscreenCanvas(w, h)).map((p) => ({ depth: p.depth, picture: p.picture.transferToImageBitmap() }));
  (postMessage as (m: unknown, t: Transferable[]) => void)({ id, pictures }, pictures.map((p) => p.picture));
};
