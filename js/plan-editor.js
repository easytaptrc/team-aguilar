// Programa de un cliente (pestañas «Nutrición» y «Entrenamiento» del panel): pegar o importar, plantillas, editar, días y publicar.
// Nada se guarda en la cuenta del cliente hasta «Publicar». Mientras tanto vive como borrador en esta pestaña del navegador.
import { db, doc, getDoc, setDoc, serverTimestamp } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, notify, waLink, enhance } from "./ui.js";
import { ME } from "./roles.js";
import { DAY_LABEL, DAYS_ORDER, MAX_MEALS, normalize, toDoc, emptyWeek, mergePlan, unassignedDays } from "./plan-model.js";
import { parseProgram } from "./plan-parser.js";
import { planCore, summaryHTML, PLACEHOLDER } from "./plan-core.js";
import { pickTemplate, templatePlans, saveAsTemplateDialog } from "./templates.js";
import { exportPlan, fileToText, IMPORT_ACCEPT } from "./docs.js";
import { uploadPlanPdf, removePlanPdf, mountPdfViewer, MAX_PDF_MB } from "./pdfplan.js";
import { macroCalculatorHTML, bindMacroCalculator } from "./nutrition-admin.js";

const K = {
  diet: { title: "Plan de nutrición", tab: "dieta", other: "routine", otherName: "entrenamiento", kinds: ["program", "diet", "protocol"], blank: "protocolo" },
  routine: { title: "Programa de entrenamiento", tab: "rutina", other: "diet", otherName: "nutrición", kinds: ["program", "routine", "session"], blank: "sesión" },
};
const ref = (id, kind) => doc(db, "members", id, "plan", kind);

/* ---------- Borradores (solo esta pestaña del navegador) ---------- */
const dKey = (id, kind) => `ta_draft_${ME.uid}_${id}_${kind}`;
const readDraft = (id, kind) => { try { return JSON.parse(sessionStorage.getItem(dKey(id, kind))); } catch { return null; } };
const writeDraft = (id, kind, v) => { try { v ? sessionStorage.setItem(dKey(id, kind), JSON.stringify(v)) : sessionStorage.removeItem(dKey(id, kind)); } catch { /* sin espacio: se sigue editando sin borrador */ } };

export async function mountPlanTab(c, S, m, kind, { weight } = {}) {
  const T = K[kind];
  const snap = await getDoc(ref(m.id, kind));
  const saved = snap.data() || {};
  const draft = readDraft(m.id, kind);
  const st = { data: draft?.data || normalize(kind, saved), loose: draft?.loose || [], notices: draft?.notices || [], dirty: !!draft };
  const getOther = async () => readDraft(m.id, T.other)?.data || normalize(T.other, (await getDoc(ref(m.id, T.other))).data());
  const reload = () => mountPlanTab(c, S, m, kind, { weight }).then(() => enhance(c));
  let timer;
  const keep = () => { clearTimeout(timer); if (st.dirty) writeDraft(m.id, kind, { data: st.data, loose: st.loose, notices: st.notices }); };
  const changed = () => { if (!c.isConnected) return; st.dirty = true; clearTimeout(timer); timer = setTimeout(keep, 250); paintBar(); };

  c.innerHTML = `
    <div class="row between wrap gap mb-s"><h3 class="h3">${T.title}</h3>
      <div class="pc-tools"><button type="button" class="btn btn-metal sm" data-import>${icon("download", "rot180")} Pegar o importar</button>
        <button type="button" class="btn btn-ghost sm" data-tpl>${icon("copy")} Plantillas</button>
        <div class="menu-wrap"><button type="button" class="btn btn-ghost sm" data-more aria-haspopup="true">Más</button>
          <div class="menu" data-menu hidden><button type="button" data-savetpl>Guardar como plantilla</button>
            ${[["pdf", "Descargar PDF"], ["xlsx", "Descargar Excel"], ["txt", "Descargar texto"], ["copy", "Copiar texto"], ["whatsapp", "Enviar por WhatsApp"]].map(([k, l]) => `<button type="button" data-fmt="${k}">${l}</button>`).join("")}</div></div></div></div>
    <div data-notes></div>
    <div data-empty></div>
    <div data-core></div>
    <div class="pc-save" data-bar></div>
    ${kind === "diet" ? `<details class="card pc-fold"><summary>${icon("flame")} Calculadora de macros</summary>${macroCalculatorHTML(m, weight)}</details>` : ""}
    <details class="card pc-fold" ${saved.pdf ? "open" : ""}><summary>${icon("list")} PDF original para el cliente <span class="muted small">(opcional)</span></summary>
      <p class="muted small mt-s">El cliente lo ve tal cual dentro de su app. Esto no lo convierte en pestañas: para eso usa «Pegar o importar». Máximo ${MAX_PDF_MB} MB.</p>
      <div data-pdf-box></div>
      <div class="row gap-s wrap mt-s"><label class="btn btn-ghost sm">${icon("download", "rot180")} ${saved.pdf ? "Reemplazar PDF" : "Subir PDF"}<input type="file" accept="application/pdf,.pdf" data-pdf-file hidden></label>
        ${saved.pdf ? `<button type="button" class="btn btn-ghost danger sm" data-pdf-del>${icon("trash")} Quitar PDF</button>` : ""}</div></details>`;

  const host = document.createElement("div"); $("[data-core]", c).appendChild(host);
  const core = planCore(host, { kind, data: st.data, getRoutine: kind === "diet" ? getOther : null, onChange: changed });

  /* ---------- Barra de publicar, avisos y estado vacío ---------- */
  function paintBar() {
    const has = st.data.tabs.length > 0;
    $("[data-core]", c).hidden = !has && !st.dirty;
    $("[data-empty]", c).innerHTML = has || st.dirty ? "" : `<div class="pc-start">
      <button type="button" class="pc-choice" data-e="import"><b>${icon("download", "rot180")} Pegar o importar</b><small>Pega el plan completo o arrastra el PDF, Word o Excel. Se separa en pestañas y tú lo revisas.</small></button>
      <button type="button" class="pc-choice" data-e="tpl"><b>${icon("copy")} Usar una plantilla</b><small>Carga un programa de tu biblioteca y ajústalo.</small></button>
      <button type="button" class="pc-choice" data-e="blank"><b>${icon("edit")} Empezar en blanco</b><small>Crea cada ${T.blank} a mano.</small></button></div>`;
    $$("[data-e]", c).forEach((b) => (b.onclick = () => (b.dataset.e === "import" ? openImport() : b.dataset.e === "tpl" ? openTemplate() : (st.dirty = true, paintBar()))));
    const bar = $("[data-bar]", c); bar.hidden = !st.dirty;
    if (!bar.hidden && !bar.firstChild) {
      bar.innerHTML = `<span class="small grow">Cambios sin publicar<em>. El cliente todavía no los ve.</em></span><button type="button" class="btn btn-ghost" data-drop>Descartar</button><button type="button" class="btn btn-metal" data-pub>${icon("check")} Publicar</button>`;
      $("[data-drop]", bar).onclick = async () => { if (!(await confirmDialog("¿Descartar los cambios sin publicar?", "Descartar"))) return; clearTimeout(timer); writeDraft(m.id, kind, null); reload(); };
      $("[data-pub]", bar).onclick = publish;
    }
  }
  function paintNotes() {
    const box = $("[data-notes]", c), other = readDraft(m.id, T.other);
    box.innerHTML = `${other ? `<div class="alert mb-s">${icon("edit")}<span class="grow">Hay un borrador de ${T.otherName} sin publicar. <a class="link" href="#/admin/cliente/${esc(m.id)}/${K[T.other].tab}" data-other>Revisar ${T.otherName}</a></span></div>` : ""}
      ${st.notices.length ? `<div class="alert alert-warn mb-s">${icon("bell")}<div class="grow"><b>Revisa antes de publicar</b>${st.notices.map((x) => `<p class="small">${esc(x)}</p>`).join("")}</div><button type="button" class="icon-btn sm" data-okn aria-label="Ocultar avisos">${icon("x")}</button></div>` : ""}
      ${st.loose.length ? `<details class="card mb-s pc-fold" open><summary>${st.loose.length} renglón(es) sin clasificar</summary><p class="muted small mt-s">No se publican. Copia lo que sirva a su pestaña, o agrégalos a las indicaciones generales.</p>
        <p class="pre small mt-s pc-loose">${esc(st.loose.join("\n"))}</p><div class="row gap-s wrap mt-s"><button type="button" class="btn btn-ghost sm" data-lnotes>Agregar a indicaciones</button><button type="button" class="btn btn-ghost sm" data-ldrop>Descartar renglones</button></div></details>` : ""}`;
    $("[data-okn]", box)?.addEventListener("click", () => { st.notices = []; keep(); paintNotes(); });
    $("[data-ldrop]", box)?.addEventListener("click", () => { st.loose = []; keep(); paintNotes(); });
    $("[data-lnotes]", box)?.addEventListener("click", () => { st.data.notes = [st.data.notes, st.loose.join("\n")].filter(Boolean).join("\n"); st.loose = []; keep(); core.draw(); paintNotes(); });
    $("[data-other]", box)?.addEventListener("click", (e) => { const b = document.querySelector(`[data-ct="${K[T.other].tab}"]`); if (b) { e.preventDefault(); keep(); b.click(); } });
  }

  async function publish(e) {
    const btn = e.currentTarget;
    const big = kind === "diet" && st.data.tabs.find((t) => t.meals.filter((x) => x.name.trim() || x.text.trim()).length > MAX_MEALS);
    if (big) return toast(`«${big.name}» tiene más de ${MAX_MEALS} comidas. Júntalas o divide el protocolo.`, "err");
    const free = unassignedDays(st.data);
    if (st.data.tabs.length && free.length && !(await confirmDialog(`${free.map((k) => DAY_LABEL[k]).join(", ")} no tiene ${T.blank} asignad${kind === "diet" ? "o" : "a"}. Ese día el cliente no verá ${kind === "diet" ? "comidas" : "entrenamiento"}. ¿Publicar así?`, "Publicar así"))) return;
    if (!st.data.tabs.length && !(await confirmDialog("El plan está vacío. ¿Quitarle el plan al cliente?", "Publicar vacío"))) return;
    setBusy(btn, true, "Publicando…");
    try {
      // merge conserva el PDF adjunto; tabs/semana/espejo llevan siempre todas sus claves y se reemplazan completos
      await setDoc(ref(m.id, kind), { ...toDoc(kind, st.data), updatedAt: serverTimestamp(), updatedBy: ME.uid }, { merge: true });
      clearTimeout(timer); writeDraft(m.id, kind, null);
      S?.tgtCache?.delete(m.id);
      notify(m.id, kind === "diet" ? "Tu plan de nutrición se actualizó" : "Tu entrenamiento se actualizó", "Tu coach publicó cambios. Míralos en la app.", T.tab, `#/app/${T.tab}`);
      toast("Publicado. El cliente ya lo ve."); reload();
    } catch (err) { console.error(err); setBusy(btn, false); toast(err.code === "permission-denied" ? "Tu rol no puede cambiar este plan" : "No se pudo publicar. Tu borrador sigue aquí.", "err"); }
  }

  /* ---------- Cargar contenido de afuera (texto, archivo o plantilla) ---------- */
  async function take(plans, { mode = "replace", loose = [], notices = [] } = {}) {
    const mine = plans[kind], other = plans[T.other];
    if (other?.tabs.length) {
      const base = mode === "append" ? await getOther() : null;
      writeDraft(m.id, T.other, { data: base ? mergePlan(base, other) : other, loose: mine?.tabs.length ? [] : loose, notices: mine?.tabs.length ? [] : notices });
    }
    if (mine?.tabs.length) {
      // Al agregar, las pestañas nuevas entran sin días para no mover la semana actual
      const next = mode === "append" ? mergePlan(st.data, mine) : mine;
      st.loose = loose; st.notices = notices; core.load(next); keep();
    }
    paintBar(); paintNotes();
    return { mine: !!mine?.tabs.length, other: !!other?.tabs.length };
  }
  const after = (r) => toast(r.mine && r.other ? `Listo para revisar. También quedó un borrador de ${T.otherName}.` : r.mine ? "Listo para revisar. Aún no se publica." : `Se cargó solo ${T.otherName}: revísalo en su pestaña.`);
  const openImport = () => importDialog({ kind, hasContent: () => st.data.tabs.length > 0, onLoad: async (r, mode) => after(await take(r, { mode, loose: r.loose, notices: r.notices })) });
  async function openTemplate() {
    const t = await pickTemplate(T.kinds); if (!t) return;
    const single = t.kind === "protocol" || t.kind === "session";
    let mode = single ? "append" : "replace";
    if (!single && st.data.tabs.length) { mode = await askMode(); if (!mode) return; }
    after(await take(templatePlans(t), { mode }));
  }

  $("[data-import]", c).onclick = openImport;
  $("[data-tpl]", c).onclick = openTemplate;
  const menu = $("[data-menu]", c);
  $("[data-more]", c).onclick = (e) => { e.stopPropagation(); menu.hidden = !menu.hidden; };
  const close = (e) => { if (!menu.isConnected) return document.removeEventListener("click", close); if (!e.target.closest(".menu-wrap")) menu.hidden = true; };
  document.addEventListener("click", close);
  $("[data-savetpl]", c).onclick = () => { menu.hidden = true; if (!st.data.tabs.length) return toast("Todavía no hay nada que guardar", "err"); saveAsTemplateDialog({ kind, data: st.data, tab: core.current(), getOther }); };
  $$("[data-fmt]", c).forEach((b) => (b.onclick = async () => {
    menu.hidden = true; if (!st.data.tabs.length) return toast("Todavía no hay plan", "err");
    const r = await exportPlan(b.dataset.fmt, kind, toDoc(kind, st.data), m);
    if (b.dataset.fmt === "whatsapp" && r) window.open(waLink(m.phone, r), "_blank");
  }));
  if (kind === "diet") bindMacroCalculator(c, (r) => {
    const t = core.current(); if (!t) return toast("Primero crea un protocolo", "err");
    t.target = { kcal: r.kcal, p: r.p, c: r.c, f: r.f, water: r.water }; t.calories = ""; t.macros = ""; changed(); core.draw();
    host.scrollIntoView({ behavior: "smooth" });
  });

  /* ---------- PDF original ---------- */
  if (saved.pdf) mountPdfViewer($("[data-pdf-box]", c), { memberId: m.id, kind, meta: saved.pdf, title: T.tab });
  $("[data-pdf-file]", c).onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    toast("Subiendo PDF…", "info");
    try { await uploadPlanPdf(m.id, kind, file, saved.pdf); notify(m.id, "Nuevo PDF de tu plan", "Tu coach subió tu plan en PDF. Ábrelo en la app.", T.tab, `#/app/${T.tab}`); toast("PDF guardado"); if (st.dirty) keep(); reload(); }
    catch (err) { console.error(err); toast(err.message || "No se pudo subir el PDF", "err"); }
  };
  $("[data-pdf-del]", c)?.addEventListener("click", async () => {
    if (!(await confirmDialog("¿Quitar el PDF del plan?", "Quitar"))) return;
    try { await removePlanPdf(m.id, kind, saved.pdf); toast("PDF eliminado"); if (st.dirty) keep(); reload(); } catch (err) { console.error(err); toast("No se pudo quitar", "err"); }
  });
  paintBar(); paintNotes();
}

function askMode() {
  return new Promise((res) => {
    let v = null;
    const d = modal(`<h3 class="h3">Ya hay contenido en este plan</h3><div class="stack mt-s"><button type="button" class="pc-choice" data-m="replace"><b>Reemplazar todo</b><small>Quita las pestañas actuales del borrador.</small></button><button type="button" class="pc-choice" data-m="append"><b>Agregar como pestañas nuevas</b><small>Lo actual se queda igual; después eliges los días.</small></button></div>`, { onClose: () => res(v) });
    $$("[data-m]", d.el).forEach((b) => (b.onclick = () => { v = b.dataset.m; d.close(); }));
  });
}

/* ================= Pegar o importar ================= */
function importDialog({ kind, hasContent, onLoad }) {
  const d = modal(`<h3 class="h3">Pegar o importar un plan</h3>
    <label class="dropzone" data-drop><input type="file" accept="${IMPORT_ACCEPT}" data-file hidden>${icon("download", "rot180")}<b>Arrastra el archivo o tócalo para elegirlo</b><small>PDF · Word · Excel · CSV · texto · foto</small></label>
    <p class="small muted" data-status role="status"></p>
    <label class="field"><span>O pega aquí el plan completo <em>(nutrición, entrenamiento o los dos)</em></span><textarea class="inp mono-sm" rows="9" data-text placeholder="${esc(kind === "diet" ? `DÍAS DE ENTRENAMIENTO (lunes, martes y jueves)\n${PLACEHOLDER.diet}\n\nDESCANSO TOTAL\nDesayuno\n…` : `Lunes - Pecho y tríceps\n${PLACEHOLDER.routine}\nCardio: 20 min caminadora\n\nMartes - Pierna\nSentadilla 4x8`)}"></textarea></label>
    <div class="grid2"><label class="field"><span>¿Qué contiene?</span><select class="inp" data-only><option value="">Detectar automáticamente</option><option value="diet">Solo nutrición</option><option value="routine">Solo entrenamiento</option></select></label>
      <label class="field" ${hasContent() ? "" : "hidden"}><span>Lo que ya hay en el plan</span><select class="inp" data-mode><option value="replace">Reemplazarlo</option><option value="append">Conservarlo y agregar pestañas</option></select></label></div>
    <div data-prev></div>
    <button type="button" class="btn btn-metal w100 lg mt" data-go disabled>${icon("check")} Cargar para revisar</button>
    <p class="muted small center mt-s">Se lee con reglas, sin inteligencia artificial, así que puede equivocarse. Nada llega al cliente hasta que lo publiques.</p>`, { wide: true });
  const ta = $("[data-text]", d.el), status = $("[data-status]", d.el), drop = $("[data-drop]", d.el), go = $("[data-go]", d.el), only = $("[data-only]", d.el);
  let result = null, timer;
  const read = () => {
    const text = ta.value.trim(), o = only.value || null;
    result = text ? parseProgram(text, { only: o }) : null;
    const n = result ? result.diet.tabs.length + result.routine.tabs.length : 0;
    // Texto sin encabezados reconocibles: se carga como una sola pestaña de texto libre, sin perder nada
    const free = result && !n;
    if (free) {
      const k = o || kind, id = "libre", tab = k === "diet" ? { id, name: "Plan diario", type: "custom", meals: [{ name: "Plan del día", text }], notes: "", target: {} } : { id, name: "Entrenamiento", type: "entreno", text, cardio: "", notes: "" };
      result = { diet: { tabs: [], week: emptyWeek(), notes: "" }, routine: { tabs: [], week: emptyWeek(), notes: "" }, loose: [], notices: [], [k]: { tabs: [tab], week: Object.fromEntries(DAYS_ORDER.map((x) => [x, k === "diet" ? id : null])), notes: "" } };
    }
    go.disabled = !result;
    $("[data-prev]", d.el).innerHTML = !result ? "" : `<div class="pc-prev">${free ? `<p class="small txt-warn">No reconocí comidas ni días, así que entraría como texto libre en una sola pestaña. Para separarlo, pon en su propio renglón «Desayuno», «Comida», «Lunes»…</p>` : ""}
      ${result.diet.tabs.length ? `<h4 class="sub-h">Nutrición</h4>${summaryHTML("diet", result.diet)}` : ""}
      ${result.routine.tabs.length ? `<h4 class="sub-h">Entrenamiento</h4>${summaryHTML("routine", result.routine)}` : ""}
      ${result.loose.length ? `<p class="small txt-warn mt-s">${result.loose.length} renglón(es) sin clasificar. Los verás aparte para revisarlos.</p>` : ""}</div>`;
  };
  ta.oninput = () => { clearTimeout(timer); timer = setTimeout(read, 250); };
  only.onchange = read;
  const handle = async (file) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { status.textContent = "El archivo pesa más de 20 MB."; return; }
    const spin = (msg) => { status.innerHTML = `<span class="spinner"></span> ${esc(msg)}`; };
    spin(`Leyendo ${file.name}…`);
    try { ta.value = (await fileToText(file, spin)).replace(/\n{3,}/g, "\n\n").trim(); status.textContent = `${file.name}: ${ta.value.split("\n").filter(Boolean).length} renglones leídos. Puedes corregir el texto abajo.`; read(); }
    catch (err) { console.error(err); status.textContent = err.message || "No se pudo leer el archivo."; }
  };
  $("[data-file]", d.el).onchange = (e) => { handle(e.target.files[0]); e.target.value = ""; };
  // Se acepta soltar el archivo en cualquier parte de la ventana (si cae fuera, el navegador abriría el PDF y se perdería lo escrito)
  const zone = d.el.parentElement;
  zone.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  zone.addEventListener("dragleave", (e) => { if (!zone.contains(e.relatedTarget)) drop.classList.remove("over"); });
  zone.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); handle(e.dataTransfer.files[0]); });
  go.onclick = async () => { clearTimeout(timer); read(); if (!result) return; setBusy(go, true, "Cargando…"); await onLoad(result, hasContent() ? $("[data-mode]", d.el).value : "replace"); d.close(); };
}
