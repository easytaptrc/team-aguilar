// Exportar e importar rutinas / dietas (PDF, Excel, CSV, Word, texto, imagen)
import { CONFIG, toast, fmtDate, ymd, saveBlob } from "./ui.js";
import { mealText } from "./nutri-model.js";
import { DAYS_ORDER, DAY_LABEL, normalizeDiet, normalizeRoutine, daysOfTab, daysText, itemsText, guideList, GUIDES, strip } from "./plan-model.js";
export { DAYS_ORDER, DAY_LABEL };

const LIBS = {
  jspdf: "https://cdnjs.cloudflare.com/ajax/libs/jspdf/2.5.1/jspdf.umd.min.js",
  autotable: "https://cdnjs.cloudflare.com/ajax/libs/jspdf-autotable/3.8.2/jspdf.plugin.autotable.min.js",
  xlsx: "https://cdnjs.cloudflare.com/ajax/libs/xlsx/0.18.5/xlsx.full.min.js",
  pdfjs: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js",
  pdfWorker: "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js",
  mammoth: "https://cdnjs.cloudflare.com/ajax/libs/mammoth/1.6.0/mammoth.browser.min.js",
  tesseract: "https://cdn.jsdelivr.net/npm/tesseract.js@5.1.0/dist/tesseract.min.js",
};
const loaded = {};
export function loadScript(key) {
  return (loaded[key] ||= new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = LIBS[key]; s.async = true;
    s.onload = res; s.onerror = () => { delete loaded[key]; rej(new Error(`No se pudo cargar ${key}`)); };
    document.head.appendChild(s);
  }));
}

/* ================= EXPORTAR ================= */
const lines = (t) => String(t || "").split("\n").map((l) => l.trim()).filter(Boolean);
const slug = (s) => String(s || "").normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/gi, "-").replace(/^-|-$/g, "").toLowerCase();

/** Bloques comunes a todos los formatos: [{ title, sub, items:[{ head, lines }], notes }]. Un bloque por protocolo o sesión. */
function blocksOf(kind, data) {
  const n = kind === "routine" ? normalizeRoutine(data) : normalizeDiet(data);
  // Las indicaciones por tema se escriben «Tema:» y debajo su contenido, para poder importarlas otra vez
  const topics = kind === "routine" ? guideList(n).map((g, i, l) => ({ title: GUIDES[g.key] ? g.title : l.length > 1 ? "Recomendaciones" : "", lines: lines(g.text) })) : [{ title: "", lines: lines(n.notes) }];
  const notes = topics.flatMap((t) => [...(t.title ? [`${t.title}:`] : []), ...t.lines]);
  return { name: n.name || "", topics, notes, blocks: n.tabs.map((t) => {
    const days = daysText(daysOfTab(n, t.id));
    if (kind === "routine") {
      const ls = lines(itemsText(t)), muscles = t.muscles && strip(t.muscles).split(/,\s*/).some((m) => !strip(t.name).includes(m));
      return { title: days && days !== t.name ? `${days} — ${t.name}` : t.name, sub: muscles ? `Grupos musculares: ${t.muscles}` : "", numbered: true,
        items: [{ head: "", lines: ls.length ? ls : t.type === "descanso" ? ["Descanso"] : [] }, ...(t.cardio ? [{ head: "Cardio", lines: lines(t.cardio) }] : [])], notes: lines(t.notes) };
    }
    return { title: n.tabs.length > 1 ? (days && days !== t.name ? `${t.name} (${days})` : t.name) : "", sub: [t.calories && `Calorías: ${t.calories}`, t.macros && `Macros: ${t.macros}`].filter(Boolean).join("     "),
      items: t.meals.map((m) => ({ head: m.time ? `${m.name} (${m.time})` : m.name, lines: lines(mealText(m)) })), notes: lines(t.notes) };
  }) };
}
/** Filas [sección, contenido] para Excel / CSV */
function rowsOf(kind, data) {
  const rows = [], { name, blocks, topics } = blocksOf(kind, data);
  if (name) rows.push(["Programa", name]);
  blocks.forEach((b) => {
    if (b.title) rows.push([b.title, ""]);
    if (b.sub) b.sub.split("     ").forEach((x) => { const [k, ...v] = x.split(": "); rows.push([k, v.join(": ")]); });
    b.items.forEach((it) => (it.lines.length ? it.lines : [""]).forEach((x) => rows.push([it.head, x])));
    b.notes.forEach((x) => rows.push(["Notas", x]));
  });
  if (topics.some((t) => t.title)) rows.push(["Indicaciones generales", ""]);
  topics.forEach((t) => t.lines.forEach((x) => rows.push([t.title || "Indicaciones generales", x])));
  return rows;
}
const titleOf = (kind) => (kind === "routine" ? "Rutina de entrenamiento" : "Plan de alimentación");
const fileName = (kind, member, ext) => `${kind === "routine" ? "rutina" : "dieta"}-${slug(member?.name || "cliente")}-${ymd()}.${ext}`;

function download(blob, name) {
  return saveBlob(blob, name);
}
async function logoDataUrl() {
  try {
    if (CONFIG.logo.startsWith("data:")) return CONFIG.logo;
    const b = await (await fetch(CONFIG.logo)).blob();
    return await new Promise((r) => { const fr = new FileReader(); fr.onload = () => r(fr.result); fr.readAsDataURL(b); });
  } catch { return null; }
}

export async function exportPlan(format, kind, data, member) {
  try {
    if (format === "pdf") return await exportPDF(kind, data, member);
    const rows = rowsOf(kind, data);
    const head = [kind === "routine" ? "Sesión" : "Comida", kind === "routine" ? "Ejercicio" : "Alimentos / porciones"];
    if (format === "xlsx") {
      await loadScript("xlsx");
      const X = window.XLSX;
      const info = [[CONFIG.gymName], [titleOf(kind)], ["Cliente", member?.name || ""], ["ID", member?.id || ""], ["Fecha", fmtDate(new Date())], []];
      const ws = X.utils.aoa_to_sheet([...info, head, ...rows]);
      ws["!cols"] = [{ wch: 18 }, { wch: 70 }];
      const wb = X.utils.book_new();
      X.utils.book_append_sheet(wb, ws, kind === "routine" ? "Rutina" : "Dieta");
      await saveBlob(new Blob([X.write(wb, { bookType: "xlsx", type: "array" })], { type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" }), fileName(kind, member, "xlsx"));
    } else if (format === "csv") {
      const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
      download(new Blob(["﻿" + [head, ...rows].map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv;charset=utf-8" }), fileName(kind, member, "csv"));
    } else if (format === "txt") {
      download(new Blob([planToText(kind, data, member)], { type: "text/plain;charset=utf-8" }), fileName(kind, member, "txt"));
    } else if (format === "copy") {
      await navigator.clipboard.writeText(planToText(kind, data, member)); toast("Texto copiado");
    } else if (format === "whatsapp") {
      return planToText(kind, data, member);
    }
  } catch (e) { console.error(e); toast("No se pudo exportar: " + e.message, "err"); }
}

export function planToText(kind, data, member) {
  const out = [`${CONFIG.gymName.toUpperCase()} — ${titleOf(kind)}`, member?.name ? `Cliente: ${member.name}` : "", `Fecha: ${fmtDate(new Date())}`, ""];
  const { name, blocks, notes } = blocksOf(kind, data);
  if (name) out.push(`Programa: ${name}`, "");
  blocks.forEach((b) => {
    if (b.title) out.push(`*${kind === "diet" ? b.title.toUpperCase() : b.title}*`);
    if (b.sub) out.push(...b.sub.split("     "), "");
    b.items.forEach((it) => { if (it.head) out.push(kind === "diet" ? `*${it.head}*` : `${it.head}:`); out.push(...it.lines.map((x) => `• ${x}`)); if (kind === "diet") out.push(""); });
    if (b.notes.length) out.push(`Notas: ${b.notes.join("\n")}`);
    out.push("");
  });
  if (notes.length) out.push("*Indicaciones generales*", ...notes);
  return out.filter((x, i, a) => !(x === "" && a[i - 1] === "")).join("\n").trim();
}

async function exportPDF(kind, data, member) {
  await loadScript("jspdf");
  await loadScript("autotable");
  const { jsPDF } = window.jspdf;
  const pdf = new jsPDF({ unit: "pt", format: "letter" });
  const W = pdf.internal.pageSize.getWidth();
  // Encabezado
  pdf.setFillColor(10, 10, 10); pdf.rect(0, 0, W, 96, "F");
  const logo = await logoDataUrl();
  if (logo) { try { pdf.addImage(logo, logo.includes("image/png") ? "PNG" : "JPEG", 32, 14, 68, 68); } catch {} }
  pdf.setTextColor(235, 235, 235); pdf.setFont("helvetica", "bold"); pdf.setFontSize(20);
  pdf.text(titleOf(kind).toUpperCase(), 116, 44);
  pdf.setFont("helvetica", "normal"); pdf.setFontSize(10); pdf.setTextColor(170, 170, 170);
  pdf.text(`${CONFIG.gymName}  ·  ${member?.name || ""}${member?.id ? "  (" + member.id + ")" : ""}  ·  ${fmtDate(new Date())}`, 116, 64);

  let y = 120;
  pdf.setTextColor(30, 30, 30);
  const body = [], { name, blocks, notes } = blocksOf(kind, data);
  const bar = (content, dark) => body.push([{ content, colSpan: 2, styles: dark ? { fillColor: [25, 25, 25], textColor: 240, fontStyle: "bold" } : { fillColor: [232, 232, 232], textColor: 30, fontStyle: "bold" } }]);
  if (name) body.push([{ content: `Programa: ${name}`, colSpan: 2, styles: { fontStyle: "bold" } }]);
  blocks.forEach((b) => {
    if (b.title) bar(b.title.toUpperCase(), true);
    if (b.sub) body.push([{ content: b.sub, colSpan: 2, styles: { fontStyle: "bold" } }]);
    b.items.forEach((it) => { if (it.head) bar(it.head.toUpperCase(), !b.title); it.lines.forEach((x, i) => body.push([b.numbered && !it.head && it.lines.length > 1 ? String(i + 1) : "•", x])); });
    if (b.notes.length) body.push([{ content: `Notas: ${b.notes.join("\n")}`, colSpan: 2, styles: { textColor: [90, 90, 90], fontStyle: "italic" } }]);
  });
  pdf.autoTable({
    startY: y, body, theme: "grid", margin: { left: 40, right: 40 },
    styles: { fontSize: 10.5, cellPadding: 6, lineColor: [215, 215, 215], textColor: [30, 30, 30] },
    columnStyles: { 0: { cellWidth: 28, halign: "center", textColor: [120, 120, 120] } },
  });
  if (notes.length) {
    let ny = pdf.lastAutoTable.finalY + 22;
    if (ny > pdf.internal.pageSize.getHeight() - 80) { pdf.addPage(); ny = 50; }
    pdf.setFont("helvetica", "bold"); pdf.setFontSize(12); pdf.text("Indicaciones generales", 40, ny);
    pdf.setFont("helvetica", "normal"); pdf.setFontSize(10.5);
    ny += 16;
    pdf.splitTextToSize(notes.join("\n"), W - 80).forEach((l) => { // renglón por renglón: antes lo que no cabía en la página se perdía
      if (ny > pdf.internal.pageSize.getHeight() - 44) { pdf.addPage(); ny = 50; }
      pdf.text(l, 40, ny); ny += 12.6;
    });
  }
  const pages = pdf.getNumberOfPages();
  for (let i = 1; i <= pages; i++) {
    pdf.setPage(i); pdf.setFontSize(8.5); pdf.setTextColor(150, 150, 150);
    pdf.text(`${CONFIG.gymName} · ${CONFIG.phone || ""}`, 40, pdf.internal.pageSize.getHeight() - 20);
    pdf.text(`${i} / ${pages}`, W - 40, pdf.internal.pageSize.getHeight() - 20, { align: "right" });
  }
  await saveBlob(pdf.output("blob"), fileName(kind, member, "pdf"));
}

/* ================= IMPORTAR (archivo → texto) ================= */
export const IMPORT_ACCEPT = ".pdf,.xlsx,.xls,.ods,.csv,.txt,.docx,.md,image/*";

export async function fileToText(file, onProgress = () => {}) {
  const name = file.name.toLowerCase();
  const ext = name.split(".").pop();
  if (ext === "pdf" || file.type === "application/pdf") return pdfToText(file, onProgress);
  if (["xlsx", "xls", "ods"].includes(ext)) return sheetToText(file);
  if (ext === "docx") { await loadScript("mammoth"); return (await window.mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value; }
  if (ext === "doc") throw new Error("Los .doc antiguos no se pueden leer; guárdalo como .docx o PDF");
  if (file.type.startsWith("image/")) return imageToText(file, onProgress);
  if (ext === "csv") return csvToText(await file.text());
  return file.text();
}

async function pdfToText(file, onProgress) {
  await loadScript("pdfjs");
  const lib = window.pdfjsLib;
  lib.GlobalWorkerOptions.workerSrc = LIBS.pdfWorker;
  const pdf = await lib.getDocument({ data: await file.arrayBuffer() }).promise;
  const out = [];
  for (let p = 1; p <= pdf.numPages; p++) {
    onProgress(`Leyendo página ${p} de ${pdf.numPages}…`);
    const content = await (await pdf.getPage(p)).getTextContent();
    // Agrupa por renglón usando la coordenada Y
    const rows = [];
    content.items.forEach((it) => {
      if (!it.str.trim()) return;
      const y = Math.round(it.transform[5]);
      let row = rows.find((r) => Math.abs(r.y - y) <= 3);
      if (!row) rows.push((row = { y, items: [] }));
      row.items.push({ x: it.transform[4], w: it.width || 0, h: Math.abs(it.transform[3]) || 10, s: it.str });
    });
    rows.sort((a, b) => b.y - a.y).forEach((r) => out.push(r.items.sort((a, b) => a.x - b.x)
      .map((it, i, l) => { const p = l[i - 1]; if (!p) return it.s; const gap = it.x - (p.x + p.w); return (gap > Math.max(12, it.h * 1.4) ? " | " : gap > it.h * 0.12 ? " " : "") + it.s; })
      .join("").replace(/\s+/g, " ").replace(/^\s*([•▪●○*\-–])\s*\|\s*/, "$1 ").trim()));
    out.push("");
  }
  const text = out.join("\n").trim();
  if (!text) throw new Error("El PDF no tiene texto (parece escaneado). Súbelo como imagen para leerlo con OCR.");
  return text;
}

async function sheetToText(file) {
  await loadScript("xlsx");
  const X = window.XLSX;
  const wb = X.read(await file.arrayBuffer(), { type: "array" });
  return wb.SheetNames.map((n) => {
    const rows = X.utils.sheet_to_json(wb.Sheets[n], { header: 1, blankrows: false, defval: "" });
    return rowsToText(rows);
  }).join("\n\n").trim();
}
function csvToText(csv) {
  const sep = (csv.split("\n")[0].match(/;/g) || []).length > (csv.split("\n")[0].match(/,/g) || []).length ? ";" : ",";
  const rows = csv.replace(/^﻿/, "").split(/\r?\n/).map((l) => {
    const cells = []; let cur = "", q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i];
      if (c === '"') { if (q && l[i + 1] === '"') { cur += '"'; i++; } else q = !q; }
      else if (c === sep && !q) { cells.push(cur); cur = ""; } else cur += c;
    }
    cells.push(cur); return cells;
  });
  return rowsToText(rows);
}
// Filas de tabla → renglones "celda 1 | celda 2 | celda 3" (el lector de planes entiende las columnas)
function rowsToText(rows) {
  return rows.map((r) => { const c = r.map((x) => String(x).trim()); while (c.length && !c.at(-1)) c.pop(); return c.filter((x, i) => x || i > 0).join(" | "); }).filter(Boolean).join("\n");
}

async function imageToText(file, onProgress) {
  onProgress("Cargando lector de imágenes (OCR)…");
  await loadScript("tesseract");
  const { data } = await window.Tesseract.recognize(file, "spa", {
    logger: (m) => m.status === "recognizing text" && onProgress(`Leyendo imagen… ${Math.round(m.progress * 100)}%`),
  });
  return data.text.trim();
}
