/** The month's budget as a watch face: a tick for each day, gold up to today, and a gold hand that has gone as far round as the money has. */
import { useLayoutEffect, useRef, type ReactNode } from "react";
import { reducedMotion } from "./spring.ts";

const S = 340, C = S / 2, TAU = Math.PI * 2;
const at = (r: number, u: number): [number, number] => [C + r * Math.sin(u), C - r * Math.cos(u)];
const GOLD = ["#ffe7ab", "#b58a3e", "#ffe7ab", "#a67c33", "#f6d892"];

/** The face never moves, so it's drawn once: engraved lines, then the ticks. */
function face(ctx: CanvasRenderingContext2D, days: number, today: number) {
  const bg = ctx.createRadialGradient(C, C, 0, C, C, C); bg.addColorStop(0, "#1a1d22"); bg.addColorStop(0.72, "#0d1014"); bg.addColorStop(1, "#07090c");
  ctx.fillStyle = bg; ctx.beginPath(); ctx.arc(C, C, C - 5, 0, TAU); ctx.fill();
  ctx.lineWidth = 0.6; ctx.strokeStyle = "rgb(255 255 255 / 0.13)"; ctx.beginPath();
  for (let i = 0; i < 26; i++) for (let j = 0; j <= 480; j++) { const u = (j / 480) * TAU, p = at(74 + i * 1.9 + 4.2 * Math.sin(24 * u + i * 0.55) * (1 - i / 40), u); j ? ctx.lineTo(...p) : ctx.moveTo(...p); }
  ctx.stroke();
  const mid = ctx.createRadialGradient(C, C, 58, C, C, 98); mid.addColorStop(0, "#0f1216"); mid.addColorStop(1, "rgb(15 18 22 / 0)");
  ctx.fillStyle = mid; ctx.beginPath(); ctx.arc(C, C, 98, 0, TAU); ctx.fill();
  for (let i = 0; i < days * 4; i++) {
    const u = (i / (days * 4)) * TAU, day = i % 4 === 0, on = i / 4 < today;
    ctx.lineWidth = day ? 1.5 : 0.8; ctx.strokeStyle = on ? `rgb(233 201 135 / ${day ? 1 : 0.5})` : `rgb(255 255 255 / ${day ? 0.45 : 0.2})`;
    ctx.beginPath(); ctx.moveTo(...at(day ? 147 : 151, u)); ctx.lineTo(...at(158, u)); ctx.stroke();
  }
  ctx.lineWidth = 3; ctx.strokeStyle = "rgb(255 255 255 / 0.1)"; ctx.beginPath(); ctx.arc(C, C, 134, 0, TAU); ctx.stroke();
}
function hand(ctx: CanvasRenderingContext2D, used: number, over: boolean) {
  const end = Math.max(0.004, Math.min(1, used)) * TAU, g = ctx.createLinearGradient(30, 30, S - 30, S - 30);
  GOLD.forEach((c, i) => g.addColorStop(i / 4, c));
  ctx.lineWidth = 3; ctx.lineCap = "round"; ctx.strokeStyle = over ? "#ff6b61" : g;
  ctx.beginPath(); ctx.arc(C, C, 134, -TAU / 4, end - TAU / 4); ctx.stroke();
  const [x, y] = at(134, end);
  ctx.fillStyle = "#0b0e12"; ctx.beginPath(); ctx.arc(x, y, 8, 0, TAU); ctx.fill();
  ctx.fillStyle = over ? "#ff8a80" : "#ffe7ab"; ctx.beginPath(); ctx.arc(x, y, 5.4, 0, TAU); ctx.fill();
}
const start = (c: HTMLCanvasElement) => { const d = Math.min(3, devicePixelRatio || 1); c.width = c.height = S * d; const ctx = c.getContext("2d")!; ctx.scale(d, d); return ctx; };

export function Dial({ days, today, used, over, label, children }: { days: number; today: number; /** 0 to 1; null without a budget. */ used: number | null; over: boolean; label: string; children: ReactNode }) {
  const a = useRef<HTMLCanvasElement>(null), b = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => { face(start(a.current!), days, today); }, [days, today]);
  useLayoutEffect(() => {
    const el = b.current!, ctx = start(el);
    if (used == null) return;
    hand(ctx, used, over);
    if (!reducedMotion()) el.animate?.([{ transform: "rotate(-38deg)", opacity: 0 }, { transform: "rotate(0)", opacity: 1 }], { duration: 620, easing: "cubic-bezier(0.22, 1, 0.36, 1)" });
  }, [used, over]);
  return <div className="dial" role="img" aria-label={label}><canvas ref={a} aria-hidden="true" /><canvas ref={b} aria-hidden="true" /><div className="dial-in" aria-hidden="true">{children}</div></div>;
}
