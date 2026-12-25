/** Folio's short messages ("Deleted Lawson · Undo") as liquid glass, standing just above the tab bar. */
import { useEffect, useState } from "react";
import { GlassToaster, toast as glassToast } from "@/components/liquid-glass/glass-toast";
import { setGlassToaster } from "./kit.tsx";

export default function GlassNews() {
  const [offset, setOffset] = useState(28);
  useEffect(() => {
    // Above the dock on a phone; near the bottom of the window otherwise.
    const place = () => { const d = document.querySelector(".dock")?.getBoundingClientRect(); setOffset(d?.height ? Math.round(innerHeight - d.top + 10) : 28); };
    place(); addEventListener("resize", place);
    setGlassToaster((text, action, ms) => {
      glassToast.dismiss(); // the newest message replaces the last, so Undo always belongs to what's written
      glassToast(text, { duration: ms ?? (action ? 5000 : 3000), ...(action ? { action: { label: action.label, onAction: action.onClick } } : {}) });
    });
    return () => { removeEventListener("resize", place); setGlassToaster(null); };
  }, []);
  // The page stays still: these come often, and a page that leans in every time would be noise.
  return <GlassToaster gather={false} tint={0.88} blur={14} side="bottom" align="center" offset={offset} maxVisible={1} title="Folio" />;
}
