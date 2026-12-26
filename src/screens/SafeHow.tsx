import { useState } from "react";
import { useApp } from "../ctx.ts";
import { Icon } from "../ui/Icon.tsx";
import { useBackCloses } from "../ui/kit.tsx";
import { about, onDay, type Safe } from "./Safe.tsx";
import { GlassPopover, GlassPopoverContent, GlassPopoverTitle, GlassPopoverTrigger } from "@/components/liquid-glass/glass-popover";

/** The sum behind Safe to spend, line by line, and what would make it truer. */
export default function SafeHow({ safe: s, hide }: { safe: Safe; hide: boolean }) {
  const { accounts, openAccount, go } = useApp();
  const [open, setOpen] = useState(false);
  useBackCloses(open, () => setOpen(false));
  const m = (n: number) => about(n, s.currency, hide);
  const then = (f: () => void) => () => { setOpen(false); setTimeout(f, 200); };
  const fix = (id: number) => then(() => { const a = accounts.find((x) => x.id === id); if (a) openAccount(a); });
  const rows: [string, string, number][] = [
    ["In your accounts", s.moved ? "With what you've added since" : "", s.heldMinor],
    ...(s.owedMinor ? [["Owed on credit cards", "", -s.owedMinor] as [string, string, number]] : []),
    ...(s.billsMinor ? [[`Bills before ${onDay(s.until)}`, s.bills.slice(0, 2).map((b) => b.name).join(", ") + (s.bills.length > 2 ? ` and ${s.bills.length - 2} more` : ""), -s.billsMinor] as [string, string, number]] : []),
    ...(s.asideMinor ? [["Emergency fund", "Kept aside", -s.asideMinor] as [string, string, number]] : []),
  ];
  const gap = s.unknown.find((a) => a.credit) ?? s.unknown[0];
  return (
    <GlassPopover open={open} onOpenChange={setOpen} tempo="quick" from="top" surface="frosted">
      <GlassPopoverTrigger className="safe-how">See how</GlassPopoverTrigger>
      <GlassPopoverContent over="edge" side="bottom" align="end" className="pop safe-pop">
        <GlassPopoverTitle className="pop-title">How it adds up</GlassPopoverTitle>
        <dl className="safe-sum">
          {rows.map(([k, sub, v]) => <div key={k}><dt>{k}{sub && <small>{sub}</small>}</dt><dd className="num">{v < 0 && !hide ? "−" : ""}{m(Math.abs(v))}</dd></div>)}
          <div className="all"><dt>Left<small>{`${s.days} day${s.days === 1 ? "" : "s"}${s.payday ? ` until ${s.payday.name}, ${onDay(s.until)}` : ""}`}</small></dt><dd className="num">{s.leftMinor < 0 && !hide ? "−" : ""}{m(Math.abs(s.leftMinor))}</dd></div>
        </dl>
        {s.budgetHolds && s.leftMinor >= 0 && <p className="safe-note">Your budget allows less than this, so the number follows your budget.</p>}
        <div className="pop-list">
          {gap && <button className="pr" onClick={fix(gap.id)}><span className="ic mark"><Icon name="card" /></span><span className="t"><b>{gap.name}</b><small>Not counted. Add {gap.credit ? "what you owe" : "its balance"}</small></span><Icon name="chevron" /></button>}
          {!gap && s.oldest && <button className="pr" onClick={fix(s.oldest.id)}><span className="ic mark"><Icon name="refresh" /></span><span className="t"><b>{s.oldest.name}</b><small>Balance from {onDay(s.oldest.date)}. Update it</small></span><Icon name="chevron" /></button>}
          {!s.payday && <button className="pr" onClick={then(() => { try { sessionStorage.setItem("folio-plan", "income"); } catch { /* storage off */ } go("plan"); })}><span className="ic mark"><Icon name="calendar" /></span><span className="t"><b>When are you paid next?</b><small>Add it under Income</small></span><Icon name="chevron" /></button>}
        </div>
        {!s.billsMinor && <p className="safe-note">No bills seen yet. Add one with +, dated the day it's due.</p>}
      </GlassPopoverContent>
    </GlassPopover>
  );
}
