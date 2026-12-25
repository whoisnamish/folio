import { useEffect, useMemo, useState, type JSX } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, type Account, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { GlassActionButton } from "@/components/liquid-glass/glass-action-button";

import { fmtMonth, formatMoney, shiftMonth } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Skeleton, useLoad } from "../ui/kit.tsx";
import { barcode, buildAllStatements, buildStatement, totalsByCurrency, type AllStatement, type Statement } from "../ui/statement.ts";
import { takeHandoff } from "../ui/prefs.ts";

const ALL = -1; // the "All accounts" choice
const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const longDate = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase();
const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase();

/**
 * Statements: one account, one month, printed as a till receipt on screen. The download is a proper
 * A4 statement of account (opening and closing balance, credits, debits and a running balance).
 */
export function Statements() {
  const { accounts, version, user, go } = useApp();
  const [acctId, setAcctId] = useState<number | null>(() => Number(takeHandoff("statement-account")) || null);
  const [month, setMonth] = useState(thisMonth());
  const all = acctId === ALL;
  const account = all ? null : accounts.find((a) => a.id === acctId) ?? accounts[0] ?? null;
  useEffect(() => { if (!acctId && accounts[0]) setAcctId(accounts[0].id); }, [accounts, acctId]);
  const { data, error } = useLoad(
    () => (all ? api<{ transactions: Txn[] }>(`/transactions?from=${month}-01`) : account ? api<{ transactions: Txn[] }>(`/transactions?account=${account.id}&from=${month}-01`) : Promise.resolve({ transactions: [] })),
    [all, account?.id, month, version],
  );
  const st = useMemo(() => (!all && account && data ? buildStatement(account, data.transactions, month) : null), [all, account, data, month]);
  const sAll = useMemo(() => (all && data ? buildAllStatements(accounts, data.transactions, month) : null), [all, accounts, data, month]);

  /** Builds the PDF; throws on failure so the button says so and offers another try. */
  async function download() {
    if (!st && !sAll) return;
    const pdf = await import("../ui/statementPdf.ts");
    if (sAll) await pdf.downloadAllStatementsPdf(sAll, user.name, user.email); else if (st) await pdf.downloadStatementPdf(st, user.name, user.email);
  }

  if (!accounts.length) return <div className="screen"><header className="top-bar"><div className="row" style={{ gap: 10 }}><button className="circle-btn phone-only" aria-label="Back to Activity" onClick={() => go("activity")}><Icon name="back" /></button><h1 className="page-title">Statements</h1></div></header><Empty icon="doc" title="No accounts yet">Add a card or account and its monthly statements appear here.</Empty></div>;

  return (
    <div className="screen statements" style={{ gap: 16 }}>
      <header className="top-bar">
        <div className="row" style={{ gap: 10 }}><button className="circle-btn phone-only" aria-label="Back to Activity" onClick={() => go("activity")}><Icon name="back" /></button><h1 className="page-title">Statements</h1></div>
        <GlassActionButton size="sm" material="tinted" className="bg-[var(--green-900)] text-white" icon={<Icon name="download" />} onAction={download} pendingLabel="Preparing…" successLabel="Downloaded" errorLabel="Couldn’t make it. Try again" resetAfter={2200} disabled={!st && !sAll}>Download PDF</GlassActionButton>
      </header>

      <div className="st-controls">
        <div className="chips" role="group" aria-label="Account">
          <button className="chip" aria-pressed={all} onClick={() => setAcctId(ALL)}>All accounts</button>
          {accounts.map((a: Account) => <button key={a.id} className="chip" aria-pressed={!all && a.id === account?.id} onClick={() => setAcctId(a.id)}>{a.name}{a.last4 ? ` ·${a.last4}` : ""}</button>)}
        </div>
        <div className="cs-month st-month">
          <button aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="back" /></button>
          <span>{fmtMonth(month)}</span>
          <button aria-label="Next month" disabled={month >= thisMonth()} onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="chevron" /></button>
        </div>
      </div>

      {error && <Empty icon="warn" title="Couldn't load this statement">{String(error)}</Empty>}
      {!st && !sAll && !error && <Skeleton h={520} />}
      <div className="st-stage">
        <span className="st-slot" aria-hidden="true" />
        <AnimatePresence mode="popLayout" initial={false}>
          {st && <Receipt key={`${st.account.id}-${month}`} st={st} holder={user.name} />}
          {sAll && <AllReceipt key={`all-${month}`} s={sAll} holder={user.name} />}
        </AnimatePresence>
      </div>
    </div>
  );
}

function Receipt({ st, holder }: { st: Statement; holder: string }) {
  const a = st.account, m = (v: number) => formatMoney(v, a.currency);
  const bars = barcode(`${a.id}-${st.month}-${st.rows.length}`);
  return (
    <motion.article
      className="receipt"
      aria-label={`${a.name} statement for ${fmtMonth(st.month)}`}
      // Prints out of the slot: unrolls downward, then settles.
      initial={{ clipPath: "inset(0 0 100% 0)", y: -24 }}
      animate={{ clipPath: "inset(0 0 0% 0)", y: 0 }}
      exit={{ opacity: 0, scale: 0.95, filter: "blur(2px)", transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } }}
      transition={{ type: "spring", bounce: 0, duration: 0.3 }}
    >
      <h2 className="rc-title">FOLIO</h2>
      <p className="rc-sub">{fmtMonth(st.month).toUpperCase()}</p>
      <p className="rc-meta">STATEMENT FOR {a.name.toUpperCase()}{a.last4 ? ` ·${a.last4}` : ""}<br />{longDate(new Date())}</p>
      <div className="rc-rule" />
      <div className="rc-row rc-head"><span>DATE</span><span>ITEM</span><span>AMT</span></div>
      <div className="rc-rule" />
      {st.rows.length === 0 && <p className="rc-empty">NO TRANSACTIONS THIS MONTH</p>}
      {st.rows.map((r) => (
        <div className="rc-row" key={r.id}>
          <span>{shortDate(r.date)}</span>
          <span>{r.desc.toUpperCase()}{r.category ? <> - {r.category.toUpperCase()}</> : null}</span>
          <span className={r.credit ? "in" : ""}>{r.credit ? `+${m(r.credit)}` : m(r.debit)}</span>
        </div>
      ))}
      <div className="rc-rule" />
      <div className="rc-row rc-total"><span>ITEM COUNT:</span><span /><span>{st.rows.length}</span></div>
      <div className="rc-row rc-total"><span>MONEY IN:</span><span /><span>+{m(st.credit)}</span></div>
      <div className="rc-row rc-total"><span>MONEY OUT:</span><span /><span>{m(st.debit)}</span></div>
      <div className="rc-rule" />
      <div className="rc-row rc-total big"><span>OPENING:</span><span /><span>{st.opening == null ? "—" : m(st.opening)}</span></div>
      <div className="rc-row rc-total big"><span>CLOSING:</span><span /><span>{st.closing == null ? "—" : m(st.closing)}</span></div>
      <div className="rc-rule" />
      <p className="rc-meta">CARD #: **** **** **** {a.last4 ?? "----"}<br />CURRENCY: {a.currency}<br />CARDHOLDER: {holder.toUpperCase()}</p>
      <p className="rc-thanks">THANK YOU FOR USING FOLIO!</p>
      <svg className="rc-barcode" viewBox={`0 0 ${bars.reduce((s, b) => s + b + 1, 0)} 30`} preserveAspectRatio="none" aria-hidden="true">
        {bars.reduce<{ x: number; el: JSX.Element[] }>((acc, b, i) => { acc.el.push(<rect key={i} x={acc.x} width={b} height="30" />); acc.x += b + 1 + (i % 7 === 0 ? 1 : 0); return acc; }, { x: 0, el: [] }).el}
      </svg>
      <p className="rc-foot">folio · {st.from} → {st.to}</p>
    </motion.article>
  );
}

/** Every account on one receipt: each line tagged with its card, totals kept per currency. */
function AllReceipt({ s, holder }: { s: AllStatement; holder: string }) {
  const bars = barcode(`all-${s.month}-${s.rows.length}`);
  const tag = (a: Statement["account"]) => (a.last4 ? `··${a.last4}` : a.name.split(" ")[0].toUpperCase().slice(0, 6));
  return (
    <motion.article className="receipt" aria-label={`All accounts statement for ${fmtMonth(s.month)}`}
      initial={{ clipPath: "inset(0 0 100% 0)", y: -24 }} animate={{ clipPath: "inset(0 0 0% 0)", y: 0 }} exit={{ opacity: 0, scale: 0.95, filter: "blur(2px)", transition: { duration: 0.18, ease: [0.23, 1, 0.32, 1] } }}
      transition={{ type: "spring", bounce: 0, duration: 0.3 }}>
      <h2 className="rc-title">FOLIO</h2>
      <p className="rc-sub">{fmtMonth(s.month).toUpperCase()}</p>
      <p className="rc-meta">STATEMENT FOR ALL ACCOUNTS ({s.parts.length})<br />{longDate(new Date())}</p>
      <div className="rc-rule" />
      <div className="rc-row rc-head rc-all"><span>DATE</span><span>ITEM</span><span>CARD</span><span>AMT</span></div>
      <div className="rc-rule" />
      {s.rows.length === 0 && <p className="rc-empty">NO TRANSACTIONS THIS MONTH</p>}
      {s.rows.map((r) => (
        <div className="rc-row rc-all" key={`${r.account.id}-${r.id}`}>
          <span>{shortDate(r.date)}</span>
          <span>{r.desc.toUpperCase()}</span>
          <span>{tag(r.account)}</span>
          <span className={r.credit ? "in" : ""}>{r.credit ? `+${formatMoney(r.credit, r.account.currency)}` : formatMoney(r.debit, r.account.currency)}</span>
        </div>
      ))}
      <div className="rc-rule" />
      <div className="rc-row rc-total"><span>ITEM COUNT:</span><span /><span>{s.rows.length}</span></div>
      {totalsByCurrency(s).map(([c, t]) => (
        <div key={c}>
          <div className="rc-row rc-total"><span>{c} IN:</span><span /><span>+{formatMoney(t.credit, c)}</span></div>
          <div className="rc-row rc-total"><span>{c} OUT:</span><span /><span>{formatMoney(t.debit, c)}</span></div>
          {t.closing != null && <div className="rc-row rc-total big"><span>{c} CLOSING:</span><span /><span>{formatMoney(t.closing, c)}</span></div>}
        </div>
      ))}
      <div className="rc-rule" />
      <p className="rc-meta">ACCOUNTS:<br />{s.parts.map((p) => <span key={p.account.id}>{p.account.name.toUpperCase()}{p.account.last4 ? ` ·${p.account.last4}` : ""}<br /></span>)}CARDHOLDER: {holder.toUpperCase()}</p>
      <p className="rc-thanks">THANK YOU FOR USING FOLIO!</p>
      <svg className="rc-barcode" viewBox={`0 0 ${bars.reduce((x, b) => x + b + 1, 0)} 30`} preserveAspectRatio="none" aria-hidden="true">
        {bars.reduce<{ x: number; el: JSX.Element[] }>((acc, b, i) => { acc.el.push(<rect key={i} x={acc.x} width={b} height="30" />); acc.x += b + 1 + (i % 7 === 0 ? 1 : 0); return acc; }, { x: 0, el: [] }).el}
      </svg>
      <p className="rc-foot">folio · {s.from} → {s.to}</p>
    </motion.article>
  );
}
