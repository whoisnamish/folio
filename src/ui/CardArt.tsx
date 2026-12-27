/** The picture of the card something was paid with, fading into the page. */
import { useLayoutEffect, useMemo, useRef } from "react";
import { cardLook, patternSeed } from "../../shared/cardThemes.ts";
import type { Account } from "../api.ts";
import { cardPicture, type Picture } from "./cardPicture.ts";
import { markOf } from "./WalletCard.tsx";

export function CardArt({ account: a }: { account?: Account }) {
  const ref = useRef<HTMLCanvasElement>(null), look = useMemo(() => cardLook(a?.theme), [a?.theme]), seed = patternSeed(look, a?.last4 ?? null), mark = a && markOf(a);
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
  return <canvas ref={ref} className="card-art" aria-hidden="true" />;
}
