import { jsPDF } from "jspdf";
import autoTable from "jspdf-autotable";
import { decimals } from "../../shared/money.ts";
import { ACCENTS, iconSvg } from "../../shared/accents.ts";
import { countOnce, totalsByCurrency, type AllStatement, type Statement, type StatementRow } from "./statement.ts";

/** Amount without a currency symbol (the PDF's built-in font has no ₹), grouped the local way. */
const num = (minor: number, ccy: string) => {
  const d = decimals(ccy);
  return (minor / 10 ** d).toLocaleString(ccy === "INR" ? "en-IN" : "en-US", { minimumFractionDigits: d, maximumFractionDigits: d });
};
const dmy = (iso: string) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
const clean = (s: string) => s.normalize("NFC").replace(/[\x00-\x1F\x7F]+/g, " ").replace(/\s+/g, " ").trim();
/** A name safe to use for a file. */
const fileName = (s: string) => clean(s).replace(/[\\/:*?"<>|]/g, " ").replace(/\s+/g, " ").trim();

/** The PDF's own font covers Latin letters only. A line it can't write, a shop's Japanese or Hindi name, is drawn with the phone's font instead, so no name is lost. */
function anyScript(doc: jsPDF) {
  const own = doc.text.bind(doc) as (...a: any[]) => jsPDF, latin = (s: string) => !/[^\x20-\xFF]/.test(s);
  const g = document.createElement("canvas").getContext("2d")!, Z = 3;
  const picture = (s: string, x: number, y: number, align?: string) => {
    const size = doc.getFontSize(), font = `${/bold/.test(doc.getFont().fontStyle) ? 700 : 400} ${size * Z}px -apple-system, "SF Pro Text", Helvetica, Arial, sans-serif`;
    g.font = font;
    const w = Math.ceil(g.measureText(s).width) + 2, h = Math.ceil(size * 1.5 * Z);
    g.canvas.width = w; g.canvas.height = h; g.font = font; g.fillStyle = doc.getTextColor(); g.textBaseline = "alphabetic"; g.fillText(s, 0, size * 1.1 * Z);
    doc.addImage(g.canvas.toDataURL("image/png"), "PNG", align === "right" ? x - w / Z : align === "center" ? x - w / Z / 2 : x, y - size * 1.1, w / Z, h / Z, `${font}${doc.getTextColor()}${s}`);
  };
  (doc as any).text = (t: string | string[], x: number, y: number, o?: any, ...rest: any[]) => {
    const lines = Array.isArray(t) ? t : [t];
    if (lines.every(latin)) return own(t, x, y, o, ...rest);
    const step = doc.getFontSize() * doc.getLineHeightFactor();
    lines.forEach((l, i) => (latin(l) ? own(l, x, y + i * step, o) : picture(l, x, y + i * step, o?.align)));
    return doc;
  };
  return doc;
}

const what = (r: StatementRow) => (r.category ? `${r.desc} - ${r.category}` : r.desc) + (r.abroad ? ` (${r.abroad.currency} ${num(r.abroad.minor, r.abroad.currency)})` : "");

async function logoPng(): Promise<string> {
  const img = new Image();
  img.src = "data:image/svg+xml;charset=utf-8," + encodeURIComponent(iconSvg(ACCENTS[0], true));
  await img.decode();
  const c = document.createElement("canvas"); c.width = c.height = 256;
  c.getContext("2d")!.drawImage(img, 0, 0, 256, 256);
  return c.toDataURL("image/png");
}

/** A bank-style statement of account (A4), laid out like a printed branch statement. */
export async function downloadStatementPdf(s: Statement, holder: string, email: string) {
  const a = s.account, ccy = a.currency;
  const doc = anyScript(new jsPDF({ unit: "pt", format: "a4" }));
  const W = doc.internal.pageSize.getWidth(), M = 48;
  const ink: [number, number, number] = [23, 34, 31], grey: [number, number, number] = [96, 108, 106];

  try { doc.addImage(await logoPng(), "PNG", M, 44, 54, 54); } catch { /* logo is optional */ }
  doc.setFont("helvetica", "bold"); doc.setFontSize(22); doc.setTextColor(...ink); doc.text("Folio", M + 66, 70);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...grey);
  doc.text([clean(a.bank && !a.name.toLowerCase().includes(a.bank.toLowerCase()) ? `${a.bank} · ${a.name}` : a.name), "Personal finance records", clean(email)], M + 66, 84);
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...ink);
  doc.text("STATEMENT OF ACCOUNT", W - M, 64, { align: "right" });

  // Account block (left) and summary (right).
  const today = new Date(), todayIso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  const kv = (rows: [string, string][], x: number, y: number, keyW: number, alignRight = false) => {
    doc.setFontSize(10);
    rows.forEach(([k, v], i) => {
      doc.setFont("helvetica", "normal"); doc.setTextColor(...grey); doc.text(k, alignRight ? x - keyW : x, y + i * 18, alignRight ? { align: "right" } : undefined);
      doc.setTextColor(...ink); doc.text(v, alignRight ? x : x + keyW, y + i * 18, alignRight ? { align: "right" } : undefined);
    });
  };
  kv([
    ["Account:", a.last4 ? `XXXX XXXX XXXX ${a.last4}` : clean(a.name)],
    ["Statement date:", dmy(todayIso)],
    ["Period covered:", `${dmy(s.from)} to ${dmy(s.to)}`],
    ["Currency:", ccy],
  ], M, 132, 96);

  doc.setFont("helvetica", "bold"); doc.setFontSize(12); doc.setTextColor(...ink); doc.text(clean(holder) || "Account holder", M, 222);
  doc.setFont("helvetica", "normal"); doc.setFontSize(10); doc.setTextColor(...grey);
  doc.text(clean(a.name), M, 240);
  const ct = (a.cardType ?? "").toLowerCase();
  const kind = a.kind === "card" ? (/credit/.test(ct) ? "Credit card" : /forex|prepaid/.test(ct) ? "Prepaid forex card" : /debit/.test(ct) ? "Debit card" : "Card")
    : a.kind === "wallet" ? "Wallet / IC card" : a.kind === "cash" ? "Cash" : a.kind === "bank" ? "Bank account" : "Account";
  const money = (m: number | null) => (m == null ? "Not known" : num(m, ccy));
  kv([
    ["Opening balance:", money(s.opening)],
    ["Total credit amount:", num(s.credit, ccy)],
    ["Total debit amount:", num(s.debit, ccy)],
    ["Closing balance:", money(s.closing)],
    ["Account type:", kind],
    ["Number of transactions:", String(s.rows.length)],
  ], W - M, 222, 120, true);

  doc.setFont("helvetica", "normal"); doc.setFontSize(12); doc.setTextColor(...ink); doc.text("Transactions", M, 352);
  const body = s.rows.map((r) => [dmy(r.date), clean(what(r)) || (r.category ?? "Transaction"), r.credit ? num(r.credit, ccy) : "", r.debit ? num(r.debit, ccy) : "", r.balance == null ? "" : num(r.balance, ccy)]);
  body.push(["", "--- End of Transactions ---", "", "", ""]);
  autoTable(doc, {
    startY: 360, margin: { left: M, right: M, bottom: 60 },
    head: [["Date", "Description", `Credit (${ccy})`, `Debit (${ccy})`, `Balance (${ccy})`]],
    body, theme: "plain",
    styles: { font: "helvetica", fontSize: 9.5, textColor: ink, cellPadding: { top: 6, bottom: 6, left: 6, right: 6 } },
    headStyles: { fontStyle: "bold", halign: "center", lineWidth: { top: 1.5, bottom: 0 }, lineColor: [140, 140, 140] },
    alternateRowStyles: { fillColor: [241, 241, 241] },
    columnStyles: { 0: { halign: "center", cellWidth: 72 }, 2: { halign: "right", cellWidth: 82 }, 3: { halign: "right", cellWidth: 82 }, 4: { halign: "right", cellWidth: 90 } },
  });

  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...grey);
    doc.text(`Page ${i} of ${pages}`, W - M, i === 1 ? 150 : 40, { align: "right" });
    const H = doc.internal.pageSize.getHeight();
    doc.setDrawColor(140, 140, 140); doc.setLineWidth(1.5); doc.line(M, H - 46, W - M, H - 46);
    doc.setFontSize(8.5);
    doc.text("Generated by Folio from your own records. Balances are worked back from the account's latest known balance.", M, H - 32);
  }
  doc.save(`Folio statement ${fileName(a.name)} ${s.month}.pdf`);
}

/** All accounts together: a consolidated statement (per-account summary, then every transaction). */
export async function downloadAllStatementsPdf(s: AllStatement, holder: string, email: string) {
  const doc = anyScript(new jsPDF({ unit: "pt", format: "a4" }));
  const W = doc.internal.pageSize.getWidth(), M = 48;
  const ink: [number, number, number] = [23, 34, 31], grey: [number, number, number] = [96, 108, 106];
  try { doc.addImage(await logoPng(), "PNG", M, 44, 54, 54); } catch { /* logo is optional */ }
  doc.setFont("helvetica", "bold"); doc.setFontSize(22); doc.setTextColor(...ink); doc.text("Folio", M + 66, 70);
  doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...grey);
  doc.text(["All accounts", "Personal finance records", clean(email)], M + 66, 84);
  doc.setFont("helvetica", "bold"); doc.setFontSize(13); doc.setTextColor(...ink);
  doc.text("CONSOLIDATED STATEMENT", W - M, 64, { align: "right" });
  const today = new Date(), iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
  doc.setFont("helvetica", "normal"); doc.setFontSize(10);
  [["Account holder:", clean(holder)], ["Statement date:", dmy(iso)], ["Period covered:", `${dmy(s.from)} to ${dmy(s.to)}`], ["Accounts:", String(s.parts.length)], ["Number of transactions:", String(countOnce(s.rows))]]
    .forEach(([k, v], i) => { doc.setTextColor(...grey); doc.text(k, M, 132 + i * 18); doc.setTextColor(...ink); doc.text(v, M + 130, 132 + i * 18); });

  const money = (m: number | null, c: string) => (m == null ? "Not known" : `${c} ${num(m, c)}`);
  doc.setFontSize(12); doc.setTextColor(...ink); doc.text("Accounts", M, 240);
  autoTable(doc, {
    startY: 248, margin: { left: M, right: M }, theme: "plain",
    head: [["Account", "Type", "Opening", "Credits", "Debits", "Closing"]],
    body: [
      ...s.parts.map((p) => [clean(p.account.name) + (p.account.last4 ? ` (${p.account.last4})` : ""), p.account.currency, money(p.opening, p.account.currency), money(p.credit, p.account.currency), money(p.debit, p.account.currency), money(p.closing, p.account.currency)]),
      ...totalsByCurrency(s).map(([c, t]) => [{ content: `Total in ${c}`, styles: { fontStyle: "bold" as const } }, c, money(t.opening, c), money(t.credit, c), money(t.debit, c), money(t.closing, c)]),
    ],
    styles: { font: "helvetica", fontSize: 9, textColor: ink, cellPadding: 5 },
    headStyles: { fontStyle: "bold", lineWidth: { top: 1.5, bottom: 0 }, lineColor: [140, 140, 140] },
    alternateRowStyles: { fillColor: [241, 241, 241] },
    columnStyles: { 2: { halign: "right" }, 3: { halign: "right" }, 4: { halign: "right" }, 5: { halign: "right" } },
  });

  const y = (doc as any).lastAutoTable.finalY + 26;
  doc.setFontSize(12); doc.setTextColor(...ink); doc.text("Transactions", M, y);
  const body = s.rows.map((r) => [dmy(r.date), clean(r.account.name), clean(what(r)) || "Transaction", r.credit ? `${r.account.currency} ${num(r.credit, r.account.currency)}` : "", r.debit ? `${r.account.currency} ${num(r.debit, r.account.currency)}` : ""]);
  body.push(["", "", "--- End of Transactions ---", "", ""]);
  autoTable(doc, {
    startY: y + 8, margin: { left: M, right: M, bottom: 60 }, theme: "plain",
    head: [["Date", "Account", "Description", "Credit", "Debit"]], body,
    styles: { font: "helvetica", fontSize: 9, textColor: ink, cellPadding: 5 },
    headStyles: { fontStyle: "bold", lineWidth: { top: 1.5, bottom: 0 }, lineColor: [140, 140, 140] },
    alternateRowStyles: { fillColor: [241, 241, 241] },
    columnStyles: { 0: { cellWidth: 64 }, 1: { cellWidth: 110 }, 3: { halign: "right", cellWidth: 80 }, 4: { halign: "right", cellWidth: 80 } },
  });
  const pages = doc.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    doc.setPage(i);
    const H = doc.internal.pageSize.getHeight();
    doc.setFont("helvetica", "normal"); doc.setFontSize(9.5); doc.setTextColor(...grey);
    doc.text(`Page ${i} of ${pages}`, W - M, i === 1 ? 150 : 40, { align: "right" });
    doc.setDrawColor(140, 140, 140); doc.setLineWidth(1.5); doc.line(M, H - 46, W - M, H - 46);
    doc.setFontSize(8.5);
    doc.text(["Generated by Folio from your own records. Totals are kept per currency.", "Transfers between your accounts appear on both and are left out of the totals."], M, H - 32);
  }
  doc.save(`Folio statement all accounts ${s.month}.pdf`);
}
