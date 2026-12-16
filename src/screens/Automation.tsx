/**
 * Automatic logging on iPhone, two ways, each a Shortcuts automation that sends to Folio:
 *  - Bank SMS: "When I get a message containing <bank>" sends the message text.
 *  - Apple Wallet: "When I tap <card>" sends the amount, merchant and card.
 * Both use the same private key. It's shown once, when made; only a hash of it is kept.
 */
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

interface Status { hasToken: boolean; sms: { count: number; last: string | null }; wallet: { count: number; last: string | null }; needsReview: number }

export function AutomationSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  return <Sheet closeRef={sheet.ref} title="Automation" onClose={onClose} cancelLabel="Done">{(close) => <Automation onDone={close} />}</Sheet>;
}

/** The two automations as tiles; tapping one opens its setup in place. */
export function Automation({ onDone }: { onDone?: () => void }) {
  const { version, go, user, setUser, refresh } = useApp();
  const { data } = useLoad(() => api<Status>("/automation"), [version]);
  const [open, setOpen] = useState<"sms" | "wallet" | null>(null);
  const [token, setToken] = useState("");
  if (open) return <Setup kind={open} token={token} setToken={setToken} hasToken={!!data?.hasToken} onBack={() => setOpen(null)} />;
  const state = (s?: { count: number; last: string | null }) => !s ? "" : s.count ? `Active · last ${fmtDate(s.last!.slice(0, 10), { day: "numeric", month: "short" })}` : data?.hasToken ? "Not used yet" : "Not set up";
  return (
    <div className="au">
      <div className="au-review">
        <span><b>{data?.needsReview ? `${data.needsReview} waiting` : "Nothing waiting"}</b><small>Transactions that need a check</small></span>
        <button className="btn small" disabled={!data?.needsReview} onClick={() => { handOff("type", "review"); onDone?.(); go("activity"); }}>Review</button>
      </div>
      <div className="au-tiles">
        <button className="au-tile" onClick={() => setOpen("sms")}>
          <span className="au-ic" style={{ ["--tint" as any]: "var(--s1)" }}><Icon name="chat" /></span>
          {data?.sms.count ? <span className="au-ok" aria-label="Active"><Icon name="check" /></span> : <span className="au-go" aria-hidden="true"><Icon name="chevron" /></span>}
          <b>Bank SMS</b><small>{state(data?.sms)}</small>
        </button>
        <button className="au-tile" onClick={() => setOpen("wallet")}>
          <span className="au-ic" style={{ ["--tint" as any]: "var(--s2)" }}><Icon name="wallet" /></span>
          {data?.wallet.count ? <span className="au-ok" aria-label="Active"><Icon name="check" /></span> : <span className="au-go" aria-hidden="true"><Icon name="chevron" /></span>}
          <b>Apple Wallet</b><small>{state(data?.wallet)}</small>
        </button>
      </div>
      <p className="au-foot">Both run on your iPhone through the Shortcuts app. Messages and taps go straight to Folio; nothing else on your phone is read.</p>
      {data?.hasToken && <div className="xp-center"><button className="btn plain small" style={{ color: "var(--negative)" }} onClick={async () => {
        if (!(await confirmAction({ title: "Turn off automations?", message: "Your key is deleted, so both automations stop adding transactions. You can make a new key any time.", confirm: "Turn Off", destructive: true }))) return;
        try { await api("/me/ingest-token", { method: "DELETE" }); setUser({ ...user, hasIngestToken: false }); refresh(); toast("Automations turned off"); } catch (e: any) { toast(e.message); }
      }}>Turn off automations</button></div>}
    </div>
  );
}

function Setup({ kind, token, setToken, hasToken, onBack }: { kind: "sms" | "wallet"; token: string; setToken: (t: string) => void; hasToken: boolean; onBack: () => void }) {
  const { user, setUser, accounts } = useApp();
  const [bank, setBank] = useState(BANKS[0].value);
  const cards = accounts.filter((a) => a.kind === "card");
  const [card, setCard] = useState(cards[0] ? String(cards[0].id) : "");
  const url = `${location.origin}/api/ingest/${kind === "sms" ? "sms" : "wallet"}`;
  const chosen = cards.find((c) => String(c.id) === card);

  async function makeKey() {
    if (hasToken && !(await confirmAction({ title: "Make a new key?", message: "Automations using the old key stop working until you paste the new one into them.", confirm: "New Key" }))) return;
    try { const r = await api("/me/ingest-token", { method: "POST" }); setToken(r.token); setUser({ ...user, hasIngestToken: true }); haptic("success"); }
    catch (e: any) { toast(e.message); }
  }
  const copy = async (text: string, what: string) => { try { await navigator.clipboard.writeText(text); haptic("light"); toast(`${what} copied`); } catch { toast("Couldn't copy. Press and hold to copy instead."); } };

  const steps = kind === "sms" ? [
    { t: "Start a message automation", d: <>Shortcuts › Automation › <b>+</b> › <b>Message</b>. Set <b>Message Contains</b> to <b className="num">{bank}</b>, then choose <b>Run Immediately</b>.</> },
    { t: "Send it to Folio", d: <>Add the action <b>Get Contents of URL</b>. Paste the link, set Method to <b>POST</b>, add the header <b>Authorization</b> with your key, and set Request Body to <b>JSON</b> with a field <b>text</b> = <b>Shortcut Input</b>.</> },
    { t: "Done, nothing else to fill in", d: <>Every {BANKS.find((b) => b.value === bank)?.label} text is added as it arrives, quietly, without pop-ups.</> },
  ] : [
    { t: "Start a Wallet automation", d: <>Shortcuts › Automation › <b>+</b> › <b>Transaction</b>. Pick {chosen ? <b>{chosen.name}{chosen.last4 ? ` ••${chosen.last4}` : ""}</b> : "your card"}, then <b>Run Immediately</b>.</> },
    { t: "Send it to Folio", d: <>Add <b>Get Contents of URL</b>. Paste the link, Method <b>POST</b>, header <b>Authorization</b> with your key, Request Body <b>JSON</b> with <b>amount</b> = Amount, <b>merchant</b> = Merchant and <b>card</b> = Card.</> },
    { t: "Done, nothing else to fill in", d: <>Each tap is added as a {chosen?.name ?? "card"} expense with the date and time you paid.</> },
  ];

  return (
    <div className="au">
      <div className="au-head">
        <button className="circle" aria-label="Back" onClick={onBack}><Icon name="back" /></button>
        <h2>{kind === "sms" ? "Bank SMS" : "Apple Wallet"}</h2>
      </div>
      <p className="au-lead">{kind === "sms" ? "Log every bank text as it arrives." : "Log every Apple Pay tap as you pay."}</p>
      <a className="btn primary block au-open" href="shortcuts://">Open Shortcuts</a>

      {kind === "sms"
        ? <div className="au-pick"><span>Bank</span><PillSelect label="Bank" chevron="updown" value={bank} onChange={setBank} options={BANKS} /></div>
        : cards.length > 0 && <div className="au-pick"><span>Card</span><PillSelect label="Card" chevron="updown" value={card} onChange={setCard} options={cards.map((c) => ({ value: String(c.id), label: `${c.name}${c.last4 ? ` ••${c.last4}` : ""}` }))} /></div>}

      <div className="au-keys">
        <button className="au-copy" onClick={() => copy(url, "Link")}><span><small>Link</small><code>{url.replace(/^https?:\/\//, "")}</code></span><Icon name="copy" /></button>
        {token ? (
          <button className="au-copy" onClick={() => copy(`Bearer ${token}`, "Key")}><span><small>Authorization</small><code>Bearer {token.slice(0, 12)}…</code></span><Icon name="copy" /></button>
        ) : (
          <button className="au-copy au-make" onClick={makeKey}><span><small>Authorization</small><b>{hasToken ? "Make a new key" : "Make your key"}</b></span><Icon name="plus" /></button>
        )}
        {token && <p className="au-note">Copy the key now and paste it into the automation. Folio shows it only this once.</p>}
      </div>

      <ol className="au-steps">
        {steps.map((s, i) => <li key={i}><span className="au-n">{i + 1}</span><div><b>{s.t}</b><p>{s.d}</p></div></li>)}
      </ol>
      <p className="au-foot">{kind === "sms"
        ? "Use either bank texts or Apple Wallet for a card, not both, or each purchase is counted twice."
        : "Use either Apple Wallet or bank texts for this card, not both, or each purchase is counted twice. Amounts in another currency are logged in that currency."}</p>
    </div>
  );
}
