import { useLayoutEffect, useRef, type ReactNode } from "react";
import { reducedMotion } from "./spring.ts";
import type { Account } from "../api.ts";
import { Icon } from "./Icon.tsx";
import { WalletCard } from "./WalletCard.tsx";

/**
 * The glass folder (reference: a dark folder with papers tucked in behind a frosted front flap).
 * Cards stand in the folder like papers; the front card is the chosen one. Tapping a card behind
 * brings it forward; tapping the front card opens it. The flap's frosted glass blurs whatever is behind.
 */
export function Folder({ cards, frontId, onPick, onOpen, onFlap, masked, children, className = "", empty }: {
  cards: Account[]; frontId: number | null; onPick: (id: number) => void; onOpen: (a: Account) => void; masked: boolean; /** Tapping the folder itself, anywhere that isn't a button. */ onFlap?: () => void; children: ReactNode; className?: string; /** What a folder without cards has in it. */ empty?: { label: string; onClick: () => void };
}) {
  const front = cards.find((a) => a.id === frontId) ?? cards[0];
  // Up to three papers: the two behind fan out slightly, the front one sits lowest.
  const back = cards.filter((a) => a.id !== front?.id).slice(0, 2);
  const stack = front ? [...back, front] : [];
  // A card brought forward travels on an arc: it lifts and grows (1.3× at the peak)
  // while the CSS slot transition carries it to the front, then settles. `translate`/`scale` compose
  // with the slot's own transform, so the two motions add up.
  const papers = useRef(new Map<number, HTMLDivElement>());
  const prevFront = useRef(front?.id);
  useLayoutEffect(() => {
    const id = front?.id;
    if (id == null || id === prevFront.current) return;
    prevFront.current = id;
    const el = papers.current.get(id);
    if (!el || reducedMotion() || document.documentElement.dataset.kbd || typeof el.animate !== "function") return;
    el.animate([
      { translate: "0 0", scale: "1" },
      { translate: "0 -46px", scale: "1.3", offset: 0.5 },
      { translate: "0 0", scale: "1" },
    ], { duration: 300, easing: "cubic-bezier(0.645, 0.045, 0.355, 1)" });
  }, [front?.id]);
  return (
    <div className={`folder3 ${className}`}>
      <div className="f-back" aria-hidden="true" />
      <div className="f-papers">
        {stack.map((a, i) => {
          const isFront = a.id === front?.id;
          const slot = isFront ? "front" : i === 0 ? "p1" : "p2";
          return (
            <div key={a.id} data-card={a.id} className={`f-paper ${slot}`} ref={(el) => { if (el) papers.current.set(a.id, el); else papers.current.delete(a.id); }}>
              <WalletCard account={a} peek live={isFront} masked={masked} onClick={() => (isFront ? onOpen(a) : onPick(a.id))} />
            </div>
          );
        })}
        {!front && empty && <div className="f-paper front"><button type="button" className="f-empty" onClick={empty.onClick}><Icon name="plus" />{empty.label}</button></div>}
      </div>
      <div className="f-flap" onClick={(e) => { if (onFlap && e.currentTarget.contains(e.target as Node) && !(e.target as Element).closest("button, select, label, input")) onFlap(); }}>
        {onFlap && front && <button className="sr" onClick={onFlap}>All cards</button>}
        <svg className="f-rim" viewBox="0 0 100 64" preserveAspectRatio="none" aria-hidden="true"><path d={FLAP} /></svg>
        <div className="f-body">{children}</div>
      </div>
    </div>
  );
}

/** Front flap outline: a raised tab across the left half, stepping down to the right. */
export const FLAP = "M0 7Q0 0 7 0H44Q48.5 0 51.5 3.5L56.5 9.5Q59.5 13 64 13H93Q100 13 100 20V57Q100 64 93 64H7Q0 64 0 57Z";
