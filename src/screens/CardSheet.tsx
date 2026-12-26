import { Btn, IconBtn, TextInput } from "../ui/controls.tsx";
import { useMemo, useState } from "react";
import { api, type Account, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { dayLabel, fmtMonth, formatMoney } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Sheet, Skeleton, useLoad, useSheetClose } from "../ui/kit.tsx";
import { WalletCard } from "../ui/WalletCard.tsx";
import { Amt, TxRow } from "../ui/parts.tsx";
import { handOff, useHideAmounts } from "../ui/prefs.ts";

const thisMonth = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const shift = (m: string, by: number) => { const d = new Date(Number(m.slice(0, 4)), Number(m.slice(5)) - 1 + by, 1); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };
const lastDay = (m: string) => `${m}-${String(new Date(Number(m.slice(0, 4)), Number(m.slice(5)), 0).getDate()).padStart(2, "0")}`;

/** How a transaction moves this account's balance (minor units, account currency). */
export function effect(t: Txn, id: number): number {
  const left = !t.accountCurrency || t.accountCurrency === t.currency ? t.amountMinor : t.accountMinor ?? 0;
  if (t.type === "transfer" && t.transferAccountId === id) return !t.transferCurrency || t.transferCurrency === t.currency ? t.amountMinor : t.transferMinor ?? 0;
  if (t.accountId !== id) return 0;
  return t.type === "income" || t.type === "refund" ? left : -left;
}

/**
 * One card or account: the card on top, its balance with the month's start, money in and spending,
 * then that month's transactions. Month arrows walk back through history.
 */
export function CardSheet({ account: a, onClose }: { account: Account; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { openTxn, openAccount, openImport, version } = useApp();
  const [hide] = useHideAmounts();
  const [month, setMonth] = useState(thisMonth());
  const [q, setQ] = useState<string | null>(null);
  const [menu, setMenu] = useState(false);
  // Everything from the chosen month's start to today: the month's list, and the walk back from today's balance.
  const { data, error } = useLoad(() => api<{ transactions: Txn[] }>(`/transactions?account=${a.id}&from=${month}-01`), [a.id, month, version]);
  const all = data?.transactions ?? [];
  const inMonth = all.filter((t) => t.date <= lastDay(month));
  const after = all.filter((t) => t.date > lastDay(month));
  const stats = useMemo(() => {
    const moneyIn = inMonth.reduce((s, t) => s + Math.max(0, effect(t, a.id)), 0);
    const used = inMonth.reduce((s, t) => s + Math.max(0, -effect(t, a.id)), 0);
    if (a.balanceMinor == null) return { moneyIn, used, start: null as number | null, end: null as number | null };
    const sign = /credit/i.test(a.cardType ?? "") && a.balanceMinor >= 0 ? -1 : 1; // what is owed grows with each purchase
    const end = a.balanceMinor - sign * after.reduce((s, t) => s + effect(t, a.id), 0);
    return { moneyIn, used, end, start: end - sign * (moneyIn - used) };
  }, [data, month, a.balanceMinor]);
  const list = inMonth.filter((t) => !q || `${t.merchant} ${t.categoryName ?? ""} ${t.note ?? ""}`.toLowerCase().includes(q.toLowerCase()));
  const days = useMemo(() => {
    const map = new Map<string, Txn[]>();
    for (const t of list) map.set(t.date, [...(map.get(t.date) ?? []), t]);
    return [...map];
  }, [list]);
  const usedPct = stats.start != null && stats.start + stats.moneyIn > 0 ? Math.min(100, (stats.used / (stats.start + stats.moneyIn)) * 100) : 0;
  const newTxn = (kind: "new" | "new-transfer") => { handOff("txn-account", String(a.id)); openTxn(kind); };

  return (
    <Sheet closeRef={sheet.ref} title={a.name} onClose={onClose} variant="plain">
      <div className="cs-top">
        <IconBtn icon="back" label="Close" onClick={() => sheet.dismiss()} />
        <div className="cs-month">
          <button aria-label="Previous month" onClick={() => setMonth(shift(month, -1))}><Icon name="back" /></button>
          <span>{fmtMonth(month).replace(/(\w{3})\w*/, "$1")}</span>
          <button aria-label="Next month" disabled={month >= thisMonth()} onClick={() => setMonth(shift(month, 1))}><Icon name="chevron" /></button>
        </div>
        <div className="cs-tools">
          <button aria-label="Search this card's transactions" aria-pressed={q != null} onClick={() => setQ(q == null ? "" : null)}><Icon name="search" /></button>
          <button aria-label="More actions" aria-haspopup="menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name="dots" /></button>
          {menu && (
            <div className="menu" role="menu" style={{ left: "auto", right: 0 }}>
              <button role="menuitem" onClick={() => { setMenu(false); openAccount(a); }}><Icon name="pencil" width={18} height={18} />Edit card details</button>
              <button role="menuitem" onClick={() => { setMenu(false); newTxn("new"); }}><Icon name="plus" width={18} height={18} />Add a transaction</button>
              <button role="menuitem" onClick={() => { setMenu(false); openImport(); }}><Icon name="tray" width={18} height={18} />Import bank messages</button>
            </div>
          )}
        </div>
      </div>

      <div className="cs-card"><WalletCard account={a} masked={hide} /></div>

      <section className="cs-bal">
        <div className="between">
          <div><small>{/credit/i.test(a.cardType ?? "") ? "You owe" : "Balance"}</small><b className="num">{a.balanceMinor != null ? <Amt roll minor={a.balanceMinor} ccy={a.currency} hide={hide} /> : "Not known yet"}</b></div>
          <button className="icon-btn" aria-label="Edit balance and card details" onClick={() => openAccount(a)}><Icon name="pencil" /></button>
        </div>
        {stats.start != null && !/credit/i.test(a.cardType ?? "") && <span className="progress cs-progress"><i style={{ width: `${usedPct}%` }} /></span>}
        <div className="cs-rows">
          {stats.start != null && <div><span>{/credit/i.test(a.cardType ?? "") ? "Owed at the start" : "Start of month"}</span><b className="num"><Amt roll minor={stats.start} ccy={a.currency} hide={hide} /></b></div>}
          <div><span>{/credit/i.test(a.cardType ?? "") ? "Paid or refunded" : "Money in"}</span><b className="num"><Amt roll minor={stats.moneyIn} ccy={a.currency} hide={hide} /></b></div>
          <div><span>Used this month</span><b className="num"><Amt roll minor={stats.used} ccy={a.currency} hide={hide} /></b></div>
        </div>
      </section>

      {q != null && <div className="search"><TextInput className="input" type="search" autoFocus placeholder={`Search ${a.name}`} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search this card's transactions" /></div>}

      {error && <p className="error">{error}</p>}
      {!data && !error && <Skeleton h={200} />}
      {data && days.length === 0 && <div className="card"><Empty icon="tray" title={q ? "No matching transactions" : `Nothing in ${fmtMonth(month)}`} /></div>}
      {days.map(([date, ts]) => {
        const net = ts.reduce((s, t) => s + effect(t, a.id), 0);
        return (
          <section key={date} className="cs-day">
            <div className="day-head between"><span>{dayLabel(date)}</span><span className={`num ${net > 0 ? "pos" : ""}`}>{hide ? "••••" : `${net > 0 ? "+" : net < 0 ? "−" : ""}${formatMoney(Math.abs(net), a.currency)}`}</span></div>
            <div className="panel" style={{ padding: "6px 10px" }}><div className="tx-list" style={{ margin: 0 }}>{ts.map((t) => <TxRow key={t.id} t={t} hide={hide} onClick={() => openTxn(t)} />)}</div></div>
          </section>
        );
      })}
      <div style={{ height: 76 }} />
      <div className="cs-bar">
        <Btn className="primary sheet-go" onClick={() => newTxn("new-transfer")}><Icon name="arrowUR" style={{ transform: "rotate(45deg)" }} />Transfer</Btn>
        <IconBtn className="sheet-more" icon="plus" label="Add a transaction to this card" onClick={() => newTxn("new")} />
      </div>
    </Sheet>
  );
}
