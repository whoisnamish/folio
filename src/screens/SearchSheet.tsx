/**
 * Search everything from one field. Before you type it already offers something: things to do, the shops
 * you use most and your categories. Typing looks through transactions, cards, shares and actions at once.
 */
import { useEffect, useRef, useState } from "react";
import { NSE_NAMES } from "../../shared/nseNames.ts";
import { api, type Txn } from "../api.ts";
import { useApp, type Tab } from "../ctx.ts";
import { formatMoney, slotColor } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Sheet, useLoad, useMedia, useSheetClose } from "../ui/kit.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { Flag, TxRow } from "../ui/parts.tsx";
import { handOff, useHideAmounts } from "../ui/prefs.ts";
import { MarketStock } from "./Market.tsx";

interface Action { label: string; icon: string; tint: string; words: string; run: () => void }
export function SearchSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { go, openTxn, openImport, openAccount, openBell, accounts, categories, openCard, version } = useApp();
  const [hide] = useHideAmounts();
  const [q, setQ] = useState(""), [late, setLate] = useState("");
  const [share, setShare] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const mouse = useMedia("(pointer: fine)");
  useEffect(() => { const t = setTimeout(() => setLate(q.trim()), 180); return () => clearTimeout(t); }, [q]);
  // On a phone the suggestions come first; the keyboard opens when the field is tapped.
  useEffect(() => { if (mouse) input.current?.focus({ preventScroll: true }); }, []);
  const quick = useLoad(() => api<{ repeats: { merchant: string }[] }>("/quick"), []);
  const hits = useLoad(() => (late ? api<{ transactions: Txn[] }>(`/transactions?q=${encodeURIComponent(late)}`) : Promise.resolve({ transactions: [] as Txn[] })), [late, version]);
  /** Close first, so what opens isn't stacked on the search. */
  const then = (f: () => void) => () => { sheet.dismiss(); setTimeout(f, 240); };
  const to = (t: Tab) => () => go(t);
  const actions: Action[] = [
    { label: "Add expense", icon: "plus", tint: "#1fbf6a", words: "new spent transaction", run: () => openTxn("new") }, { label: "Add income", icon: "in", tint: "#3d8bff", words: "salary money in", run: () => openTxn("new-income") },
    { label: "Paste text", icon: "chat", tint: "#a35cff", words: "message import sms bank text", run: () => openImport() }, { label: "Statements", icon: "doc", tint: "#ff8a1f", words: "pdf download month", run: to("statements") },
    { label: "Budget", icon: "pie", tint: "#ff4f9a", words: "plan limit", run: to("plan") }, { label: "Cards", icon: "card", tint: "#3aa7a0", words: "accounts wallets bank", run: to("cards") },
    { label: "Market", icon: "trend", tint: "#e5a400", words: "nifty nse shares stocks invest", run: to("market") }, { label: "Settings", icon: "gear", tint: "#8a8f98", words: "profile password theme dark light", run: to("settings") },
    { label: "Notifications", icon: "bell", tint: "#e5484d", words: "alerts bell", run: openBell }, { label: "Add a card", icon: "wallet", tint: "#3aa7a0", words: "new account bank", run: () => openAccount("new") }, { label: "Investments", icon: "trend", tint: "#1fbf6a", words: "portfolio holdings", run: to("invest") },
  ];
  const lq = q.trim().toLowerCase(), starts = (s: string) => s.toLowerCase().split(/[\s/(,&]+/).some((w) => w.startsWith(lq)) || s.toLowerCase().startsWith(lq);
  const doing = actions.filter((a) => starts(a.label) || starts(a.words)).slice(0, 4);
  const cards = accounts.filter((a) => starts(a.name) || starts(a.bank ?? "") || a.last4?.startsWith(lq)).slice(0, 4);
  const cats = categories.filter((c) => c.kind === "expense" && starts(c.name)).slice(0, 3);
  const shares = lq.length > 1 ? Object.entries(NSE_NAMES).filter(([s, n]) => s.toLowerCase().startsWith(lq) || starts(n)).slice(0, 5) : [];
  const found = late && q.trim() ? hits.data?.transactions ?? [] : [];
  const seeAll = (text: string) => then(() => { handOff("q", text); go("activity"); });
  const row = (key: string, icon: React.ReactNode, title: string, sub: string, run: () => void) => (
    <button className="tx" key={key} onClick={run}>{icon}<span className="t"><b>{title}</b>{sub && <small>{sub}</small>}</span><Icon name="chevron" className="sr-chev" /></button>
  );
  const tile = (icon: string, tint: string) => <span className="ic sr-ic" style={{ ["--tint" as any]: tint }}><Icon name={icon} /></span>;
  const nothing = q.trim() && late === q.trim() && !hits.loading && !doing.length && !cards.length && !cats.length && !shares.length && !found.length;
  return (
    <Sheet closeRef={sheet.ref} title="Search" onClose={onClose} variant="plain" layer="search">
      <div className="cs-top sr-top">
        <div className="search grow"><Icon name="search" /><input ref={input} className="input" type="search" enterKeyHint="search" autoCapitalize="off" autoCorrect="off" placeholder="Shops, cards, shares…" aria-label="Search Folio" value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { if (found.length) seeAll(q.trim())(); else e.currentTarget.blur(); } }} /></div>
        <button className="circle" aria-label="Close" onClick={() => sheet.dismiss()}><Icon name="x" /></button>
      </div>
      <div className="srch">
        {!q.trim() ? <>
          <div className="sr-tiles">{actions.slice(0, 8).map((a) => <button key={a.label} onClick={then(a.run)}>{tile(a.icon, a.tint)}<span>{a.label}</span></button>)}</div>
          {(quick.data?.repeats.length ?? 0) > 0 && <section><h3>Your shops</h3><div className="sr-chips">{quick.data!.repeats.map((r) => (
            <button className="ad-rep" key={r.merchant} onClick={() => setQ(r.merchant)}><MerchantLogo merchant={r.merchant} className="ic" fallback={<span className="ic"><Icon name="bag" /></span>} /><span>{r.merchant}</span></button>))}</div></section>}
          <section><h3>Categories</h3><div className="sr-chips">{categories.filter((c) => c.kind === "expense" && c.key !== "uncategorised").slice(0, 8).map((c) => (
            <button className="ad-rep sr-cat" key={c.id} style={{ ["--tint" as any]: slotColor(c.slot) }} onClick={() => setQ(c.name)}><Icon name={c.icon} /><span>{c.name.split(" / ")[0]}</span></button>))}</div></section>
          <section><h3>Shares</h3><div className="sr-chips">{["RELIANCE", "TCS", "INFY", "HDFCBANK", "SBIN", "ITC"].map((s) => (
            <button className="ad-rep" key={s} onClick={() => setShare(s)}><span className="ic mk-ic">{s.slice(0, 2)}</span><span>{NSE_NAMES[s]}</span></button>))}</div></section>
        </> : <>
          {doing.length + cards.length + cats.length > 0 && <div className="panel sr-list">
            {doing.map((a) => row(a.label, tile(a.icon, a.tint), a.label, "", then(a.run)))}
            {cards.map((a) => row(`c${a.id}`, <span className="ic"><Flag ccy={a.currency} size={26} /></span>, a.name, a.balanceMinor != null && !hide ? formatMoney(a.balanceMinor, a.currency) : a.last4 ? `•••• ${a.last4}` : a.currency, then(() => openCard(a))))}
            {cats.map((c) => row(`k${c.id}`, tile(c.icon, slotColor(c.slot)), c.name, "Everything in this category", seeAll(c.name)))}
          </div>}
          {found.length > 0 && <section><h3>Transactions</h3><div className="panel sr-list">{found.slice(0, 6).map((t) => <TxRow key={t.id} t={t} hide={hide} onClick={() => openTxn(t)} />)}
            {found.length > 6 && <button className="sr-more" onClick={seeAll(q.trim())}>See all {found.length >= 500 ? "500+" : found.length}</button>}</div></section>}
          {shares.length > 0 && <section><h3>Shares</h3><div className="panel sr-list">{shares.map(([s, n]) => row(s, <span className="ic mk-ic">{s.replace(/[^A-Z0-9]/g, "").slice(0, 2)}</span>, n, s, () => setShare(s)))}</div></section>}
          {nothing && <Empty icon="search" title={`Nothing for “${q.trim()}”`}><button className="btn tinted small" onClick={then(() => openTxn("new"))}>Add an expense</button></Empty>}
        </>}
      </div>
      {share && <MarketStock symbol={share} onClose={() => setShare(null)} />}
    </Sheet>
  );
}
