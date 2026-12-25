import { useEffect, useState } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogDescription, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { TextInput } from "./controls.tsx";
import type { ConfirmOptions } from "./kit.tsx";

/** "Are you sure?", from Liquid Glass UI: small, in the middle, Cancel first. */
export default function ConfirmDialog({ req, answer }: { req: ConfirmOptions; answer: (yes: boolean, password: string) => void }) {
  const [open, setOpen] = useState(false), [typed, setTyped] = useState(""), [pw, setPw] = useState("");
  useEffect(() => { const r = requestAnimationFrame(() => setOpen(true)); return () => cancelAnimationFrame(r); }, []);
  const end = (yes: boolean) => { setOpen(false); setTimeout(() => answer(yes, pw), 220); };
  return (
    <GlassDialog open={open} onOpenChange={(o) => { if (!o) end(false); }}>
      <GlassDialogContent className="ask-pane">
        <GlassDialogTitle>{req.title}</GlassDialogTitle>
        {req.message && <GlassDialogDescription>{req.message}</GlassDialogDescription>}
        {req.password && <><TextInput type="password" autoComplete="current-password" value={pw} onChange={(e) => setPw(e.target.value)} placeholder="Your password" aria-label="Your password" /><p className="caption muted">{req.password.hint}</p></>}
        {req.requireText && <TextInput value={typed} onChange={(e) => setTyped(e.target.value)} placeholder={`Type ${req.requireText} to confirm`} aria-label={`Type ${req.requireText} to confirm`} autoCapitalize="characters" />}
        <GlassDialogFooter>
          <GlassDialogClose>Cancel</GlassDialogClose>
          <GlassDialogClose variant="solid" className={req.destructive ? "ask-red" : ""} disabled={!!req.requireText && typed.trim() !== req.requireText} onClick={() => end(true)}>{req.confirm}</GlassDialogClose>
        </GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
