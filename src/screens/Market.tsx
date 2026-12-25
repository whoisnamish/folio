/**
 * The Indian market, from NSE's public data: main indices, the day's movers, any share with its chart,
 * and every other tool NSE offers. The data's own time is on everything; up and down are said with a
 * sign and a word, not colour alone.
 */
import { Btn, IconBtn, TextInput } from "../ui/controls.tsx";
import { useEffect, useMemo, useState } from "react";
import { takeHandoff } from "../ui/prefs.ts";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { NSE_NAMES } from "../../shared/nseNames.ts";
import { pct, plain, signed } from "../format.ts";
import { ShareLogo } from "../ui/ShareLogo.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Empty, Segmented, Sheet, Skeleton, useLoad, useSheetClose } from "../ui/kit.tsx";
import { BuySheet, LineChart } from "./Invest.tsx";

interface Result { data: any; fetchedAt: string; stale: boolean; updating?: boolean }
const call = (server: "live" | "history", tool: string, args: object = {}, quick = false) => api<Result>("/nse/call", { method: "POST", body: { server, tool, args, quick } });
const cls = (n: number | null | undefined) => (!n ? "muted" : n > 0 ? "pos" : "neg");
const move = (n: number | null | undefined) => (!n ? "No change" : n > 0 ? "Up" : "Down");
const num = (n: number) => n.toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** In India's time, which is what NSE's figures are in. */
const at = (iso: string | null | undefined) => { const d = iso ? new Date(iso) : null; return d && !Number.isNaN(+d) ? `${d.toLocaleString("en-GB", { day: "numeric", month: "short", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" })} IST` : ""; };
/** "24-Dec-2026 15:50" → "24 Dec, 15:50 IST" */
const nseAt = (s: string | undefined) => { const m = s?.match(/^(\d+)-(\w{3})-\d{4} (\d\d:\d\d)/); return m ? `${Number(m[1])} ${m[2]}, ${m[3]} IST` : ""; };
const MAIN = ["NIFTY 50", "NIFTY BANK", "NIFTY NEXT 50", "NIFTY MIDCAP 100", "NIFTY SMLCAP 100", "NIFTY IT", "NIFTY AUTO", "NIFTY PHARMA", "INDIA VIX"];

export function Market() {
  const { go } = useApp();
  const idx = useLoad(() => call("live", "cm_get_live_indices", { group: "", nameFilter: "" }, true), [], { then: () => call("live", "cm_get_live_indices", { group: "", nameFilter: "" }) });
  const mv = useLoad(() => call("live", "nse_get_market_movers", { indexName: "NIFTY", limit: 6 }, true), [], { then: () => call("live", "nse_get_market_movers", { indexName: "NIFTY", limit: 6 }) });
  const [side, setSide] = useState<"gainers" | "losers">("gainers");
  const [q, setQ] = useState("");
  const [stock, setStock] = useState<string | null>(() => takeHandoff("share"));
  useEffect(() => { const on = () => { const s = takeHandoff("share"); if (s) setStock(s); }; addEventListener("folio:handoff", on); return () => removeEventListener("folio:handoff", on); }, []);
  const [tools, setTools] = useState(false);
  const all: any[] = useMemo(() => Object.values(idx.data?.data?.indices ?? {}).flat(), [idx.data]);
  const main = MAIN.map((n) => all.find((i) => i.indexName === n)).filter(Boolean);
  const rows: any[] = (mv.data?.data?.[side] ?? []).filter((s: any) => (side === "gainers" ? s.perChange > 0 : s.perChange < 0));
  return (
    <div className="screen stack mk" style={{ gap: 20 }}>
      <header className="top-bar">
        <div className="row" style={{ gap: 10 }}><IconBtn icon="back" label="Back to Invest" onClick={() => go("invest")} /><h1 className="page-title">Market</h1></div>
        {idx.data && <span className="mk-time">{idx.data.stale || idx.data.updating ? "Last saved, " : ""}{nseAt(main[0]?.timeVal) || at(idx.data.fetchedAt)}</span>}
      </header>
      <div className="search"><TextInput className="input" type="search" placeholder="Search a share, like Infosys" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search shares" autoCapitalize="off" autoCorrect="off" /></div>
      {q.trim() ? <Search q={q.trim()} onPick={setStock} /> : <>
        <section aria-label="Main indices">
          {idx.error && <p className="error">{idx.error}</p>}
          {!idx.data && !idx.error && <Skeleton h={96} />}
          {main.length > 0 && <div className="mk-idx">{main.map((i) => (
            <div className="panel" key={i.indexName}><small>{i.indexName === "INDIA VIX" ? "India VIX" : i.indexName.replace(/^NIFTY/, "Nifty").replace(/BANK|NEXT|MIDCAP|AUTO|PHARMA/g, (w: string) => w[0] + w.slice(1).toLowerCase()).replace("SMLCAP", "Smallcap")}</small><b className="num">{num(i.last)}</b><span className={`num ${cls(i.percChange)}`}><Arrow n={i.percChange} />{pct(i.percChange)}</span></div>
          ))}</div>}
        </section>
        {!mv.error && <section aria-label="Movers in the Nifty 50">
          <div className="sec-head"><h2>Nifty 50 movers</h2><div style={{ width: 190 }}><Segmented label="Movers" value={side} onChange={setSide} options={[{ value: "gainers", label: "Gainers" }, { value: "losers", label: "Losers" }]} /></div></div>
          {!mv.data && !mv.error && <Skeleton h={300} />}
          {mv.data && <div className="panel" style={{ padding: "6px 10px" }}>{rows.map((s) => <StockRow key={s.symbol} symbol={s.symbol} price={s.ltp} change={s.perChange} onClick={() => setStock(s.symbol)} />)}{rows.length === 0 && <Empty icon="trend" title={side === "gainers" ? "Nothing is up" : "Nothing is down"} />}</div>}
          {mv.data && <p className="mk-foot">{mv.data.stale || mv.data.updating ? "Last saved copy. " : ""}Checked {at(mv.data.data.gainersUpdatedAt ?? mv.data.fetchedAt)}. The market is open Monday to Friday, 9:15 to 15:30 IST; outside that these are the last trading day's.</p>}
        </section>}
        {mv.error && !idx.error && <p className="error">{mv.error}</p>}
        <button className="upgrade mk-all" onClick={() => setTools(true)}><span className="ic"><Icon name="grid" /></span><span className="grow"><b>All NSE data</b><small>Dividends, volatility, comparisons, volumes and more</small></span><Icon name="chevron" width={18} height={18} /></button>
      </>}
      <p className="mk-foot">Data from NSE. For information only, not investment advice.</p>
      {stock && <MarketStock symbol={stock} onClose={() => setStock(null)} />}
      {tools && <Tools onClose={() => setTools(false)} />}
    </div>
  );
}
const Arrow = ({ n }: { n: number | null | undefined }) => (n ? <Icon name={n > 0 ? "up" : "down"} width={13} height={13} aria-label={move(n)} /> : null);

function StockRow({ symbol, price, change, note, onClick }: { symbol: string; price?: number | null; change?: number | null; note?: string; onClick: () => void }) {
  return (
    <button className="tx" data-tap="share" onClick={onClick}>
      <ShareLogo symbol={symbol} className="ic" />
      <span className="t"><b>{NSE_NAMES[symbol] ?? symbol}</b><small>{note ?? symbol}</small></span>
      <span className="a">{price != null && <b className="num">{plain(price, "INR")}</b>}{change != null && <small className={`num ${cls(change)}`}><Arrow n={change} />{pct(change)}</small>}</span>
    </button>
  );
}

function Search({ q, onPick }: { q: string; onPick: (s: string) => void }) {
  const [late, setLate] = useState(q);
  useEffect(() => { const t = setTimeout(() => setLate(q), 320); return () => clearTimeout(t); }, [q]);
  const lq = q.toLowerCase();
  const known = Object.entries(NSE_NAMES).filter(([s, n]) => s.toLowerCase().startsWith(lq) || n.toLowerCase().split(/[\s(,]+/).some((w) => w.startsWith(lq)) || n.toLowerCase().includes(lq)).map(([s]) => s).slice(0, 6);
  const { data, error, loading } = useLoad(() => (late.length > 1 ? call("history", "search_symbols", { query: late.toUpperCase() }) : Promise.resolve(null)), [late]);
  // Shares that stopped trading stay in NSE's list for years; leave those out.
  const results: any[] = data?.data?.results ?? [], newest = results.reduce((a, r) => (r.last_date > a ? r.last_date : a), "");
  const found = results.filter((r) => r.last_date === newest && !known.includes(r.symbol)).slice(0, 20);
  const by = new Map(results.map((r) => [r.symbol, r]));
  return (
    <section aria-label="Results">
      {known.length + found.length > 0 && <div className="panel" style={{ padding: "6px 10px" }}>{[...known, ...found.map((r) => r.symbol)].map((s) => <StockRow key={s} symbol={s} price={by.get(s)?.last_close} change={by.get(s)?.pct_change} onClick={() => onPick(s)} />)}</div>}
      {error && <p className="error">{error}</p>}
      {!error && known.length + found.length === 0 && (loading || late !== q ? <Skeleton h={120} /> : <Empty icon="search" title="No share by that name"><p className="footnote muted">NSE finds smaller companies by symbol, such as TATACHEM.</p></Empty>)}
    </section>
  );
}

const RANGES = ["1M", "3M", "1Y"] as const;
/** One share: price now, the year's range, its chart, and adding it to your holdings. */
export function MarketStock({ symbol, holding, onEdit, onClose }: { symbol: string; holding?: any; onEdit?: () => void; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const [range, setRange] = useState<(typeof RANGES)[number]>("3M");
  const { data, error, loading } = useLoad(() => api(`/nse/stock/${encodeURIComponent(symbol)}?range=${range}&quick=1`), [symbol, range], { then: () => api(`/nse/stock/${encodeURIComponent(symbol)}?range=${range}`) });
  const [buy, setBuy] = useState(false);
  const q = data?.quote, spot = q && q.high52 && q.low52 ? Math.max(0, Math.min(100, ((q.last - q.low52) / (q.high52 - q.low52)) * 100)) : null;
  return (
    <Sheet closeRef={sheet.ref} title={symbol} onClose={onClose} variant="plain" layer="share">
      <div className="cs-top"><IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} /><div className="cs-month"><span>{symbol}</span></div><span style={{ width: 44 }} aria-hidden="true" /></div>
      {error && <Empty icon="search" title={/not found/i.test(error) ? `NSE has no share called ${symbol}` : "No price right now"}><p className="footnote muted">{error}</p></Empty>}
      {!q && !error && <Skeleton h={360} />}
      {q && <>
        <div className="mk-hero"><small>{NSE_NAMES[symbol] ?? "NSE"}</small><b className="num">{plain(q.last, "INR")}</b>
          <span className={`num ${cls(q.dayChange)}`}><Arrow n={q.dayChange} />{signed(q.dayChange ?? 0, "INR")} ({pct(q.dayChangePct)})</span>
          <em>{data.stale || data.updating ? "Last saved price, " : ""}{at(data.fetchedAt)}</em></div>
        <div style={{ opacity: loading ? 0.5 : 1, transition: "opacity 160ms" }}>{data.points.length > 1 ? <LineChart key={data.points.length} points={data.points.map((p: any) => ({ t: p.t, v: p.close }))} range={range} hide={false} /> : <p className="footnote muted" style={{ textAlign: "center" }}>No chart for this share.</p>}</div>
        <Segmented label="Chart range" value={range} onChange={setRange} options={RANGES.map((r) => ({ value: r, label: r }))} />
        {spot != null && <div className="mk-range"><div className="between"><span>52-week low<b className="num">{plain(q.low52, "INR")}</b></span><span style={{ textAlign: "right" }}>52-week high<b className="num">{plain(q.high52, "INR")}</b></span></div><div className="mk-bar"><i style={{ left: `${spot}%` }} /></div></div>}
        {holding && <div className="cs-rows mk-own"><div><span>You own</span><b className="num">{holding.quantity} at {plain(holding.avgPrice, "INR")}</b></div>{holding.gain != null && <div><span>Your gain</span><b className={`num ${cls(holding.gain)}`}>{signed(holding.gain, "INR")}</b></div>}</div>}
        <p className="mk-foot">Data from NSE. For information only, not investment advice.</p>
        <div className="ad-bar"><Btn className="primary sheet-go" onClick={() => setBuy(true)}><Icon name="plus" />{holding ? "Bought more" : "I own this"}</Btn>{onEdit && <IconBtn className="sheet-more" icon="pencil" label="Edit holding" onClick={onEdit} />}</div>
      </>}
      {buy && q && <BuySheet symbol={symbol} price={q.last} holding={holding} onClose={() => { setBuy(false); }} />}
    </Sheet>
  );
}

// ---------------------------------------------------------------- every tool
interface Tool { name: string; description: string; server: "live" | "history"; inputSchema: { properties?: Record<string, { type?: string; description?: string }>; required?: string[] } }
/** "cm_get_live_indices" → "Live indices" */
const words = (n: string) => { const w = n.replace(/^(cm_|nse_)/, "").replace(/^get_/, "").replace(/_/g, " ").replace(/allstocks/, "all stocks"); return w[0].toUpperCase() + w.slice(1); };
const label = (k: string) => { const w = k.replace(/([A-Z])/g, " $1").replace(/_/g, " ").toLowerCase(); return w[0].toUpperCase() + w.slice(1); };
function Tools({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { data, error } = useLoad(() => api<{ tools: Tool[] }>("/nse/tools"), []);
  const [q, setQ] = useState(""), [tool, setTool] = useState<Tool | null>(null);
  const list = (data?.tools ?? []).filter((t) => `${t.name} ${words(t.name)}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <Sheet closeRef={sheet.ref} title="All NSE data" onClose={onClose} variant="plain" layer="nse-tools">
      <div className="cs-top"><IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} /><div className="cs-month"><span>All NSE data</span></div><span style={{ width: 44 }} aria-hidden="true" /></div>
      {error && <p className="error">{error}</p>}
      {!data && !error && <Skeleton h={400} />}
      {data && <div className="search"><TextInput className="input" type="search" placeholder="Find a tool" aria-label="Find a tool" value={q} onChange={(e) => setQ(e.target.value)} /></div>}
      {(["live", "history"] as const).map((s) => { const ts = list.filter((t) => t.server === s); return ts.length > 0 && (
        <section key={s}><div className="day-head"><span>{s === "live" ? "Live, a few minutes behind" : "End of day, about five years"}</span></div>
          <div className="panel" style={{ padding: "6px 10px" }}>{ts.map((t) => <button className="tx bl" key={t.name} onClick={() => setTool(t)}><span className="t"><b>{words(t.name)}</b><small className="mk-2">{t.description.split(/\n|(?<=\.)\s/)[0]}</small></span><Icon name="chevron" className="chev" /></button>)}</div></section>); })}
      {tool && <ToolSheet tool={tool} onClose={() => setTool(null)} />}
    </Sheet>
  );
}
const today = () => new Date().toLocaleDateString("en-CA", { timeZone: "Asia/Kolkata" });
/** A form made from the tool's own inputs. Every required one is sent, even when it has a default. */
function ToolSheet({ tool, onClose }: { tool: Tool; onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const props = Object.entries(tool.inputSchema.properties ?? {}), need = tool.inputSchema.required ?? [];
  const guess = (k: string, p: { type?: string; description?: string }) => (/^date$|endDate|toDate/.test(k) ? today() : /fromDate/.test(k) ? new Date(Date.now() - 365 * 864e5).toISOString().slice(0, 10) : p.type === "integer" ? (/days/i.test(k) ? "30" : /months/i.test(k) ? "3" : "10") : /^symbol$/.test(k) ? "RELIANCE" : /^symbols$/.test(k) ? "RELIANCE, TCS" : /^indexName$/.test(k) ? (tool.name === "nse_get_market_movers" ? "NIFTY" : "NIFTY 50") : /indexNames/.test(k) ? "NIFTY 50, NIFTY BANK" : /direction/.test(k) ? "gain" : /^index$/.test(k) ? "gainers" : "");
  const [v, setV] = useState<Record<string, string>>(() => Object.fromEntries(props.map(([k, p]) => [k, guess(k, p)])));
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [res, setRes] = useState<Result | null>(null);
  async function run() {
    setBusy(true); setError("");
    const args: Record<string, unknown> = {};
    for (const [k, p] of props) { const x = v[k].trim(); if (!x && !need.includes(k)) continue; args[k] = p.type === "integer" ? Math.trunc(Number(x) || 0) : p.type === "number" ? Number(x) || 0 : p.type === "boolean" ? x === "true" : p.type === "array" ? x.split(",").map((s) => s.trim()).filter(Boolean) : x; }
    try { setRes(await call(tool.server, tool.name, args)); } catch (e: any) { setRes(null); setError(e.message); } finally { setBusy(false); }
  }
  useEffect(() => { if (!props.length) run(); }, []);
  return (
    <Sheet closeRef={sheet.ref} title={words(tool.name)} onClose={onClose} variant="plain" layer="nse-tool">
      <div className="cs-top"><IconBtn icon="back" label="Back" onClick={() => sheet.dismiss()} /><div className="cs-month"><span className="truncate">{words(tool.name)}</span></div><span style={{ width: 44 }} aria-hidden="true" /></div>
      <p className="mk-desc">{tool.description.split("\n")[0]}</p>
      <form className="stack" style={{ gap: 12 }} onSubmit={(e) => { e.preventDefault(); run(); }}>
        {props.map(([k, p]) => <label className="field" key={k}><span>{label(k)}</span><TextInput className="input" inputMode={p.type === "integer" ? "numeric" : undefined} value={v[k]} onChange={(e) => setV({ ...v, [k]: e.target.value })} /><small className="footnote muted">{p.description}</small></label>)}
        <Btn className="btn primary block" disabled={busy}>{busy ? "Asking NSE…" : "Run"}</Btn>
      </form>
      {error && <p className="error" role="alert">{error}</p>}
      {res && <Answer r={res} />}
    </Sheet>
  );
}
/** The first list of records in the answer as a table, with the single facts above it; anything else as it came. */
function Answer({ r }: { r: Result }) {
  const [raw, setRaw] = useState(false);
  const { facts, tables } = useMemo(() => {
    const facts: [string, unknown][] = [], tables: { name: string; rows: any[] }[] = [];
    const walk = (o: any, path: string, depth: number) => {
      if (Array.isArray(o)) { if (o.length && typeof o[0] === "object" && o[0] && !Array.isArray(o[0])) tables.push({ name: path, rows: o }); else if (o.length && typeof o[0] !== "object") facts.push([path, o.join(", ")]); return; }
      if (o && typeof o === "object") { if (depth < 4) for (const [k, x] of Object.entries(o)) walk(x, k, depth + 1); return; }
      if (path && o !== null && o !== "") facts.push([path, o]);
    };
    walk(r.data, "", 0);
    return { facts: facts.filter(([k]) => !/query_ms|^source$/.test(k)).slice(0, 24), tables: tables.slice(0, 6) };
  }, [r]);
  const show = (x: unknown) => (typeof x === "number" ? x.toLocaleString("en-IN", { maximumFractionDigits: 2 }) : x == null ? "" : typeof x === "object" ? JSON.stringify(x) : String(x));
  return (
    <div className="stack" style={{ gap: 14 }}>
      <div className="day-head between"><span>{r.stale ? "Last saved answer" : "Answer"}, {at(r.fetchedAt)}</span><Btn className="btn plain small" onClick={() => setRaw(!raw)}>{raw ? "Table" : "Raw"}</Btn></div>
      {raw || (!facts.length && !tables.length) ? <pre className="mk-raw">{typeof r.data === "string" ? r.data : JSON.stringify(r.data, null, 2).slice(0, 40000)}</pre> : <>
        {facts.length > 0 && <div className="cs-rows mk-own">{facts.map(([k, x], i) => <div key={k + i}><span>{label(k)}</span><b className="num">{show(x)}</b></div>)}</div>}
        {tables.map((t) => { const cols = Object.keys(t.rows[0]).slice(0, 14); return (
          <div key={t.name}>{t.name && tables.length > 1 && <div className="day-head"><span>{label(t.name)}</span></div>}<div className="mk-table" data-no-pull tabIndex={0} role="region" aria-label={label(t.name || "Results")}><table><thead><tr>{cols.map((c) => <th key={c}>{label(c)}</th>)}</tr></thead><tbody>{t.rows.slice(0, 100).map((row, i) => <tr key={i}>{cols.map((c) => <td key={c} className={typeof row[c] === "number" ? "num" : ""}>{show(row[c])}</td>)}</tr>)}</tbody></table></div>{t.rows.length > 100 && <p className="mk-foot">First 100 of {t.rows.length}.</p>}</div>); })}
      </>}
    </div>
  );
}
