import { useEffect, useMemo, useRef, useState } from "react";
import { haptic } from "../ui/haptics.ts";
import { motion } from "motion/react";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { CURRENCIES } from "../../shared/money.ts";
import { pct, plain, relTime, signed } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { GlassButtonGroup, GlassButtonGroupItem, GlassButtonGroupSeparator } from "@/components/liquid-glass/glass-button-group";
import { Empty, Field, Notice, Sheet, Skeleton, toast, useLoad, useSheetClose, confirmAction } from "../ui/kit.tsx";
import { CountUp } from "../ui/motion.tsx";
import { handOff, useHideAmounts } from "../ui/prefs.ts";
import TradingViewWidget from "@/components/TradingViewWidget";
import { MarketSheet } from "./MarketSheet.tsx";

const RANGES = ["1D", "1W", "1M", "3M", "1Y", "ALL"] as const;
type Range = (typeof RANGES)[number];
const cls = (n: number | null | undefined) => (n == null || n === 0 ? "muted" : n > 0 ? "pos" : "neg");
const initials = (s: string) => s.replace(/[^A-Z0-9]/gi, "").slice(0, 2).toUpperCase();
const MASK = "••••••";

export function Invest() {
  const { version, refresh, go } = useApp();
  const [range, setRange] = useState<Range>("1M");
  const [force, setForce] = useState(0);
  const { data, error, loading } = useLoad(() => api(`/portfolio?range=${range}${force ? "&refresh=1" : ""}`), [version, range, force]);
  const [edit, setEdit] = useState<any | "new" | null>(null);
  const [stock, setStock] = useState<string | null>(null);
  const [live, setLive] = useState(false);
  const [side, setSide] = useState<"up" | "down">("up");
  const [syncing, setSyncing] = useState(false);
  const [hide] = useHideAmounts();
  const [market, setMarket] = useState(false);
  const watch = useApp().user.marketSymbols ?? [];

  async function sync() {
    setSyncing(true); haptic("light");
    try { const r = await api("/portfolio/sync", { method: "POST" }); toast(r.total ? `Synced ${r.total} holding${r.total === 1 ? "" : "s"} from Groww` : "No holdings in your Groww account"); haptic("success"); refresh(); }
    catch (e: any) { haptic("error"); toast(e.message); }
    finally { setSyncing(false); }
  }
  const connect = () => { handOff("settings", "groww"); go("settings"); };

  const head = (
    <header className="top-bar" data-tour="invest">
      <h1 className="page-title">Invest</h1>
      <div className="row" style={{ gap: 8 }}>
        <GlassButtonGroup aria-label="Investments">
          {data?.hasKey && <GlassButtonGroupItem reveal="Sync from Groww" onClick={sync} disabled={syncing}><Icon name="refresh" style={syncing || loading ? { opacity: 0.4 } : undefined} /></GlassButtonGroupItem>}
          <GlassButtonGroupItem onClick={() => setLive(true)}><Icon name="trend" />Live price</GlassButtonGroupItem>
          <GlassButtonGroupSeparator />
          <GlassButtonGroupItem reveal="Add holding" onClick={() => setEdit("new")}><Icon name="plus" /></GlassButtonGroupItem>
        </GlassButtonGroup>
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
  const movers = [...priced].filter((h: any) => (side === "up" ? h.dayChangePct >= 0 : h.dayChangePct < 0)).sort((a: any, b: any) => (side === "up" ? b.dayChangePct - a.dayChangePct : a.dayChangePct - b.dayChangePct)).slice(0, 6);
  const others = data.totals.filter((t: any) => t.currency !== "INR");

  return (
    <div className="screen stack" style={{ gap: 20 }}>
      {head}
      {!data.hasKey && (
        <button className="upgrade" onClick={connect}>
          <span className="ic"><Icon name="trend" /></span>
          <span className="grow"><b>Connect Groww</b><small>Live prices and your demat holdings, from your own Groww API key</small></span>
          <Icon name="chevron" width={18} height={18} />
        </button>
      )}
      {data.notice && data.hasKey && <Notice kind="warning">{data.notice}</Notice>}

      {data.holdings.length === 0 ? (
        <div className="card"><Empty icon="trend" title="No holdings yet">
          <p className="subhead">{data.hasKey ? "Sync your demat holdings from Groww, or add a share by hand." : "Add the shares you own, or connect Groww to import them."}</p>
          <div className="row" style={{ gap: 8, justifyContent: "center" }}>{data.hasKey && <button className="btn primary small" onClick={sync}>Sync from Groww</button>}<button className="btn tinted small" onClick={() => setEdit("new")}>Add holding</button></div>
        </Empty></div>
      ) : (<>
        <section className="inv-hero rise" aria-label="Portfolio value">
          <div className="k">Portfolio value</div>
          <div className="big-num num">{inr ? (hide ? MASK : <CountUp id="pf-value" value={inr.value} format={(v) => plain(v, "INR")} />) : "—"}</div>
          {inr && <div className={`chg ${(rangeChg ?? inr.dayChange ?? 0) >= 0 ? "up" : "down"}`}>
            <span className="pill num">{pct(rangePct ?? inr.dayChangePct)}</span>
            <span className={`num ${cls(rangeChg ?? inr.dayChange)}`}>{hide ? "" : signed(rangeChg ?? inr.dayChange ?? 0, "INR")}</span>
            <span className="muted" style={{ fontWeight: 500 }}>{range === "ALL" ? "all time" : range === "1D" ? "today" : `past ${range.toLowerCase().replace("w", " week").replace("m", " month").replace("y", " year")}`}</span>
          </div>}
        </section>

        {hist.length > 1 && <LineChart key={range} points={hist.map((p) => ({ t: p.t, v: p.value }))} range={range} hide={hide} />}
        <RangePills value={range} onChange={setRange} id="pf-range" />

        {priced.length > 0 && <section aria-label="Top movers" className="rise">
          <div className="sec-head"><h2>Top movers</h2>
            <div className="range" style={{ flex: "none", width: 190 }}>
              {(["up", "down"] as const).map((s) => <button key={s} aria-pressed={side === s} onClick={() => setSide(s)}>{side === s && <motion.span layoutId="mv-knob" className="knob" />}<span>{s === "up" ? "Gainers" : "Losers"}</span></button>)}
            </div>
          </div>
          {movers.length ? <div className="mover-list">{movers.map((h: any) => (
            <button className="gl-card mover" key={h.id} onClick={() => setStock(h.symbol)}>
              <span className="between"><span className="logo">{initials(h.symbol)}</span><span className={`num ${cls(h.dayChangePct)}`} style={{ fontWeight: 650, fontSize: 14 }}>{pct(h.dayChangePct)}</span></span>
              <span><span className="sym" style={{ display: "block" }}>{h.symbol}</span><span className="nm truncate" style={{ display: "block" }}>{h.name}</span></span>
              <span className="px num">{plain(h.price, h.currency)}</span>
            </button>
          ))}</div> : <p className="footnote muted" style={{ padding: "4px 2px" }}>{side === "up" ? "Nothing is up today." : "Nothing is down today."}</p>}
        </section>}

        <section aria-label="Holdings" className="rise">
          <div className="sec-head"><h2>Holdings</h2>{data.hasKey ? <button onClick={() => { haptic("light"); setForce((n) => n + 1); }} disabled={loading}><Icon name="refresh" width={14} height={14} style={{ verticalAlign: -2, marginRight: 4 }} />{loading ? "Updating…" : data.fetchedAt ? `Updated ${relTime(data.fetchedAt)} · refresh` : "Refresh prices"}</button> : null}</div>
          <div className="list rows2">
            {data.holdings.map((h: any) => (
              <button className="r" key={h.id} onClick={() => (h.currency === "INR" && data.hasKey ? setStock(h.symbol) : setEdit(h))}>
                <span className="stock-logo">{initials(h.symbol)}</span>
                <span className="rt">{h.symbol}<small>{h.quantity} shares · avg {plain(h.avgPrice, h.currency)}{h.plan ? ` · ${h.plan}` : ""}</small></span>
                <span style={{ textAlign: "right" }}>
                  <span className="num" style={{ display: "block", fontWeight: 600 }}>{hide ? "••••" : h.value != null ? plain(h.value, h.currency) : plain(h.cost, h.currency)}</span>
                  <span className={`caption num ${cls(h.gain)}`}>{h.value != null ? pct(h.gainPct) : h.error ? "At cost" : "—"}</span>
                </span>
              </button>
            ))}
          </div>
          {others.length > 0 && <p className="footnote muted" style={{ padding: "8px 4px" }}>Holdings outside India are shown at cost: Groww prices NSE and BSE shares only.</p>}
        </section>
      </>)}
      <section aria-label="Market watch" className="rise">
        <div className="sec-head"><h2>Market watch</h2><button onClick={() => setMarket(true)}>{watch.length ? "Edit" : "Add"}</button></div>
        {watch.length > 0
          ? <div className="panel" style={{ padding: 10, overflow: "hidden" }}><TradingViewWidget symbols={watch} /></div>
          : <div className="card"><Empty icon="trend" title="Watch your markets"><p className="footnote muted">Paste a TradingView link to a stock, index or crypto and its live chart shows here.</p><button className="btn tinted small" onClick={() => setMarket(true)}>Add a TradingView link</button></Empty></div>}
      </section>
      {market && <MarketSheet onClose={() => setMarket(false)} />}
      {live && <LiveSheet suggestions={(data?.holdings ?? []).filter((h: any) => h.currency === "INR").map((h: any) => h.symbol)} onClose={() => setLive(false)} onPick={(sym) => { setLive(false); setTimeout(() => setStock(sym), 280); }} />}
      {stock && <StockSheet symbol={stock} onClose={() => setStock(null)} onEdit={(h) => { setStock(null); setEdit(h); }} />}
      {edit && <HoldingSheet holding={edit} onClose={() => setEdit(null)} />}
    </div>
  );
}

export function RangePills({ value, onChange, id }: { value: Range; onChange: (r: Range) => void; id: string }) {
  return (
    <div className="range" role="group" aria-label="Chart range">
      {RANGES.map((r) => <button key={r} aria-pressed={value === r} onClick={() => onChange(r)}>{value === r && <motion.span layoutId={id} className="knob" />}<span>{r === "ALL" ? "All" : r}</span></button>)}
    </div>
  );
}

/** Area line chart with a press-and-drag scrubber (pointer events, updated once per frame). */
function LineChart({ points, range, hide }: { points: { t: number; v: number }[]; range: Range; hide: boolean }) {
  const W = 400, H = 170, pad = 8;
  const { d, area, xs, ys } = useMemo(() => {
    const min = Math.min(...points.map((p) => p.v)), max = Math.max(...points.map((p) => p.v)), span = max - min || 1;
    const xs = points.map((_, i) => (i / (points.length - 1)) * W), ys = points.map((p) => pad + (1 - (p.v - min) / span) * (H - pad * 2));
    const d = xs.map((x, i) => `${i ? "L" : "M"}${x.toFixed(1)} ${ys[i].toFixed(1)}`).join("");
    return { d, area: `${d}L${W} ${H}L0 ${H}Z`, xs, ys };
  }, [points]);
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
      tip.current!.textContent = `${hide ? "••••" : plain(p.v, "INR")} · ${range === "1D" ? when.toLocaleTimeString("en-IN", { hour: "2-digit", minute: "2-digit" }) : when.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: range === "ALL" || range === "1Y" ? "2-digit" : undefined })}`;
    });
  };
  return (
    <div className="line-chart chart-draw" ref={box} style={{ ["--accent" as any]: up ? "var(--positive)" : "var(--negative)" }}
      onPointerDown={(e) => { setActive(true); move(e.clientX); }} onPointerMove={(e) => (active || e.pointerType === "mouse") && (setActive(true), move(e.clientX))}
      onPointerLeave={() => setActive(false)} onPointerUp={(e) => e.pointerType !== "mouse" && setActive(false)} onPointerCancel={() => setActive(false)}
      role="img" aria-label={`Portfolio value over ${range}: from ${plain(points[0].v, "INR")} to ${plain(points[points.length - 1].v, "INR")}`}>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" style={{ height: H }}>
        <defs><linearGradient id="lc-fill" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stopColor="currentColor" stopOpacity="0.22" /><stop offset="1" stopColor="currentColor" stopOpacity="0" /></linearGradient></defs>
        <g style={{ color: up ? "var(--positive)" : "var(--negative)" }}><path className="area" d={area} /><path className="stroke" d={d} /></g>
      </svg>
      <div className="scrub" ref={line} style={{ opacity: active ? 1 : 0, transition: "opacity 160ms var(--ease-out)" }}><i ref={dot as any} /><div className="tipv" ref={tip} /></div>
    </div>
  );
}

/** One stock: live price, its chart, your position, and the buy keypad. */
function StockSheet({ symbol, onClose, onEdit }: { symbol: string; onClose: () => void; onEdit: (h: any) => void }) {
  const sheet = useSheetClose(onClose);
  const [range, setRange] = useState<Range>("1M");
  // Always the price right now: every load (and the refresh button, and every 30 s while open) skips the cache.
  const [tick, setTick] = useState(0);
  const { data, error, loading } = useLoad(() => api(`/portfolio/stock/${encodeURIComponent(symbol)}?range=${range}&refresh=1`), [symbol, range, tick]);
  useEffect(() => { const t = setInterval(() => { if (document.visibilityState === "visible") setTick((n) => n + 1); }, 30000); return () => clearInterval(t); }, []);
  const [buy, setBuy] = useState(false);
  const [hide] = useHideAmounts();
  const q = data?.quote;
  const h = data?.holding;
  return (
    <Sheet closeRef={sheet.ref} title={symbol} onClose={onClose} cancelLabel="Close">
      {error && <p className="error">{error}</p>}
      {!data && !error && <Skeleton h={260} />}
      {q && <>
        <div className="inv-hero">
          <div className="row" style={{ gap: 12 }}><span className="stock-logo">{initials(symbol)}</span><div><b style={{ fontSize: 17 }}>{symbol}</b><div className="footnote muted">NSE · {data.stale ? "last saved price (Groww unreachable)" : `live price · ${new Date(data.fetchedAt).toLocaleTimeString("en-GB", { hour: "2-digit", minute: "2-digit", second: "2-digit" })}`}</div></div>
            <button className="circle-btn" style={{ marginLeft: "auto" }} aria-label="Refresh the live price" disabled={loading} onClick={() => { haptic("light"); setTick((n) => n + 1); }}><Icon name="refresh" style={loading ? { opacity: 0.4 } : undefined} /></button></div>
          <div className="big-num num" style={{ marginTop: 12 }}>{plain(q.last, "INR")}</div>
          {q.dayChangePct != null && <div className={`chg ${q.dayChange >= 0 ? "up" : "down"}`}><span className="pill num">{pct(q.dayChangePct)}</span><span className={`num ${cls(q.dayChange)}`}>{signed(q.dayChange, "INR")} today</span></div>}
        </div>
        {data.points.length > 1 && <LineChart key={range} points={data.points.map((p: any) => ({ t: p.t, v: p.close }))} range={range} hide={false} />}
        <RangePills value={range} onChange={setRange} id="st-range" />
        <div className="list rows2">
          {q.high52 != null && <div className="r"><span className="rt">52-week range</span><span className="rv num">{plain(q.low52, "INR")} – {plain(q.high52, "INR")}</span></div>}
          {q.volume != null && <div className="r"><span className="rt">Volume today</span><span className="rv num">{Number(q.volume).toLocaleString("en-IN")}</span></div>}
          {h && <div className="r"><span className="rt">Your position<small>{h.quantity} shares at {plain(h.avgPrice, "INR")}</small></span><span className={`rv num ${cls(q.last - h.avgPrice)}`}>{hide ? "••••" : signed((q.last - h.avgPrice) * h.quantity, "INR")}</span></div>}
        </div>
        <div className="duo">
          {h && <button className="btn gray" onClick={() => onEdit({ ...h, symbol, currency: "INR" })}>Edit holding</button>}
          <button className="btn primary" style={h ? undefined : { gridColumn: "1 / -1" }} onClick={() => setBuy(true)}><Icon name="plus" />Add to Invest</button>
        </div>
        <p className="caption faint">Folio records what you bought; it doesn't place orders.</p>
      </>}
      {buy && q && <BuySheet symbol={symbol} price={q.last} holding={h} onClose={() => setBuy(false)} />}
    </Sheet>
  );
}

/** Add to Invest: type an amount in rupees; Folio records the shares it buys at today's price. */
function BuySheet({ symbol, price, holding, onClose }: { symbol: string; price: number; holding: any; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh } = useApp();
  const [amt, setAmt] = useState("");
  const [busy, setBusy] = useState(false);
  const n = Number(amt || 0), shares = Math.floor((n / price) * 10000) / 10000;
  const key = (k: string) => setAmt((a) => (k === "del" ? a.slice(0, -1) : k === "." ? (a.includes(".") ? a : (a || "0") + ".") : (a + k).replace(/^0(\d)/, "$1").slice(0, 9)));
  async function save() {
    if (!(shares > 0)) return;
    setBusy(true);
    try {
      if (holding) {
        const q = holding.quantity + shares, avg = (holding.quantity * holding.avgPrice + n) / q;
        await api(`/holdings/${holding.id}`, { method: "PATCH", body: { quantity: Math.round(q * 10000) / 10000, avgPrice: Math.round(avg * 100) / 100 } });
      } else await api("/holdings", { method: "POST", body: { symbol, name: symbol, quantity: shares, avgPrice: price, currency: "INR" } });
      refresh(); toast(`Recorded ${shares} ${symbol}`); sheet.dismiss();
    } catch (e: any) { toast(e.message); } finally { setBusy(false); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Add to Invest" onClose={onClose}>
      <div className="kp-amount">
        <div className="big-num num">₹{amt ? Number(amt).toLocaleString("en-IN", { maximumFractionDigits: 2 }) + (amt.endsWith(".") ? "." : "") : "0"}</div>
        <div className="s num">{shares > 0 ? `≈ ${shares} ${symbol} at ${plain(price, "INR")}` : `${symbol} at ${plain(price, "INR")}`}</div>
      </div>
      <div className="quick-amts">{[1000, 5000, 10000].map((v) => <button key={v} onClick={() => setAmt(String(v))}>₹{v.toLocaleString("en-IN")}</button>)}</div>
      <div className="pad">
        {["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"].map((k) => <button key={k} onClick={() => key(k)} aria-label={k === "del" ? "Delete" : k}>{k === "del" ? <Icon name="back" /> : k}</button>)}
      </div>
      <button className="btn primary block" disabled={!(shares > 0) || busy} onClick={save}>{busy ? "Saving…" : shares > 0 ? `Record buy of ₹${n.toLocaleString("en-IN")}` : "Enter an amount"}</button>
    </Sheet>
  );
}

function HoldingSheet({ holding, onClose }: { holding: any | "new"; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { refresh } = useApp();
  const h = holding === "new" ? null : holding;
  const [f, setF] = useState({ symbol: h?.symbol ?? "", name: h?.name ?? "", quantity: h ? String(h.quantity) : "", avgPrice: h ? String(h.avgPrice) : "", currency: h?.currency ?? "INR", plan: h?.plan ?? "" });
  const [error, setError] = useState("");
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  async function save() {
    try { await api(h ? `/holdings/${h.id}` : "/holdings", { method: h ? "PATCH" : "POST", body: { ...f, name: f.name || f.symbol } }); refresh(); toast("Holding saved"); sheet.dismiss(); } catch (e: any) { setError(e.message); }
  }
  async function remove() {
    if (!(await confirmAction({ title: `Remove ${h.symbol}?`, message: "Your quantity and purchase price for this holding will be deleted.", confirm: "Remove Holding", destructive: true }))) return;
    await api(`/holdings/${h.id}`, { method: "DELETE" }); refresh(); toast("Holding removed"); sheet.dismiss();
  }
  return (
    <Sheet closeRef={sheet.ref} title={h ? h.symbol : "New holding"} onClose={onClose} action={<button className="btn plain" style={{ fontWeight: 700 }} onClick={save}>Save</button>}>
      <div className="form-row">
        <Field label="NSE symbol"><input className="input" value={f.symbol} onChange={(e) => setF({ ...f, symbol: e.target.value.toUpperCase() })} placeholder="e.g. RELIANCE" autoCapitalize="characters" autoFocus={!h} /></Field>
        <Field label="Currency"><select className="input" value={f.currency} onChange={set("currency")}>{CURRENCIES.map((c) => <option key={c}>{c}</option>)}</select></Field>
      </div>
      <Field label="Company name"><input className="input" value={f.name} onChange={set("name")} placeholder="Optional" /></Field>
      <div className="form-row">
        <Field label="Quantity"><input className="input num" inputMode="decimal" value={f.quantity} onChange={set("quantity")} /></Field>
        <Field label="Average price"><input className="input num" inputMode="decimal" value={f.avgPrice} onChange={set("avgPrice")} /></Field>
      </div>
      <Field label="Your plan"><input className="input" list="holding-plans" value={f.plan} onChange={set("plan")} placeholder="e.g. Long-term keep, Watch, Buy more" maxLength={60} /></Field>
      <datalist id="holding-plans"><option value="Long-term keep" /><option value="Watch" /><option value="Buy more" /><option value="Sell at target" /></datalist>
      <p className="footnote muted">Use the NSE trading symbol (BSE: prefix with BSE:). Groww prices Indian shares; others are shown at cost.</p>
      {error && <p className="error" role="alert">{error}</p>}
      {h && <button className="btn danger block" onClick={remove}><Icon name="trash" />Remove holding</button>}
    </Sheet>
  );
}

/** Live price: any NSE share, straight from Groww at this moment. */
function LiveSheet({ suggestions, onClose, onPick }: { suggestions: string[]; onClose: () => void; onPick: (symbol: string) => void }) {
  const sheet = useSheetClose(onClose);
  const [q, setQ] = useState("");
  const sym = q.trim().toUpperCase();
  const ok = /^[A-Z0-9:&.\-]{1,24}$/.test(sym);
  return (
    <Sheet closeRef={sheet.ref} title="Live price" onClose={onClose} cancelLabel="Close">
      <p className="subhead muted">Type an NSE symbol to see its price from Groww right now, with today's change and chart.</p>
      <form className="row" onSubmit={(e) => { e.preventDefault(); if (ok) onPick(sym); }}>
        <div className="search grow"><Icon name="search" /><input className="input" autoFocus autoCapitalize="characters" placeholder="e.g. RELIANCE, INFY, TCS" value={q} onChange={(e) => setQ(e.target.value)} aria-label="NSE symbol" /></div>
        <button className="btn primary" disabled={!ok}>Show</button>
      </form>
      {suggestions.length > 0 && <>
        <span className="footnote muted">Your holdings</span>
        <div className="chips">{suggestions.map((s) => <button key={s} className="chip" onClick={() => onPick(s)}>{s}</button>)}</div>
      </>}
      <p className="caption faint">Prices come from your Groww connection. Use the exchange prefix for BSE, e.g. BSE:RELIANCE.</p>
    </Sheet>
  );
}
