import { useState } from "react";
import { COLOURS, DEFAULT_THEME, FOILS, LINES, PRESETS, PRESSES, cardLook, patternSeed, themeOf, type CardLook } from "../../shared/cardThemes.ts";
import { api, type Account } from "../api.ts";
import { useApp } from "../ctx.ts";
import { Btn } from "../ui/controls.tsx";
import { FormTop } from "../ui/Form.tsx";
import { haptic } from "../ui/haptics.ts";
import { Icon } from "../ui/Icon.tsx";
import { Segmented, Sheet, toast, useSheetClose } from "../ui/kit.tsx";
import { PillSelect } from "../ui/Pills.tsx";
import { WalletCard, markOf } from "../ui/WalletCard.tsx";

type Part = "ready" | "pattern" | "texture" | "colour";
const PARTS: { value: Part; label: string }[] = [{ value: "ready", label: "Presets" }, { value: "pattern", label: "Pattern" }, { value: "texture", label: "Texture" }, { value: "colour", label: "Colour" }];
const PATTERNS: Record<(typeof LINES)[number], string> = { rosette: "Rosette", rays: "Rays", scales: "Scales", orbit: "Orbit", waves: "Waves", contours: "Map", weave: "Silk", petals: "Bloom", dots: "Dots" };
const TEXTURES: Record<(typeof PRESSES)[number], string> = { logo: "Logo", glow: "Glow", dunes: "Dunes", folds: "Folds", ripple: "Ripple", facets: "Gem" };
const any = <T,>(of: readonly T[]) => of[Math.floor(Math.random() * of.length)];
const same = (a: CardLook, b: CardLook) => a.lines === b.lines && a.press === b.press && a.colour === b.colour && a.foil === b.foil;

/** Card studio, in Settings: pick a card, then a ready-made look, or its pattern, texture, colour and foil one by one. The tick keeps every card that changed. */
export function CardDesign({ onClose }: { onClose: () => void }) {
  const sheet = useSheetClose(onClose), { accounts, refresh } = useApp();
  const [id, setId] = useState(accounts[0]?.id), [part, setPart] = useState<Part>("ready"), [busy, setBusy] = useState(false);
  /** What was changed, by card, until it's saved. */
  const [drafts, setDrafts] = useState<Record<number, string>>({});
  const account = accounts.find((a) => a.id === id) ?? accounts[0];
  if (!account) return null;
  const theme = drafts[account.id] ?? account.theme, look = cardLook(theme), seed = patternSeed(look, account.last4), mark = markOf(account);
  const put = (l: CardLook, n = seed) => { haptic("selection"); setDrafts((d) => ({ ...d, [account.id]: themeOf(l, n) })); };
  const show = (l: CardLook): Account => ({ ...account, theme: themeOf(l, seed) });
  const presses = PRESSES.filter((p) => p !== "logo" || mark);
  const row = part === "ready" ? [...(mark ? [{ name: "Logo", look: { lines: "rays", press: "logo", colour: "sand", foil: "silver" } as CardLook }] : []), ...PRESETS]
    : part === "pattern" ? [{ name: "None", look: { ...look, lines: null } }, ...LINES.map((k) => ({ name: PATTERNS[k], look: { ...look, lines: k } }))]
    : [{ name: "None", look: { ...look, press: null } }, ...presses.map((k) => ({ name: TEXTURES[k], look: { ...look, press: k } }))];
  const surprise = () => put({ lines: any([...LINES, ...LINES, null]), press: any([null, null, ...presses.filter((p) => p !== "logo")]), colour: any(Object.keys(COLOURS)), foil: any(Object.keys(FOILS)) }, Math.floor(Math.random() * 9999991));
  const changed = accounts.filter((a) => { const d = drafts[a.id]; if (!d) return false; const was = cardLook(a.theme), now = cardLook(d); return !same(was, now) || patternSeed(was, a.last4) !== patternSeed(now, a.last4); });
  async function save() {
    if (busy) return;
    if (!changed.length) return sheet.dismiss();
    setBusy(true);
    try { await Promise.all(changed.map((a) => api(`/accounts/${a.id}`, { method: "PATCH", body: { theme: drafts[a.id] } }))); refresh(); sheet.dismiss(); }
    catch (e: any) { toast(e.message); refresh(); setBusy(false); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Card studio" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok busy={busy} save="Save design">
        {accounts.length > 1 ? <PillSelect label="Card" value={String(account.id)} onChange={(v) => setId(Number(v))} options={accounts.map((a) => ({ value: String(a.id), label: a.last4 ? `${a.name} ${a.last4}` : a.name }))} /> : "Card studio"}
      </FormTop>
      <div className="cd-card"><WalletCard account={{ ...account, theme: theme || DEFAULT_THEME }} live /></div>
      <Segmented label="What to change" value={part} onChange={setPart} options={PARTS} />
      <div className="cd-part" key={part}>
        {part === "colour" ? <>
          <div className="cd-dots" role="group" aria-label="Colour">
            {Object.entries(COLOURS).map(([k, { hsl: [h, s, l] }]) => <button key={k} type="button" aria-label={k} aria-pressed={look.colour === k} onClick={() => put({ ...look, colour: k })}><i style={{ background: `linear-gradient(140deg, hsl(${h} ${s}% ${l + 12}%), hsl(${h} ${s}% ${l}%))` }} /></button>)}
          </div>
          {look.lines && <div className="cd-dots foil" role="group" aria-label="Foil">
            {Object.entries(FOILS).map(([k, [c]]) => <button key={k} type="button" aria-label={k} aria-pressed={look.foil === k} onClick={() => put({ ...look, foil: k })}><i style={{ background: `linear-gradient(130deg, ${[...c, ...c].join(", ")})` }} /></button>)}
          </div>}
        </> : <div className="cd-row" role="group" aria-label={PARTS.find((p) => p.value === part)!.label}>
          {row.map((p) => <button key={p.name} type="button" aria-label={p.name} aria-pressed={same(p.look, look)} onClick={() => put(p.look)}><WalletCard account={show(p.look)} mini /><small>{p.name}</small></button>)}
        </div>}
      </div>
      <div className="cd-end">
        <Btn className="btn small" disabled={!look.lines && (!look.press || look.press === "logo")} onClick={() => put(look, (seed + 977) % 9999991)}><Icon name="refresh" />New pattern</Btn>
        <Btn className="btn small" onClick={surprise}><Icon name="spark" />Surprise me</Btn>
      </div>
    </Sheet>
  );
}
