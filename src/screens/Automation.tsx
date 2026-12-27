/**
 * Automatic logging on iPhone, two ways, each a Shortcuts automation that sends to Folio:
 *  - Bank texts: "When I get a message containing <bank>" sends the message text.
 *  - Apple Pay: "When I tap <card>" sends the amount, merchant and card.
 * Each has its own private key, so setting one up never stops the other. A key is shown once, when made; only a hash of it is kept.
 * The page itself is in SettingsPages.tsx; this is what other screens share.
 */
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { Btn } from "../ui/controls.tsx";
import { Icon } from "../ui/Icon.tsx";
import { useLoad } from "../ui/kit.tsx";
import { handOff } from "../ui/prefs.ts";

/** Banks whose texts Folio reads, with a word each of their messages contains. */
export const BANKS = [
  { value: "ICICI", label: "ICICI Bank" }, { value: "Axis", label: "Axis Bank" }, { value: "HDFC", label: "HDFC Bank" },
  { value: "SBI", label: "SBI" }, { value: "Kotak", label: "Kotak" }, { value: "American Express", label: "American Express" },
  { value: "SMBC", label: "SMBC (三井住友)" }, { value: "MUFG", label: "MUFG" }, { value: "Mizuho", label: "Mizuho" },
];

export interface Attempt { kind: "sms" | "wallet"; ok: boolean; at: string; result?: string; error?: string; got?: Record<string, string> }
export interface Source { count: number; last: string | null; latest: { merchant: string; amountMinor: number; currency: string; at: string } | null }
export interface Status { hasToken: boolean; keys: { sms: boolean; wallet: boolean }; sms: Source; wallet: Source; month: number; shops: string[]; needsReview: number; last: Attempt | null }

/** Setting it up lives in Settings; from anywhere else this takes you there. */
export function AutomationLink({ onGo }: { onGo: () => void }) {
  const { go } = useApp();
  return <div className="au-go"><p>Folio can write payments down by itself, from Apple Pay and from your bank's texts.</p><Btn className="btn small" onClick={() => { handOff("settings", "automation"); onGo(); go("settings"); }}><Icon name="bolt" />Open Automation</Btn></div>;
}

/**
 * Ready-made shortcuts, shared from Shortcuts as iCloud links (Share › Copy iCloud Link). Each asks
 * one import question, "Your Folio link", which is on the clipboard when the button opens it.
 * Until they're set, the steps say how to build the same two actions by hand.
 */
const ICLOUD: Record<"sms" | "wallet", string> = {
  sms: (import.meta as any).env?.VITE_SHORTCUT_SMS ?? "",
  wallet: (import.meta as any).env?.VITE_SHORTCUT_WALLET ?? "",
};
export const NAME = { sms: "Folio Bank SMS", wallet: "Folio Apple Wallet" };
/** The signed, ready-made shortcut served from public/shortcuts/, once one has been signed on a Mac. */
const FILE = (kind: "sms" | "wallet") => `/shortcuts/${encodeURIComponent(NAME[kind])}.shortcut`;
export function usePreset(kind: "sms" | "wallet") {
  const { data } = useLoad(async () => {
    if (ICLOUD[kind]) return ICLOUD[kind];
    try {
      // A missing file falls through to the app's own page, so check it's really a shortcut.
      const r = await fetch(FILE(kind), { method: "HEAD", cache: "no-store" });
      return r.ok && !(r.headers.get("content-type") ?? "").includes("text/html") ? FILE(kind) : "";
    } catch { return ""; }
  }, [kind]);
  return data ?? "";
}
