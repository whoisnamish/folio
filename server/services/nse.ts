/**
 * NSE's two public MCP servers (National Stock Exchange of India), called straight from this server:
 *   live     prices, indices, gainers and losers, a minute or three behind
 *   history  end-of-day data, about five years back
 * No key is needed. NSE publishes no limits, so calls are cached, shared and at most three at a time.
 * If NSE can't be reached, the last good answer is returned with its time; nothing is ever made up.
 */
import { createHash } from "node:crypto";
import { get, now, run } from "../db.js";
import { HttpError } from "../auth.js";

const SERVERS = { live: "https://mcp.nseindia.in/cmmkt/mcp", history: "https://mcp.nseindia.in/bhavcopy/cm/mcp" } as const;
export type NseServer = keyof typeof SERVERS;
/** Only these two names, never a link from a request. */
export const isServer = (v: unknown): v is NseServer => typeof v === "string" && Object.hasOwn(SERVERS, v);
/** Maintenance for NSE's own server, not data. */
const HIDDEN = new Set(["force_gc"]);
const TTL = { live: 60e3, history: 6 * 3600e3, tools: 24 * 3600e3 };

export interface NseTool { name: string; description: string; inputSchema: Schema; server: NseServer }
interface Schema { type?: string; properties?: Record<string, { type?: string; description?: string; items?: { type?: string } }>; required?: string[]; additionalProperties?: unknown }
/** `updating`: an older answer given at once because the caller asked to be quick; asking again (not quickly) gets the new one. */
export interface NseResult { data: any; fetchedAt: string; stale: boolean; updating?: boolean }
/** NSE answered, and the answer was "no" (an unknown symbol, say). Not a reason to show older data. */
class NseSaysNo extends Error {}

type Wire = { listTools(): Promise<{ tools: any[] }>; callTool(name: string, args: object): Promise<any>; close(): Promise<void> };
async function open(server: NseServer): Promise<Wire> {
  const [{ Client }, { StreamableHTTPClientTransport }] = await Promise.all([import("@modelcontextprotocol/sdk/client/index.js"), import("@modelcontextprotocol/sdk/client/streamableHttp.js")]);
  const c = new Client({ name: "folio", version: "1.0.0" });
  await c.connect(new StreamableHTTPClientTransport(new URL(SERVERS[server])), { timeout: 10000 });
  return { listTools: () => c.listTools(undefined, { timeout: 15000 }) as any, callTool: (name, args) => c.callTool({ name, arguments: args as any }, undefined, { timeout: 20000 }), close: () => c.close() };
}
let connect = open;
/** Tests swap in a pretend NSE. */
export function setNse(f: typeof open | null) { connect = f ?? open; tools.clear(); lines.clear(); }

let busy = 0; const waiting: (() => void)[] = [];
/** One open connection per server, reused: opening one costs more than the question itself. */
const lines = new Map<NseServer, { wire: Promise<Wire>; used: number }>();
const IDLE = 45e3;
function line(server: NseServer): Promise<Wire> {
  const l = lines.get(server);
  if (l && Date.now() - l.used < IDLE) { l.used = Date.now(); return l.wire; }
  if (l) hangUp(server);
  const wire = connect(server); wire.catch(() => {});
  lines.set(server, { wire, used: Date.now() });
  setTimeout(() => { const x = lines.get(server); if (x && x.wire === wire && Date.now() - x.used >= IDLE) hangUp(server); }, IDLE * 2).unref?.();
  return wire;
}
function hangUp(server: NseServer) { const l = lines.get(server); lines.delete(server); l?.wire.then((w) => w.close()).catch(() => {}); }
async function withClient<T>(server: NseServer, fn: (c: Wire) => Promise<T>): Promise<T> {
  if (busy >= 3) { if (waiting.length >= 60) throw new Error("busy"); await new Promise<void>((r) => waiting.push(r)); }
  busy++;
  try {
    const reused = lines.has(server);
    try { return await fn(await line(server)); }
    catch (e) {
      if (e instanceof NseSaysNo) throw e;
      hangUp(server);
      if (!reused) throw e;
      return await fn(await line(server)); // an old connection may simply have gone quiet: once more on a new one
    }
  } finally { busy--; waiting.shift()?.(); }
}

const tools = new Map<NseServer, { at: number; list: NseTool[] }>();
export async function nseTools(server: NseServer): Promise<NseTool[]> {
  const hit = tools.get(server);
  if (hit && Date.now() - hit.at < TTL.tools) return hit.list;
  const key = `nse:tools:${server}`;
  const row = await get<{ payload: string; fetched_at: string }>("SELECT payload, fetched_at FROM market_cache WHERE key = ?", key);
  if (row && !hit && Date.now() - Date.parse(row.fetched_at) < TTL.tools) { const list = JSON.parse(row.payload); tools.set(server, { at: Date.parse(row.fetched_at), list }); return list; }
  try {
    const list = (await withClient(server, (c) => c.listTools())).tools.filter((t) => !HIDDEN.has(t.name)).map((t) => ({ name: String(t.name), description: String(t.description ?? ""), inputSchema: t.inputSchema ?? {}, server }));
    tools.set(server, { at: Date.now(), list });
    await store(key, list);
    return list;
  } catch { if (hit) return hit.list; if (row) return JSON.parse(row.payload); throw new HttpError(502, "NSE can't be reached right now. Try again in a minute."); }
}
const store = (key: string, v: unknown) => run("INSERT INTO market_cache(key,payload,fetched_at) VALUES (?,?,?) ON CONFLICT(key) DO UPDATE SET payload=excluded.payload, fetched_at=excluded.fetched_at", key, JSON.stringify(v), now());

/** Checks arguments against the tool's own schema before anything is sent. */
export function checkArgs(schema: Schema, args: unknown): Record<string, unknown> {
  if (args == null) args = {};
  if (typeof args !== "object" || Array.isArray(args)) throw new HttpError(400, "Send the tool's inputs as an object.");
  const props = schema.properties ?? {}, out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(args as object)) {
    if (!Object.hasOwn(props, k)) throw new HttpError(400, `This tool has no input called "${k.slice(0, 40)}".`);
    const p = props[k];
    const ok = p.type === "integer" ? Number.isInteger(v) && Math.abs(v as number) < 1e6 : p.type === "number" ? Number.isFinite(v) : p.type === "boolean" ? typeof v === "boolean"
      : p.type === "array" ? Array.isArray(v) && v.length <= 50 && v.every((x) => (p.items?.type === "integer" ? Number.isInteger(x) : typeof x === "string" && x.length <= 80)) : typeof v === "string" && v.length <= 80;
    if (!ok) throw new HttpError(400, `"${k}" should be ${p.type === "array" ? "a list" : p.type === "integer" ? "a whole number" : `a ${p.type ?? "text"}`}.`);
    out[k] = v;
  }
  for (const k of schema.required ?? []) if (!(k in out)) throw new HttpError(400, `"${k}" is required.`);
  return out;
}

/** Monday to Friday, 9:00 to 16:15 in India (a little either side of trading). Outside it, prices don't move. */
export function marketOpen(at = Date.now()) {
  const d = new Date(at + 5.5 * 3600e3), m = d.getUTCHours() * 60 + d.getUTCMinutes();
  return d.getUTCDay() >= 1 && d.getUTCDay() <= 5 && m >= 540 && m <= 975;
}
const ttl = (server: NseServer) => (server === "live" && !marketOpen() ? 30 * 60e3 : TTL[server]);

const flying = new Map<string, Promise<NseResult>>();
/** A call someone asked for: the tool must exist and the inputs must fit it. */
export async function nseCall(server: NseServer, name: string, args: unknown = {}, quick = false): Promise<NseResult> {
  const tool = HIDDEN.has(name) ? undefined : (await nseTools(server)).find((t) => t.name === name);
  if (!tool) throw new HttpError(404, "NSE has no tool by that name.");
  return ask(server, name, checkArgs(tool.inputSchema, args), quick);
}
/** The call itself, cached and shared. Folio's own calls come straight here. */
async function ask(server: NseServer, name: string, a: Record<string, unknown>, quick = false): Promise<NseResult> {
  const key = `nse:${server}:${name}:${createHash("sha256").update(JSON.stringify(Object.entries(a).sort(([x], [y]) => (x < y ? -1 : 1)))).digest("hex").slice(0, 24)}`;
  const row = await get<{ payload: string; fetched_at: string }>("SELECT payload, fetched_at FROM market_cache WHERE key = ?", key);
  if (row && Date.now() - Date.parse(row.fetched_at) < ttl(server)) return { data: JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: false };
  if (row && quick) return { data: JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: false, updating: true };
  const running = flying.get(key); if (running) return running;
  const p = (async (): Promise<NseResult> => {
    try {
      const data = await withClient(server, async (c) => {
        const res = await c.callTool(name, a);
        const text = res.content?.find((x: any) => x.type === "text")?.text ?? "";
        if (res.isError) throw new NseSaysNo("NSE couldn't answer that. Check the inputs.");
        let d: any; try { d = JSON.parse(text); } catch { return text; }
        if (d && typeof d === "object" && d.error) throw new NseSaysNo(String(d.error).slice(0, 200)); // bad symbols come back as a "success"
        return d;
      });
      await store(key, data);
      if (Math.random() < 0.02) await run("DELETE FROM market_cache WHERE key LIKE 'nse:%' AND fetched_at < ?", new Date(Date.now() - 7 * 864e5).toISOString());
      return { data, fetchedAt: now(), stale: false };
    } catch (e) {
      if (e instanceof NseSaysNo) throw new HttpError(422, /Failed to parse|java\./.test(e.message) ? "NSE has a problem with this tool right now." : e.message);
      if (row) return { data: JSON.parse(row.payload), fetchedAt: row.fetched_at, stale: true };
      throw new HttpError(502, "NSE can't be reached right now. Try again in a minute.");
    } finally { flying.delete(key); }
  })();
  flying.set(key, p);
  return p;
}

// ---- prices for the portfolio
/** "2026-12-24 16:00:28" is India time. */
const istToIso = (s: unknown) => { const t = Date.parse(`${String(s).replace(" ", "T")}+05:30`); return Number.isFinite(t) ? new Date(t).toISOString() : null; };
export async function nseQuote(symbol: string, quick = false) {
  const r = await ask("live", "cm_get_stock_quote", { symbol }, quick), s = r.data?.stock;
  if (!s || !(s.lastTradedPrice > 0)) throw new HttpError(404, `No price for ${symbol} on NSE.`);
  return { data: { last: s.lastTradedPrice as number, prevClose: (s.preClosePrice || null) as number | null, dayChange: (s.change ?? null) as number | null, dayChangePct: (s.perChange ?? null) as number | null, high52: (s.fiftyTwoWeekHigh || null) as number | null, low52: (s.fiftyTwoWeekLow || null) as number | null, volume: (s.volume ?? null) as number | null },
    fetchedAt: istToIso(s.latestTimestamp) ?? r.fetchedAt, stale: r.stale, updating: !!r.updating };
}
/** Daily closes going back `months`, three months a call (NSE's limit), oldest first. */
export async function nseHistory(symbol: string, months: number, quick = false) {
  const out = new Map<string, number>(); let end = "today";
  for (let left = months; left > 0; left -= 3) {
    let d: any;
    try { d = (await ask("history", "get_stock_history", { symbol, months: Math.min(3, left), endDate: end }, quick)).data; }
    catch (e) { if (out.size) break; throw e; } // past the listing date: that's the end of its history
    for (const p of d.data ?? []) if (p.close > 0 && (p.series ?? "EQ") !== "BL") out.set(p.date, p.close);
    if (!d.next_end_date) break; end = d.next_end_date;
  }
  return [...out].sort(([a], [b]) => (a < b ? -1 : 1)).map(([date, close]) => ({ t: Date.parse(`${date}T15:30:00+05:30`) / 1000, close }));
}
