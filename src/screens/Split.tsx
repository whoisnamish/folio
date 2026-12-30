/**
 * Splitting one payment. The window has no page of its own: the app steps aside, and the coin lies on Home's sky.
 * Three steps: who shared it, a message to each, and then the coin waits for its slices to come back as gold.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { fromMinor, toMinor } from "../../shared/money.ts";
import { api, type Txn } from "../api.ts";
import type { Coin, Person } from "../coin/coin.ts";
import { YOU } from "../coin/shares.ts";
import { useApp } from "../ctx.ts";
import { symbolOf } from "../format.ts";
import { Btn, IconBtn } from "../ui/controls.tsx";
import { BigNumber } from "../ui/Form.tsx";
import { FriendMark, leftOf, linkOf, real, send, words, type FriendsData, type Part, type SplitOut } from "../ui/Friend.tsx";
import { haptic } from "../ui/haptics.ts";
import { Icon } from "../ui/Icon.tsx";
import { confirmAction, toast, useBackCloses } from "../ui/kit.tsx";
import { Odometer } from "../ui/parts.tsx";
import { useDark } from "../ui/prefs.ts";

export type SplitOf = { txn: Txn } | { id: number };
type Step = "split" | "send" | "wait";
type Edit = { kind: "amount"; id: number; text: string } | { kind: "name"; text: string } | { kind: "pay"; text: string };
const MONTHLY = ["housing", "bills", "subscriptions"];
/** The engraving comes from the card that paid; cash has one of its own. */
export const seedOf = (last4: string | null | undefined) => Number(last4) || 4821;

export function Split({ of, onClose }: { of: SplitOf; onClose: () => void }) {
  const { refresh, version } = useApp(), dark = useDark();
  const [data, setData] = useState<{ friends: FriendsData; split: SplitOut | null } | null>(null), [split, setSplit] = useState<SplitOut | null>(null);
  const [step, setStep] = useState<Step>("split"), [sel, setSel] = useState<number | null>(null), [holding, setHolding] = useState<number | null>(null), [edit, setEdit] = useState<Edit | null>(null);
  const [, redraw] = useState(0), [busy, setBusy] = useState(false), [flat, setFlat] = useState(false), [ready, setReady] = useState(false), [leaving, setLeaving] = useState(false), [touched, setTouched] = useState(false);
  const [monthly, setMonthly] = useState(false), [payTo, setPayTo] = useState<string | null>(null), [asked, setAsked] = useState<number[]>([]);
  const stage = useRef<HTMLDivElement>(null), names = useRef<HTMLDivElement>(null), add = useRef<HTMLButtonElement>(null), box = useRef<HTMLDivElement>(null), coin = useRef<Coin | null>(null);
  /** Friends added while this is open. */
  const extra = useRef<Person[]>([]);
  const t = "txn" in of ? of.txn : null, id = "id" in of ? of.id : of.txn.splitId;
  const name = split?.name ?? t?.merchant ?? "", ccy = split?.currency ?? t?.currency ?? "JPY", total = split?.totalMinor ?? t?.amountMinor ?? 0, m = (n: number) => real(n, ccy);

  const shut = useRef(() => {}); shut.current = () => { if (!leaving) { setLeaving(true); setTimeout(onClose, 220); } };
  useBackCloses(true, () => shut.current());
  useLayoutEffect(() => {
    const root = document.documentElement, app = document.querySelector(".app"), from = document.activeElement as HTMLElement | null; box.current?.focus({ preventScroll: true });
    root.dataset.split = ""; app?.setAttribute("inert", ""); document.body.style.overflow = "hidden";
    return () => { delete root.dataset.split; app?.removeAttribute("inert"); document.body.style.overflow = ""; from?.isConnected && from.focus?.({ preventScroll: true }); };
  }, []);
  useLayoutEffect(() => { document.documentElement.toggleAttribute("data-split-out", leaving); return () => document.documentElement.removeAttribute("data-split-out"); }, [leaving]);

  useEffect(() => {
    let on = true;
    Promise.all([api<FriendsData>("/friends"), id ? api<{ split: SplitOut }>(`/splits/${id}`) : null]).then(([friends, s]) => { if (!on) return; setPayTo(friends.payTo); setSplit(s?.split ?? null); setMonthly(s?.split.repeat === "monthly"); setData({ friends, split: s?.split ?? null }); }).catch((e) => { if (on) { toast(e.message); shut.current(); } });
    return () => { on = false; };
  }, []);
  /** Whoever was shared with last comes first. */
  const everyone = (): Person[] => {
    const f = [...(data?.friends.friends ?? [])].sort((a, b) => (b.last ?? "").localeCompare(a.last ?? "") || b.id - a.id).map((x) => ({ id: x.id, name: x.name, slot: x.slot as number | null }));
    for (const p of data?.split?.parts ?? []) if (p.friendId != null && !f.some((x) => x.id === p.friendId)) f.push({ id: p.friendId, name: p.name ?? "Friend", slot: p.slot });
    return f;
  };
  const partsFor = (s: SplitOut) => s.parts.map((p) => ({ id: p.friendId ?? YOU, amt: p.minor, left: p.friendId == null ? 0 : leftOf(p) }));
  const events = useRef({ tap: (_: number) => {}, flick: () => {} });
  useEffect(() => {
    if (!data || !stage.current) return;
    let on = true; const el = stage.current, first = data.split;
    const o = {
      stage: el, names: names.current!, add: add.current, total: first?.totalMinor ?? t!.amountMinor, money: (n: number) => real(n, first?.currency ?? t!.currency), seed: seedOf(first?.last4 ?? t?.last4), dark, people: everyone(),
      onChange: (who: number | null) => { if (on) { setHolding(who); redraw((n) => n + 1); if (who != null) setTouched(true); } }, onTap: (who: number) => events.current.tap(who), onFlick: () => events.current.flick(),
    };
    void (async () => {
      let c: Coin;
      try { const { makeCoin } = await import("../coin/coin.ts"); if (!on) return; await new Promise((r) => requestAnimationFrame(() => setTimeout(r))); if (!on) return; c = makeCoin(o); }
      catch { const { makeFlat } = await import("../coin/flat.ts"); if (!on) return; c = makeFlat(o); setFlat(true); }
      coin.current = c;
      if (first) { const open = first.parts.find((p) => p.friendId != null && leftOf(p) > 0); c.load(partsFor(first), first.equal, "wait"); setStep("wait"); setSel(open?.friendId ?? null); if (open) c.pick(open.friendId!); }
      setReady(true); redraw((n) => n + 1);
    })();
    return () => { on = false; coin.current?.dispose(); coin.current = null; };
  }, [data]);
  useEffect(() => { coin.current?.dark(dark); }, [dark, ready]);
  useEffect(() => { coin.current?.typing(!!edit); }, [!!edit]);
  // A friend said "I've paid", or another phone changed something, while this is open.
  useEffect(() => { if (!split || step !== "wait") return; api<{ split: SplitOut }>(`/splits/${split.id}`).then((r) => setSplit(r.split)).catch(() => {}); }, [version]);

  const c = coin.current, inn = c?.shares.inn ?? [], custom = !!c?.shares.custom, guests = inn.filter((p) => p.id !== YOU), out = everyone().concat(extra.current).filter((p, i, a) => a.findIndex((q) => q.id === p.id) === i && !inn.some((q) => q.id === p.id));
  const parts = split?.parts.filter((p) => p.friendId != null) ?? [], open = parts.filter((p) => leftOf(p) > 0), part = parts.find((p) => p.friendId === sel), done = step === "wait" && parts.length > 0 && !open.length;

  // ---------- sharing it out
  function startAmount(who: number) { const p = c?.shares.inn.find((x) => x.id === who); if (p && inn.length > 1) { haptic("selection"); setEdit({ kind: "amount", id: who, text: String(fromMinor(p.amt, ccy)) }); } }
  function typed(text: string) { if (edit?.kind !== "amount") return; setEdit({ ...edit, text }); const n = toMinor(text || "0", ccy); if (n != null) coin.current?.type(edit.id, n); }
  async function addFriend(raw: string) {
    const want = raw.trim(); if (!want) return setEdit(null);
    const had = out.find((p) => p.name.toLowerCase() === want.toLowerCase()); if (had) { coin.current?.join(had.id); return setEdit(null); }
    if (inn.some((p) => p.name.toLowerCase() === want.toLowerCase())) return toast(`${want} is already in.`);
    setBusy(true);
    try { const { friend } = await api<{ friend: Person }>("/friends", { body: { name: want } }); extra.current.push(friend); coin.current?.people([friend]); coin.current?.join(friend.id); setEdit(null); refresh(); } catch (e: any) { toast(e.message); }
    setBusy(false);
  }
  const editDone = () => { if (edit?.kind === "name") void addFriend(edit.text); else if (edit?.kind === "pay") void savePay(edit.text); else setEdit(null); };
  async function savePay(v: string) { try { const r = await api<{ payTo: string | null }>("/pay-to", { method: "PUT", body: { payTo: v } }); setPayTo(r.payTo); setEdit(null); } catch (e: any) { toast(e.message); } }

  async function keep() {
    if (busy || !c || !guests.length) return;
    setBusy(true);
    const body = { txnId: split ? undefined : t?.id, equal: !custom, repeat: monthly ? "monthly" : "once", parts: inn.map((p) => ({ friendId: p.id === YOU ? null : p.id, amount: String(fromMinor(p.amt, ccy)) })) };
    try {
      const r = split ? await api<{ split: SplitOut }>(`/splits/${split.id}`, { method: "PATCH", body }) : await api<{ split: SplitOut }>("/splits", { body });
      const s = r.split, fresh = s.parts.filter((p) => p.friendId != null && leftOf(p) > 0 && !split?.parts.some((q) => q.friendId === p.friendId));
      for (const p of fresh) void linkOf(s.id, p.id).catch(() => {});
      setSplit(s); refresh();
      if (split) c.load(partsFor(s), s.equal, fresh.length ? "send" : "wait");
      if (fresh.length) { setAsked(fresh.map((p) => p.friendId!)); setSel(fresh[0].friendId); c.show("send", fresh[0].friendId!); setStep("send"); } else wait(s);
    } catch (e: any) { haptic("error"); toast(e.message); }
    setBusy(false);
  }
  function wait(s = split!) { const next = s.parts.find((p) => p.friendId != null && leftOf(p) > 0); setStep("wait"); setSel(next?.friendId ?? null); c?.show("wait", next?.friendId ?? undefined); }
  function stop() {
    void confirmAction({ title: "Stop sharing this?", message: "It counts as all yours again, and the links you sent stop working.", confirm: "Stop sharing", destructive: true }).then(async (yes) => {
      if (!yes || !split) return; try { await api(`/splits/${split.id}`, { method: "DELETE" }); refresh(); shut.current(); toast("Not shared any more"); } catch (e: any) { toast(e.message); }
    });
  }

  // ---------- asking
  async function ask(p: Part) { try { const link = await linkOf(split!.id, p.id); return await send(`${words(split!, p)} Tap to pay: ${link}`, p.name!); } catch (e: any) { toast(e.message ?? "Couldn't make the link. Try again."); return false; } }
  function onward() { const next = asked[asked.indexOf(sel!) + 1]; if (next != null) { setSel(next); c?.show("send", next); } else wait(); }
  async function sendIt() { if (busy || !part) return; setBusy(true); if (await ask(part)) { c?.fly(part.friendId!); setTimeout(() => { onward(); setBusy(false); }, 420); } else setBusy(false); }

  // ---------- coming back
  async function paid(p: Part, yes: boolean) {
    if (busy) return; setBusy(true);
    try {
      const r = await api<{ split: SplitOut; was: unknown[] }>(`/splits/${split!.id}/parts/${p.id}/paid`, { body: { paid: yes } }); setSplit(r.split); refresh();
      if (yes) { c?.paid(p.friendId!); const next = r.split.parts.find((q) => q.friendId != null && leftOf(q) > 0); setTimeout(() => { if (next) { setSel(next.friendId); coin.current?.pick(next.friendId!); } }, 900);
        toast(`${p.name} paid ${m(leftOf(p))}`, { label: "Undo", onClick: async () => { try { await api("/splits/undo", { body: { was: r.was } }); const back = await api<{ split: SplitOut }>(`/splits/${split!.id}`); setSplit(back.split); setSel(p.friendId); coin.current?.pick(p.friendId!); coin.current?.unpaid(p.friendId!, leftOf(p)); refresh(); } catch (e: any) { toast(e.message); } } });
      } else c?.unpaid(p.friendId!, p.minor);
    } catch (e: any) { toast(e.message); }
    setBusy(false);
  }
  events.current = { tap: (who) => { if (step === "split") startAmount(who); else if (step === "wait" && who !== YOU) { haptic("selection"); setSel(who); c?.pick(who); } }, flick: () => void sendIt() };

  const held = holding != null ? inn.find((p) => p.id === holding) : null;
  const num = held ? held.amt : step === "split" ? (inn.length < 2 || custom ? total : inn[0].amt) : done ? parts.reduce((n, p) => n + p.minor, 0) : open.reduce((n, p) => n + leftOf(p), 0);
  const sub = held ? `for ${held.name}` : step === "split" ? (inn.length < 2 ? "you paid all of it" : custom ? "shared your way" : "each") : done ? "all back with you" : "on its way back to you";
  const hint = step === "split" ? (!ready ? "" : flat ? (inn.length < 2 ? "Who was there?" : "") : inn.length < 2 ? (out.length ? "Who was there? Drop them on the bill" : "Who was there? Add a friend") : custom || touched ? "" : "Slide a bead, or tap a slice to type an amount")
    : step === "wait" && !done && part ? (part.claimed && leftOf(part) > 0 ? `${part.name} says it's paid. Did it arrive?` : open.length > 1 && !flat ? "Tap a slice to choose a friend" : flat ? "" : "The slice comes back as gold when it's paid") : "";
  const canRepeat = !!(split ? split.txnId : t) && (monthly || split?.repeat === "monthly" || t?.recurring || MONTHLY.includes(t?.categoryKey ?? ""));
  const editing = edit?.kind === "amount" ? inn.find((p) => p.id === edit.id) : null;

  return createPortal(
    <div ref={box} className={`co ${leaving ? "out" : ""} ${flat ? "flat" : ""} ${edit ? "typing" : ""}`} role="dialog" aria-modal="true" aria-label={`Split ${name}`} tabIndex={-1} onKeyDown={(e) => { if (e.key === "Escape") { if (edit) setEdit(null); else shut.current(); } }}>
      <div ref={stage} className="co-stage">
        <div ref={names} className="co-names">
          <button ref={add} type="button" className={`co-nm co-add ${step !== "split" || !ready ? "off" : ""}`} tabIndex={step === "split" ? 0 : -1} onClick={() => setEdit({ kind: "name", text: "" })}><i><Icon name="userAdd" /></i>Add</button>
          {flat && step === "split" && out.slice(0, 4).map((p) => <button key={p.id} type="button" className="co-nm co-flat" onClick={() => c?.join(p.id)}><FriendMark name={p.name} slot={p.slot} />{p.name}</button>)}
        </div>

        <header className="co-bar">
          <IconBtn icon="x" label="Close" onClick={() => (edit ? setEdit(null) : shut.current())} />
          <span className="truncate">{name}</span>
          {edit ? <button className="circle xp-done on" aria-label="Done" disabled={busy} onClick={editDone}><Icon name="check" /></button>
            : step === "wait" ? <IconBtn icon="pencil" label="Change who shared it" onClick={() => { c?.load(partsFor(split!), split!.equal, "split"); c?.show("split"); setTouched(false); setStep("split"); }} />
            : step === "split" && split ? <IconBtn icon="trash" className="co-del" label="Stop sharing this" onClick={stop} /> : <span />}
        </header>

        <div className="co-top">
          {edit?.kind === "amount" && editing ? <form className="co-edit" onSubmit={(e) => { e.preventDefault(); editDone(); }}>
              <BigNumber before={symbolOf(ccy)} label={`What ${editing.name === "You" ? "you pay" : `${editing.name} pays`}`} value={edit.text} onChange={typed} autoFocus />
              <span className="co-sub">{editing.id === YOU ? "your own part" : `${editing.name} pays this much`}</span>
              {editing.id !== YOU && <Btn className="btn small" onClick={() => { c?.leave(editing.id); setEdit(null); }}><Icon name="x" />Take {editing.name} off</Btn>}
            </form>
          : edit ? <form className="co-edit" onSubmit={(e) => { e.preventDefault(); editDone(); }}>
              <input className="xp-name big" autoFocus value={edit.text} maxLength={edit.kind === "name" ? 30 : 120} autoComplete="off" autoCapitalize={edit.kind === "name" ? "words" : "none"} enterKeyHint="done" aria-label={edit.kind === "name" ? "Your friend's name" : "How friends pay you"} placeholder={edit.kind === "name" ? "Friend's name" : "PayPay, UPI or a link"} onChange={(e) => setEdit({ ...edit, text: e.target.value })} />
              <span className="co-sub">{edit.kind === "name" ? "Only you see this list" : "Friends see this when they open their part"}</span>
              {edit.kind === "name" && <div className="co-pick">{out.filter((p) => p.name.toLowerCase().includes(edit.text.trim().toLowerCase())).slice(0, 12).map((p) => <button key={p.id} type="button" className="xp-chip" onClick={() => { c?.join(p.id); setEdit(null); }}><FriendMark name={p.name} slot={p.slot} />{p.name}</button>)}</div>}
            </form>
          : step === "send" ? null : <>
              <div className="co-num num" style={{ ["--fit" as string]: Math.min(1, 8 / Math.max(8, m(num).length)) }}><Odometer text={m(num)} /></div>
              <span className="co-sub" aria-live="polite">{sub}</span>
            </>}
        </div>

        {/* Everyone on the bill, as words: the list itself without 3D, and what a screen reader or the keyboard uses with it. */}
        {!edit && step !== "send" && <ul className={flat ? "co-list" : "co-list sr"}>
          {(step === "split" ? inn.length > 1 : true) && inn.map((p) => { const q = parts.find((x) => x.friendId === p.id); return <li key={p.id}><button type="button" aria-pressed={step === "wait" ? sel === p.id : undefined} disabled={step === "wait" && p.id === YOU} onClick={() => events.current.tap(p.id)}>
            <FriendMark name={p.name} slot={p.id === YOU ? null : p.slot} className={p.id === YOU ? "you" : ""} /><b>{p.name}</b><span className="num">{m(p.amt)}</span><small>{step === "split" ? "" : p.id === YOU ? "your own part" : !q ? "" : leftOf(q) <= 0 ? "paid" : q.claimed ? "says it's paid" : "not paid yet"}</small></button></li>; })}
        </ul>}

        {!edit && <div className="co-low">
          {step === "split" && inn.length > 1 && holding == null && (custom || canRepeat) && <div className="co-mid">
            {custom && <Btn className="btn small" onClick={() => { c?.even(); haptic("selection"); }}><Icon name="pie" />Even again</Btn>}
            {canRepeat && <button type="button" className="xp-chip plain" aria-pressed={monthly} onClick={() => { setMonthly(!monthly); haptic("selection"); }}><Icon name="repeat" />Every month</button>}
          </div>}
          {hint && <p className="co-hint" key={hint}>{hint}</p>}
          {step === "send" && part && <div className="co-msg" key={part.id}><p>{words(split!, part)} <u>Tap to pay</u></p>{payTo ? null : <Btn className="btn small" onClick={() => setEdit({ kind: "pay", text: "" })}><Icon name="wallet" />Add how to pay you</Btn>}</div>}
          <div className={`co-acts ${step}`}>
            {step === "split" ? <Btn className={`btn primary block ${inn.length < 2 ? "co-off" : ""}`} disabled={inn.length < 2 || busy || !guests.some((p) => p.amt > 0)} onClick={keep}>{split ? "Save the split" : guests.length < 2 ? `Split with ${guests[0]?.name ?? "a friend"}` : `Split with ${guests.length} friends`}</Btn>
              : step === "send" && part ? <><Btn className="btn primary block" disabled={busy} onClick={sendIt}><Icon name="send" />Send to {part.name}</Btn><button type="button" className="co-quiet" onClick={onward}>Not now</button></>
              : done ? <Btn className="btn primary block" onClick={() => shut.current()}>Done</Btn>
              : part && leftOf(part) > 0 ? <><Btn className="btn primary block" disabled={busy} onClick={() => paid(part, true)}><Icon name="check" />{part.name} paid me</Btn><button type="button" className="co-quiet" disabled={busy} onClick={() => void ask(part)}>Remind {part.name}</button></>
              : part ? <button type="button" className="co-quiet" disabled={busy} onClick={() => paid(part, false)}>{part.name} hasn't paid after all</button> : null}
          </div>
        </div>}
      </div>
    </div>, document.body);
}
