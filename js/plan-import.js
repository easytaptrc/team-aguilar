// Importar un plan: pegar texto o soltar un archivo → vista previa editable → borrador o publicar.
//
// Motores: cada uno recibe texto y regresa la misma forma que parseProgram(). Hoy solo hay uno («reglas», en este dispositivo y sin costo).
// Para sumar después un modo con IA (fotos, PDF raros, textos ambiguos) basta agregar otro motor aquí: su resultado pasa por la misma
// limpieza y por verify(), que avisa si trae cifras que no están en el texto original.
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy } from "./ui.js";
import { DAYS_ORDER, emptyWeek, normalize, newSession, assignInOrder } from "./plan-model.js";
import { parseProgram } from "./plan-parser.js";
import { planCore, summaryHTML, PLACEHOLDER } from "./plan-core.js";
import { statsHTML, overviewHTML, warningsHTML, allWarnings, bindReview } from "./plan-review.js";
import { fileToText, IMPORT_ACCEPT } from "./docs.js";

export const ENGINES = { reglas: { label: "Lectura automática", run: (text, opts) => parseProgram(text, opts) } };
const MAX_CHARS = 400000; // unas 150 páginas: más que eso no es un programa

/** Avisa si un ejercicio trae una cifra que no aparece en el texto: ningún motor puede agregar datos por su cuenta */
export function verify(routine, text) {
  const known = new Set(String(text).normalize("NFKC").match(/\d+/g) || []), out = [];
  routine.tabs.forEach((t) => t.items.forEach((x, i) => {
    const extra = `${x.sets} ${x.reps} ${x.rest}`.match(/\d+/g)?.find((d) => !known.has(d));
    if (extra) out.push({ code: "extra", tab: t.id, item: i, text: `«${x.name}» trae un ${extra} que no está en el texto original. Corrígelo.` });
  }));
  return out;
}
/** Texto → { diet, routine, loose, notices, warnings, source }. `null` si no hay nada que leer. */
export async function readPlan(text, { only = null, engine = "reglas" } = {}) {
  const source = String(text || "").trim(); if (!source) return null;
  const r = await ENGINES[engine].run(source, { only }), routine = normalize("routine", r.routine);
  return { diet: normalize("diet", r.diet.tabs.length ? r.diet : null), routine, loose: r.loose || [], notices: r.notices || [], warnings: [...(r.warnings || []), ...verify(routine, source)], source };
}

/** Texto que no se reconoció: entra completo en una pestaña, sin inventar ejercicios ni días */
function asFreeText(r, kind) {
  const id = "libre";
  if (kind === "diet") return { ...r, loose: [], free: true, diet: normalize("diet", { tabs: [{ id, name: "Plan diario", type: "custom", meals: [{ name: "Plan del día", text: r.source }] }], week: Object.fromEntries(DAYS_ORDER.map((k) => [k, id])) }) };
  return { ...r, loose: [], free: true, routine: { ...normalize("routine", null), tabs: [newSession({ id, name: "Entrenamiento", notes: r.source })], week: emptyWeek() } };
}

/**
 * onLoad(resultado, modo)  → deja todo como borrador en el editor
 * onPublish(resultado)     → publica al cliente; regresa true si se guardó
 */
export function importDialog({ kind, hasContent, onLoad, onPublish }) {
  let result = null, readText = null, readOnly = null, touched = false, view = kind, tab = "week", core = null, busy = 0;
  const d = modal(`<div data-step="text"><h3 class="h3">Pegar o importar un plan</h3>
      <label class="field"><span>Pega aquí el programa completo <em>(entrenamiento, nutrición o los dos)</em></span><textarea class="inp mono-sm" rows="10" data-text spellcheck="false" placeholder="${esc(kind === "diet" ? `DÍAS DE ENTRENAMIENTO (lunes, martes y jueves)\n${PLACEHOLDER.diet}\n\nDESCANSO TOTAL\nDesayuno\n…` : `Lunes - Pecho y tríceps\nPress banca | 4 x 8-10 | Descanso: 90 s | RIR 2\nAperturas 3x12 descanso 60 s\nCardio: 20 min caminadora\n\nMartes - Descanso total\n\nIndicaciones generales\n…`)}"></textarea></label>
      <label class="dropzone slim" data-drop><input type="file" accept="${IMPORT_ACCEPT}" data-file hidden>${icon("download", "rot180")}<b>O arrastra un archivo</b><small>PDF · Word · Excel · CSV · texto · foto</small></label>
      <p class="small muted" data-status role="status"></p>
      <div class="grid2"><label class="field"><span>¿Qué contiene?</span><select class="inp" data-only><option value="">Detectar automáticamente</option><option value="routine">Solo entrenamiento</option><option value="diet">Solo nutrición</option></select></label>
        <label class="field" ${hasContent() ? "" : "hidden"}><span>Lo que ya hay en el plan</span><select class="inp" data-how><option value="replace">Reemplazarlo</option><option value="append">Conservarlo y agregar pestañas</option></select></label></div>
      <button type="button" class="btn btn-metal w100 lg mt" data-next disabled>Ver vista previa</button>
      <p class="muted small center mt-s">Se lee en este dispositivo, sin inteligencia artificial y sin costo. Nada llega al cliente hasta que lo publiques.</p></div>
    <div data-step="prev" hidden></div>`, { wide: true, guard: () => !touched || confirmDialog("¿Cerrar sin guardar lo que corregiste en la vista previa?", "Cerrar sin guardar") });
  const el = d.el, ta = $("[data-text]", el), status = $("[data-status]", el), drop = $("[data-drop]", el), next = $("[data-next]", el), only = $("[data-only]", el), prev = $("[data-step=prev]", el);
  const step = (s) => { $$("[data-step]", el).forEach((x) => (x.hidden = x.dataset.step !== s)); el.scrollTop = 0; };
  const mode = () => (hasContent() ? $("[data-how]", el).value : "replace");

  /* ---------- Paso 1: texto ---------- */
  async function open() {
    const text = ta.value.trim(); if (!text) return;
    if (text.length > MAX_CHARS) { status.textContent = "El texto es demasiado largo para un solo programa. Divídelo en partes."; return; }
    if (result && readText === text && readOnly === only.value) { paint(); return step("prev"); } // solo volvió a ver el texto: se conserva lo corregido
    if (touched && !(await confirmDialog("El texto cambió. Si lo lees de nuevo se pierde lo que corregiste en la vista previa.", "Leer de nuevo"))) return;
    const turn = ++busy; next.disabled = true;
    try {
      let r = await readPlan(text, { only: only.value || null });
      if (turn !== busy) return;
      if (!r.diet.tabs.length && !r.routine.tabs.length) r = asFreeText(r, only.value || kind);
      result = r; readText = text; readOnly = only.value; touched = false; tab = "week";
      view = r[kind].tabs.length ? kind : kind === "diet" ? "routine" : "diet";
      paint(); step("prev");
    } catch (err) { console.error(err); status.textContent = "No se pudo leer el texto. Revisa que esté completo e inténtalo de nuevo."; }
    next.disabled = false;
  }
  ta.oninput = () => { next.disabled = !ta.value.trim(); };
  ta.addEventListener("paste", () => setTimeout(() => { if (ta.value.trim().split("\n").length >= 4) open(); }, 0)); // al pegar un programa se organiza solo
  next.onclick = open;
  const handle = async (file) => {
    if (!file) return;
    if (file.size > 20 * 1024 * 1024) { status.textContent = "El archivo pesa más de 20 MB."; return; }
    const spin = (msg) => { status.innerHTML = `<span class="spinner"></span> ${esc(msg)}`; };
    spin(`Leyendo ${file.name}…`);
    try { ta.value = (await fileToText(file, spin)).replace(/\n{3,}/g, "\n\n").trim(); status.textContent = `${file.name}: ${ta.value.split("\n").filter(Boolean).length} renglones leídos.`; next.disabled = !ta.value; if (d.el.isConnected) open(); }
    catch (err) { console.error(err); status.textContent = err.message || "No se pudo leer el archivo."; }
  };
  $("[data-file]", el).onchange = (e) => { handle(e.target.files[0]); e.target.value = ""; };
  // Se acepta soltar el archivo en cualquier parte de la ventana (si cae fuera, el navegador abriría el PDF y se perdería lo escrito)
  const zone = el.parentElement;
  zone.addEventListener("dragover", (e) => { e.preventDefault(); drop.classList.add("over"); });
  zone.addEventListener("dragleave", (e) => { if (!zone.contains(e.relatedTarget)) drop.classList.remove("over"); });
  zone.addEventListener("drop", (e) => { e.preventDefault(); drop.classList.remove("over"); handle(e.dataTransfer.files[0]); });

  /* ---------- Paso 2: vista previa ---------- */
  function paint() {
    const both = result.diet.tabs.length && result.routine.tabs.length;
    prev.innerHTML = `<div class="row between wrap gap-s"><h3 class="h3">Vista previa</h3><button type="button" class="btn btn-ghost sm" data-back>${icon("back")} Volver al texto</button></div>
      ${both ? `<div class="seg mt-s">${[["routine", "Entrenamiento"], ["diet", "Nutrición"]].map(([k, l]) => `<button type="button" data-view="${k}" class="${view === k ? "on" : ""}">${l}</button>`).join("")}</div>` : ""}
      ${result.free ? `<p class="small txt-warn mt-s">No reconocí ${view === "diet" ? "comidas" : "días ni ejercicios"} en este texto. Entraría completo como texto libre${view === "diet" ? "" : ", sin ejercicios ni días asignados"}. Para separarlo, vuelve al texto y pon cada día en su propio renglón.</p>` : ""}
      <div data-head></div>
      <div class="seg mt-s">${[["week", "Semana completa"], ["edit", "Editar"]].map(([k, l]) => `<button type="button" data-tab="${k}" class="${tab === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div data-main class="mt-s"></div>
      <div data-loose></div>
      <details class="pc-fold card"><summary>Texto original</summary><p class="pre small mt-s pc-loose">${esc(result.source)}</p></details>
      <div class="pc-save"><button type="button" class="btn btn-ghost" data-draft>${icon("edit")} <span><em>Dejar como </em>borrador</span></button>${mode() === "replace" ? `<button type="button" class="btn btn-metal" data-publish>${icon("check")} <span>Publicar<em> al cliente</em></span></button>` : ""}</div>
      ${hasContent() ? `<p class="muted small center mt-s">${mode() === "replace" ? "Reemplaza el plan actual. Para conservarlo, vuelve al texto y elige «Conservarlo y agregar pestañas»." : "Las sesiones nuevas se agregan sin día, para no mover la semana actual."}</p>` : ""}`;
    $("[data-back]", prev).onclick = () => step("text");
    $$("[data-view]", prev).forEach((b) => (b.onclick = () => { view = b.dataset.view; tab = "week"; paint(); }));
    $$("[data-tab]", prev).forEach((b) => (b.onclick = () => { tab = b.dataset.tab; main(); }));
    $("[data-draft]", prev).onclick = async (e) => { setBusy(e.currentTarget, true, "Cargando…"); await onLoad(result, mode()); touched = false; d.close(); };
    $("[data-publish]", prev)?.addEventListener("click", async (e) => {
      const btn = e.currentTarget; setBusy(btn, true, "Publicando…");
      if (await onPublish(result)) { touched = false; d.close(); } else setBusy(btn, false);
    });
    main(); paintLoose();
  }
  const go = (id, item, field) => { tab = "edit"; main(); core.goto(id, item, field); };
  const changed = () => { touched = true; head(); };
  function head() { // totales y avisos: se actualizan con cada corrección
    const box = $("[data-head]", prev), data = result[view], keepOpen = $(".pr-warn", box)?.open;
    if (view === "diet") { box.innerHTML = result.notices.length ? `<div class="alert alert-warn mt-s"><div class="grow">${result.notices.map((x) => `<p class="small">${esc(x)}</p>`).join("")}</div></div>` : ""; return; }
    const list = allWarnings(data, result.warnings);
    box.innerHTML = `${data.name.trim() ? `<p class="pr-name">${esc(data.name)}</p>` : ""}${statsHTML(data)}${warningsHTML(list)}`;
    if (keepOpen !== undefined && $(".pr-warn", box)) $(".pr-warn", box).open = keepOpen;
    bindReview(box, list, go);
    $("[data-inorder]", box)?.addEventListener("click", () => { const c = assignInOrder(data); toast(c ? `${c} sesión(es) con día asignado` : "No quedan días libres", c ? "ok" : "err"); changed(); main(); });
  }
  function main() {
    const box = $("[data-main]", prev), data = result[view];
    $$("[data-tab]", prev).forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
    head();
    if (tab === "edit") { const host = document.createElement("div"); box.replaceChildren(host); core = planCore(host, { kind: view, data, getRoutine: view === "diet" && result.routine.tabs.length ? () => result.routine : null, onChange: changed }); return; }
    core = null; box.innerHTML = view === "diet" ? summaryHTML("diet", data) : overviewHTML(data);
    bindReview(box, [], go);
  }
  function paintLoose() {
    const box = $("[data-loose]", prev), l = result.loose;
    box.innerHTML = l.length ? `<details class="card pc-fold" open><summary>${l.length === 1 ? "1 renglón" : `${l.length} renglones`} sin clasificar</summary><p class="muted small mt-s">No se publican. Agrégalos a las indicaciones si le sirven al cliente.</p>
      <p class="pre small mt-s pc-loose">${esc(l.join("\n"))}</p><button type="button" class="btn btn-ghost sm mt-s" data-lnotes>Agregar a indicaciones</button></details>` : "";
    $("[data-lnotes]", box)?.addEventListener("click", () => { result[view].notes = [result[view].notes, l.join("\n")].filter(Boolean).join("\n"); result.loose = []; changed(); main(); paintLoose(); });
  }
  return d;
}
