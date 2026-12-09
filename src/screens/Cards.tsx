import { useEffect, useMemo, useRef, useState } from "react";
import { useApp } from "../ctx.ts";
import { api, type Account, type Txn } from "../api.ts";
import { fmtDate, fmtMonth } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty, useLoad } from "../ui/kit.tsx";
import { WalletCard, cardLine } from "../ui/WalletCard.tsx";
import { Amt } from "../ui/parts.tsx";
import { handOff, takeHandoff, useHideAmounts } from "../ui/prefs.ts";
import { effect } from "./CardSheet.tsx";

const ord = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;
const monthNow = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`; };

/**
 * Cards and wallets: a cover-flow stage with the chosen card large in front and the others angled
 * back on either side (swipe, arrow keys or the thumbnails to move), then that card's month,
 * its controls and its details.
 */
export function Cards() {
  const { accounts, go, openAccount, openTxn, openCard, version } = useApp();
  const [hide, setHide] = useHideAmounts();
  const list = accounts;
  const [i, setI] = useState(() => { const want = Number(takeHandoff("card")); const at = list.findIndex((a) => a.id === want); return at >= 0 ? at : 0; });
  const sel = Math.min(i, Math.max(0, list.length - 1));
  // Picking another account from the sidebar or the Wallets menu while this screen is open.
  useEffect(() => {
    const on = () => { const want = Number(takeHandoff("card")); const at = list.findIndex((a) => a.id === want); if (at >= 0) setI(at); };
    window.addEventListener("folio:handoff", on); return () => window.removeEventListener("folio:handoff", on);
  }, [list]);
  const a: Account | undefined = list[sel];
  const month = monthNow();
  const { data } = useLoad(() => (a ? api<{ transactions: Txn[] }>(`/transactions?account=${a.id}&from=${month}-01`) : Promise.resolve({ transactions: [] as Txn[] })), [a?.id, version]);
  const stats = useMemo(() => {
    const ts = (data?.transactions ?? []).filter((t) => a && t.currency === a.currency);
    return { used: ts.reduce((s, t) => s + Math.max(0, -effect(t, a!.id)), 0), moneyIn: ts.reduce((s, t) => s + Math.max(0, effect(t, a!.id)), 0), count: ts.length };
  }, [data, a?.id]);

  // Swipe between cards (horizontal drag with a small threshold; vertical scrolling is left alone).
  const drag = useRef<{ x: number; y: number } | null>(null);
  const move = (d: number) => setI((k) => Math.max(0, Math.min(list.length - 1, k + d)));
  const newTxn = () => { if (a) handOff("txn-account", String(a.id)); openTxn("new"); };

  return (
    <div className="screen stack" style={{ gap: 22 }}>
      <header className="top-bar">
        <h1 className="page-title">Cards</h1>
        <button className="circle-btn" aria-label="Add a card or wallet" onClick={() => openAccount("new")}><Icon name="plus" /></button>
      </header>

      {list.length === 0 || !a ? (
        <div className="card"><Empty icon="card" title="No cards yet"><p className="subhead">Add a card, bank account or wallet to track its balance.</p><button className="btn primary small" onClick={() => openAccount("new")}>Add a card</button></Empty></div>
      ) : (<>
        <section className="cflow rise" data-tour="cardstage" aria-roledescription="carousel" aria-label="Your cards" tabIndex={0}
          onKeyDown={(e) => { if (e.key === "ArrowLeft") move(-1); if (e.key === "ArrowRight") move(1); }}
          onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY }; }}
          onPointerUp={(e) => { const d = drag.current; drag.current = null; if (!d) return; const dx = e.clientX - d.x; if (Math.abs(dx) > 40 && Math.abs(dx) > Math.abs(e.clientY - d.y)) move(dx < 0 ? 1 : -1); }}>
          <div className="cflow-stage">
            {list.map((c, k) => {
              const off = k - sel, abs = Math.abs(off);
              if (abs > 2) return null;
              return (
                <div key={c.id} className={`cf ${off === 0 ? "on" : ""}`} aria-hidden={off !== 0}
                  style={{ zIndex: 10 - abs, opacity: abs === 2 ? 0.45 : 1, transform: `translateX(calc(-50% + ${off * 46}%)) translateZ(${-abs * 120}px) rotateY(${-off * 22}deg) scale(${1 - abs * 0.06})` }}>
                  <WalletCard account={c} masked={hide} onClick={() => (off === 0 ? openCard(c) : setI(k))} />
                </div>
              );
            })}
          </div>
          <div className="cf-shadow" aria-hidden="true" />
        </section>

        {list.length > 1 && (
          <div className="cf-thumbs" role="tablist" aria-label="Choose a card">
            {list.map((c, k) => (
              <button key={c.id} role="tab" aria-selected={k === sel} aria-label={c.name} onClick={() => setI(k)} className={k === sel ? "on" : ""}>
                <span className="th"><WalletCard account={c} mini /></span>
              </button>
            ))}
          </div>
        )}

        <div className="cf-title rise d1">
          <h2>{a.name}</h2>
          <p>{a.cardType ?? (a.kind === "wallet" ? "Stored-value wallet" : a.kind === "cash" ? "Cash" : "Account")}{a.last4 ? ` · ending ${a.last4}` : ""} · {a.currency}</p>
        </div>

        <div className="cf-stats rise d1">
          <button onClick={() => openCard(a)}><small>Balance</small><b>{a.balanceMinor != null ? <Amt roll minor={a.balanceMinor} ccy={a.currency} hide={hide} /> : "—"}</b><span>{cardLine(a)}</span></button>
          <button onClick={() => openCard(a)}><small>Used in {fmtMonth(month).split(" ")[0]}</small><b><Amt roll minor={stats.used} ccy={a.currency} hide={hide} /></b><span>{stats.count} transaction{stats.count === 1 ? "" : "s"}</span></button>
          <button onClick={() => openCard(a)}><small>Money in</small><b className="pos"><Amt roll minor={stats.moneyIn} ccy={a.currency} hide={hide} /></b><span>This month</span></button>
        </div>

        <nav className="card-ctrls rise d2" aria-label="Card actions">
          <button className="g-action" onClick={() => openCard(a)}><span className="g-btn"><Icon name="sliders" /></span>Details</button>
          <button className="g-action" onClick={() => { handOff("account", String(a.id)); go("activity"); }}><span className="g-btn"><Icon name="list" /></span>History</button>
          <button className="g-action" onClick={newTxn}><span className="g-btn"><Icon name="plus" /></span>Add</button>
          <button className="g-action" aria-pressed={hide} onClick={() => setHide(!hide)}><span className="g-btn"><Icon name={hide ? "eyeOff" : "eye"} /></span>{hide ? "Show" : "Hide"}</button>
        </nav>

        <div className="list rows2 rise d3">
          <button className="r" onClick={() => openAccount(a)}>
            <span className="ri"><Icon name="calendar" /></span>
            <span className="rt">Statement & due day<small>{a.statementDay ? `Closes on the ${ord(a.statementDay)}${a.dueDay ? ` · due on the ${ord(a.dueDay)}` : ""}` : "Not set"}</small></span>
            <Icon name="chevron" className="chev" />
          </button>
          <button className="r" onClick={() => openAccount(a)}>
            <span className="ri"><Icon name="card" /></span>
            <span className="rt">Card details<small>{a.bank ?? a.name}{a.last4 ? ` · ending ${a.last4}` : ""} · edit name, colour and balance</small></span>
            <Icon name="chevron" className="chev" />
          </button>
          {a.lastTopup && <div className="r"><span className="ri"><Icon name="in" /></span><span className="rt">Last top-up<small>{fmtDate(a.lastTopup, { day: "numeric", month: "long" })}</small></span></div>}
        </div>

        <button className="upgrade rise d4" onClick={() => openAccount("new")}>
          <span className="ic"><Icon name="plus" /></span>
          <span className="grow"><b>Add another card or wallet</b><small>Folio tracks balances from your bank messages</small></span>
          <Icon name="chevron" width={18} height={18} />
        </button>
      </>)}
    </div>
  );
}
