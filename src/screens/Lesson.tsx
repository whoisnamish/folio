/**
 * The first time someone opens Folio on a phone: three gestures, learned by doing them on a pretend
 * transaction. Each step waits for the real gesture (a Next button is there too). Shown once per
 * account; Settings can show it again.
 */
import { Btn, IconBtn } from "../ui/controls.tsx";
import { useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import { api } from "../api.ts";
import { useApp } from "../ctx.ts";
import { formatMoney } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { haptic } from "../ui/haptics.ts";
import { Sheet, useSheetClose } from "../ui/kit.tsx";
import { MerchantLogo } from "../ui/MerchantLogo.tsx";
import { SwipeRow, type RowAction } from "../ui/SwipeRow.tsx";

const STEPS = [
  { id: "left", title: "Swipe left to delete", body: "Try it on this one. You get five seconds to undo.", done: "Deleted. Undo would bring it back." },
  { id: "right", title: "Swipe right to recategorise", body: "Pull it to the right.", done: "Pick a category and it's filed." },
  { id: "hold", title: "Press and hold for more", body: "Hold your finger on it for a moment.", done: "Edit, category, add again, delete." },
] as const;

export function Lesson({ onClose }: { onClose: () => void }) {
  const { user, setUser, openTxn } = useApp();
  const [i, setI] = useState(0);
  const [ok, setOk] = useState(false);
  const sheet = useSheetClose(finish);
  function finish() {
    if (!user.profile?.gesturesSeen) api("/me", { method: "PATCH", body: { profile: { gesturesSeen: true } } }).then((r) => setUser(r.user)).catch(() => {});
    onClose();
  }
  const last = i === STEPS.length, s = STEPS[Math.min(i, STEPS.length - 1)];
  const did = (id: string) => { if (id !== s.id || ok) return; haptic("success"); setOk(true); };
  const next = () => { setOk(false); setI(i + 1); };
  const noop: RowAction = { label: "", icon: "x", run: () => {} };
  const ccy = user.baseCurrency, price = formatMoney(ccy === "JPY" ? 420 : ccy === "INR" ? 24000 : 450, ccy);
  return (
    <Sheet closeRef={sheet.ref} title="How Folio works" onClose={finish} variant="plain" layer="lesson">
      <div className="cs-top">
        <IconBtn icon="x" label="Skip" data-tap="lesson-skip" onClick={() => sheet.dismiss()} />
        <div className="ls-segs" role="img" aria-label={`Step ${Math.min(i + 1, STEPS.length + 1)} of ${STEPS.length + 1}`}>{[0, 1, 2, 3].map((n) => <i key={n} className={n < i || (n === i && (ok || last)) ? "on" : ""} />)}</div>
        <span style={{ width: 44 }} aria-hidden="true" />
      </div>
      <div className="ls" aria-live="polite">
        <AnimatePresence mode="wait" initial={false}>
          <motion.div key={i} className="ls-in" initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }}>
            <h2>{last ? "Tap + to add anything" : s.title}</h2>
            <p>{last ? "The amount is all you need. Your card is already picked. Or paste a bank message and skip the typing." : ok ? s.done : s.body}</p>
            {last ? <div className="ls-plus" aria-hidden="true"><Icon name="plus" /></div> : (
              <div className={`panel ls-row ${ok ? "ok" : ""}`}>
                {ok ? <span className="ls-tick"><Icon name="check" /></span> : (
                  <SwipeRow left={s.id === "left" ? { label: "Delete", icon: "trash", run: () => did("left") } : undefined} right={s.id === "right" ? { label: "Category", icon: "grid", run: () => did("right") } : undefined} onHold={() => did("hold")}>
                    <button type="button" className="tx" onClick={noop.run} aria-label="Practice transaction">
                      <MerchantLogo merchant="Starbucks" className="ic" fallback={<span className="ic"><Icon name="cup" /></span>} />
                      <span className="t"><b>Starbucks</b><small>Practice, not real</small></span><span className="a"><b>−{price}</b><small>Food</small></span>
                    </button>
                  </SwipeRow>
                )}
                {!ok && <span className={`ls-hand ${s.id}`} aria-hidden="true" />}
              </div>
            )}
          </motion.div>
        </AnimatePresence>
      </div>
      <div className="nt-bar">
        {last ? <Btn className="primary sheet-go" onClick={() => { sheet.dismiss(); setTimeout(() => openTxn("new"), 300); }}><Icon name="plus" />Add my first one</Btn>
          : <Btn className={`${ok ? "primary" : ""} sheet-go`} data-tap="lesson-next" onClick={next}>{ok ? "Next" : "Skip this one"}</Btn>}
      </div>
    </Sheet>
  );
}
