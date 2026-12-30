/** What a friend opens from their message, with no account: their own slice of the bill, how to pay it, and a way into Folio. */
import { useEffect, useRef, useState } from "react";
import { fromMinor } from "../../shared/money.ts";
import { payWay } from "../../shared/split.ts";
import { api } from "../api.ts";
import type { Coin } from "../coin/coin.ts";
import { fmtShort } from "../format.ts";
import { Btn } from "../ui/controls.tsx";
import { real } from "../ui/Friend.tsx";
import { haptic } from "../ui/haptics.ts";
import { Icon } from "../ui/Icon.tsx";
import { toast, ToastHost } from "../ui/kit.tsx";
import { LogoMark } from "../ui/Logo.tsx";
import { Odometer } from "../ui/parts.tsx";
import { useDark } from "../ui/prefs.ts";
import { Sky } from "../ui/Sky.tsx";

interface Seen { owner: string; friend: string; slot: number | null; name: string; date: string; totalMinor: number; people: number; currency: string; minor: number; leftMinor: number; claimed: boolean; payTo: string | null }

export function Shared({ token }: { token: string }) {
  const dark = useDark(), [s, setS] = useState<Seen | null>(null), [error, setError] = useState(""), [went, setWent] = useState(false), [busy, setBusy] = useState(false);
  const stage = useRef<HTMLDivElement>(null), names = useRef<HTMLDivElement>(null), coin = useRef<Coin | null>(null);
  useEffect(() => { document.documentElement.dataset.split = ""; document.title = "Your part · Folio"; api<Seen>(`/share/${token}`).then(setS).catch((e) => setError(e.message)); }, []);
  useEffect(() => {
    if (!s || !stage.current) return; let on = true;
    import("../coin/coin.ts").then(({ makeCoin }) => {
      if (!on) return;
      const c = makeCoin({ stage: stage.current!, names: names.current!, total: s.totalMinor, money: (n) => real(n, s.currency), seed: 4821, dark, people: [{ id: 1, name: s.friend, slot: s.slot }], onChange: () => {}, onTap: () => {}, onFlick: () => {} });
      c.load([{ id: 0, amt: s.totalMinor - s.minor, left: 0 }, { id: 1, amt: s.minor, left: s.leftMinor || s.minor }], false, "friend"); c.show("friend", 1); if (s.claimed || s.leftMinor <= 0) c.turnGold(1, false); coin.current = c;
    }).catch(() => { /* no 3D here: the words say it all */ });
    return () => { on = false; coin.current?.dispose(); coin.current = null; };
  }, [!!s]);
  useEffect(() => { coin.current?.dark(dark); }, [dark]);

  if (error) return <><Sky /><div className="co sh"><div className="sh-lost"><LogoMark size={44} /><p>{error}</p></div></div></>;
  if (!s) return <Sky />;
  const settled = s.leftMinor <= 0, paid = settled || s.claimed, amount = real(settled ? s.minor : s.leftMinor, s.currency), way = payWay(s.payTo, String(fromMinor(s.leftMinor, s.currency)), s.currency, s.owner);
  const copy = async (text: string, say: string) => { try { await navigator.clipboard.writeText(text); toast(say); } catch { /* it stands there to be read */ } };
  async function done() { if (busy) return; setBusy(true); try { setS(await api<Seen>(`/share/${token}/paid`, { method: "POST" })); haptic("success"); coin.current?.turnGold(1); } catch (e: any) { toast(e.message); } setBusy(false); }
  const go = () => { if (!way) return; if (way.kind !== "link") void copy(way.text, "Copied. Paste it where you pay."); if (way.url) { if (way.kind === "link") window.open(way.url, "_blank", "noopener"); else location.href = way.url; } setWent(true); };
  const pay = way && !went;
  return (
    <><Sky />
      <main className="co sh"><div ref={stage} className="co-stage"><div ref={names} className="co-names" />
        <header className="co-bar"><span className="sh-brand"><LogoMark size={24} />Folio</span></header>
        <div className="co-top"><div className="co-num num" style={{ ["--fit" as string]: Math.min(1, 8 / Math.max(8, amount.length)) }}><Odometer text={amount} /></div>
          <span className="co-sub" aria-live="polite">{settled ? `paid, and ${s.owner} has it` : s.claimed ? `paid, and ${s.owner} knows` : `your part of ${s.name} with ${s.owner}, ${fmtShort(s.date)}`}</span></div>
        <div className="co-low">
          <div className="co-acts">
            {!paid && <>
              {way && <button type="button" className="sh-way" onClick={() => copy(way.text, "Copied")}><span className="truncate">{way.kind === "link" ? way.to : way.text}</span><Icon name="copy" /></button>}
              <Btn className="btn primary block" disabled={busy} onClick={pay ? go : done}>{!pay ? <><Icon name="check" />I've paid {amount}</> : way.kind === "link" ? <>Pay with {way.to}</> : way.kind === "upi" ? <>Pay with UPI</> : <><Icon name="copy" />Copy where to pay</>}</Btn>
              {pay && <button type="button" className="co-quiet" disabled={busy} onClick={done}>I paid another way</button>}
            </>}
          </div>
          <div className="co-pane"><div><b>Split your next bill</b><small>{s.owner} invited you to Folio.</small></div><a href="/">Join Folio</a></div>
        </div>
      </div></main><ToastHost /></>
  );
}
