/** Search everything from one field: your transactions, Indian shares, and things to do in Folio. */
import { useMemo, useState } from "react";
import { GlassSearch, type GlassSearchLayer } from "@/components/liquid-glass/glass-search";
import { NSE_NAMES } from "../../shared/nseNames.ts";
import { api, type Txn } from "../api.ts";
import { useApp, type Tab } from "../ctx.ts";
import { fmtShort } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Sheet, useSheetClose } from "../ui/kit.tsx";
import { MarketStock } from "./Market.tsx";
import { txnAmount, txnIcon } from "../ui/TxnRow.tsx";

export function SearchSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { go, openTxn, openImport, openAccount, openBell, accounts, openCard } = useApp();
  const [share, setShare] = useState<string | null>(null);
  const found = useMemo(() => new Map<string, Txn>(), []);
  const to = (t: Tab) => () => go(t);
  const actions: Record<string, { label: string; icon: string; keywords?: string[]; run: () => void }> = {
    add: { label: "Add an expense", icon: "plus", keywords: ["new", "spent", "transaction"], run: () => openTxn("new") }, income: { label: "Add income", icon: "in", keywords: ["salary", "money in"], run: () => openTxn("new-income") },
    paste: { label: "Paste bank messages", icon: "chat", keywords: ["import", "sms"], run: () => openImport() }, card: { label: "Add a card or account", icon: "card", keywords: ["bank", "wallet"], run: () => openAccount("new") },
    budget: { label: "Budget", icon: "pie", keywords: ["plan", "limit", "categories"], run: to("plan") }, statements: { label: "Statements", icon: "doc", keywords: ["pdf", "download", "month"], run: to("statements") }, market: { label: "Market", icon: "trend", keywords: ["nifty", "nse", "shares", "stocks"], run: to("market") },
    invest: { label: "Investments", icon: "trend", keywords: ["portfolio", "holdings"], run: to("invest") }, bell: { label: "Notifications", icon: "bell", keywords: ["alerts"], run: openBell }, settings: { label: "Settings", icon: "gear", keywords: ["profile", "password", "theme", "dark"], run: to("settings") },
  };
  const layers: GlassSearchLayer[] = useMemo(() => [
    { value: "txn", label: "Transactions", icon: <Icon name="list" />, search: async (q) => {
      const r = await api<{ transactions: Txn[] }>(`/transactions?q=${encodeURIComponent(q)}`);
      return r.transactions.slice(0, 12).map((t) => { found.set(String(t.id), t); return { value: String(t.id), label: t.merchant, description: `${txnAmount(t)} · ${fmtShort(t.date)}`, icon: <Icon name={txnIcon(t)} /> }; });
    } },
    { value: "do", label: "Folio", icon: <Icon name="bolt" />, items: Object.entries(actions).map(([value, a]) => ({ value, label: a.label, keywords: a.keywords, icon: <Icon name={a.icon} /> })) },
    { value: "card", label: "Cards", icon: <Icon name="card" />, items: accounts.map((a) => ({ value: String(a.id), label: a.name, description: a.last4 ? `•••• ${a.last4}` : a.currency, keywords: [a.bank ?? "", a.last4 ?? ""].filter(Boolean), icon: <Icon name="card" /> })) },
    { value: "share", label: "Shares", icon: <Icon name="trend" />, items: Object.entries(NSE_NAMES).map(([value, label]) => ({ value, label, description: value, keywords: [value] })) },
  ], [accounts]);
  return (
    <Sheet closeRef={sheet.ref} title="Search" onClose={onClose} variant="plain" layer="search">
      <div className="cs-top"><button className="circle" aria-label="Close" onClick={() => sheet.dismiss()}><Icon name="x" /></button><div className="cs-month"><span>Search</span></div><span style={{ width: 44 }} aria-hidden="true" /></div>
      <div className="gs" ref={(el) => { if (el && !el.dataset.f) { el.dataset.f = "1"; setTimeout(() => el.querySelector("input")?.focus({ preventScroll: true }), 60); } }}>
        <GlassSearch label="Search Folio" placeholder="Shops, shares, or what to do" layers={layers} limit={7} layersAfter={400} tempo="quick" empty="Nothing by that name" className="gs-field" onAction={(item, layer) => {
          if (layer.value === "share") { setShare(item.value); return; }
          sheet.dismiss();
          setTimeout(() => { if (layer.value === "txn") { const t = found.get(item.value); if (t) openTxn(t); } else if (layer.value === "card") { const a = accounts.find((x) => String(x.id) === item.value); if (a) openCard(a); } else actions[item.value]?.run(); }, 240);
        }} />
      </div>
      {share && <MarketStock symbol={share} onClose={() => setShare(null)} />}
    </Sheet>
  );
}
