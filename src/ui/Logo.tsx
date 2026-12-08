import { useId } from "react";

/**
 * Folio mark: a starburst of eight rounded rays, two of them bent into zigzags (an "N" folded in at
 * top-left and bottom-right), set white on a warm-to-cool gradient tile.
 */
export const GLYPH_PATHS = [
  "M18.9 19.8L39.9 42.4L50 29.8V5.5", // top-left zigzag joining the top ray
  "M81.1 80.2L60.1 57.6L50 70.2V94.5", // bottom-right zigzag joining the bottom ray
  "M60.9 34.5L82.8 17.7", // top-right
  "M63.9 50H97", // right
  "M3 50H36.6", // left
  "M17.7 81.5L39.9 63.4", // bottom-left
];

/** The glyph alone (white by default), in a 100 × 100 box. */
export function Glyph({ color = "#fff", width = 7 }: { color?: string; width?: number }) {
  return (
    <g fill="none" stroke={color} strokeWidth={width} strokeLinecap="round" strokeLinejoin="round">
      {GLYPH_PATHS.map((d) => <path key={d} d={d} />)}
    </g>
  );
}

/** The gradient tile behind the glyph: orange top-left into rose, cooling to blue at the bottom. */
function Tile({ id }: { id: string }) {
  return (
    <>
      <defs>
        <radialGradient id={`${id}a`} cx="0.15" cy="0.1" r="0.9"><stop offset="0" stopColor="#ff9a3c" /><stop offset="0.55" stopColor="#f0745a" stopOpacity=".9" /><stop offset="1" stopColor="#f0745a" stopOpacity="0" /></radialGradient>
        <radialGradient id={`${id}b`} cx="0.75" cy="1" r="0.8"><stop offset="0" stopColor="#7fa7d8" /><stop offset="0.6" stopColor="#a68fc0" stopOpacity=".7" /><stop offset="1" stopColor="#a68fc0" stopOpacity="0" /></radialGradient>
        <linearGradient id={`${id}c`} x1="0" y1="0" x2="0.4" y2="1"><stop offset="0" stopColor="#ff8a3d" /><stop offset="0.5" stopColor="#e97a7a" /><stop offset="1" stopColor="#8fb0dc" /></linearGradient>
      </defs>
      <rect x="0" y="0" width="100" height="100" rx="24" fill={`url(#${id}c)`} />
      <rect x="0" y="0" width="100" height="100" rx="24" fill={`url(#${id}b)`} />
      <rect x="0" y="0" width="100" height="100" rx="24" fill={`url(#${id}a)`} />
    </>
  );
}

/** App mark. `mono` draws just the glyph in the current colour (on cards, small places). */
export function LogoMark({ size = 28, mono = false }: { size?: number; mono?: boolean }) {
  const id = useId();
  if (mono) return <svg width={size} height={size} viewBox="-4 -4 108 108" role="img" aria-label="Folio"><Glyph color="currentColor" width={8} /></svg>;
  return (
    <svg width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Folio">
      <Tile id={id} />
      <g transform="translate(19 19) scale(.62)"><Glyph width={10} /></g>
    </svg>
  );
}

export function AppIcon({ size = 76 }: { size?: number }) {
  return <LogoMark size={size} />;
}

/** Loading mark: the tile with its rays drawing in, one after another, on a slow loop. */
export function LogoLoader({ size = 64 }: { size?: number }) {
  const id = useId();
  return (
    <svg className="logo-loader" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="Loading Folio">
      <Tile id={id} />
      <g transform="translate(19 19) scale(.62)" fill="none" stroke="#fff" strokeWidth={10} strokeLinecap="round" strokeLinejoin="round">
        {GLYPH_PATHS.map((d, i) => <path key={d} d={d} pathLength={1} className="ray" style={{ animationDelay: `${i * 160}ms` }} />)}
      </g>
    </svg>
  );
}
