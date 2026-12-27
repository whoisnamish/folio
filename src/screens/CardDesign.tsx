import { useMemo, useState } from "react";
import { COLOURS, FOILS, PRESETS, cardLook, patternSeed, themeOf, type CardLook } from "../../shared/cardThemes.ts";
import { api, type Account } from "../api.ts";
import { useApp } from "../ctx.ts";
import { Btn } from "../ui/controls.tsx";
import { FormTop } from "../ui/Form.tsx";
import { haptic } from "../ui/haptics.ts";
import { Icon } from "../ui/Icon.tsx";
import { Sheet, toast, useSheetClose } from "../ui/kit.tsx";
import { WalletCard, markOf } from "../ui/WalletCard.tsx";

const same = (a: CardLook, b: CardLook) => a.lines === b.lines && a.press === b.press;
/** Card design: pick a ready-made card, then, if they like, its colour, its foil and another pattern. */
export function CardDesign({ account, onClose }: { account: Account; onClose: () => void }) {
  const sheet = useSheetClose(onClose), { refresh } = useApp();
  const start = useMemo(() => cardLook(account.theme), [account.theme]), firstSeed = patternSeed(start, account.last4);
  const [look, setLook] = useState(start), [seed, setSeed] = useState(firstSeed), [busy, setBusy] = useState(false);
  // A card with a look of its own (its bank's logo pressed in) keeps it at the front of the row.
  const row = useMemo(() => {
    const mark = markOf(account), own = mark ? [{ name: "Logo", look: { lines: "rays", press: "logo", colour: "sand", foil: "silver" } as CardLook }] : [];
    const all = [...own, ...PRESETS]; return all.some((p) => same(p.look, start)) ? all : [{ name: "Yours", look: start }, ...all];
  }, [account, start]);
  const pick = (l: CardLook) => { haptic("selection"); setLook({ ...l, seed: undefined }); };
  const changed = seed !== firstSeed || !same(look, start) || look.colour !== start.colour || look.foil !== start.foil;
  const show = (l: CardLook): Account => ({ ...account, theme: themeOf(l, seed) });
  async function save() {
    if (busy) return;
    if (!changed) return sheet.dismiss();
    setBusy(true);
    try { await api(`/accounts/${account.id}`, { method: "PATCH", body: { theme: themeOf(look, seed) } }); refresh(); sheet.dismiss(); }
    catch (e: any) { toast(e.message); setBusy(false); }
  }
  return (
    <Sheet closeRef={sheet.ref} title="Card design" onClose={onClose} variant="plain">
      <FormTop onClose={() => sheet.dismiss()} onSave={save} ok busy={busy} save="Save design">Card design</FormTop>
      <div className="cd-card"><WalletCard account={changed ? show(look) : account} live /></div>
      <div className="cd-row" role="group" aria-label="Ready-made designs">
        {row.map((p) => <button key={p.name} type="button" aria-label={p.name} aria-pressed={same(p.look, look)} onClick={() => pick(p.look)}><WalletCard account={show(same(p.look, look) ? look : p.look)} mini /><small>{p.name}</small></button>)}
      </div>
      <div className="cd-dots" role="group" aria-label="Colour">
        {Object.entries(COLOURS).map(([k, { hsl: [h, s, l] }]) => <button key={k} type="button" aria-label={k} aria-pressed={look.colour === k} onClick={() => pick({ ...look, colour: k })}><i style={{ background: `linear-gradient(140deg, hsl(${h} ${s}% ${l + 12}%), hsl(${h} ${s}% ${l}%))` }} /></button>)}
      </div>
      <div className="cd-end">
        {look.lines && <div className="cd-dots" role="group" aria-label="Foil">
          {Object.entries(FOILS).map(([k, [c]]) => <button key={k} type="button" aria-label={k} aria-pressed={look.foil === k} onClick={() => pick({ ...look, foil: k })}><i style={{ background: `linear-gradient(130deg, ${[...c, ...c].join(", ")})` }} /></button>)}
        </div>}
        <Btn className="btn small" onClick={() => { haptic("selection"); setSeed((seed + 977) % 9999991); }}><Icon name="refresh" />New pattern</Btn>
      </div>
    </Sheet>
  );
}
