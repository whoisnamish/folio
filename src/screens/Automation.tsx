/**
 * Automatic logging on iPhone, two ways, each a Shortcuts automation that sends to Folio:
 *  - Bank SMS: "When I get a message containing <bank>" sends the message text.
 *  - Apple Wallet: "When I tap <card>" sends the amount, merchant and card.
 * Each has its own private key, so setting one up never stops the other. A key is shown once, when made; only a hash of it is kept.
 */
import { Btn, IconBtn } from "../ui/controls.tsx";
import { useState } from "react";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fmtDate } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Sheet, toast, useLoad, useSheetClose, confirmAction } from "../ui/kit.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { handOff } from "../ui/prefs.ts";
import { haptic } from "../ui/haptics.ts";

/** Banks whose texts Folio reads, with a word each of their messages contains. */
const BANKS = [
  { value: "ICICI", label: "ICICI Bank" }, { value: "Axis", label: "Axis Bank" }, { value: "HDFC", label: "HDFC Bank" },
  { value: "SBI", label: "SBI" }, { value: "Kotak", label: "Kotak" }, { value: "American Express", label: "American Express" },
  { value: "SMBC", label: "SMBC (三井住友)" }, { value: "MUFG", label: "MUFG" }, { value: "Mizuho", label: "Mizuho" },
];

interface Attempt { kind: "sms" | "wallet"; ok: boolean; at: string; result?: string; error?: string; got?: Record<string, string> }
interface Status { hasToken: boolean; keys: { sms: boolean; wallet: boolean }; sms: { count: number; last: string | null }; wallet: { count: number; last: string | null }; needsReview: number; last: Attempt | null }

/** The latest time a shortcut reached Folio, and what happened, so a failed tap isn't a mystery. */
function LastAttempt({ a }: { a: Attempt }) {
  const when = new Date(a.at).toLocaleString(undefined, { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
  const empty = a.got ? Object.entries(a.got).filter(([, v]) => v !== "filled").map(([k]) => k) : [];
  return (
    <div className={`au-last ${a.ok ? "" : "bad"}`} role="status">
      <b>Last {a.kind === "sms" ? "bank text" : "Wallet tap"} · {when}</b>
      <small>{a.ok ? (a.result === "added" ? "Added to Folio." : a.result === "duplicate" ? "Already in Folio, skipped." : "Arrived, but it wasn't a purchase.")
        : `Not added: ${a.error}${empty.length ? ` The shortcut sent no ${empty.join(", ")}.` : ""}`}</small>
    </div>
  );
}

export function AutomationSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  return <Sheet closeRef={sheet.ref} title="Automation" onClose={onClose} cancelLabel="Done">{(close) => <Automation onDone={close} />}</Sheet>;
}

/** The two automations as tiles; tapping one opens its setup in place. */
export function Automation({ onDone }: { onDone?: () => void }) {
  const { version, go, user, setUser, refresh } = useApp();
  const { data } = useLoad(() => api<Status>("/automation"), [version]);
  const [open, setOpen] = useState<"sms" | "wallet" | null>(null);
  const [tokens, setTokens] = useState({ sms: "", wallet: "" });
  if (open) return <Setup kind={open} token={tokens[open]} setToken={(t) => setTokens({ ...tokens, [open]: t })} hasToken={!!(tokens[open] || data?.keys?.[open])} onBack={() => setOpen(null)} />;
  const state = (k: "sms" | "wallet", s?: { count: number; last: string | null }) => !s ? "" : s.count ? `Active · last ${fmtDate(s.last!.slice(0, 10), { day: "numeric", month: "short" })}` : data?.keys?.[k] ? "Not used yet" : "Not set up";
  return (
    <div className="au">
      <div className="au-review">
        <span><b>{data?.needsReview ? `${data.needsReview} waiting` : "Nothing waiting"}</b><small>Transactions that need a check</small></span>
        <Btn className="btn small" disabled={!data?.needsReview} onClick={() => { handOff("type", "review"); onDone?.(); go("activity"); }}>Review</Btn>
      </div>
      {data?.last && <LastAttempt a={data.last} />}
      <div className="au-tiles">
        <button className="au-tile" onClick={() => setOpen("sms")}>
          <span className="au-ic" style={{ ["--tint" as any]: "var(--s1)" }}><Icon name="chat" /></span>
          {data?.sms.count ? <span className="au-ok" aria-label="Active"><Icon name="check" /></span> : <span className="au-go" aria-hidden="true"><Icon name="chevron" /></span>}
          <b>Bank SMS</b><small>{state("sms", data?.sms)}</small>
        </button>
        <button className="au-tile" onClick={() => setOpen("wallet")}>
          <span className="au-ic" style={{ ["--tint" as any]: "var(--s2)" }}><Icon name="wallet" /></span>
          {data?.wallet.count ? <span className="au-ok" aria-label="Active"><Icon name="check" /></span> : <span className="au-go" aria-hidden="true"><Icon name="chevron" /></span>}
          <b>Apple Wallet</b><small>{state("wallet", data?.wallet)}</small>
        </button>
      </div>
      <p className="au-foot">Both run on your iPhone through the Shortcuts app. Messages and taps go straight to Folio; nothing else on your phone is read.</p>
      {data?.hasToken && <div className="xp-center"><Btn className="btn plain small" style={{ color: "var(--negative)" }} onClick={async () => {
        if (!(await confirmAction({ title: "Turn off automations?", message: "Your links are deleted, so both automations stop adding transactions. You can make new ones any time.", confirm: "Turn Off", destructive: true }))) return;
        try { await api("/me/ingest-token", { method: "DELETE" }); setUser({ ...user, hasIngestToken: false }); refresh(); toast("Automations turned off"); } catch (e: any) { toast(e.message); }
      }}>Turn off automations</Btn></div>}
    </div>
  );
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
const NAME = { sms: "Folio Bank SMS", wallet: "Folio Apple Wallet" };
/** The signed, ready-made shortcut served from public/shortcuts/, once one has been signed on a Mac. */
const FILE = (kind: "sms" | "wallet") => `/shortcuts/${encodeURIComponent(NAME[kind])}.shortcut`;
function usePreset(kind: "sms" | "wallet") {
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

function Setup({ kind, token, setToken, hasToken, onBack }: { kind: "sms" | "wallet"; token: string; setToken: (t: string) => void; hasToken: boolean; onBack: () => void }) {
  const { user, setUser, accounts } = useApp();
  const [bank, setBank] = useState(BANKS[0].value);
  const cards = accounts.filter((a) => a.kind === "card");
  const [card, setCard] = useState(cards[0] ? String(cards[0].id) : "");
  const chosen = cards.find((c) => String(c.id) === card);
  const bankName = BANKS.find((b) => b.value === bank)?.label ?? bank;
  // The key is the link's last part, so the shortcut needs nothing but this one link.
  const link = token ? `${location.origin}/api/ingest/${kind}/${token}` : "";
  const preset = usePreset(kind);

  async function makeKey(): Promise<string | null> {
    if (hasToken && !(await confirmAction({ title: "Make a new link?", message: `Your ${kind === "sms" ? "Bank SMS" : "Apple Wallet"} shortcut stops working until you give it the new one.`, confirm: "New Link" }))) return null;
    try { const r = await api("/me/ingest-token", { body: { kind } }); setToken(r.token); setUser({ ...user, hasIngestToken: true }); haptic("success"); return r.token; }
    catch (e: any) { toast(e.message); return null; }
  }
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); haptic("light"); toast(`${what} copied`); return true; } catch { toast("Couldn't copy. Press and hold to copy instead."); return false; } };
  /** Copy the link, then open the ready-made shortcut: Shortcuts asks for the link once, while adding it. */
  async function addShortcut() {
    const t = token || (await makeKey());
    if (!t) return;
    await copy(`${location.origin}/api/ingest/${kind}/${t}`, "Your link");
    location.href = preset;
  }

  const trigger = kind === "sms"
    ? <>Shortcuts › Automation › <b>+</b> › <b>Message</b>. Message Contains <b>{bank}</b>, then <b>Run Immediately</b>.</>
    : <>Shortcuts › Automation › <b>+</b> › <b>Transaction</b>. Pick {chosen ? <b>{chosen.name}</b> : "your card"}, then <b>Run Immediately</b>.</>;
  const steps = preset ? [
    { t: "Add the ready-made shortcut", d: <>Tap <b>Add shortcut</b> below, open it in Shortcuts, and paste your link when it asks. Folio has already copied it.</> },
    { t: "Turn the automation on", d: <>{trigger} Add the action <b>Run Shortcut</b> › <b>{NAME[kind]}</b>.</> },
    { t: "Done, nothing else to fill in", d: kind === "sms" ? <>Every {bankName} text is logged as it arrives, quietly, without pop-ups.</> : <>Every Apple Pay tap on {chosen?.name ?? "the card"} is logged as you pay.</> },
  ] : [
    { t: "Start the automation", d: trigger },
    { t: "Send it to Folio", d: kind === "sms"
      ? <>Add <b>Get Contents of URL</b> and paste your link. Under Show More: Method <b>POST</b>, Request Body <b>JSON</b>, one Text field named <b>text</b> set to <b>Shortcut Input</b>.</>
      : <>Add <b>Get Contents of URL</b> and paste your link. Under Show More: Method <b>POST</b>, Request Body <b>JSON</b>, Text fields <b>amount</b>, <b>merchant</b> and <b>card</b> set to the Shortcut Input's Amount, Merchant and Card.</> },
    { t: "Done, nothing else to fill in", d: kind === "sms" ? <>Every {bankName} text is logged as it arrives, quietly, without pop-ups.</> : <>Every Apple Pay tap is logged as you pay, dated in your time zone.</> },
  ];

  return (
    <div className="au">
      <div className="au-head">
        <IconBtn icon="back" label="Back" onClick={onBack} />
        <h2>{kind === "sms" ? "Bank SMS" : "Apple Wallet"}</h2>
      </div>
      <p className="au-lead">{kind === "sms" ? "Log every bank text as it arrives." : "Log every Apple Pay tap as you pay."}</p>

      {kind === "sms"
        ? <div className="au-pick"><span>Bank</span><PillSelect label="Bank" chevron="updown" value={bank} onChange={setBank} options={BANKS} /></div>
        : cards.length > 0 && <div className="au-pick"><span>Card</span><PillSelect label="Card" chevron="updown" value={card} onChange={setCard} options={cards.map((c) => ({ value: String(c.id), label: `${c.name}${c.last4 ? ` ••${c.last4}` : ""}` }))} /></div>}

      <ol className="au-steps">
        {steps.map((s, i) => <li key={i}><span className="au-n">{i + 1}</span><div><b>{s.t}</b><p>{s.d}</p></div></li>)}
      </ol>

      {preset ? (
        <Btn className="btn primary block au-open" onClick={addShortcut}>Add shortcut</Btn>
      ) : link ? (
        <button className="au-copy" onClick={() => copy(link, "Your link")}><span><small>Your link · tap to copy</small><code>{link.replace(/^https?:\/\//, "")}</code></span><Icon name="copy" /></button>
      ) : (
        <Btn className="btn primary block au-open" onClick={async () => { const t = await makeKey(); if (t) copy(`${location.origin}/api/ingest/${kind}/${t}`, "Your link"); }}>{hasToken ? "Make a new link" : "Make your link"}</Btn>
      )}
      {link && !preset && <p className="au-note">Your link is private: anyone with it can add transactions to your Folio. It's shown only now, so paste it into the shortcut.</p>}
      <p className="au-foot">{kind === "sms"
        ? "Use either bank texts or Apple Wallet for a card, not both, or each purchase is counted twice."
        : "No Transaction in the list? Apple offers it only for some cards and countries, so use Bank SMS instead. And use either Apple Wallet or bank texts for a card, not both, or each purchase is counted twice."}</p>
    </div>
  );
}
