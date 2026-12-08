/**
 * The user's own cards, traced as vectors from the banks' published card images
 * (axis.bank.in, icici.bank.in) so they stay sharp at any size. Layout, colours and marks follow the
 * originals; the cardholder name on the Axis card is the account holder's own.
 */
import { useId } from "react";

export const ART_THEMES = ["icici-student", "axis-privilege"] as const;
export const isArtTheme = (t: string) => (ART_THEMES as readonly string[]).includes(t);

/** EMV contact chip. */
export function Chip({ x = 0, y = 0, w = 124, h = 92 }: { x?: number; y?: number; w?: number; h?: number }) {
  const id = useId();
  const sx = w / 124, sy = h / 92;
  return (
    <g transform={`translate(${x} ${y}) scale(${sx} ${sy})`}>
      <defs>
        <linearGradient id={`${id}g`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor="#fbeaa6" /><stop offset="0.35" stopColor="#e4c463" /><stop offset="0.62" stopColor="#c99d33" /><stop offset="1" stopColor="#f2d27a" />
        </linearGradient>
      </defs>
      <rect width="124" height="92" rx="14" fill={`url(#${id}g)`} />
      <g fill="none" stroke="#9a7420" strokeOpacity=".55" strokeWidth="2.2" strokeLinejoin="round">
        <path d="M0 30h34q8 0 12-6l6-10q3-5 10-5h0M124 30h-34q-8 0-12-6l-6-10q-3-5-10-5" />
        <path d="M0 62h34q8 0 12 6l6 10q3 5 10 5M124 62h-34q-8 0-12 6l-6 10q-3 5-10 5" />
        <path d="M46 30v32M78 30v32M0 46h46M78 46h46" />
        <rect x="46" y="30" width="32" height="32" rx="6" />
      </g>
    </g>
  );
}

/** Contactless symbol: four arcs. */
function Waves({ x, y, s = 1, color = "#fff" }: { x: number; y: number; s?: number; color?: string }) {
  return (
    <g transform={`translate(${x} ${y}) scale(${s})`} fill="none" stroke={color} strokeWidth="5.5" strokeLinecap="round">
      <path d="M4 28q7 12 0 24" /><path d="M18 20q12 20 0 40" /><path d="M32 12q17 28 0 56" /><path d="M46 4q22 36 0 72" />
    </g>
  );
}

/** VISA wordmark, set as heavy italic type. */
function Visa({ x, y, size, anchor = "end" }: { x: number; y: number; size: number; anchor?: "end" | "start" }) {
  return <text x={x} y={y} textAnchor={anchor} fontFamily="'Helvetica Neue', Arial, sans-serif" fontWeight="900" fontStyle="italic" fontSize={size} letterSpacing={size * -0.02} fill="#fff">VISA</text>;
}

/** Axis Bank Privilege (Visa): black card, magenta pyramid rising from the lower right. */
function AxisPrivilege({ holder }: { holder?: string }) {
  const id = useId();
  // Traced on a 976 × 616 grid (4× the published image).
  const apex = "756,40", ridgeFoot = "808,616", leftFoot = "318,616", rightExit = "976,236";
  return (
    <svg className="card-art" viewBox="0 0 976 616" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}bg`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#0b0c0d" /><stop offset="1" stopColor="#030404" /></linearGradient>
        <linearGradient id={`${id}lf`} x1="0.7" y1="0" x2="0.1" y2="1"><stop offset="0" stopColor="#b02a66" /><stop offset="0.45" stopColor="#9c1857" /><stop offset="1" stopColor="#82104a" /></linearGradient>
        <linearGradient id={`${id}rf`} x1="0" y1="0" x2="1" y2="1"><stop offset="0" stopColor="#520120" /><stop offset="0.55" stopColor="#6f0b34" /><stop offset="1" stopColor="#a85579" /></linearGradient>
        <clipPath id={`${id}l`}><polygon points={`${apex} ${ridgeFoot} ${leftFoot}`} /></clipPath>
        <clipPath id={`${id}r`}><polygon points={`${apex} ${rightExit} 976,616 ${ridgeFoot}`} /></clipPath>
      </defs>
      <rect width="976" height="616" fill={`url(#${id}bg)`} />
      {/* left (lit) face with its ribs */}
      <polygon points={`${apex} ${ridgeFoot} ${leftFoot}`} fill={`url(#${id}lf)`} />
      <g clipPath={`url(#${id}l)`} stroke="#3a0418" strokeOpacity=".55" strokeWidth="2">
        {Array.from({ length: 14 }, (_, i) => <line key={i} x1={756 - i * 34} y1={40 + i * 46} x2={756 - i * 34 + 300} y2={40 + i * 46 + 560} />)}
        {[700, 650, 610].map((x) => <line key={x} x1={x + 50} y1="100" x2={x} y2="616" strokeOpacity=".35" />)}
      </g>
      {/* right (shaded) face */}
      <polygon points={`${apex} ${rightExit} 976,616 ${ridgeFoot}`} fill={`url(#${id}rf)`} />
      <g clipPath={`url(#${id}r)`} stroke="#2a0010" strokeOpacity=".5" strokeWidth="2">
        {Array.from({ length: 16 }, (_, i) => <line key={i} x1={760} y1={90 + i * 34} x2={976} y2={-60 + i * 34 + 200} />)}
        <line x1="800" y1="110" x2="870" y2="616" strokeOpacity=".4" />
      </g>
      <line x1="756" y1="40" x2="808" y2="616" stroke="#c45a86" strokeOpacity=".35" strokeWidth="2" />
      {/* Axis Bank mark and wordmark */}
      <g fill="#fff">
        <path d="M36 108 L75 38 L89 63 L62 108 Z" />
        <path d="M70 108 L88 80 L104 108 Z" />
        <text x="118" y="82" fontFamily="'Helvetica Neue', Arial, sans-serif" fontWeight="700" fontSize="35" letterSpacing="1.5">AXIS BANK</text>
        <text x="942" y="82" textAnchor="end" fontFamily="'Helvetica Neue', Arial, sans-serif" fontWeight="800" fontStyle="italic" fontSize="31" letterSpacing="0.5">PRIVILEGE</text>
      </g>
      <Chip x={108} y={210} w={124} h={92} />
      <Waves x={872} y={160} s={1.12} />
      <text transform="translate(58 584) rotate(-90)" fontFamily="'Helvetica Neue', Arial, sans-serif" fontSize="21" fill="#9a9a9a">Credit Card</text>
      {holder && <text x="96" y="540" fontFamily="'Helvetica Neue', Arial, sans-serif" fontWeight="500" fontSize="28" letterSpacing="3" fill="#e9e9e9">{holder.toUpperCase().slice(0, 22)}</text>}
      <Visa x={944} y={568} size={66} />
    </svg>
  );
}

/** ICICI Bank Student Forex Prepaid (Visa): deep maroon, an orange planet rising with study icons on its horizon. */
function IciciStudent() {
  const id = useId();
  // Traced on a 686 × 432 grid (2× the published image, card area only).
  return (
    <svg className="card-art" viewBox="0 0 686 432" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
      <defs>
        <radialGradient id={`${id}bg`} cx="0.5" cy="0.85" r="1.05">
          <stop offset="0" stopColor="#a8391b" /><stop offset="0.35" stopColor="#7d2512" /><stop offset="0.7" stopColor="#52180b" /><stop offset="1" stopColor="#2c0d07" />
        </radialGradient>
        <radialGradient id={`${id}planet`} cx="0.5" cy="0.05" r="0.75">
          <stop offset="0" stopColor="#f39a5c" /><stop offset="0.18" stopColor="#ec7f40" /><stop offset="0.45" stopColor="#d85f27" /><stop offset="1" stopColor="#9c3414" />
        </radialGradient>
        <filter id={`${id}glow`} x="-10%" y="-30%" width="120%" height="160%"><feGaussianBlur stdDeviation="9" /></filter>
      </defs>
      <rect width="686" height="432" fill={`url(#${id}bg)`} />
      {/* planet with a soft glow and faint orbit bands */}
      <ellipse cx="343" cy="612" rx="478" ry="258" fill="#ff8a45" opacity=".45" filter={`url(#${id}glow)`} />
      <ellipse cx="343" cy="612" rx="470" ry="252" fill={`url(#${id}planet)`} />
      <g fill="none" stroke="#ffb07a" strokeOpacity=".35" strokeWidth="2">
        <ellipse cx="343" cy="622" rx="440" ry="232" /><ellipse cx="343" cy="634" rx="404" ry="212" />
      </g>
      {/* study icons along the horizon */}
      <g fill="none" stroke="#fff" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" opacity=".92" transform="translate(-44 -50) scale(1.16)">
        {/* diploma scroll */}
        <g transform="translate(82 300)"><path d="M6 8q0-8 8-8h30v58q0 8-8 8H8" /><path d="M14 0q-8 0-8 8v6h8" /><path d="M14 16h22M14 26h22M14 36h16" /><circle cx="30" cy="52" r="6" /><path d="M27 58l-2 10 5-3 5 3-2-10" /></g>
        {/* student reading at a desk */}
        <g transform="translate(144 278)"><circle cx="30" cy="12" r="11" /><path d="M20 8q10-9 21 0" /><path d="M8 62q2-26 22-26t22 26" /><path d="M4 62h58" /><path d="M18 50l12 6 14-6v12H18z" /></g>
        {/* globe on a stand */}
        <g transform="translate(212 268)"><circle cx="30" cy="30" r="26" /><ellipse cx="30" cy="30" rx="11" ry="26" /><path d="M4 30h52M8 17h44M8 43h44" /><path d="M-2 22a34 34 0 0 0 54 30" /><path d="M30 60v10M18 74h24" /></g>
        {/* graduation cap on books */}
        <g transform="translate(286 282)"><path d="M2 14l28-12 28 12-28 12z" /><path d="M14 19v10q16 8 32 0V19" /><path d="M58 14v14" /><rect x="8" y="38" width="46" height="10" rx="2" /><rect x="4" y="48" width="52" height="10" rx="2" /><rect x="10" y="58" width="44" height="10" rx="2" /></g>
        {/* school with a flag */}
        <g transform="translate(354 276)"><path d="M4 74V38h64v36" /><path d="M0 40l36-22 36 22" /><path d="M36 18V2l12 4-12 4" /><path d="M28 74V56h16v18" /><path d="M12 48h8v8h-8zM52 48h8v8h-8zM12 62h8v8h-8zM52 62h8v8h-8z" /></g>
        {/* open book */}
        <g transform="translate(432 292)"><path d="M4 8q16-8 32 2 16-10 32-2v50q-16-8-32 2-16-10-32-2z" /><path d="M36 10v50" /><path d="M12 20h16M12 30h16M12 40h16M44 20h16M44 30h16M44 40h16" /></g>
      </g>
      {/* ICICI Bank mark and wordmark */}
      <circle cx="50" cy="50" r="17" fill="#e2541d" />
      <path d="M50 33a17 17 0 0 1 0 34" fill="#b5301a" />
      <g fill="#fff">
        <circle cx="53" cy="40" r="3.4" />
        <path d="M49 46h7l-5 17h-6z" />
        <text x="74" y="56" fontFamily="'Helvetica Neue', Arial, sans-serif" fontWeight="800" fontStyle="italic" fontSize="27" letterSpacing="-0.3">ICICI Bank</text>
        <text x="74" y="77" fontFamily="'Helvetica Neue', Arial, sans-serif" fontWeight="700" fontStyle="italic" fontSize="17.5">Student Forex Prepaid Cards</text>
      </g>
      <Chip x={60} y={164} w={80} h={74} />
      <Waves x={570} y={180} s={0.6} />
      <Visa x={658} y={404} size={50} />
    </svg>
  );
}

export function CardArt({ theme, holder }: { theme: string; holder?: string }) {
  if (theme === "icici-student") return <IciciStudent />;
  if (theme === "axis-privilege") return <AxisPrivilege holder={holder} />;
  return null;
}
