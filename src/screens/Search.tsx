/**
 * Search: the library's GlassSearch, in the header's own place. Left empty, its kinds (transactions,
 * shares, cards, things to do) bud off as icons; typing grows the field down into the results.
 */
import { useEffect, useMemo, useRef } from "react";
import { GlassSearch, type GlassSearchLayer } from "@/components/liquid-glass/glass-search";
import { NSE_NAMES } from "../../shared/nseNames.ts";
import type { Txn } from "../api.ts";
import { useApp, type Tab } from "../ctx.ts";
import { fmtShort } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { TxnMark } from "../ui/parts.tsx";
import { handOff } from "../ui/prefs.ts";
import { txnAmount } from "../ui/TxnRow.tsx";
import { ShareLogo } from "../ui/ShareLogo.tsx";

export function Search({ onClose }: { onClose: () => void }) {
  const { go, openTxn, openImport, openAccount, accounts, categories, openCard } = useApp();
  const found = useRef(new Map<string, Txn>());
  const box = useRef<HTMLDivElement>(null);
  const to = (t: Tab) => () => go(t);
  const DO: Record<string, { label: string; icon: string; keywords: string[]; run: () => void }> = {
    add: { label: "Add an expense", icon: "plus", keywords: ["new", "spent"], run: () => openTxn("new") }, income: { label: "Add income", icon: "in", keywords: ["salary", "money in"], run: () => openTxn("new-income") },
    paste: { label: "Paste a bank message", icon: "chat", keywords: ["import", "sms"], run: () => openImport() }, statements: { label: "Statements", icon: "doc", keywords: ["pdf", "download"], run: to("statements") },
    cards: { label: "All cards", icon: "card", keywords: ["accounts", "wallets"], run: to("cards") }, market: { label: "Market", icon: "trend", keywords: ["nifty", "nse", "stocks"], run: to("market") },
    ahead: { label: "Days ahead", icon: "calendar", keywords: ["bills", "rent", "forecast", "safe to spend", "upcoming"], run: to("ahead") },
    friends: { label: "Friends", icon: "users", keywords: ["split", "owe", "owes", "shared", "settle", "rent"], run: to("friends") },
    newcard: { label: "Add a card or account", icon: "wallet", keywords: ["bank"], run: () => openAccount("new") }, settings: { label: "Settings", icon: "gear", keywords: ["profile", "password", "theme", "dark"], run: to("settings") },
  };
  const layers = useMemo<GlassSearchLayer[]>(() => [
    { value: "txn", label: "Spending", icon: <Icon name="list" />, search: async (q, signal) => {
      const r = await fetch(`/api/transactions?q=${encodeURIComponent(q)}`, { signal, credentials: "same-origin" }).then((x) => x.json());
      return (r.transactions as Txn[]).slice(0, 8).map((t) => { found.current.set(String(t.id), t); return { value: String(t.id), label: t.merchant, description: `${txnAmount(t)} · ${fmtShort(t.date)}`, icon: <TxnMark t={t} className="gs-mark" /> }; });
    } },
    { value: "share", label: "Shares", icon: <Icon name="trend" />, items: Object.entries(NSE_NAMES).map(([value, label]) => ({ value, label, description: value, keywords: [value], icon: <ShareLogo symbol={value} className="gs-mark" /> })) },
    { value: "card", label: "Cards", icon: <Icon name="card" />, items: accounts.map((a) => ({ value: String(a.id), label: a.name, description: a.last4 ? `•••• ${a.last4}` : a.currency, keywords: [a.bank ?? "", a.last4 ?? ""].filter(Boolean) })) },
    { value: "do", label: "Do", icon: <Icon name="bolt" />, items: [...Object.entries(DO).map(([value, d]) => ({ value, label: d.label, keywords: d.keywords, icon: <Icon name={d.icon} /> })), ...categories.filter((c) => c.kind === "expense").map((c) => ({ value: `c:${c.name}`, label: c.name.split(" / ")[0], description: "Category", icon: <Icon name={c.icon} /> }))] },
  ], [accounts, categories]);
  // Straight into the field, inside the tap that opened it, so an iPhone brings its keyboard up.
  useEffect(() => {
    box.current?.querySelector("input")?.focus({ preventScroll: true });
    const key = (e: KeyboardEvent) => { if (e.key === "Escape" && !(box.current?.querySelector("input")?.value)) onClose(); };
    addEventListener("keydown", key); return () => removeEventListener("keydown", key);
  }, []);
  return (
    <>
      <div className="gs-dim" onPointerDown={(e) => { e.preventDefault(); onClose(); }} aria-hidden="true" />
      <div className="gs" ref={box} role="search">
        <GlassSearch label="Search Folio" placeholder="Search" layers={layers} limit={6} layersAfter={250} tempo="quick" material="tinted" empty="Nothing by that name" className="gs-field rounded-[24px] bg-[var(--ctl)] text-[color:var(--ink)]" onAction={(item, layer) => {
          onClose();
          setTimeout(() => {
            if (layer.value === "txn") { const t = found.current.get(item.value); if (t) openTxn(t); }
            else if (layer.value === "share") { handOff("share", item.value); go("market"); }
            else if (layer.value === "card") { const a = accounts.find((x) => String(x.id) === item.value); if (a) openCard(a); }
            else if (item.value.startsWith("c:")) { handOff("q", item.value.slice(2)); go("activity"); }
            else DO[item.value]?.run();
          }, 60);
        }} />
        <button className="gs-close" onClick={onClose}>Cancel</button>
      </div>
    </>
  );
}
