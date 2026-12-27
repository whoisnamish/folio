import { Btn } from "../ui/controls.tsx";
import { useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES } from "../../shared/money.ts";
import { fit, formatMoney, pct, plain, signed, symbolOf } from "../format.ts";
import { BigNumber, Choices, FormDelete, FormTop, PillInput } from "../ui/Form.tsx";
import { currencyName } from "../ui/parts.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { ShareLogo } from "../ui/ShareLogo.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Segmented, Sheet, Skeleton, toast, useLoad, useSheetClose } from "../ui/kit.tsx";
import { CountUp } from "../ui/motion.tsx";
import { useHideAmounts } from "../ui/prefs.ts";
import TradingViewWidget from "@/components/TradingViewWidget";
import { MarketSheet } from "./MarketSheet.tsx";
import { MarketStock } from "./Market.tsx";
import { NSE_NAMES } from "../../shared/nseNames.ts";

const RANGES = ["1W", "1M", "3M", "1Y"] as const;
const PAST: Record<string, string> = { "1W": "past week", "1M": "past month", "3M": "past 3 months", "1Y": "past year" };
type Range = (typeof RANGES)[number];
const cls = (n: number | null | undefined) => (n == null || n === 0 ? "muted" : n > 0 ? "pos" : "neg");
const MASK = "••••••";

export function Invest() {
  const { version, go } = useApp();
  const [range, setRange] = useState<Range>("1M");
  const { data, error } = useLoad(() => api(`/portfolio?range=${range}&quick=1`), [version, range], { then: () => api(`/portfolio?range=${range}`) });
  const [edit, setEdit] = useState<any | "new" | null>(null);
  const [stock, setStock] = useState<string | null>(null);
  const [picked, setSide] = useState<"up" | "down" | null>(null);
  const [hide] = useHideAmounts();
  const [market, setMarket] = useState(false);
  const watch = useApp().user.marketSymbols ?? [];


  const head = (
    <header className="top-bar" data-tour="invest">
      <h1 className="page-title">Invest</h1>
      <div className="row" style={{ gap: 8 }}>
        {data?.holdings.length > 0 && <Btn className="btn small" onClick={() => setEdit("new")}><Icon name="plus" />New holding</Btn>}
      </div>
    </header>
  );
  if (error) return <div className="screen">{head}<p className="error">{error}</p></div>;
  if (!data) return <div className="screen">{head}<Skeleton h={120} /><Skeleton h={220} /><Skeleton h={160} /></div>;

  const inr = data.totals.find((t: any) => t.currency === "INR" && t.value != null);
  const hist: { t: number; value: number }[] = inr?.history ?? [];
  const startV = hist[0]?.value, endV = inr?.value ?? null;
  const rangeChg = startV && endV != null ? endV - startV : null, rangePct = rangeChg != null && startV ? (rangeChg / startV) * 100 : null;
  const priced = data.holdings.filter((h: any) => h.dayChangePct != null);
  const side = picked ?? (priced.length && !priced.some((h: any) => h.dayChangePct > 0) ? "down" : "up"); // on a red day, start with what moved
  const movers = [...priced].filter((h: any) => (side === "up" ? h.dayChangePct >= 0 : h.dayChangePct < 0)).sort((a: any, b: any) => (side === "up" ? b.dayChangePct - a.dayChangePct : a.dayChangePct - b.dayChangePct)).slice(0, 6);
  const others = data.totals.filter((t: any) => t.currency !== "INR");
  const indian = data.holdings.filter((h: any) => h.currency === "INR"), live = indian.filter((h: any) => h.price != null);
  const paid = inr ? null : data.totals.find((t: any) => t.currency === "INR") ?? data.totals[0]; // no price to go by: what was paid
  const asOf = data.fetchedAt ? ` from ${new Date(data.fetchedAt).toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" })}` : "";
  const foot = !indian.length ? "Only shares on NSE and BSE get a price; these are shown at what you paid."
    : !live.length ? "NSE can't be reached right now, so this is what you paid. Prices come back by themselves."
    : data.updating ? `Saved prices${asOf}. Getting the latest from NSE.`
    : live.some((h: any) => h.stale) ? `NSE can't be reached right now, so these are the prices saved${asOf}.`
    : live.length < indian.length ? "Prices from NSE, a few minutes behind. Shares without a price are left out of the total."
    : "Prices from NSE, a few minutes behind.";

  return (
    <div className="screen stack" style={{ gap: 20 }}>
      {head}

      {data.holdings.length === 0 ? (
        <div className="card"><Empty icon="trend" title="Nothing invested yet">
          <p className="subhead"><Spare /></p>
          <div className="row" style={{ gap: 8, justifyContent: "center", flexWrap: "wrap" }}>
            <Btn className="btn small" onClick={() => setEdit("new")}><Icon name="plus" />New holding</Btn>
          </div>
        </Empty></div>
      ) : (<>
        <section className="inv-hero" aria-label="Portfolio value">
          <div className="big-num num" style={{ ["--fit" as string]: fit(inr ? plain(inr.value, "INR") : paid ? plain(paid.cost, paid.currency) : "", 13) }}>{inr ? (hide ? MASK : <CountUp id="pf-value" value={inr.value} format={(v) => plain(v, "INR")} />) : paid ? (hide ? MASK : plain(paid.cost, paid.currency)) : "—"}</div>
          <p className="num">{paid ? "What you paid" : hide ? "Amounts are hidden" : inr?.gain != null && <><b className={cls(inr.gain)}>{signed(inr.gain, "INR")} ({pct(inr.gainPct)})</b> since you bought</>}</p>
          {inr && !hide && rangeChg != null && <p className="num inv-sub"><b className={cls(rangeChg)}>{signed(rangeChg, "INR")}</b> {PAST[range]}</p>}
        </section>
        {hist.length > 1 && <div className="inv-chart"><LineChart key={range} points={hist.map((p) => ({ t: p.t, v: p.value }))} range={range} hide={hide} engraved /></div>}
        {inr && <div className="inv-range"><Segmented label="Chart range" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: r }))} /></div>}

        <section aria-label="Holdings" className="rise">
          <div className="sec-head"><h2>You own</h2>{inr?.dayChange != null && !hide && <span className="footnote num inv-day">Today <b className={cls(inr.dayChange)}>{signed(inr.dayChange, "INR")}</b></span>}</div>
          <div className="plane">
            {data.holdings.map((h: any) => (
              <button className="tx" key={h.id} onClick={() => (h.currency === "INR" && h.price != null ? setStock(h.symbol) : setEdit(h))}>
                <ShareLogo symbol={h.symbol} />
                <span className="t"><b>{h.name && h.name !== h.symbol ? h.name : bare(h.symbol)}</b><small>{h.quantity} {h.quantity === 1 ? "share" : "shares"}{h.plan ? ` · ${h.plan}` : ""}</small></span>
                {h.line?.length > 1 && <Spark line={h.line} />}
                <span className="a">
                  <b className="num">{hide ? "••••" : h.value != null ? plain(h.value, h.currency) : plain(h.cost, h.currency)}</b>
                  <small className={`num ${cls(h.gain)}`}>{h.value != null ? pct(h.gainPct) : h.error ? "At cost" : "—"}</small>
                </span>
              </button>
            ))}
          </div>
          {others.length > 0 && indian.length > 0 && <p className="footnote muted" style={{ padding: "8px 4px" }}>Holdings outside India are shown at cost: only shares on NSE and BSE are priced.</p>}
        </section>

        {priced.length >= 5 && <section aria-label="Top movers" className="rise">
          <div className="sec-head"><h2>Top movers</h2>
            <div style={{ width: 200 }}><Segmented label="Movers" value={side} onChange={setSide} options={[{ value: "up", label: "Gainers" }, { value: "down", label: "Losers" }]} /></div>
          </div>
          {movers.length ? <div className="mover-list">{movers.map((h: any) => (
            <button className="gl-card mover" key={h.id} onClick={() => setStock(h.symbol)}>
              <span className="between"><ShareLogo symbol={h.symbol} /><span className={`num ${cls(h.dayChangePct)}`} style={{ fontWeight: 650, fontSize: 14 }}>{pct(h.dayChangePct)}</span></span>
              <span><span className="sym" style={{ display: "block" }}>{bare(h.symbol)}</span><span className="nm truncate" style={{ display: "block" }}>{h.name}</span></span>
              <span className="px num">{plain(h.price, h.currency)}</span>
            </button>
          ))}</div> : <p className="footnote muted" style={{ padding: "4px 2px" }}>{side === "up" ? "Nothing is up today." : "Nothing is down today."}</p>}
        </section>}

      </>)}
      <Indices onOpen={() => go("market")} />
      <section aria-label="Market watch" className="rise">
        <div className="sec-head"><h2>Market watch</h2>{watch.length > 0 && <Btn className="btn small" onClick={() => setMarket(true)}><Icon name="pencil" />Edit</Btn>}{!watch.length && <Btn className="btn small" onClick={() => setMarket(true)}><Icon name="plus" />Add a link</Btn>}</div>
        {watch.length > 0
          ? <div className="panel" style={{ padding: 10, overflow: "hidden" }}><TradingViewWidget symbols={watch} /></div>
          : <p className="footnote sky-note">A live chart of any stock, index or crypto, from a TradingView link.</p>}
      </section>
      {data.holdings.length > 0 && <p className="footnote sky-note" style={{ textAlign: "center" }}>{foot} For information only, not investment advice.</p>}
      {market && <MarketSheet onClose={() => setMarket(false)} />}
      {stock && <MarketStock symbol={bare(stock)} holding={data.holdings.find((h: any) => h.symbol === stock)} onClose={() => setStock(null)} onEdit={() => { const h = data.holdings.find((x: any) => x.symbol === stock); setStock(null); setEdit(h); }} />}
      {edit && <HoldingSheet holding={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

/** One share's own line over the range. */
function Spark({ line }: { line: number[] }) {
  const lo = Math.min(...line), span = Math.max(...line) - lo || 1, up = line[line.length - 1] >= line[0];
  return <svg className={`spark ${up ? "pos" : "neg"}`} viewBox="0 0 60 28" aria-hidden="true"><path d={line.map((v, i) => `${i ? "L" : "M"}${((i / (line.length - 1)) * 58 + 1).toFixed(1)} ${(25 - ((v - lo) / span) * 22).toFixed(1)}`).join("")} /></svg>;
}

/** Two numbers from the market, and the way in to the rest. */
function Indices({ onOpen }: { onOpen: () => void }) {
  const ask = (quick: boolean) => api("/nse/call", { method: "POST", body: { server: "live", tool: "cm_get_live_indices", args: { group: "", nameFilter: "" }, quick } });
  const { data } = useLoad(() => ask(true), [], { then: () => ask(false) });
  const all: any[] = Object.values((data as any)?.data?.indices ?? {}).flat(), two = ["NIFTY 50", "NIFTY BANK"].map((n) => all.find((i) => i.indexName === n)).filter(Boolean);
  return (
    <section aria-label="The market" className="rise">
      <button className="ix" data-tap="market" onClick={onOpen}>
        <span className="between"><h2>The market</h2><Icon name="chevron" /></span>
        {two.length > 0 ? <span className="ix-two">{two.map((i) => <span key={i.indexName}><small>{i.indexName === "NIFTY 50" ? "Nifty 50" : "Nifty Bank"}</small><b className="num">{Number(i.last).toLocaleString("en-IN", { maximumFractionDigits: 0 })}</b><small className={`num ${cls(i.percChange)}`}>{pct(i.percChange)}</small></span>)}</span>
          : <small className="ix-say">Indices, movers and every share on NSE</small>}
      </button>
    </section>
  );
}

/** Money left in this month's budget, said plainly. What to do with it is up to them. */
function Spare() {
  const { data } = useLoad(() => api("/budget"), []);
  const s = data?.summary, left = s?.budget ? s.budget - s.spent : 0;
  return <>{left > 0 ? <>You have {formatMoney(left, s.currency)} left in this month's budget. </> : null}Shares you own show here with today's price. Have a look at the market to see how it moves.</>;
}

/** "LT.BSE" is shown, and looked up, as LT. */
export const bare = (s: string) => s.replace(/^(NSE|BSE)[:_]|\.(NS|NSE|BO|BSE)$/gi, "");


/** Area line chart with a press-and-drag scrubber (pointer events, updated once per frame). */
export function LineChart({ points, range, hide, engraved = false }: { /** Fine lines under it, as on the cards. */ engraved?: boolean; points: { t: number; v: number }[]; range: Range; hide: boolean }) {
  const W = 400, H = engraved ? 200 : 170, pad = 8, low = engraved ? 64 : pad;
  const { d, area, xs, ys } = useMemo(() => {
    const min = Math.min(...points.map((p) => p.v)), max = Math.max(...points.map((p) => p.v)), span = max - min || 1;
    const xs = points.map((_, i) => (i / (points.length - 1)) * W), ys = points.map((p) => pad + (1 - (p.v - min) / span) * (H - pad - low));
    const d = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join("");
    return { d, area: `${d}L${W} ${H}L0 ${H}Z`, xs, ys };
  }, [points]);
  const echo = useMemo(() => (engraved ? Array.from({ length: 16 }, (_, k) => xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)} ${(ys[i] + 8 + k * 8.5).toFixed(1)}`).join("")) : []), [engraved, xs, ys]);
  const up = points[points.length - 1].v >= points[0].v;
  const box = useRef<HTMLDivElement>(null), line = useRef<HTMLDivElement>(null), tip = useRef<HTMLDivElement>(null), dot = useRef<HTMLElement>(null);
  const [active, setActive] = useState(false);
  let raf = 0;
  const move = (clientX: number) => {
    cancelAnimationFrame(raf);
    raf = requestAnimationFrame(() => {
      const r = box.current!.getBoundingClientRect(), f = Math.max(0, Math.min(1, (clientX - r.left) / r.width));
      const i = Math.round(f * (points.length - 1)), x = (xs[i] / W) * r.width;
      line.current!.style.transform = `translate3d(${x}px,0,0)`;
      dot.current!.style.top = `${(ys[i] / H) * r.height - 5}px`;
      const p = points[i], when = new Date(p.t * 1000);
      tip.current!.textContent = `${hide ? "••••" : plain(p.v, "INR")} · ${when.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: range === "1Y" ? "2-digit" : undefined })}`;
    });
  };
  return (
    <div className="line-chart chart-draw" ref={box} style={{ ["--accent" as any]: up ? "var(--positive)" : "var(--negative)" }}
      onPointerDown={(e) => { setActive(true); move(e.clientX); }} onPointerMove={(e) => (active || e.pointerType === "mouse") && (setActive(true), move(e.clientX))}
      onPointerLeave={() => setActive(false)} onPointerUp={(e) => e.pointerType !== "mouse" && setActive(false)} onPointerCancel={() => setActive(false)}
      role="img" aria-label={`Portfolio value over ${range}: ${hide ? "amounts hidden" : `from ${plain(points[0].v, "INR")} to ${plain(points[points.length - 1].v, "INR")}`}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }}>
        <defs><linearGradient id="lc-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient>{engraved && <clipPath id="lc-under"><path d={area} /></clipPath>}</defs>
        <g style={{ color: engraved ? (up ? "var(--up)" : "var(--down)") : up ? "var(--positive)" : "var(--negative)" }}>{engraved ? <g clipPath="url(#lc-under)">{echo.map((p, k) => <path key={k} className="echo" d={p} style={{ opacity: `calc(var(--echo) * ${(1 - k / 16).toFixed(3)})` }} />)}</g> : <path className="area" d={area} />}<path className="stroke" d={d} /></g>
      </svg>
      <div className="scrub" ref={line} style={{ opacity: active ? 1 : 0, transition: "opacity 160ms var(--ease-out)" }}><i ref={dot as any} /><div className="tipv" ref={tip} /></div>
    </div>
  );
}

/** Add to Invest: type an amount in rupees; Folio records the shares it buys at today's price. */
export function BuySheet({ symbol, price, holding, onClose }: { symbol: string; price: number; holding: any; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh } = useApp();
  const [count, setCount] = useState("");
  const [busy, setBusy] = useState(false);
  const shares = Number(count || 0), cost = shares * price; // whole shares: NSE doesn't sell parts of one
  const key = (k: string) => setCount((a) => (k === "del" ? a.slice(0, -1) : (a + k).replace(/^0+/, "").slice(0, 7)));
  async function save() {
    if (!(shares > 0)) return;
    setBusy(true);
    try {
      if (holding) {
        const q = holding.quantity + shares, avg = (holding.quantity * holding.avgPrice + cost) / q;
        await api(`/holdings/${holding.id}`, { method: "PATCH", body: { quantity: Math.round(q * 10000) / 10000, avgPrice: Math.round(avg * 100) / 100 } });
      } else await api("/holdings", { method: "POST", body: { symbol, name: NSE_NAMES[symbol] ?? symbol, quantity: shares, avgPrice: price, currency: "INR" } });
      refresh(); toast(`Added ${shares} ${symbol}`); sheet.dismiss();
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Add to Invest" onClose={onClose}>
      <div className="kp-amount">
        <div className="big-num num">{shares.toLocaleString("en-IN")}</div>
        <div className="s num">{shares > 0 ? `${shares === 1 ? "share" : "shares"} of ${symbol}, ${plain(cost, "INR")} at today's price` : `How many shares of ${symbol}? ${plain(price, "INR")} each today`}</div>
      </div>
      <div className="quick-amts">{[1, 5, 10, 50].map((v) => <button key={v} onClick={() => setCount(String(v))}>{v}</button>)}</div>
      <div className="pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", "", "0", "del"].map((k) => !k ? <span key="gap" /> : <button key={k} onClick={() => key(k)} aria-label={k === "del" ? "Delete" : k}>{k === "del" ? <Icon name="back" /> : k}</button>)}
      </div>
      <Btn className="btn primary block" disabled={!(shares > 0) || busy} onClick={save}>{busy ? "Saving…" : shares > 0 ? `Add ${shares} ${shares === 1 ? "share" : "shares"}` : "Enter how many"}</Btn>
    </Sheet>
  );
}

const PLANS = ["Long-term keep", "Watch", "Buy more", "Sell at target"], OWN = "Something else";
function HoldingSheet({ holding, onClose }: { holding: any | "new"; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh } = useApp();
  const h = holding === "new" ? null : holding;
  const [f, setF] = useState({ symbol: h?.symbol ?? "", name: h?.name ?? "", quantity: h ? String(h.quantity) : "", avgPrice: h ? String(h.avgPrice) : "", currency: h?.currency ?? "INR", plan: h?.plan ?? "" });
  const [error, setError] = useState("");
  const [own, setOwn] = useState(!!h?.plan && !PLANS.includes(h.plan)), [busy, setBusy] = useState(false);
  async function save() {
    if (!ok || busy) return;
    setBusy(true); setError("");
    try { await api(h ? `/holdings/${h.id}` : "/holdings", { method: h ? "PATCH" : "POST", body: { ...f, name: f.name || (NSE_NAMES[bare(f.symbol)] ?? f.symbol) } }); refresh(); toast("Holding saved"); sheet.dismiss(); } catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  async function remove() {
    try { await api(`/holdings/${h.id}`, { method: "DELETE" }); } catch (e: any) { return setError(e.message); }
    refresh(); sheet.dismiss();
    const { symbol, name, quantity, avgPrice, currency, plan } = h;
    toast(`Removed ${symbol}`, { label: "Undo", onClick: () => { api("/holdings", { method: "POST", body: { symbol, name, quantity, avgPrice, currency, plan } }).then(refresh, (e) => toast(e.message)); } }, 5000, "delete");
  }
  const symbol = symbolOf(f.currency), worth = Number(f.quantity) * Number(f.avgPrice);
  const ok = f.symbol.trim() !== "" && Number(f.quantity) > 0 && f.avgPrice !== "";
  return (
    <Sheet closeRef={sheet.ref} title={h ? h.symbol : "New holding"} onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={ok} busy={busy} save="Save holding">{h ? "Edit holding" : "New holding"}</FormTop>
      <div className="xp-hero">
        <BigNumber after={Number(f.quantity) === 1 ? "share" : "shares"} label="How many shares" value={f.quantity} onChange={(quantity) => setF({ ...f, quantity })} autoFocus={!h} />
        <input className="xp-name" value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value.toUpperCase() })} placeholder="Symbol, like INFY" maxLength={20} autoCapitalize="characters" autoCorrect="off" spellCheck={false} aria-label="NSE symbol" />
      </div>
      <div className="xp-pills">
        <PillInput icon="tag" before={`Paid ${symbol}`} after="each" label="Average price" value={f.avgPrice} onChange={(avgPrice) => setF({ ...f, avgPrice })} number />
        <PillSelect icon="globe" label="Currency" value={f.currency} onChange={(currency) => setF({ ...f, currency })} options={CURRENCIES.map((c) => ({ value: c, label: `${c} · ${currencyName(c)}` }))} face={<><Icon name="globe" /><span className="xp-label">{f.currency}</span><Icon name="chevDown" className="pm-chev" /></>} />
        <PillInput icon="briefcase" label="Company name" value={f.name} onChange={(name) => setF({ ...f, name })} placeholder={NSE_NAMES[bare(f.symbol)] ?? "Company name"} />
      </div>
      <p className="xp-hint">What's your plan for it?</p>
      <Choices label="Your plan" value={own ? OWN : f.plan} onChange={(v) => { if (v === OWN) { setOwn(true); setF({ ...f, plan: "" }); } else { setOwn(false); setF({ ...f, plan: !own && v === f.plan ? "" : v }); } }}
        options={[...PLANS, OWN].map((v) => ({ value: v, label: v }))} />
      {own && <input className="xp-note" value={f.plan} onChange={(e) => setF({ ...f, plan: e.target.value })} placeholder="Your own words" aria-label="Your plan, in your own words" maxLength={60} />}
      <p className="xp-hint">{worth > 0 ? `${plain(worth, f.currency)} in all. ` : ""}Shares on NSE show today's price, others what you paid.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {h && <FormDelete onClick={remove}>Remove holding</FormDelete>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}

