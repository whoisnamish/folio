/** Friends: who owes whom. One number, everyone something is open with, and every shared payment. */
import { useEffect, useState } from "react";
import { equalParts } from "../../shared/split.ts";
import { fromMinor, toMinor } from "../../shared/money.ts";
import { api, type Txn } from "../api.ts";
import { useApp } from "../ctx.ts";
import { fit, fmtShort, formatMoney, symbolOf, todayIso } from "../format.ts";
import { PageArt } from "../ui/CardArt.tsx";
import { Btn, IconBtn } from "../ui/controls.tsx";
import { BigNumber, DatePill, FormDelete, FormTop, PillInput } from "../ui/Form.tsx";
import { FriendMark, leftOf, linkOf, real, send, words, type FriendRow, type FriendsData, type SplitOut } from "../ui/Friend.tsx";
import { haptic } from "../ui/haptics.ts";
import { Icon } from "../ui/Icon.tsx";
import { TxnMark } from "../ui/parts.tsx";
import { confirmAction, Sheet, Skeleton, toast, useLoad, useSheetClose } from "../ui/kit.tsx";
import { PillSelect } from "../ui/Pills.tsx";

/** What is open in one split between you and a friend: above zero is owed to you. */
const between = (s: SplitOut, id: number) => { const p = s.payerId == null ? s.parts.find((x) => x.friendId === id) : s.payerId === id ? s.parts.find((x) => x.friendId == null) : undefined; return p ? (s.payerId == null ? 1 : -1) * leftOf(p) : 0; };
const mineOpen = (s: SplitOut) => s.parts.filter((p) => (s.payerId == null) === (p.friendId != null)).reduce((n, p) => n + leftOf(p), 0);

export function Friends() {
  const { version, go, openSplit, addExpense } = useApp(), [picking, setPicking] = useState(false);
  const { data: d, error } = useLoad(() => api<FriendsData>("/friends"), [version], { saved: "/friends" });
  const [who, setWho] = useState<number | null>(null), [paid, setPaid] = useState<SplitOut | "new" | null>(null), [more, setMore] = useState(false);
  const open = d?.friends.filter((f) => f.net.length) ?? [], square = d?.friends.filter((f) => !f.net.length) ?? [], friend = d?.friends.find((f) => f.id === who);
  const big = d ? (d.owedMinor || d.oweMinor) : 0, all = d?.splits ?? [], shown = more ? all : all.slice(0, 8);
  const tap = (s: SplitOut) => (s.payerId == null ? openSplit({ id: s.id }) : setPaid(s));
  return (
    <div className="screen">
      <PageArt of="income" />
      <header className="top-bar">
        <div className="row" style={{ gap: 10 }}><IconBtn icon="back" className="phone-only" label="Back to Home" onClick={() => go("home")} /><h1 className="page-title">Friends</h1></div>
        {!!d?.friends.length && <IconBtn icon="plus" label="Add something a friend paid for" onClick={() => setPaid("new")} />}
      </header>
      {error ? <p className="error">{error}</p> : !d ? <><Skeleton h={300} /><Skeleton h={200} /></> : <>
        {!all.length ? <section className="fr-none">
          <img className="fr-coin" src="/coin/split.webp" width={320} height={271} alt="" draggable={false} />
          <h2 className="art-say">Share a dinner, or the rent</h2>
          <p>Pick a payment and drop your friends on it. Each gets a message with their part.</p>
          <Btn className="btn primary" onClick={() => setPicking(true)}>Split a payment</Btn>
        </section> : <section className="art-top inc" aria-label="Between you and your friends">
          <div className="big-num num" style={{ ["--fit" as string]: fit(formatMoney(big, d.currency), 9) }}>{open.length ? formatMoney(big, d.currency) : "All square"}</div>
          <b className="art-say">{!open.length ? "nobody owes anybody" : d.owedMinor ? "on its way back to you" : "you owe"}</b>
          {(d.owedMinor > 0 && d.oweMinor > 0) && <small className="num">and you owe {formatMoney(d.oweMinor, d.currency)}</small>}
          {(d.estimated || d.unconverted) && <small>{d.unconverted ? "Some of it is in money with no known rate" : "Other currencies at today's rate"}</small>}
          <Btn className="btn small fr-go" onClick={() => setPicking(true)}><Icon name="split" />Split a payment</Btn>
        </section>}

        {open.length > 0 && <section className="plane rise" aria-label="Open">
          {open.map((f) => <button key={f.id} className="fr-row" onClick={() => setWho(f.id)}>
            <FriendMark name={f.name} slot={f.slot} /><span><b>{f.name}</b><small>{f.claimed ? "Says it's paid" : all.filter((s) => between(s, f.id)).map((s) => s.name).filter((n, i, a) => a.indexOf(n) === i).join(", ")}</small></span>
            <em className={f.net[0].minor > 0 ? "pos" : ""}>{f.net.map((n) => <span key={n.currency} style={{ display: "block" }}>{formatMoney(Math.abs(n.minor), n.currency)}</span>)}<small>{f.net[0].minor > 0 ? "owes you" : "you owe"}</small></em>
          </button>)}
        </section>}

        {all.length > 0 && <>
          <div className="sec-title rise d2"><h2>Shared payments</h2></div>
          <section className="plane rise d2" aria-label="Shared payments">
            {shown.map((s) => { const left = mineOpen(s), others = s.parts.filter((p) => p.friendId != null).map((p) => p.name).join(", "); return <button key={s.id} className="fr-row" onClick={() => tap(s)}>
              <span className={`fr-ic ${left ? "" : "done"}`}><Icon name={left ? s.repeat === "monthly" ? "repeat" : "split" : "check"} /></span><span><b>{s.name}</b><small>{fmtShort(s.date)} · {s.payerId != null ? `${d.friends.find((f) => f.id === s.payerId)?.name ?? "A friend"} paid` : others}</small></span>
              <em>{formatMoney(left || s.totalMinor, s.currency)}<small>{left ? (s.payerId == null ? "to come" : "you owe") : "all paid"}</small></em></button>; })}
            {all.length > shown.length && <button className="fr-row" onClick={() => setMore(true)}><span className="fr-ic"><Icon name="dots" /></span><span><b>Show {all.length - shown.length} more</b></span></button>}
          </section>
        </>}

        {d.friends.length > 0 && <section className="plane rise d3" aria-label="Everyone">
          {square.map((f) => <button key={f.id} className="fr-row" onClick={() => setWho(f.id)}><FriendMark name={f.name} slot={f.slot} /><span><b>{f.name}</b><small>All square</small></span></button>)}
          <PayTo value={d.payTo} />
        </section>}
      </>}
      {picking && <PickPayment onNew={() => addExpense(true)} onPick={(txn) => openSplit({ txn })} onClose={() => setPicking(false)} />}
      {friend && d && <FriendSheet key={friend.id} f={friend} splits={all.filter((s) => between(s, friend.id))} onSplit={tap} onClose={() => setWho(null)} />}
      {paid && d && <FriendPaid was={paid === "new" ? null : paid} friends={d.friends} currency={d.currency} onClose={() => setPaid(null)} />}
    </div>
  );
}

/** What to split: a payment from the last while, or one Folio doesn't have yet. */
function PickPayment({ onNew, onPick, onClose }: { onNew: () => void; onPick: (t: Txn) => void; onClose: () => void }) {
  const sheet = useSheetClose(onClose), { data, error } = useLoad(() => api<{ transactions: Txn[] }>("/transactions?type=expense"), []);
  const list = data?.transactions.filter((t) => t.type === "expense" && !t.splitId).slice(0, 5);
  /** The sheet leaves first, so nothing opens in the frames it moves in. */
  const then = (f: () => void) => { haptic("selection"); sheet.dismiss(); setTimeout(f, 300); };
  return (
    <Sheet closeRef={sheet.ref} title="Split a payment" onClose={onClose} variant="plain">
      <div className="cs-top"><IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} /><h2 className="fr-pick">What are you splitting?</h2><span /></div>
      <div className="fr-picks">
        <button className="fr-row" onClick={() => then(onNew)}><span className="fr-ic"><Icon name="plus" /></span><span><b>A new payment</b><small>Type the amount first</small></span></button>
        {error ? <p className="error">{error}</p> : !list ? <Skeleton h={180} /> : list.map((t) => <button key={t.id} className="fr-row" onClick={() => then(() => onPick(t))}>
          <TxnMark t={t} className="fr-ic" /><span><b>{t.merchant}</b><small>{fmtShort(t.date)}</small></span><em>{formatMoney(t.amountMinor, t.currency)}</em></button>)}
      </div>
    </Sheet>
  );
}

/** Where friends should send it: shown on the page they open. */
function PayTo({ value }: { value: string | null }) {
  const { refresh } = useApp(), [v, setV] = useState(value ?? "");
  useEffect(() => setV(value ?? ""), [value]);
  const save = async () => { if (v.trim() === (value ?? "")) return; try { await api("/pay-to", { method: "PUT", body: { payTo: v } }); refresh(); toast("Saved. Friends see it on their link."); } catch (e: any) { toast(e.message); } };
  return <label className="fr-row"><span className="fr-ic"><Icon name="wallet" /></span><span><small>How friends pay you</small><input className="fr-in" value={v} maxLength={120} placeholder="PayPay, UPI or a link" autoCapitalize="none" autoComplete="off" enterKeyHint="done" onChange={(e) => setV(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /></span></label>;
}

function FriendSheet({ f, splits, onSplit, onClose }: { f: FriendRow; splits: SplitOut[]; onSplit: (s: SplitOut) => void; onClose: () => void }) {
  const sheet = useSheetClose(onClose), { refresh } = useApp(), [busy, setBusy] = useState(false), [name, setName] = useState(f.name);
  const theirs = splits.filter((s) => s.payerId == null).map((s) => ({ s, p: s.parts.find((x) => x.friendId === f.id)! }));
  useEffect(() => { for (const { s, p } of theirs) void linkOf(s.id, p.id).catch(() => {}); }, []);
  async function remind() {
    try { const urls = await Promise.all(theirs.map(({ s, p }) => linkOf(s.id, p.id)));
      await send(theirs.length === 1 ? `${words(theirs[0].s, theirs[0].p)} Tap to pay: ${urls[0]}` : `Hi ${f.name}, these are still open:\n${theirs.map(({ s, p }, i) => `${s.name}, ${real(leftOf(p), s.currency)}: ${urls[i]}`).join("\n")}`, f.name);
    } catch (e: any) { toast(e.message); }
  }
  async function settle(currency: string) {
    setBusy(true);
    try { const { was } = await api<{ was: unknown[] }>(`/friends/${f.id}/settle`, { body: { currency } }); haptic("success"); refresh(); if (f.net.length === 1) sheet.dismiss();
      toast(`You and ${f.name} are square`, { label: "Undo", onClick: async () => { try { await api("/splits/undo", { body: { was } }); refresh(); } catch (e: any) { toast(e.message); } } });
    } catch (e: any) { toast(e.message); } setBusy(false);
  }
  const rename = async () => { const n = name.trim(); if (!n || n === f.name) return setName(f.name); try { await api(`/friends/${f.id}`, { method: "PATCH", body: { name: n } }); refresh(); } catch (e: any) { setName(f.name); toast(e.message); } };
  async function remove() { if (!(await confirmAction({ title: `Remove ${f.name}?`, message: "Payments you shared keep their name.", confirm: "Remove", destructive: true }))) return; try { await api(`/friends/${f.id}`, { method: "DELETE" }); refresh(); sheet.dismiss(); } catch (e: any) { toast(e.message); } }
  return (
    <Sheet closeRef={sheet.ref} title={f.name} onClose={onClose} variant="plain">
      <div className="cs-top"><IconBtn icon="x" label="Close" onClick={() => sheet.dismiss()} /></div>
      <section className="fr-top">
        <FriendMark name={f.name} slot={f.slot} className="big" />
        <input className="xp-name" aria-label="Name" value={name} maxLength={30} autoComplete="off" enterKeyHint="done" onChange={(e) => setName(e.target.value)} onBlur={rename} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} />
        {f.net.length ? f.net.map((n) => <div key={n.currency}><div className="big-num num" style={{ ["--fit" as string]: fit(formatMoney(Math.abs(n.minor), n.currency), 9) }}>{formatMoney(Math.abs(n.minor), n.currency)}</div><small className="muted">{n.minor > 0 ? "owes you" : "you owe"}</small></div>) : <small className="muted">You're square</small>}
      </section>
      {f.net.length > 0 && <div className="fr-acts">
        {f.net.map((n) => <Btn key={n.currency} className="btn small" disabled={busy} onClick={() => settle(n.currency)}><Icon name="check" />{n.minor > 0 ? `${f.name} paid` : "I paid"}{f.net.length > 1 ? ` ${n.currency}` : ""}</Btn>)}
        {theirs.length > 0 && f.net.some((n) => n.minor > 0) && <Btn className="btn small" onClick={remind}><Icon name="send" />Remind</Btn>}
      </div>}
      {splits.map((s) => <button key={s.id} className="fr-row" onClick={() => { sheet.dismiss(); setTimeout(() => onSplit(s), 320); }}><span className="fr-ic"><Icon name="split" /></span><span><b>{s.name}</b><small>{fmtShort(s.date)}</small></span><em>{formatMoney(Math.abs(between(s, f.id)), s.currency)}<small>{s.payerId == null ? "to come" : "you owe"}</small></em></button>)}
      {!f.net.length && <FormDelete onClick={remove}>Remove {f.name}</FormDelete>}
    </Sheet>
  );
}

/** Something a friend paid for: the bill, who paid it, and how many shared it. Only your own part is owed. */
function FriendPaid({ was, friends, currency, onClose }: { was: SplitOut | null; friends: FriendRow[]; currency: string; onClose: () => void }) {
  const sheet = useSheetClose(onClose), { refresh } = useApp(), ccy = was?.currency ?? currency;
  const [total, setTotal] = useState(was ? String(fromMinor(was.totalMinor, ccy)) : ""), [name, setName] = useState(was?.name ?? ""), [who, setWho] = useState(String(was?.payerId ?? friends[0]?.id ?? "")), [date, setDate] = useState(was?.date ?? todayIso()), [busy, setBusy] = useState(false);
  const own = was?.parts.find((p) => p.friendId == null)?.minor, [people, setPeople] = useState(was && own ? String(Math.max(2, Math.round(was.totalMinor / own))) : "2");
  const n = Math.floor(Number(people)), minor = toMinor(total || "0", ccy) ?? 0, part = n >= 2 && n <= 50 && minor >= n ? equalParts(minor, n)[1] : 0, ok = part > 0 && !!name.trim() && !!who;
  async function save() {
    if (!ok || busy) return; setBusy(true);
    const body = { name, total, currency: ccy, date, payerId: Number(who), equal: false, parts: [{ friendId: null, amount: String(fromMinor(part, ccy)) }, { friendId: Number(who), amount: String(fromMinor(minor - part, ccy)) }] };
    try { await api(was ? `/splits/${was.id}` : "/splits", { method: was ? "PATCH" : "POST", body }); haptic("success"); refresh(); sheet.dismiss(); } catch (e: any) { haptic("error"); toast(e.message); setBusy(false); }
  }
  async function remove() { if (!was || !(await confirmAction({ title: "Remove this?", message: `${was.name} won't count between you any more.`, confirm: "Remove", destructive: true }))) return; try { await api(`/splits/${was.id}`, { method: "DELETE" }); refresh(); sheet.dismiss(); } catch (e: any) { toast(e.message); } }
  return (
    <Sheet closeRef={sheet.ref} title="A friend paid" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok={ok} busy={busy} save="Save">A friend paid</FormTop>
      <div className="xp-center"><BigNumber before={symbolOf(ccy)} label="The whole bill" value={total} onChange={setTotal} autoFocus={!was} /></div>
      <input className="xp-name" value={name} maxLength={60} placeholder="What was it for?" aria-label="What it was for" onChange={(e) => setName(e.target.value)} />
      <p className="fr-part num">{part ? `Your part is ${formatMoney(part, ccy)}` : "Type the whole bill"}</p>
      <div className="xp-pills">
        <PillSelect icon="user" label="Who paid" value={who} onChange={setWho} options={friends.map((f) => ({ value: String(f.id), label: f.name }))} />
        <PillInput icon="users" before="Shared by" after="people" label="How many people shared it" number max={2} value={people} onChange={setPeople} />
        <DatePill label="Date" before="On" empty="Date" value={date} onChange={(v) => v && setDate(v)} />
      </div>
      {was && <FormDelete onClick={remove}>Remove</FormDelete>}
    </Sheet>
  );
}
