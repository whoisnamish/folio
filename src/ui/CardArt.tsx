/** A card's engraved picture behind a page's first number, fading into the page. */
import { useLayoutEffect, useMemo, useRef } from "react";
import { cardLook, patternSeed, type CardLook } from "../../shared/cardThemes.ts";
import type { Account } from "../api.ts";
import { cardPicture, type Picture } from "./cardPicture.ts";
import { useDark } from "./prefs.ts";
import { markOf } from "./WalletCard.tsx";

export function Art({ look, seed, mark, className }: { look: CardLook; seed: number; mark?: ReturnType<typeof markOf>; className: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    let on = true;
    const put = (p: Picture, late: boolean) => {
      const c = ref.current; if (!on || !c) return;
      c.width = p.width; c.height = p.height; c.getContext("2d")!.drawImage(p, 0, 0);
      if (late) c.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 260, easing: "ease-out" });
    };
    const p = cardPicture(look, seed, 880, mark);
    if (p instanceof Promise) p.then((q) => put(q, true)); else put(p, false);
    return () => { on = false; };
  }, [look, seed, mark]);
  return <canvas ref={ref} className={className} aria-hidden="true" />;
}

/** The card something was paid with. */
export function CardArt({ account: a }: { account?: Account }) {
  const look = useMemo(() => cardLook(a?.theme), [a?.theme]);
  return <Art look={look} seed={patternSeed(look, a?.last4 ?? null)} mark={a && markOf(a)} className="card-art" />;
}

/** The pictures behind Budget (pale on the light sky, black and gold at night) and Income. */
export const PAGE_LOOKS = {
  gold: { lines: "rosette", press: null, colour: "ink", foil: "gold", seed: 8063 },
  sand: { lines: "rays", press: null, colour: "sand", foil: "silver", seed: 13003 },
  pay: { lines: "waves", press: "glow", colour: "forest", foil: "gold", seed: 410 },
} satisfies Record<string, CardLook>;
export function PageArt({ of }: { of: "budget" | "income" }) {
  const dark = useDark(), look = of === "income" ? PAGE_LOOKS.pay : dark ? PAGE_LOOKS.gold : PAGE_LOOKS.sand;
  return <Art key={of} look={look} seed={look.seed} className={`page-art ${of}`} />;
}
