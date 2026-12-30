/** Folio's short messages ("Deleted Lawson · Undo") as liquid glass, standing just above the tab bar. */
import { useEffect, useState } from "react";
import { GlassToast, GlassToastAction, GlassToaster, GlassToastTitle, toast as glassToast } from "@/components/liquid-glass/glass-toast";
import { Icon } from "./Icon.tsx";
import { setGlassToaster } from "./kit.tsx";

export default function GlassNews() {
  const [offset, setOffset] = useState(28);
  useEffect(() => {
    // Above the dock on a phone; near the bottom of the window otherwise.
    const place = () => { if ("split" in document.documentElement.dataset) return setOffset(232); /* clear of the coin's buttons */ const d = document.querySelector(".dock")?.getBoundingClientRect(); setOffset(d?.height ? Math.round(innerHeight - d.top + 10) : 28); };
    place(); addEventListener("resize", place);
    const watch = new MutationObserver(place); watch.observe(document.documentElement, { attributes: true, attributeFilter: ["data-split"] });
    setGlassToaster((text, action, ms, kind) => {
      glassToast.dismiss(); // the newest message replaces the last, so Undo always belongs to what's written
      (kind === "delete" ? glassToast.error : glassToast)(text, { duration: ms ?? (action ? 5000 : 3000), ...(action ? { action: { label: action.label, onAction: action.onClick } } : {}) });
    });
    return () => { watch.disconnect(); removeEventListener("resize", place); setGlassToaster(null); };
  }, []);
  // The page stays still: these come often, and a page that leans in every time would be noise.
  return (
    <GlassToaster gather={false} side="bottom" align="center" offset={offset} maxVisible={1} title="Folio">
      {(t: any) => {
        const gone = t.type === "error";
        return (
          <GlassToast icon={null} className={gone ? "gone" : ""}>
            {gone && <span className="gone-bg" aria-hidden="true" />}
            <div className="news">{gone && <Icon name="trash" />}<GlassToastTitle className="grow truncate" />{t.action && <GlassToastAction className="news-act">{gone && <Icon name="undo" />}{t.action.label}</GlassToastAction>}</div>
          </GlassToast>
        );
      }}
    </GlassToaster>
  );
}
