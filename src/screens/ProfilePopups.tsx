/** What the profile photo opens: a small glass menu out of the photo, and a small dialog for the name. */
import { useEffect, useState, type ReactNode } from "react";
import { GlassDialog, GlassDialogClose, GlassDialogContent, GlassDialogFooter, GlassDialogTitle } from "@/components/liquid-glass/glass-dialog";
import { GlassMenu, GlassMenuContent, GlassMenuItem, GlassMenuTrigger } from "@/components/liquid-glass/glass-menu";
import { TextInput } from "../ui/controls.tsx";
import { Icon } from "../ui/Icon.tsx";

export function PhotoMenu({ has, onPick, onRemove, onName, children }: { has: boolean; onPick: () => void; onRemove: () => void; onName: () => void; children: ReactNode }) {
  return (
    <GlassMenu tempo="quick">
      <GlassMenuTrigger className="pf-photo bg-[var(--ctl)]" aria-label="Edit photo and name">{children}</GlassMenuTrigger>
      <GlassMenuContent align="center" className="gm">
        <GlassMenuItem onSelect={onPick}><Icon name="image" />{has ? "Change photo" : "Add a photo"}</GlassMenuItem>
        <GlassMenuItem onSelect={onName}><Icon name="pencil" />Edit name</GlassMenuItem>
        {has && <GlassMenuItem destructive onSelect={onRemove}><Icon name="trash" />Remove photo</GlassMenuItem>}
      </GlassMenuContent>
    </GlassMenu>
  );
}
export function NameDialog({ name, onSave, onGone }: { name: string; onSave: (name: string) => void; onGone: () => void }) {
  const [open, setOpen] = useState(false), [v, setV] = useState(name);
  useEffect(() => { const r = requestAnimationFrame(() => setOpen(true)); return () => cancelAnimationFrame(r); }, []);
  const shut = () => { setOpen(false); setTimeout(onGone, 260); };
  const save = () => { if (!v.trim()) return; if (v.trim() !== name) onSave(v.trim()); shut(); };
  return (
    <GlassDialog open={open} onOpenChange={(o) => { if (!o) shut(); }}>
      <GlassDialogContent className="ask-pane">
        <GlassDialogTitle>Your name</GlassDialogTitle>
        <TextInput aria-label="Name" value={v} maxLength={60} autoComplete="name" onChange={(e) => setV(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); save(); } }} />
        <GlassDialogFooter><GlassDialogClose>Cancel</GlassDialogClose><GlassDialogClose variant="solid" disabled={!v.trim()} onClick={save}>Save</GlassDialogClose></GlassDialogFooter>
      </GlassDialogContent>
    </GlassDialog>
  );
}
