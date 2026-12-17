// Programa de un cliente (pestañas «Nutrición» y «Entrenamiento» del panel): pegar o importar, plantillas, editar, días y publicar.
// Nada se guarda en la cuenta del cliente hasta «Publicar». Mientras tanto vive como borrador en esta pestaña del navegador.
import { db, doc, getDoc, writeBatch, serverTimestamp } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, notify, waLink, enhance } from "./ui.js";
import { ME } from "./roles.js";
import { DAY_LABEL, MAX_MEALS, normalize, toDoc, mergePlan, unassignedDays, checkRoutine, assignInOrder } from "./plan-model.js";
import { planCore } from "./plan-core.js";
import { importDialog } from "./plan-import.js";
import { warningsHTML, allWarnings, bindReview } from "./plan-review.js";
import { dietWarnings } from "./nutri-model.js";
import { pickTemplate, templatePlans, saveAsTemplateDialog } from "./templates.js";
import { exportPlan } from "./docs.js";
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
  const st = { data: normalize(kind, draft?.data || saved), loose: draft?.loose || [], notices: draft?.notices || [], warnings: draft?.warnings || [], source: draft?.source || "", dirty: !!draft };
  const getOther = async () => normalize(T.other, readDraft(m.id, T.other)?.data || (await getDoc(ref(m.id, T.other))).data());
  const reload = () => mountPlanTab(c, S, m, kind, { weight }).then(() => enhance(c));
  let timer;
  const keep = () => { clearTimeout(timer); if (st.dirty) writeDraft(m.id, kind, { data: st.data, loose: st.loose, notices: st.notices, warnings: st.warnings, source: st.source }); };
  const changed = () => { if (!c.isConnected) return; st.dirty = true; clearTimeout(timer); timer = setTimeout(() => { keep(); paintWarn(); }, 250); paintBar(); };

  c.innerHTML = `
    <div class="row between wrap gap mb-s"><h3 class="h3">${T.title}</h3>
      <div class="pc-tools"><button type="button" class="btn btn-metal sm" data-import>${icon("download", "rot180")} Pegar o importar</button>
        <button type="button" class="btn btn-ghost sm" data-tpl>${icon("copy")} Plantillas</button>
        <div class="menu-wrap"><button type="button" class="btn btn-ghost sm" data-more aria-haspopup="true">Más</button>
          <div class="menu" data-menu hidden><button type="button" data-savetpl>Guardar como plantilla</button>${kind === "diet" ? `<button type="button" data-prev>Restaurar versión anterior</button>` : ""}
            ${[["pdf", "Descargar PDF"], ["xlsx", "Descargar Excel"], ["txt", "Descargar texto"], ["copy", "Copiar texto"], ["whatsapp", "Enviar por WhatsApp"]].map(([k, l]) => `<button type="button" data-fmt="${k}">${l}</button>`).join("")}</div></div></div></div>
    <div data-notes></div>
    <div data-warnbox></div>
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
        <p class="pre small mt-s pc-loose">${esc(st.loose.join("\n"))}</p><div class="row gap-s wrap mt-s"><button type="button" class="btn btn-ghost sm" data-lnotes>Agregar a indicaciones</button><button type="button" class="btn btn-ghost sm" data-ldrop>Descartar renglones</button></div></details>` : ""}
      ${st.source ? `<details class="card mb-s pc-fold"><summary>Texto original que importaste</summary><p class="pre small mt-s pc-loose">${esc(st.source)}</p></details>` : ""}`;
    $("[data-okn]", box)?.addEventListener("click", () => { st.notices = []; keep(); paintNotes(); });
    $("[data-ldrop]", box)?.addEventListener("click", () => { st.loose = []; keep(); paintNotes(); });
    $("[data-lnotes]", box)?.addEventListener("click", () => { st.data.notes = [st.data.notes, st.loose.join("\n")].filter(Boolean).join("\n"); st.loose = []; keep(); core.draw(); paintNotes(); });
    $("[data-other]", box)?.addEventListener("click", (e) => { const b = document.querySelector(`[data-ct="${K[T.other].tab}"]`); if (b) { e.preventDefault(); keep(); b.click(); } });
  }

  /** Avisos del entrenamiento: se recalculan con cada cambio (solo mientras hay algo por publicar) */
  function paintWarn() {
    const box = $("[data-warnbox]", c); if (!box) return;
    const list = !st.dirty ? [] : kind === "routine" ? allWarnings(st.data, st.warnings) : dietWarnings(st.data, st.source || null), was = $(".pr-warn", box)?.open;
    box.innerHTML = warningsHTML(list, { dismiss: st.warnings.length > 0 });
    if (was !== undefined && $(".pr-warn", box)) $(".pr-warn", box).open = was;
    bindReview(box, list, (tab, item, field) => core.goto(tab, item, field));
    $("[data-inorder]", box)?.addEventListener("click", () => { const n = assignInOrder(st.data); toast(n ? `${n} sesión(es) con día asignado` : "No quedan días libres", n ? "ok" : "err"); changed(); core.draw(); });
    $("[data-okn]", box)?.addEventListener("click", () => { st.warnings = []; keep(); paintWarn(); });
  }

  /** Guarda en la cuenta del cliente uno o los dos planes. Pregunta una sola vez si falta algo. → true si se publicó */
  async function publishPlans(plans) {
    const list = Object.entries(plans).filter(([k]) => !k.startsWith("__")), ask = [];
    if (st.dirty && !plans[kind]) keep(); // el borrador de este plan no se publica ahora: se conserva
    for (const [k, data] of list) {
      const big = k === "diet" && data.tabs.find((t) => t.meals.length > MAX_MEALS);
      if (big) { toast(`«${big.name}» tiene más de ${MAX_MEALS} comidas. Júntalas o divide el protocolo.`, "err"); return false; }
      if (!data.tabs.length) { ask.push("El plan está vacío y se le quitará al cliente."); continue; }
      if (k !== kind && (await getOther()).tabs.length) ask.push(`Ya hay un plan de ${T.otherName} y se va a reemplazar.`);
      const free = unassignedDays(data), missing = k === "routine" ? checkRoutine(data).filter((w) => !["free", "noday"].includes(w.code)) : [];
      if (free.length) ask.push(free.length === 7 ? `Ningún día de la semana tiene ${K[k].blank}: el cliente no verá nada en su día.` : `${free.map((x) => DAY_LABEL[x]).join(", ")} sin ${K[k].blank}: el cliente no verá ${k === "diet" ? "comidas" : "entrenamiento"} ese día.`);
      if (missing.length) ask.push(missing.length === 1 ? `${missing[0].text}.` : `Hay ${missing.length} datos de ejercicios por revisar.`);
    }
    if (ask.length && !(await confirmDialog(`${ask.join(" ")} ¿Publicar así?`, "Publicar así"))) return false;
    try {
      // Un solo lote: o se guardan los dos planes o ninguno. merge conserva el PDF adjunto; lo demás va siempre completo.
      const lot = writeBatch(db);
      for (const [k, data] of list) {
        const next = { ...toDoc(k, data), updatedAt: serverTimestamp(), updatedBy: ME.uid };
        if (k === "diet") {
          // Versiones: se guarda la anterior (para restaurarla) y el texto original importado; los registros del atleta guardan su propia copia
          const cur = k === kind ? saved : (await getDoc(ref(m.id, k)).catch(() => null))?.data() || {};
          next.version = (Number(cur.version) || 0) + 1; next.publishedAt = serverTimestamp();
          if (Array.isArray(cur.tabs) && cur.tabs.length || Array.isArray(cur.meals) && cur.meals.length) lot.set(ref(m.id, "diet_prev"), { ...cur, archivedAt: serverTimestamp() });
          const src = k === kind ? st.source : readDraft(m.id, k)?.source || plans.__source || "";
          if (src) lot.set(ref(m.id, "diet_source"), { text: String(src).slice(0, 200000), at: serverTimestamp(), by: ME.uid, version: next.version });
        }
        lot.set(ref(m.id, k), next, { merge: true });
      }
      await lot.commit();
    } catch (err) { console.error(err); toast(err.code === "permission-denied" ? "Tu rol no puede cambiar este plan" : "No se pudo publicar. Lo que preparaste sigue aquí.", "err"); return false; }
    clearTimeout(timer); list.forEach(([k]) => writeDraft(m.id, k, null)); st.dirty = false;
    S?.tgtCache?.delete(m.id);
    const both = list.length > 1, k0 = list[0][0];
    notify(m.id, both ? "Tu programa está listo" : k0 === "diet" ? "Tu plan de nutrición se actualizó" : "Tu entrenamiento se actualizó", "Tu coach publicó cambios. Míralos en la app.", K[k0].tab, both ? "#/app/hoy" : `#/app/${K[k0].tab}`);
    toast("Publicado. El cliente ya lo ve."); reload();
    return true;
  }
  async function publish(e) { const btn = e.currentTarget; setBusy(btn, true, "Publicando…"); if (!(await publishPlans({ [kind]: st.data })) && btn.isConnected) setBusy(btn, false); }

  /* ---------- Cargar contenido de afuera (texto, archivo o plantilla) ---------- */
  async function take(plans, { mode = "replace", loose = [], notices = [], warnings = [], source = "" } = {}) {
    const mine = plans[kind], other = plans[T.other];
    if (other?.tabs.length) {
      const base = mode === "append" ? await getOther() : null;
      writeDraft(m.id, T.other, { data: base ? mergePlan(base, other) : other, loose: mine?.tabs.length ? [] : loose, notices: mine?.tabs.length ? [] : notices, warnings: T.other === "routine" && mode === "replace" ? warnings : [], source });
    }
    if (mine?.tabs.length) {
      // Al agregar, las pestañas nuevas entran sin días para no mover la semana actual
      const next = mode === "append" ? mergePlan(st.data, mine) : mine;
      st.loose = loose; st.notices = notices; st.warnings = kind === "routine" && mode === "replace" ? warnings : []; st.source = source; core.load(next); keep();
    }
    paintBar(); paintNotes(); paintWarn();
    return { mine: !!mine?.tabs.length, other: !!other?.tabs.length };
  }
  const after = (r) => toast(r.mine && r.other ? `Listo para revisar. También quedó un borrador de ${T.otherName}.` : r.mine ? "Listo para revisar. Aún no se publica." : `Se cargó solo ${T.otherName}: revísalo en su pestaña.`);
  const openImport = () => importDialog({ kind, hasContent: () => st.data.tabs.length > 0, onLoad: async (r, mode) => after(await take(r, { mode, loose: r.loose, notices: r.notices, warnings: r.warnings, source: r.source })),
    onPublish: (r) => publishPlans(Object.assign(Object.fromEntries(["routine", "diet"].filter((k) => r[k].tabs.length).map((k) => [k, r[k]])), { __source: r.source })) });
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
  $("[data-prev]", c)?.addEventListener("click", async () => {
    menu.hidden = true;
    const p = (await getDoc(ref(m.id, "diet_prev")).catch(() => null))?.data();
    if (!p) return toast("No hay una versión anterior guardada", "info");
    if (!(await confirmDialog(`¿Cargar la versión ${p.version || "anterior"} como borrador? Podrás revisarla antes de publicarla.`, "Cargar"))) return;
    st.source = ""; st.loose = []; st.notices = ["Cargaste la versión anterior. Publica para que el cliente la vuelva a ver."]; core.load(normalize("diet", p)); st.dirty = true; keep(); paintBar(); paintNotes(); paintWarn();
  });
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
  paintBar(); paintNotes(); paintWarn();
}

function askMode() {
  return new Promise((res) => {
    let v = null;
    const d = modal(`<h3 class="h3">Ya hay contenido en este plan</h3><div class="stack mt-s"><button type="button" class="pc-choice" data-m="replace"><b>Reemplazar todo</b><small>Quita las pestañas actuales del borrador.</small></button><button type="button" class="pc-choice" data-m="append"><b>Agregar como pestañas nuevas</b><small>Lo actual se queda igual; después eliges los días.</small></button></div>`, { onClose: () => res(v) });
    $$("[data-m]", d.el).forEach((b) => (b.onclick = () => { v = b.dataset.m; d.close(); }));
  });
}
