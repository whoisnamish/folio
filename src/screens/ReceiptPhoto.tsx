/**
 * The photo of a receipt at the top of the + window: read on the device (src/receipt), then the shop, the date and the total
 * light up where they stand on the paper. Everything here moves by transform and opacity; a long receipt glides down to its total.
 */
import { useEffect, useRef, useState } from "react";
import type { Read } from "../receipt/index.ts";
import type { Spot } from "../receipt/read.ts";
import { IconBtn } from "../ui/controls.tsx";
import { Icon } from "../ui/Icon.tsx";

export interface Photo { file: File; url: string; /** What it's doing until `read` is there. */ step: { getting: number } | { reading: number } | null; read?: Read; paper?: string; /** A payment already in Folio that looks like this one. */ twin?: string }

/** A part of the paper, bright, with a white edge. The picture inside it lies exactly over the darkened one. */
function Lit({ spot: s, url, shape, n, on }: { spot: Spot; url: string; shape: number; n: number; on: boolean }) {
  // A little room around the words: the same on every side, though the paper isn't square.
  const w = s.w + 0.02, h = Math.min(s.h, s.h * 0.86 + 0.004 * shape), x = s.x - w / 2, y = s.y - h / 2;
  return (
    <i className={`rc-lit ${on ? "on" : ""}`} style={{ left: `${x * 100}%`, top: `${y * 100}%`, width: `${w * 100}%`, height: `${h * 100}%`, rotate: `${s.a}rad`, ["--n" as string]: n }}>
      <img src={url} alt="" style={{ left: `${(-x / w) * 100}%`, top: `${(-y / h) * 100}%`, width: `${100 / w}%`, height: `${100 / h}%`, transformOrigin: `${s.x * 100}% ${s.y * 100}%`, rotate: `${-s.a}rad` }} />
    </i>
  );
}

export function ReceiptPhoto({ photo, onClose }: { photo: Photo; onClose: () => void }) {
  const { read, step, paper } = photo, view = useRef<HTMLDivElement>(null), [seen, setSeen] = useState(false), [rest, setRest] = useState(false);
  // The window's frost waits until nothing here moves any more, as it does when the window opens.
  useEffect(() => { if (!seen) return; const t = setTimeout(() => setRest(true), 1700); return () => clearTimeout(t); }, [seen]);
  // Lit once the paper is really on screen; then, if the total is further down, down to it.
  useEffect(() => {
    if (!seen || !read) return;
    const el = view.current, s = read.spots.amount; if (!el || !s) return;
    const room = el.scrollHeight - el.clientHeight, to = Math.min(room, Math.max(0, (s.y + s.h) * el.scrollHeight - el.clientHeight * 0.8));
    if ((s.y + s.h / 2) * el.scrollHeight < el.clientHeight - 12) return; // it can be seen already
    const t = setTimeout(() => el.scrollTo({ top: to, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "instant" : "smooth" }), 650);
    return () => clearTimeout(t);
  }, [seen]);
  const pct = step && "getting" in step ? Math.round(step.getting * 100) : null;
  return (
    <div className={`rc-pic ${rest ? "still" : ""}`}>
      <img className="rc-raw" src={photo.url} alt="Your photo of the receipt" />
      {read && paper && <div className={`rc-view ${seen ? "on" : ""}`} ref={view}>
        <div className="rc-paper" style={{ aspectRatio: String(read.shape) }}>
          <img src={paper} alt="" onLoad={(e) => { const i = e.currentTarget; (i.decode?.() ?? Promise.resolve()).catch(() => {}).then(() => setSeen(true)); }} />
          <b className="rc-dim" />
          {([read.spots.shop, read.spots.date, read.spots.amount] as const).map((s, n) => s && <Lit key={n} spot={s} url={paper} shape={read.shape} n={n} on={seen} />)}
        </div>
      </div>}
      {!read && <><b className="rc-dim on" /><i className="rc-beam" /><span className="rc-say" role="status"><Icon name="receipt" />{pct !== null && pct < 100 ? `Getting the reader, ${pct}%. Only the first time` : "Reading your receipt"}</span></>}
      <IconBtn icon="x" label="Remove the photo" className="rc-x" onClick={onClose} />
    </div>
  );
}
