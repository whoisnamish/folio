import { Avatar } from "../ui/controls.tsx";
import { Suspense, useEffect, useRef, useState } from "react";
import { lazyGlass } from "../ui/calm.ts";
import { later } from "../ui/later.ts";
import type { Page } from "./SettingsPages.tsx";
const loadPages = () => import("./SettingsPages.tsx").then((m) => m.SettingsPage);
const SettingsPage = later(loadPages);
const PhotoMenu = lazyGlass(() => import("./ProfilePopups.tsx").then((m) => m.PhotoMenu));
const NameDialog = lazyGlass(() => import("./ProfilePopups.tsx").then((m) => m.NameDialog));
import { api, type Category } from "../api.ts";
import { useApp } from "../ctx.ts";
import { formatMoney, slotColor } from "../format.ts";
import { Icon } from "../ui/Icon.tsx";
import { Sheet, toast, useLoad, confirmAction } from "../ui/kit.tsx";
import { CategorySheet } from "./Plan.tsx";
import { takeHandoff, useTheme, type ThemePref } from "../ui/prefs.ts";
const THEME_LABEL: Record<ThemePref, string> = { system: "Automatic", light: "Light", dark: "Dark" };
import { forgetPush } from "../ui/push.ts";
import { haptic } from "../ui/haptics.ts";

export function Settings() {
  const { user, setUser, version, accounts, openDesign } = useApp();
  const theme = useTheme();
  const [cat, setCat] = useState<Category | "new" | null>(null);
  const [sheet, setSheet] = useState<Page | "categories" | null>(() => { const to = takeHandoff("settings"); return to === "notify" || to === "automation" ? to : null; });
  const rules = useLoad(() => api("/categories"), [version]);
  // The pages are fetched once this one has settled, so the first tap opens one at once.
  useEffect(() => { const t = setTimeout(() => void loadPages().catch(() => {}), 900); return () => clearTimeout(t); }, []);

  async function signOut() { await forgetPush().catch(() => {}); try { await api("/auth/logout", { method: "POST" }); setUser(null); } catch (e: any) { toast(e.status === 0 ? "You need a connection to sign out." : e.message); } }
  async function exportData() {
    let data;
    try { data = await api("/export"); } catch (e: any) { toast(e.message); return; }
    const url = URL.createObjectURL(new Blob([JSON.stringify(data, null, 2)], { type: "application/json" }));
    Object.assign(document.createElement("a"), { href: url, download: `folio-export-${new Date().toISOString().slice(0, 10)}.json` }).click();
    URL.revokeObjectURL(url);
  }
  async function deleteAccount() {
    let password = "";
    if (!(await confirmAction({ title: "Delete your account?", message: "This permanently deletes your account and every record in it. It cannot be undone.", confirm: "Delete Account", destructive: true, requireText: "DELETE",
      password: { hint: "Signed up with Google? Leave this empty if you signed in within the last 10 minutes.", onPassword: (p) => { password = p; } } }))) return;
    try { await api("/me", { method: "DELETE", body: { password } }); setUser(null); }
    catch (e: any) { toast(e.message ?? "Couldn't delete your account."); }
  }
  const Row = ({ icon, title, sub, value, onClick, danger }: { icon: string; title: string; sub?: string; value?: string; onClick: () => void; danger?: boolean }) => (
    <button className="r" onClick={onClick} style={danger ? { color: "var(--negative)" } : undefined}>
      <span className="ri" data-icon={danger ? "trash" : icon}><Icon name={icon} /></span>
      <span className="rt">{title}{sub && <small>{sub}</small>}</span>
      {value && <span className="rv">{value}</span>}<Icon name="chevron" className="chev" />
    </button>
  );
  return (
    <div className="screen stack" style={{ gap: 18 }}>
      <header className="top-bar"><h1 className="page-title">Profile</h1></header>
      <ProfileHead />
      <div className="settings-grid">
        <div className="list rows2 rise">
          <Row icon="bell" title="Notifications" onClick={() => setSheet("notify")} />
          <Row icon="bolt" title="Automation" value={user.hasIngestToken ? "On" : "Off"} onClick={() => setSheet("automation")} />
          {accounts.length > 0 && <Row icon="card" title="Card studio" onClick={openDesign} />}
          <Row icon="grid" title="Categories" onClick={() => setSheet("categories")} />
          <Row icon="sun" title="Display" value={`${THEME_LABEL[theme.pref]} · ${user.baseCurrency}`} onClick={() => setSheet("display")} />
        </div>
        <div className="list rows2 rise">
          <Row icon="lock" title="Security" onClick={() => setSheet("security")} />
          <Row icon="shield" title="Privacy and data" onClick={() => setSheet("privacy")} />
          <Row icon="help" title="Help" onClick={() => setSheet("help")} />
          <Row icon="out" title="Sign out" onClick={signOut} />
        </div>
      </div>

      {sheet && sheet !== "categories" && <Suspense fallback={null}><SettingsPage page={sheet} onPage={setSheet} onClose={() => setSheet(null)} onExport={exportData} onDelete={() => { setSheet(null); setTimeout(deleteAccount, 280); }} /></Suspense>}
      {sheet === "categories" && <CategoriesSheet rules={rules.data?.rules ?? []} onClose={() => setSheet(null)} onOpen={(c) => { setSheet(null); setTimeout(() => setCat(c), 260); }} />}
      {cat && <CategorySheet category={cat} onClose={() => setCat(null)} />}
    </div>
  );
}

/** A photo from the phone, cropped square and shrunk here, so a big picture never leaves the device. */
async function shrink(file: File): Promise<string> {
  const img = await createImageBitmap(file).catch(() => { throw new Error("That file isn't a picture Folio can read."); });
  const side = Math.min(img.width, img.height), c = document.createElement("canvas"); c.width = c.height = 256;
  const g = c.getContext("2d")!; g.fillStyle = "#fff"; g.fillRect(0, 0, 256, 256); g.imageSmoothingQuality = "high";
  g.drawImage(img, (img.width - side) / 2, (img.height - side) / 2, side, side, 0, 0, 256, 256);
  return c.toDataURL("image/jpeg", 0.86);
}
function ProfileHead() {
  const { user, setUser } = useApp();
  const file = useRef<HTMLInputElement>(null), [naming, setNaming] = useState(false);
  async function save(body: object, said: string) { try { const r = await api("/me", { method: "PATCH", body }); setUser(r.user); haptic("success"); toast(said); } catch (e: any) { toast(e.message); } }
  return (
    <section className="profile-head rise" data-tour="profile">
      <input ref={file} type="file" accept="image/*" hidden aria-label="Profile photo" onChange={async (e) => { const f = e.target.files?.[0]; e.target.value = ""; if (!f) return; try { await save({ avatar: await shrink(f) }, "Photo saved"); } catch (x: any) { toast(x.message); } }} />
      <Suspense fallback={<span className="pf-photo"><Avatar className="xl" name={user.name} src={user.avatar} /></span>}><PhotoMenu has={!!user.avatar} onPick={() => file.current?.click()} onRemove={() => save({ avatar: null }, "Photo removed")} onName={() => setNaming(true)}><Avatar className="xl" name={user.name} src={user.avatar} /><i className="pf-cam"><Icon name="camera" /></i></PhotoMenu></Suspense>
      <h1 style={{ overflowWrap: "anywhere" }}>{user.name}</h1>
      <span className="handle">{user.email}</span>
      {naming && <Suspense fallback={null}><NameDialog name={user.name} onSave={(name) => save({ name }, "Name saved")} onGone={() => setNaming(false)} /></Suspense>}
    </section>
  );
}

/** Categories and the merchants Folio has learned, kept out of the main Settings list. */
function CategoriesSheet({ rules, onClose, onOpen }: { rules: any[]; onClose: () => void; onOpen: (c: Category | "new") => void }) {
  const { user, categories, refresh } = useApp();
  return (
    <Sheet title="Categories" cancelLabel="Done" onClose={onClose}>
      <div className="list">
        {categories.map((c) => (
          <button className="cell" key={c.id} onClick={() => onOpen(c)}>
            <span className="tx-icon" style={{ ["--tint" as any]: slotColor(c.slot), width: 30, height: 30 }}><Icon name={c.icon} style={{ width: 17, height: 17 }} /></span>
            <span className="grow truncate">{c.name}</span>
            <span className="value subhead">{c.kind === "transfer" ? "Not spending" : c.budgetMinor != null ? formatMoney(c.budgetMinor, user.baseCurrency) : ""}</span>
            <Icon name="chevron" className="chev" />
          </button>
        ))}
        <button className="cell" onClick={() => onOpen("new")}><Icon name="plus" style={{ width: 20, height: 20 }} />Add category</button>
      </div>
      <div className="section-label" style={{ paddingTop: 8 }}>Learned merchants</div>
      <div className="list">
        {rules.map((r: any) => (
          <div className="cell" key={r.id}>
            <span className="grow"><span>{r.merchant}</span><span className="footnote muted" style={{ display: "block" }}>Always filed under {r.category}</span></span>
            <button className="icon-btn" aria-label={`Forget ${r.merchant}`} style={{ color: "var(--negative)" }} onClick={async () => { try { await api(`/rules/${r.id}`, { method: "DELETE" }); refresh(); toast("Rule removed"); } catch (e: any) { toast(e.message); } }}><Icon name="trash" /></button>
          </div>
        ))}
        {rules.length === 0 && <div className="cell subhead muted">When you change a transaction's category, Folio remembers the merchant and lists it here.</div>}
      </div>
    </Sheet>
  );
}
