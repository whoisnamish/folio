import { useState } from "react";
import { SHARE_LOGOS } from "./shareLogos.ts";

/** A company's real logo on a white plate; its initials in its own colour when Folio has none. */
const HUES = ["#3d7fd6", "#e8743b", "#2fae7a", "#7a66d9", "#e05570", "#0f8a8a", "#c98a1a", "#5867c4"];
export function ShareLogo({ symbol, className = "" }: { symbol: string; className?: string }) {
  const s = symbol.toUpperCase().replace(/^(NSE|BSE)[:_]|\.(NS|NSE|BO|BSE)$/g, "");
  const [bad, setBad] = useState(false);
  if (SHARE_LOGOS.has(s) && !bad) return <span className={`share-logo ${className}`}><img src={`/logos/nse/${encodeURIComponent(s.replace("&", "and"))}.png`} alt="" loading="lazy" decoding="async" draggable={false} onError={() => setBad(true)} /></span>;
  const hue = HUES[[...s].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % HUES.length];
  return <span className={`share-logo none ${className}`} style={{ background: `linear-gradient(160deg, color-mix(in srgb, ${hue} 82%, white), ${hue})` }}>{s.replace(/[^A-Z0-9]/g, "").slice(0, 2)}</span>;
}
