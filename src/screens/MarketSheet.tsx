import { useState } from "react";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { MAX_WATCH, parseSymbols } from "../../shared/tradingview.ts";
import { FormTop } from "../ui/Form.tsx";
import { Icon } from "../ui/Icon.tsx";
import { Sheet, toast, useSheetClose } from "../ui/kit.tsx";

/** Choose what Market watch shows: paste TradingView links, symbols, or an embed snippet. */
export function MarketSheet({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose);
  const { user, setUser } = useApp();
  const [list, setList] = useState<string[]>(user.marketSymbols ?? []);
  const [text, setText] = useState("");
  const [note, setNote] = useState("");
  const [error, setError] = useState(""), [busy, setBusy] = useState(false);
  /** The list with what's typed added to it, or nothing when that can't be read. */
  function added() {
    if (!text.trim()) return list;
    const { symbols, changed } = parseSymbols(text);
    if (!symbols.length) { setError("Paste a TradingView link, or a symbol like NASDAQ:AAPL."); return null; }
    const next = [...new Set([...list, ...symbols])];
    if (next.length > MAX_WATCH) { setError(`Market watch shows up to ${MAX_WATCH}.`); return null; }
    setList(next); setText(""); setError("");
    setNote(changed.length ? `NSE charts can't be shown here, so this is ${changed.join(", ")}, the same company on BSE.` : "");
    return next;
  }
  async function save() {
    const marketSymbols = added(); if (!marketSymbols || busy) return;
    setBusy(true);
    try { const r = await api("/me", { method: "PATCH", body: { marketSymbols } }); setUser(r.user); toast("Market watch updated"); sheet.dismiss(); }
    catch (e: any) { setError(e.message); } finally { setBusy(false); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Market watch" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={!!text.trim() || list.join() !== (user.marketSymbols ?? []).join()} busy={busy} save="Save market watch">Market watch</FormTop>
      <div className="xp-hero">
        <input className="xp-name big" value={text} onChange={(e) => { setText(e.target.value); setError(""); }} onKeyDown={(e) => { if (e.key === "Enter") added(); }} placeholder="Link or symbol" aria-label="TradingView link or symbol" autoCapitalize="off" autoCorrect="off" spellCheck={false} autoFocus={!list.length} />
        <p className="xp-under">from TradingView, like NASDAQ:AAPL</p>
      </div>
      <div className="xp-center"><button type="button" className="xp-dashed" disabled={!text.trim()} onClick={() => added()}><Icon name="plus" />Add</button></div>
      {error && <p className="error" role="alert" style={{ textAlign: "center" }}>{error}</p>}
      {note && <p className="xp-hint">{note}</p>}
      {list.length > 0 && <>
        <p className="xp-hint">Shown in this order. Tap one to take it off.</p>
        <div className="xp-chips">{list.map((s) => <button key={s} type="button" className="xp-chip xp-new" aria-label={`Remove ${s}`} onClick={() => setList(list.filter((x) => x !== s))}><Icon name="trend" />{s.split(":").pop()}{s.includes(":") && <small>{s.split(":")[0]}</small>}<Icon name="x" /></button>)}</div>
      </>}
      <div style={{ height: 24 }} />
    </Sheet>
  );
}
