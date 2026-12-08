import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useApp } from "../ctx.ts";
import type { Account } from "../api.ts";
import { fmtDate, formatMoney } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Empty } from "../ui/kit.tsx";
import { WalletCard, cardLine } from "../ui/WalletCard.tsx";
import { handOff, takeHandoff, useHideAmounts } from "../ui/prefs.ts";

const ord = (n: number) => `${n}${n % 10 === 1 && n % 100 !== 11 ? "st" : n % 10 === 2 && n % 100 !== 12 ? "nd" : n % 10 === 3 && n % 100 !== 13 ? "rd" : "th"}`;

/** Cards and wallets: one big card at a time (swipe between them), its controls, then its details. */
export function Cards() {
  const { accounts, go, openAccount, openTxn } = useApp();
  const [hide, setHide] = useHideAmounts();
  const rail = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  const list = accounts;
  // Opened from a card on Home: start on that card.
  useLayoutEffect(() => {
    const want = Number(takeHandoff("card"));
    const at = list.findIndex((a) => a.id === want);
    if (at > 0 && rail.current) { const el = rail.current.children[at] as HTMLElement; rail.current.scrollLeft = el.offsetLeft - rail.current.offsetLeft - (rail.current.clientWidth - el.clientWidth) / 2; setI(at); }
  }, [list.length]);
  // Track which card is centred while the rail scrolls (once per frame at most).
  useEffect(() => {
    const el = rail.current; if (!el) return;
    let raf = 0;
    const on = () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(() => {
      const mid = el.scrollLeft + el.clientWidth / 2;
      let best = 0, d = Infinity;
      [...el.children].forEach((c, k) => { const h = c as HTMLElement, cd = Math.abs(h.offsetLeft - el.offsetLeft + h.clientWidth / 2 - mid); if (cd < d) { d = cd; best = k; } });
      setI(best);
    }); };
    el.addEventListener("scroll", on, { passive: true });
    return () => { el.removeEventListener("scroll", on); cancelAnimationFrame(raf); };
  }, [list.length]);
  // Select a card: it becomes the current one even when every card already fits on screen (website).
  const toCard = (k: number) => { setI(k); const el = rail.current?.children[k] as HTMLElement | undefined; el?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", inline: "center", block: "nearest" }); };
  // Picking another account from the sidebar or the Wallets menu while this screen is open.
  useEffect(() => {
    const on = () => { const want = Number(takeHandoff("card")); const at = list.findIndex((a) => a.id === want); if (at >= 0) toCard(at); };
    window.addEventListener("folio:handoff", on); return () => window.removeEventListener("folio:handoff", on);
  }, [list]);
  const a: Account | undefined = list[Math.min(i, list.length - 1)];

  return (
    <div className="screen stack" style={{ gap: 20 }}>
      <header className="top-bar">
        <h1 className="page-title">Cards</h1>
        <button className="circle-btn glass" aria-label="Add a card or wallet" onClick={() => openAccount("new")}><Icon name="plus" /></button>
      </header>

      {list.length === 0 ? (
        <div className="card"><Empty icon="card" title="No cards yet"><p className="subhead">Add a card, bank account or wallet to track its balance.</p><button className="btn primary small" onClick={() => openAccount("new")}>Add a card</button></Empty></div>
      ) : (<>
        <div>
          <div className="cards-rail" ref={rail} aria-label="Your cards">
            {list.map((c, k) => <div key={c.id} aria-current={k === i || undefined}><WalletCard account={c} masked={hide} onClick={() => (k === i ? openAccount(c) : toCard(k))} /></div>)}
          </div>
          {list.length > 1 && <div className="rail-dots" role="tablist" aria-label="Choose a card">{list.map((c, k) => <button key={c.id} role="tab" aria-selected={k === i} aria-label={c.name} onClick={() => toCard(k)} style={{ padding: 4, margin: -4 }}><i className={k === i ? "on" : ""} style={{ display: "block" }} /></button>)}</div>}
        </div>

        {a && <>
          <nav className="card-ctrls rise" aria-label="Card actions">
            <button className="g-action" onClick={() => openAccount(a)}><span className="g-btn"><Icon name="sliders" /></span>Details</button>
            <button className="g-action" onClick={() => { handOff("account", String(a.id)); go("activity"); }}><span className="g-btn"><Icon name="list" /></span>History</button>
            <button className="g-action" onClick={() => openTxn("new")}><span className="g-btn"><Icon name="plus" /></span>Add</button>
            <button className="g-action" aria-pressed={hide} onClick={() => setHide(!hide)}><span className="g-btn"><Icon name={hide ? "eyeOff" : "eye"} /></span>{hide ? "Show" : "Hide"}</button>
          </nav>

          <div className="list rows2 rise">
            <button className="r" onClick={() => openAccount(a)}>
              <span className="ri"><Icon name="wallet" /></span>
              <span className="rt">Balance<small>{cardLine(a)}</small></span>
              <span className="rv num">{a.balanceMinor == null ? "—" : hide ? "••••" : formatMoney(a.balanceMinor, a.currency)}</span><Icon name="chevron" className="chev" />
            </button>
            <button className="r" onClick={() => openAccount(a)}>
              <span className="ri"><Icon name="calendar" /></span>
              <span className="rt">Statement & due day<small>{a.statementDay ? `Closes on the ${ord(a.statementDay)}${a.dueDay ? ` · due on the ${ord(a.dueDay)}` : ""}` : "Not set"}</small></span>
              <Icon name="chevron" className="chev" />
            </button>
            <button className="r" onClick={() => openAccount(a)}>
              <span className="ri"><Icon name="card" /></span>
              <span className="rt">{a.cardType ?? (a.kind === "wallet" ? "Wallet" : a.kind === "cash" ? "Cash" : "Account")}<small>{a.bank ?? a.name}{a.last4 ? ` · ending ${a.last4}` : ""}</small></span>
              <span className="rv">{a.currency}</span><Icon name="chevron" className="chev" />
            </button>
            {a.lastTopup && <div className="r"><span className="ri"><Icon name="in" /></span><span className="rt">Last top-up<small>{fmtDate(a.lastTopup, { day: "numeric", month: "long" })}</small></span></div>}
          </div>
        </>}

        <button className="upgrade rise" onClick={() => openAccount("new")}>
          <span className="ic"><Icon name="plus" /></span>
          <span className="grow"><b>Add another card or wallet</b><small>Folio tracks balances from your bank messages</small></span>
          <Icon name="chevron" width={18} height={18} />
        </button>
      </>)}
    </div>
  );
}
