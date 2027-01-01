import { flushSync } from "react-dom";
import { Btn, IconBtn, Select, TextInput, DateField } from "../ui/controls.tsx";
import { startTransition, useEffect, useMemo, useRef, useState } from "react";
import { takeHandoff } from "../ui/prefs.ts";
import { api, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { dayLabel, fit, fmtDate, formatMoney, shiftMonth, todayIso } from "../format.ts";
import { Empty, Skeleton, toast, useBackCloses, useHiddenRows, useLoad } from "../ui/kit.tsx";
import { TxnMark, TxRow } from "../ui/parts.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Choices } from "../ui/Form.tsx";
import { PageArt } from "../ui/CardArt.tsx";
import { MonthLogos } from "../ui/MonthLogos.tsx";
import { MonthTitle } from "../ui/MonthTitle.tsx";
import { haptic } from "../ui/haptics.ts";
import { CountUp } from "../ui/motion.tsx";
import { Pop, PopClose, PopContent, PopTitle, PopTrigger } from "../ui/Pop.tsx";
import { motion } from "motion/react";
import { reducedMotion } from "../ui/spring.ts";
import { decimals, fromMinor } from "../../shared/money.ts";

/** Rows drawn to begin with, and added each time the end comes near. */
const FIRST = 24, MORE = 24;

const TYPES = [["", "All"], ["expense", "Expenses"], ["income", "Money in"], ["refund", "Refunds"], ["transfer", "Transfers"], ["review", "To review"]];

/** "December"; with its year once that could be another December. */
const monthName = (m: string) => fmtDate(`${m}-01`, { month: "long", year: m > shiftMonth(todayIso().slice(0, 7), -12) ? undefined : "numeric" });
/** Where another month begins in the list: its name on a thin line, staying at the top while that month goes by. */
function MonthMark({ month }: { month: string }) {
  return <>
    <h2 className="mm"><motion.span initial={reducedMotion() ? false : { opacity: 0, scale: 0.8 }} whileInView={{ opacity: 1, scale: 1 }} viewport={{ once: true, amount: 0.6 }} transition={{ type: "spring", bounce: 0.3, duration: 0.45 }}><Icon name="calendar" />{monthName(month)}</motion.span></h2>
    <i className="mm-line" aria-hidden="true" />
  </>;
}

/** The month's total, or the day that was tapped, drawn like a payment. */
function Top({ sum, day, top, others, month, back }: { sum: any; day: string | null; top?: Txn; others: number; month: string; back: () => void }) {
  const m = (n: number) => formatMoney(n, sum.currency), spent = day ? sum.daily.find((d: any) => d.date === day)?.spent ?? 0 : sum.spent;
  return (
    <section className="art-top act" aria-label={day ? "This day" : "This month"} aria-live="polite">
      {day && top ? <motion.div key={day} className="act-in" initial={reducedMotion() ? false : { opacity: 0, scale: 0.92 }} animate={{ opacity: 1, scale: 1 }} transition={{ type: "spring", bounce: 0.2, duration: 0.4 }}>
        <TxnMark t={top} className="act-ic" />
        <div className="big-num num" style={{ ["--fit" as string]: fit(m(spent), 9) }}>{m(spent)}</div>
        <b className="art-say">{top.merchant}{others > 0 ? ` and ${others} more` : ""}</b>
        <Btn className="btn small" onClick={back}><Icon name="calendar" />{`${dayLabel(day)}, show all`}</Btn>
      </motion.div> : <div className="act-in">
        <div className="big-num num" style={{ ["--fit" as string]: fit(m(spent), 9) }}><CountUp id={`act-${month}`} value={spent} format={(v) => m(Math.round(v))} /></div>
        <b className="art-say">spent {month === todayIso().slice(0, 7) ? "this month" : `in ${fmtDate(`${month}-01`, { month: "long" })}`}</b>
      </div>}
    </section>
  );
}

export function Activity() {
  const { version, accounts, categories, openTxn, openImport, go, openMonth } = useApp();
  // The sidebar search and the Cards screen hand a query or an account filter over when they open Activity.
  const [q, setQ] = useState(() => takeHandoff("q") ?? "");
  const [type, setType] = useState(() => takeHandoff("type") ?? "");
  const [f, setF] = useState(() => ({ category: "", account: takeHandoff("account") ?? "", from: "", to: "" }));
  useEffect(() => {
    const on = () => { const nq = takeHandoff("q"), na = takeHandoff("account"), nt = takeHandoff("type"); if (nq != null) setQ(nq); if (na != null) setF((x) => ({ ...x, account: na })); if (nt != null) setType(nt); };
    window.addEventListener("folio:handoff", on); return () => window.removeEventListener("folio:handoff", on);
  }, []);
  const active = Object.values(f).filter(Boolean).length + (type ? 1 : 0), narrowed = active > 0 || q.trim() !== "";
  // The month is where the list starts; older ones follow as you scroll. Searching and filtering look through everything.
  const now = todayIso().slice(0, 7), [month, setMonth] = useState(now);
  const [finding, setFinding] = useState(q !== ""), field = useRef<HTMLDivElement>(null);
  const find = () => { flushSync(() => setFinding(true)); field.current?.querySelector("input")?.focus(); };
  const query = useMemo(() => {
    const p = new URLSearchParams();
    if (q.trim()) p.set("q", q.trim());
    if (type === "review") p.set("review", "1"); else if (type) p.set("type", type);
    for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
    if (month !== now && !p.size) p.set("to", `${month}-31`);
    return p.toString();
  }, [q, type, f, month]);
  // Typing asks once it pauses, not for every letter.
  const [asked, setAsked] = useState(query);
  const [filtering, setFiltering] = useState(false); useBackCloses(filtering, () => setFiltering(false));
  useEffect(() => { const t = setTimeout(() => startTransition(() => setAsked(query)), q ? 180 : 0); return () => clearTimeout(t); }, [query]);
  const { data, error } = useLoad(() => api<{ transactions: Txn[] }>(`/transactions?${asked}`).then((r) => ({ ...r, asked })), [asked, version], { saved: asked ? undefined : "/transactions?" });
  const sum = useLoad(() => api(`/budget?month=${month}`), [month, version]).data as any;
  // A day tapped in the calendar: the top shows that day, and so does the list.
  const monthTxns = useLoad(() => api<{ transactions: Txn[] }>(`/transactions?from=${month}-01&to=${month}-31`).then((r) => ({ month, by: new Map(r.transactions.map((t) => [t.id, t])) })), [month, version]).data;
  const [picked, setPicked] = useState<string | null>(null), day = narrowed || picked?.slice(0, 7) !== month ? null : picked;
  const days = useMemo(() => {
    if (day && monthTxns?.month === month) { const of = [...monthTxns.by.values()].filter((t) => t.date === day); return of.length ? [[day, of] as [string, Txn[]]] : []; }
    const map = new Map<string, Txn[]>();
    for (const t of data?.transactions ?? []) { const day = map.get(t.date); if (day) day.push(t); else map.set(t.date, [t]); }
    return [...map];
  }, [data, day, monthTxns]);
  const gone = useHiddenRows(), capped = !(f.from) && (data?.transactions.length ?? 0) >= 500;
  const shownDays = days.map(([d, ts]) => [d, ts.filter((t) => !gone(t.id))] as const).filter(([, ts]) => ts.length);
  // Only what fits a couple of screens is drawn; the rest follows as the end comes near.
  const [limit, setLimit] = useState(FIRST), end = useRef<HTMLDivElement>(null);
  useEffect(() => setLimit(FIRST), [data?.asked ?? ""]);
  const more = shownDays.reduce((n, [, ts]) => n + ts.length, 0) > limit;
  useEffect(() => {
    if (!more || !end.current) return;
    const o = new IntersectionObserver(([e]) => { if (e.isIntersecting) setLimit((n) => n + MORE); }, { rootMargin: "1800px" });
    o.observe(end.current); return () => o.disconnect();
  }, [limit, more]);
  let room = limit;
  const drawn = shownDays.flatMap(([d, ts]) => { if (room <= 0) return []; const part = ts.slice(0, room); room -= part.length; return [[d, part, ts] as const]; });
  // Where the page's month ends, the next one says its name. Search results are only a few days from anywhere, so they stay one list.
  const months: { month: string; marked: boolean; days: typeof drawn }[] = [];
  for (const d of drawn) {
    const m = d[0].slice(0, 7), last = months[months.length - 1];
    if (last && (narrowed || last.month === m)) last.days.push(d); else months.push({ month: m, marked: !narrowed && m !== (last?.month ?? month), days: [d] });
  }
  const dayTotal = (ts: Txn[]) => {
    const by = new Map<string, number>();
    for (const t of ts) if (t.type === "expense" || t.type === "refund") by.set(t.currency, (by.get(t.currency) ?? 0) + (t.type === "refund" ? -t.amountMinor : t.amountMinor));
    return [...by].filter(([, v]) => v !== 0).map(([c, v]) => formatMoney(v, c)).join(" + ");
  };

  /** The filtered list as a CSV statement (what "Statements" means in Folio: your own record, exported). */
  async function exportCsv() {
    let rows: Txn[];
    try { rows = (await api<{ transactions: Txn[] }>(`/transactions?${query}${query ? "&" : ""}all=1`)).transactions; } catch (e: any) { toast(e.message); return; }
    // A name starting with = or + would run as a formula in a spreadsheet; the mark keeps it as text.
    const esc = (v: unknown) => `"${String(v ?? "").replace(/^(?=[-=+@\t])/, "'").replace(/"/g, '""')}"`;
    const lines = [["Date", "Time", "Type", "Merchant", "Category", "Account", "To account", "Amount", "Currency", "In or out", "Note"].join(",")]
      .concat(rows.map((t) => [t.date, t.time ?? "", t.type, t.merchant, t.type === "income" ? "Income" : t.categoryName ?? "", t.accountName ?? "", t.transferName ?? "", fromMinor(t.amountMinor, t.currency).toFixed(decimals(t.currency)), t.currency, t.type === "expense" ? "Out" : t.type === "transfer" ? "Between accounts" : "In", t.note ?? ""].map(esc).join(",")));
    const url = URL.createObjectURL(new Blob(["\uFEFF" + lines.join("\r\n")], { type: "text/csv" }));
    Object.assign(document.createElement("a"), { href: url, download: `folio-statement-${todayIso()}.csv` }).click();
    URL.revokeObjectURL(url);
  }
  const title = type === "transfer" ? "Transfers" : type === "income" ? "Money in" : "Activity";

  return (
    <div className="screen" style={{ gap: 16 }}>
      {!narrowed && <PageArt of="activity" />}
      <header className="top-bar">
        {narrowed ? <h1 className="page-title">{f.account && accounts.find((a) => String(a.id) === f.account)?.name || (type ? title : q.trim() ? "Search" : "Activity")}</h1>
          : <MonthTitle month={month} onChange={(m) => { setMonth(m); scrollTo({ top: 0 }); }} extra={[...(month < now ? [{ icon: "card", label: `How ${fmtDate(`${month}-01`, { month: "long" })} went`, run: () => openMonth(month) }] : []), { icon: "doc", label: "Statements", run: () => go("statements") }, { icon: "download", label: "Download as a table", run: exportCsv }, { icon: "tray", label: "Import messages", run: () => openImport() }]} />}
        <div className="row" style={{ gap: 8 }}>
          {!finding && <IconBtn icon="search" label="Search transactions" onClick={find} />}
          {narrowed && <IconBtn icon="download" label="Download these" onClick={exportCsv} disabled={!data?.transactions.length} />}
        {/* Grows out of its button and back into it. */}
        <Pop open={filtering} onOpenChange={setFiltering}>
          <PopTrigger className="gb fl-btn" data-tap="filters" aria-label={`Filters${active ? ` · ${active}` : ""}`}><Icon name="sliders" />{active > 0 && <i className="fl-n">{active}</i>}</PopTrigger>
          <PopContent align="end" className="fl-pop">
            <PopTitle className="sr">Filters</PopTitle>
            <div className="stack fl-form" style={{ gap: 12 }}>
          <Choices label="Type" value={type} onChange={setType} options={TYPES.map(([value, label]) => ({ value, label }))} />
          <div className="form-row">
            <Select label="Category" value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">Any</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
            <Select label="Account" value={f.account} onChange={(e) => setF({ ...f, account: e.target.value })}><option value="">Any</option>{accounts.map((a) => <option key={a.id} value={a.id}>{a.name}{a.last4 ? ` ••${a.last4}` : ""}</option>)}</Select>
          </div>
          <div className="form-row">
            <DateField label="From" clear value={f.from} onChange={(from) => setF({ ...f, from })} />
            <DateField label="To" clear value={f.to} onChange={(to) => setF({ ...f, to })} />
          </div>
              <div className="row" style={{ gap: 8 }}>
                {active > 0 && <PopClose onClick={() => { setF({ category: "", account: "", from: "", to: "" }); setType(""); }}>Clear</PopClose>}
                <PopClose solid className="grow">{data ? `Show ${data.transactions.length}${data.transactions.length >= 500 ? "+" : ""}` : "Done"}</PopClose>
              </div>
            </div>
          </PopContent>
        </Pop>
        </div>
      </header>
      {finding && <div className="row" ref={field}><div className="search grow"><TextInput className="input" type="search" placeholder="Search" value={q} onChange={(e) => setQ(e.target.value)} aria-label="Search transactions" /></div><IconBtn icon="x" label="Close search" onClick={() => { setQ(""); setFinding(false); }} /></div>}
      {!narrowed && sum && (
        <Top key={month} sum={sum.summary} day={day} top={day ? monthTxns?.by.get(sum.summary.daily.find((d: any) => d.date === day)?.top) : undefined} others={day ? (days[0]?.[1].filter((t) => t.type === "expense").length ?? 1) - 1 : 0} month={month} back={() => setPicked(null)} />
      )}
      {!narrowed && sum && sum.summary.spent > 0 && monthTxns?.month === month && sum.summary.month === month && (
        <MonthLogos month={month} today={todayIso()} days={sum.summary.daily} find={(id) => monthTxns.by.get(id)} on={day} onPick={(d) => { haptic("selection"); setPicked(d); }} />
      )}
      {!narrowed && !sum && !error && <Skeleton h={190} />}
      {error && <p className="error">{error}</p>}
      {!data && !error && <Skeleton h={300} />}
      {data && shownDays.length === 0 && (
        <div className="card">
          <Empty icon={narrowed ? "search" : "tray"} title={narrowed ? "No matching transactions" : "No transactions yet"}>
            {!narrowed && <><p className="subhead">Import bank messages or add one by hand.</p><Btn className="btn primary small" onClick={() => openImport()}>Import bank messages</Btn></>}
          </Empty>
        </div>
      )}
      {/* New results cross-fade in; while a new filter loads, the old list dims instead of jumping. */}
      <motion.div key={data?.asked ?? ""} className="stack-days plane" initial={{ opacity: 0, y: 6 }} animate={{ opacity: data && (data.asked ?? "") !== query ? 0.55 : 1, y: 0 }} transition={{ type: "spring", bounce: 0, duration: 0.24 }}>
      {months.map(({ month: m, marked, days }) => (
        <div key={m} role={marked ? "group" : undefined} aria-label={marked ? monthName(m) : undefined}>
          {marked && <MonthMark month={m} />}
          {days.map(([date, ts, whole]) => (
            <section key={date} id={`day-${date}`}>
              <div className="day-head between"><span>{dayLabel(date)}</span><span className="num">{capped && date === shownDays[shownDays.length - 1][0] ? "" : dayTotal(whole)}</span></div>
              <div className="tx-list">{ts.map((t) => <TxRow key={t.id} t={t} bare onClick={() => openTxn(t)} />)}</div>
            </section>
          ))}
        </div>
      ))}
      </motion.div>
      {more && !day && <div ref={end} style={{ height: 1 }} aria-hidden="true" />}
      {capped && !more && <p className="caption faint" style={{ textAlign: "center" }}>Showing the latest 500. Narrow the dates to see older ones.</p>}
    </div>
  );
}
