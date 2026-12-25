import { useEffect, useMemo, useState } from "react";
import { takeHandoff } from "../ui/prefs.ts";
import { api, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { dayLabel, formatMoney } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from "@/components/liquid-glass/glass-button-group";
import { Empty, Field, Skeleton, toast, useLoad } from "../ui/kit.tsx";
import { TxRow } from "../ui/parts.tsx";
import { LiquidPill } from "../ui/Liquid.tsx";
import { GlassPopover, GlassPopoverClose, GlassPopoverContent, GlassPopoverTitle, GlassPopoverTrigger } from "@/components/liquid-glass/glass-popover";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";
import { motion } from "motion/react";
import { fromMinor } from "../../shared/money.ts";

/** A stable id per loaded result, so a new result cross-fades in and a refresh of the same one doesn't. */
const keys = new WeakMap<object, number>(); let nextKey = 0;
const listKey = (d: object | null) => { if (!d) return 0; if (!keys.has(d)) keys.set(d, ++nextKey); return keys.get(d)!; };

const TYPES = [["", "All"], ["expense", "Expenses"], ["income", "Money in"], ["refund", "Refunds"], ["transfer", "Transfers"], ["review", "To review"]];

export function Activity() {
  const { version, accounts, categories, openTxn, openImport, go, user, setUser, refresh } = useApp();
  // The sidebar search and the Cards screen hand a query or an account filter over when they open Activity.
  const [q, setQ] = useState(() => takeHandoff("q") ?? "");
  const [type, setType] = useState(() => takeHandoff("type") ?? "");
  const [f, setF] = useState(() => ({ category: "", account: takeHandoff("account") ?? "", from: "", to: "" }));
  useEffect(() => {
    const on = () => { const nq = takeHandoff("q"), na = takeHandoff("account"), nt = takeHandoff("type"); if (nq != null) setQ(nq); if (na != null) setF((x) => ({ ...x, account: na })); if (nt != null) setType(nt); };
    window.addEventListener("folio:handoff", on); return () => window.removeEventListener("folio:handoff", on);
  }, []);
  const active = Object.values(f).filter(Boolean).length;
  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (type === "review") p.set("review", "1"); else if (type) p.set("type", type);
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
    return p.toString();
  }, [q, type, f]);
  const { data, error, loading } = useLoad(() => api<{ transactions: Txn[] }>(`/transactions?${query}`), [query, version]);

  const newCount = (data?.transactions ?? []).filter((t) => t.isNew).length;
  void user;
  const days = useMemo(() => {
    const map = new Map<string, Txn[]>();
    for (const t of data?.transactions ?? []) map.set(t.date, [...(map.get(t.date) ?? []), t]);
    return [...map];
  }, [data]);
  const dayTotal = (ts: Txn[]) => {
    const by = new Map<string, number>();
    for (const t of ts) if (t.type === "expense" || t.type === "refund") by.set(t.currency, (by.get(t.currency) ?? 0) + (t.type === "refund" ? -t.amountMinor : t.amountMinor));
    return [...by].filter(([, v]) => v !== 0).map(([c, v]) => formatMoney(v, c)).join(" + ");
  };

  /** The filtered list as a CSV statement (what "Statements" means in Folio: your own record, exported). */
  function exportCsv() {
    const rows = data?.transactions ?? [];
    const esc = (v: unknown) => `"${String(v ?? "").replace(/"/g, '""')}"`;
    const lines = [["Date", "Time", "Type", "Merchant", "Category", "Account", "Amount", "Currency", "Note"].join(",")]
      .concat(rows.map((t) => [t.date, t.time ?? "", t.type, t.merchant, t.categoryName ?? "", t.accountName ?? "", String(fromMinor(t.amountMinor, t.currency)), t.currency, t.note ?? ""].map(esc).join(",")));
    const url = URL.createObjectURL(new Blob([lines.join("\n")], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `folio-statement-${new Date().toISOString().slice(0, 10)}.csv` }).click();
    URL.revokeObjectURL(url);
  }
  const title = type === "transfer" ? "Transfers" : type === "income" ? "Money in" : "Activity";

  return (
    <div className="screen" style={{ gap: 16 }}>
      <header className="top-bar">
        <h1 className="page-title">{title}</h1>
        <div className="row" style={{ gap: 8 }}>
          <GlassButtonGroup size="lg" aria-label="Activity">
            <GlassButtonGroupItem data-tap="statements" onClick={() => go("statements")}><Icon name="doc" />Statements</GlassButtonGroupItem>
            <GlassButtonGroupSeparator />
            <GlassButtonGroupItem reveal="Export CSV" onClick={exportCsv} disabled={!data?.transactions.length}><Icon name="download" /></GlassButtonGroupItem>
            <GlassButtonGroupItem reveal="Import messages" onClick={() => openImport()}><Icon name="tray" /></GlassButtonGroupItem>
          </GlassButtonGroup>
        </div>
      </header>
      {newCount > 0 && (
        <div className="notice" style={{ alignItems: "center" }}>
          <Icon name="bell" /><span className="grow">{newCount} new since your last visit</span>
          <GlassActionButton size="md" material="tinted" className="bg-[var(--green-900)] text-white" onAction={async () => { const r = await api("/review", { method: "POST" }); setUser(r.user); refresh(); toast("Marked as reviewed"); }} pendingLabel="Marking…" errorLabel="Try again">Mark reviewed</GlassActionButton>
        </div>
      )}
      <div className="row">
        <div className="search grow"><Icon name="search" /><input className="input" type="search" placeholder="Search merchant, category or note" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search transactions" /></div>
        {/* Unfolds out of its button and folds back into it. */}
        <GlassPopover>
          <GlassPopoverTrigger className="fl-btn" data-tap="filters">Filters{active ? ` · ${active}` : ""}</GlassPopoverTrigger>
          <GlassPopoverContent over="edge" align="end" className="fl-pop">
            <GlassPopoverTitle className="sr">Filters</GlassPopoverTitle>
            <div className="stack fl-form" style={{ gap: 12 }}>
          <div className="form-row">
            <Field label="Category"><select className="input" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Any</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
            <Field label="Account"><select className="input" value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}><option value="">Any</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.last4 ? ` ••${a.last4}` : ""}</option>)}</select></Field>
          </div>
          <div className="form-row">
            <Field label="From"><input className="input" type="date" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} /></Field>
            <Field label="To"><input className="input" type="date" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} /></Field>
          </div>
              <div className="row" style={{ gap: 8 }}>
                {active > 0 && <GlassPopoverClose onClick={() => setF({ category: "", account: "", from: "", to: "" })}>Clear</GlassPopoverClose>}
                <GlassPopoverClose variant="solid" className="grow">{data ? `Show ${data.transactions.length}` : "Done"}</GlassPopoverClose>
              </div>
            </div>
          </GlassPopoverContent>
        </GlassPopover>
      </div>
      <div className="chips lq-chips" role="group" aria-label="Type">
        <LiquidPill item=".chip" active='[aria-pressed="true"]' />
        {TYPES.map(([v, label]) => <button key={v} className="chip" aria-pressed={type === v} onClick={() => setType(v)}>{label}</button>)}
      </div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <Skeleton h={300} />}
      {data && days.length === 0 && (
        <div className="card">
          <Empty icon={query ? "search" : "tray"} title={query ? "No matching transactions" : "No transactions yet"}>
            {!query && <><p className="subhead">Import bank messages or add one by hand.</p><button className="btn primary small" onClick={() => openImport()}>Import bank messages</button></>}
          </Empty>
        </div>
      )}
      {/* New results cross-fade in; while a new filter loads, the old list dims instead of jumping. */}
      <motion.div key={listKey(data)} className="stack-days" initial={{ opacity: 0, y: 6, filter: "blur(2px)" }} animate={{ opacity: loading ? 0.55 : 1, y: 0, filter: "blur(0px)" }} transition={{ type: "spring", bounce: 0, duration: 0.24 }}>
      {days.map(([date, ts]) => (
        <section key={date}>
          <div className="day-head between"><span>{dayLabel(date)}</span><span className="num">{dayTotal(ts)}</span></div>
          <div className="panel" style={{ padding: "6px 10px" }}><div className="tx-list" style={{ margin: 0 }}>{ts.map((t) => <TxRow key={t.id} t={t} onClick={() => openTxn(t)} />)}</div></div>
        </section>
      ))}
      </motion.div>
      {data && data.transactions.length >= 500 && <p className="caption faint" style={{ textAlign: "center" }}>Showing the latest 500. Narrow the dates to see older ones.</p>}
    </div>
  );
}
