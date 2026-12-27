/** Signing up, signing in and choosing a new password: Google first, email instead. */
import { useEffect, useState, type ReactNode } from "react";
import { api, type User } from "../../api.ts";
import { CURRENCIES } from "../../../shared/money.ts";
import { Btn, TextInput } from "../../ui/controls.tsx";
import { haptic } from "../../ui/haptics.ts";
import { Icon } from "../../ui/Icon.tsx";
import { PillSelect } from "../../ui/Pills.tsx";
import { Cap, Foot } from "./parts.tsx";

const ERRORS: Record<string, string> = {
  "google-off": "Google sign-in isn't switched on for this Folio yet. Use email for now.",
  "google-cancelled": "Google sign-in was cancelled.",
  "google-state": "That sign-in took too long. Try again.",
  "google-unverified": "That Google account's email isn't verified.",
  "google-password": "This email already has a password. Sign in with that instead.",
  "google-failed": "Couldn't finish signing in with Google. Try again.",
};
/** Google's "G", in its own colours (Google's sign-in branding guidelines). */
const GoogleG = () => (
  <svg width="18" height="18" viewBox="0 0 48 48" aria-hidden="true">
    <path fill="#EA4335" d="M24 9.5c3.54 0 6.71 1.22 9.21 3.6l6.85-6.85C35.9 2.38 30.47 0 24 0 14.62 0 6.51 5.38 2.56 13.22l7.98 6.19C12.43 13.72 17.74 9.5 24 9.5z" />
    <path fill="#4285F4" d="M46.98 24.55c0-1.57-.15-3.09-.38-4.55H24v9.02h12.94c-.58 2.96-2.26 5.48-4.78 7.18l7.73 6c4.51-4.18 7.09-10.36 7.09-17.65z" />
    <path fill="#FBBC05" d="M10.53 28.59c-.48-1.45-.76-2.99-.76-4.59s.27-3.14.76-4.59l-7.98-6.19C.92 16.46 0 20.12 0 24c0 3.88.92 7.54 2.56 10.78l7.97-6.19z" />
    <path fill="#34A853" d="M24 48c6.48 0 11.93-2.13 15.89-5.81l-7.73-6c-2.15 1.45-4.92 2.3-8.16 2.3-6.26 0-11.57-4.22-13.47-9.91l-7.98 6.19C6.51 42.62 14.62 48 24 48z" />
  </svg>
);

const params = () => new URLSearchParams(location.hash.split("?")[1] ?? "");
export type Mode = "register" | "login";

export function SignIn({ mode, setMode, currency, setCurrency, scene, onDone }: { mode: Mode; setMode: (m: Mode) => void; currency: string; setCurrency: (c: string) => void; /** What is shown until they choose email. */ scene: ReactNode; onDone: (u: User) => void }) {
  const [email, setEmail] = useState(mode === "login");
  const [google, setGoogle] = useState(false), [canReset, setCanReset] = useState(false);
  const [f, setF] = useState({ name: "", email: "", password: "" });
  const [error, setError] = useState(ERRORS[params().get("error") ?? ""] ?? "");
  const [busy, setBusy] = useState(false), [done, setDone] = useState(false);
  // "forgot" asks for the email; the link in that email opens here with #reset?token=…
  const token = location.hash.startsWith("#reset") ? params().get("token") : null;
  const [forgot, setForgot] = useState<"" | "ask" | "sent">("");
  useEffect(() => { api("/auth/providers").then((r) => { setGoogle(!!r.google); setCanReset(!!r.passwordReset); }).catch(() => {}); }, []);
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const send = (what: () => Promise<any>, then: (r: any) => void) => async (e: React.FormEvent) => {
    e.preventDefault(); if (busy) return; setBusy(true); setError("");
    try { const r = await what(); haptic("success"); then(r); } catch (err: any) { haptic("error"); setError(err.message); setBusy(false); }
  };
  const isIn = (r: { user: User }) => {
    try { localStorage.setItem("folio-has-account", "1"); } catch { /* storage off */ }
    (document.activeElement as HTMLElement | null)?.blur?.(); setDone(true); setTimeout(() => onDone(r.user), 800);
  };
  const problem = error && <p className="wl-error" role="alert">{error}</p>;
  const ok = <span role="status" className="wl-in"><Icon name="check" />You're in</span>;

  if (token) return <>
    <div className="wl-form-top"><Cap title="Choose a new password" line="At least 10 characters. Every device signed in to Folio will be signed out." /></div>
    <form className="wl-form" id="wl-reset" onSubmit={send(() => api("/auth/reset", { body: { token, password: f.password } }), (r) => { history.replaceState(null, "", "#home"); isIn(r); })}>
      <TextInput type="password" value={f.password} onChange={set("password")} placeholder="New password (10+ characters)" aria-label="New password" autoComplete="new-password" minLength={10} maxLength={256} required autoFocus />
    </form>{problem}<div className="wl-gap" />
    <Foot><Btn className="btn primary block" form="wl-reset" type="submit" disabled={busy && !done}>{done ? ok : busy ? "One moment…" : "Save and sign in"}</Btn>
      <button type="button" className="wl-link" onClick={() => { history.replaceState(null, "", "#signup"); location.reload(); }}>Back to sign in</button></Foot>
  </>;

  if (forgot) return <>
    <div className="wl-form-top"><Cap title={forgot === "sent" ? "Check your email" : "Reset your password"} line={forgot === "sent" ? `If ${f.email} has a Folio account, a link to choose a new password is on its way. It works for 30 minutes.` : "Enter the email you signed up with and we'll send you a link."} /></div>
    {forgot === "ask" && <form className="wl-form" id="wl-forgot" onSubmit={send(() => api("/auth/forgot", { body: { email: f.email } }), () => { setForgot("sent"); setBusy(false); })}>
      <TextInput type="email" value={f.email} onChange={set("email")} placeholder="Email" aria-label="Email" autoComplete="email" required autoFocus />
    </form>}{problem}<div className="wl-gap" />
    <Foot>{forgot === "ask" && <Btn className="btn primary block" form="wl-forgot" type="submit" disabled={busy}>{busy ? "Sending…" : "Send reset link"}</Btn>}
      <button type="button" className="wl-link" onClick={() => { setForgot(""); setError(""); }}>Back to sign in</button></Foot>
  </>;

  const other = <button type="button" className="wl-link" onClick={() => { setMode(mode === "register" ? "login" : "register"); setEmail(true); setError(""); }}>{mode === "register" ? "Already have an account? Sign in" : "New to Folio? Create an account"}</button>;
  if (!email) return <>
    {scene}
    <Cap title="Locked, and only yours" line="Sign in to keep it on every device." />{problem}
    <Foot>
      {google && <Btn className="btn primary block" onClick={() => { location.href = `/api/auth/google?currency=${encodeURIComponent(currency)}`; }}><GoogleG />Continue with Google</Btn>}
      <Btn key="email" className={`btn block ${google ? "" : "primary"}`} onClick={() => setEmail(true)}>{google ? "Use email" : "Continue with email"}</Btn>
      {other}
      <p className="wl-fine">Folio never asks for your bank password.</p>
    </Foot>
  </>;
  return <>
    <div className="wl-form-top"><Cap title={mode === "register" ? "Make it yours" : "Welcome back"} line={mode === "register" ? "So what you picked is here tomorrow." : "Sign in to pick up where you left off."} /></div>
    <form className="wl-form" id="wl-auth" onSubmit={send(() => api(`/auth/${mode}`, { body: { ...f, baseCurrency: currency } }), isIn)}>
      {mode === "register" && <TextInput value={f.name} onChange={set("name")} placeholder="Your name" aria-label="Your name" autoComplete="name" required />}
      <TextInput type="email" value={f.email} onChange={set("email")} placeholder="Email" aria-label="Email" autoComplete="email" required />
      <TextInput type="password" value={f.password} onChange={set("password")} placeholder={mode === "register" ? "Password (10+ characters)" : "Password"} aria-label="Password" autoComplete={mode === "register" ? "new-password" : "current-password"} minLength={mode === "register" ? 10 : undefined} required />
      {mode === "register" && <div className="wl-chips"><PillSelect icon="globe" label="Main currency" value={currency} onChange={setCurrency} options={CURRENCIES.map((c) => ({ value: c, label: c }))} /></div>}
    </form>{problem}<div className="wl-gap" />
    <Foot>
      <Btn key="send" className="btn primary block" type="submit" form="wl-auth" disabled={busy && !done}>{done ? ok : busy ? "One moment…" : mode === "register" ? "Create account" : "Sign in"}</Btn>
      {google && <Btn className="btn block" onClick={() => { location.href = `/api/auth/google?currency=${encodeURIComponent(currency)}`; }}><GoogleG />Continue with Google</Btn>}
      {mode === "login" && canReset && <button type="button" className="wl-link" onClick={() => { setForgot("ask"); setError(""); }}>Forgot your password?</button>}
      {other}
    </Foot>
  </>;
}
