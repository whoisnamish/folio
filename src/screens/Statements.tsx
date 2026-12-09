import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api, type Account, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fmtMonth, formatMoney, shiftMonth } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Skeleton, toast, useLoad } from "../ui/kit.tsx";
import { barcode, buildStatement, type Statement } from "../ui/statement.ts";
import { takeHandoff } from "../ui/prefs.ts";

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const longDate = (d: Date) => d.toLocaleDateString("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).toUpperCase();
const shortDate = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-GB", { day: "2-digit", month: "short" }).toUpperCase();

/**
 * Statements: one account, one month, printed as a till receipt on screen. The download is a proper
 * A4 statement of account (opening and closing balance, credits, debits and a running balance).
 */
export function Statements() {
  const { accounts, version, user } = useApp();
  const [acctId, setAcctId] = useState<number | null>(() => Number(takeHandoff("statement-account")) || null);
  const [month, setMonth] = useState(thisMonth());
  const account = accounts.find((a) => a.id === acctId) ?? accounts[0] ?? null;
  useEffect(() => { if (!acctId && accounts[0]) setAcctId(accounts[0].id); }, [accounts, acctId]);
  const { data, error } = useLoad(
    () => (account ? api<{ transactions: Txn[] }>(`/transactions?account=${account.id}&from=${month}-01`) : Promise.resolve({ transactions: [] })),
    [account?.id, month, version],
  );
  const st = useMemo(() => (account && data ? buildStatement(account, data.transactions, month) : null), [account, data, month]);
  const [busy, setBusy] = useState(false);

  async function download() {
    if (!st) return;
    setBusy(true);
    try { const { downloadStatementPdf } = await import("../ui/statementPdf.ts"); await downloadStatementPdf(st, user.name, user.email); }
    catch { toast("Couldn't make the PDF. Try again."); }
    finally { setBusy(false); }
  }

  if (!accounts.length) return <div className="screen"><header className="top-bar"><h1 className="page-title">Statements</h1></header><Empty icon="doc" title="No accounts yet">Add a card or account and its monthly statements appear here.</Empty></div>;

  return (
    <div className="screen statements" style={{ gap: 16 }}>
      <header className="top-bar">
        <h1 className="page-title">Statements</h1>
        <button className="btn primary small" onClick={download} disabled={!st || busy}><Icon name="download" /><span>{busy ? "Preparing…" : "Download PDF"}</span></button>
      </header>

      <div className="st-controls">
        <div className="chips" role="group" aria-label="Account">
          {accounts.map((a: Account) => <button key={a.id} className="chip" aria-pressed={a.id === account?.id} onClick={() => setAcctId(a.id)}>{a.name}{a.last4 ? ` ·${a.last4}` : ""}</button>)}
        </div>
        <div className="cs-month st-month">
          <button aria-label="Previous month" onClick={() => setMonth(shiftMonth(month, -1))}><Icon name="back" /></button>
          <span>{fmtMonth(month)}</span>
          <button aria-label="Next month" disabled={month >= thisMonth()} onClick={() => setMonth(shiftMonth(month, 1))}><Icon name="chevron" /></button>
        </div>
      </div>

      {error && <Empty icon="warn" title="Couldn't load this statement">{String(error)}</Empty>}
      {!st && !error && <Skeleton h={520} />}
      <div className="st-stage">
        <span className="st-slot" aria-hidden="true" />
        <AnimatePresence mode="wait" initial={false}>
          {st && <Receipt key={`${st.account.id}-${month}`} st={st} holder={user.name} />}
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
      exit={{ opacity: 0, y: 12, transition: { duration: 0.15 } }}
      transition={{ type: "spring", bounce: 0, duration: 0.7 }}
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
