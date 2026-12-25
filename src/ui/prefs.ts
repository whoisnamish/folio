import { useEffect, useState } from "react";

/** A small per-device preference (localStorage) that every component using it sees change at once. */
export function usePref<T extends string>(key: string, fallback: T): [T, (v: T) => void] {
  const read = () => { try { return (localStorage.getItem(key) as T) ?? fallback; } catch { return fallback; } };
  const [v, setV] = useState<T>(read);
  useEffect(() => {
    const f = (e: Event) => { if ((e as CustomEvent).detail === key) setV(read()); };
    window.addEventListener("folio:pref", f); return () => window.removeEventListener("folio:pref", f);
  }, [key]);
  return [v, (nv: T) => { try { localStorage.setItem(key, nv); } catch { /* private mode */ } setV(nv); window.dispatchEvent(new CustomEvent("folio:pref", { detail: key })); }];
}

/** Amounts hidden behind the eye toggle (shared by Home, Cards and the dashboard). */
export const useHideAmounts = () => {
  const [v, set] = usePref<"0" | "1">("folio-hide", "0");
  return [v === "1", (on: boolean) => set(on ? "1" : "0")] as const;
};

/** One-shot values passed to the next screen (a search, an account filter, a card to show). */
const handoff = new Map<string, string>();
export function handOff(key: string, value: string) { handoff.set(key, value); window.dispatchEvent(new Event("folio:handoff")); }
export function takeHandoff(key: string): string | null { const v = handoff.get(key) ?? null; handoff.delete(key); return v; }

export type ThemePref = "system" | "light" | "dark";
const darkQuery = () => window.matchMedia?.("(prefers-color-scheme: dark)");
/** Puts the chosen theme on <html> (index.html does the same before first paint). */
export function applyTheme(pref: ThemePref) {
  const root = document.documentElement;
  const dark = pref === "dark" || (pref === "system" && !!darkQuery()?.matches);
  // Always the resolved theme (System included), so components keyed on data-theme follow it too.
  root.dataset.theme = dark ? "dark" : "light";
  document.querySelectorAll('meta[name="theme-color"]').forEach((m) => m.setAttribute("content", dark ? "#03070f" : "#3b72a6"));
}
/** The theme choice (System, Light, Dark) and what it resolves to right now. */
export function useTheme() {
  const [pref, setPref] = usePref<ThemePref>("folio-theme", "system");
  const [sysDark, setSysDark] = useState(() => !!darkQuery()?.matches);
  useEffect(() => {
    const q = darkQuery(); if (!q) return;
    const f = () => setSysDark(q.matches);
    q.addEventListener("change", f); return () => q.removeEventListener("change", f);
  }, []);
  useEffect(() => { applyTheme(pref); }, [pref, sysDark]);
  const resolved: "light" | "dark" = pref === "system" ? (sysDark ? "dark" : "light") : pref;
  return { pref, setPref, resolved };
}

/** Whether the app is showing its dark look right now, whoever chose it. */
export function useDark() {
  const read = () => document.documentElement.dataset.theme === "dark" || (!document.documentElement.dataset.theme && matchMedia("(prefers-color-scheme: dark)").matches);
  const [dark, setDark] = useState(read);
  useEffect(() => { const f = () => setDark(read()), mq = matchMedia("(prefers-color-scheme: dark)"); addEventListener("folio:theme", f); mq.addEventListener("change", f); return () => { removeEventListener("folio:theme", f); mq.removeEventListener("change", f); }; }, []);
  return dark;
}
