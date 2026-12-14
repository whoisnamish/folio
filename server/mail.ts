/**
 * Sending email (password reset links) through Resend's HTTP API.
 * Production needs RESEND_API_KEY and MAIL_FROM (an address on a domain verified in Resend, e.g.
 * "Folio <hello@yourdomain.com>"). Locally, without them, the message is printed to the server log
 * so the flow can be tried (FOLIO_MAIL=log does the same on a production build, for the UI tests).
 * The API tests swap the sender with setMailer.
 */
export interface Mail { to: string; subject: string; text: string; html: string }
type Sender = (m: Mail) => Promise<void>;

const PROD = process.env.NODE_ENV === "production" || !!process.env.VERCEL;

async function resend(m: Mail) {
  const res = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: { Authorization: `Bearer ${process.env.RESEND_API_KEY}`, "Content-Type": "application/json" },
    body: JSON.stringify({ from: process.env.MAIL_FROM, to: [m.to], subject: m.subject, text: m.text, html: m.html }),
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`Email service answered ${res.status}`);
}
async function toLog(m: Mail) { console.log(`\n[mail] to ${m.to}: ${m.subject}\n${m.text}\n`); }

let override: Sender | null = null;
export const setMailer = (fn: Sender | null) => { override = fn; };
/** Whether email can be sent here: configured in production, always locally (it goes to the log). */
export const mailEnabled = () => !!override || (!!process.env.RESEND_API_KEY && !!process.env.MAIL_FROM) || !PROD || process.env.FOLIO_MAIL === "log";
export async function sendMail(m: Mail) {
  if (override) return override(m);
  if (process.env.RESEND_API_KEY && process.env.MAIL_FROM) return resend(m);
  if (!PROD || process.env.FOLIO_MAIL === "log") return toLog(m);
  throw new Error("Email isn't set up on this server.");
}

/**
 * The app's own address, for links in emails. Never taken from the request: a forged Host header
 * would otherwise send someone's reset token to another site.
 */
export function appUrl() {
  const set = process.env.APP_URL?.replace(/\/+$/, "");
  if (set) return set;
  if (process.env.VERCEL_PROJECT_PRODUCTION_URL) return `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL}`;
  return `http://localhost:${process.env.PORT ?? 8787}`;
}
