// Biblioteca de plantillas: protocolos y planes de nutrición, sesiones y programas de entrenamiento, y programas integrales.
// Al asignar se COPIA al cliente: la plantilla y los demás clientes no cambian.
import { db, doc, getDoc, getDocs, addDoc, updateDoc, deleteDoc, setDoc, collection, serverTimestamp } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, timeAgo, notify } from "./ui.js";
import { ME } from "./roles.js";
import { DAYS_ORDER, DAY_LABEL, DAY_SHORT, emptyWeek, normalize, toDoc, newDietTab, newSession, blankMeals, mergePlan, strip } from "./plan-model.js";
import { planCore, summaryHTML } from "./plan-core.js";
import { removePlanPdf } from "./pdfplan.js";

export const KINDS = {
  program: { label: "Programas integrales", one: "Programa integral", hint: "Nutrición + entrenamiento + cardio + semana" },
  diet: { label: "Planes de nutrición", one: "Plan de nutrición", hint: "Todos los protocolos y su semana" },
  protocol: { label: "Protocolos", one: "Protocolo de nutrición", hint: "Un solo protocolo (ej. descanso total)" },
  routine: { label: "Programas de entrenamiento", one: "Programa de entrenamiento", hint: "Split completo con su semana" },
  session: { label: "Sesiones y cardio", one: "Sesión o cardio", hint: "Un entrenamiento o protocolo de cardio" },
};
const SINGLE = { protocol: "diet", session: "routine" }; // plantillas de una sola pestaña → de qué plan son
const empty = () => ({ tabs: [], week: emptyWeek(), notes: "" });

/** Contenido de una plantilla como planes editables: { diet?, routine? } (copias, con los formatos anteriores incluidos) */
export function templatePlans(t) {
  const d = t.data || {};
  if (t.kind === "program") return { diet: normalize("diet", d.diet), routine: normalize("routine", d.routine) };
  if (SINGLE[t.kind]) return { [SINGLE[t.kind]]: normalize(SINGLE[t.kind], { tabs: d.tab ? [structuredClone(d.tab)] : [], week: emptyWeek(), notes: "" }) };
  return { [t.kind]: structuredClone(normalize(t.kind, d)) };
}
/** Planes editables → lo que se guarda en la plantilla */
const toData = (kind, p) => (kind === "program" ? { diet: toDoc("diet", p.diet), routine: toDoc("routine", p.routine) }
  : SINGLE[kind] ? { tab: toDoc(SINGLE[kind], p[SINGLE[kind]]).tabs[0] } : toDoc(kind, p[kind]));

export async function loadTemplates(kinds) {
  const snap = await getDocs(collection(db, "templates"));
  return snap.docs.map((d) => ({ id: d.id, ...d.data() })).filter((t) => KINDS[t.kind] && (!kinds || kinds.includes(t.kind))).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
}
const matches = (t, q) => !q || strip(`${t.name} ${t.description || ""} ${(t.tags || []).join(" ")}`).includes(strip(q));
const previewHTML = (t) => { const p = templatePlans(t); return Object.entries(p).map(([k, d]) => (d.tabs.length ? (SINGLE[t.kind] ? summaryHTML(k, d).replace(/ · <span class="txt-warn">sin día<\/span>/g, "") : summaryHTML(k, d)) : "")).join(""); };

/* ================= Biblioteca ================= */
export async function plantillasSection(el, S) {
  S.plKind ??= "all"; S.plQ ??= "";
  el.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
  let list;
  try { list = await loadTemplates(); }
  catch (e) { console.warn(e); el.innerHTML = `<div class="card center muted pad">${e.code === "permission-denied" ? "Tu rol no puede ver plantillas." : "No se pudieron cargar las plantillas. Revisa tu conexión."}</div>`; return; }
  const reload = () => plantillasSection(el, S);
  const n = (k) => list.filter((t) => t.kind === k).length;
  el.innerHTML = `
    <div class="row between wrap gap"><div class="input grow" style="max-width:380px">${icon("search")}<input data-q value="${esc(S.plQ)}" placeholder="Buscar por nombre o etiqueta…" aria-label="Buscar plantilla"></div>
      <button type="button" class="btn btn-metal" data-new>${icon("plus")} Nueva plantilla</button></div>
    <div class="seg scroll mt-s">${[["all", "Todas", list.length], ...Object.entries(KINDS).map(([k, v]) => [k, v.label, n(k)])].map(([k, l, c]) => `<button type="button" data-k="${k}" class="${S.plKind === k ? "on" : ""}">${l} ${c ? `· ${c}` : ""}</button>`).join("")}</div>
    <p class="muted small">Al asignar una plantilla se copia al cliente. Puedes ajustarla para esa persona sin cambiar la plantilla ni a los demás.</p>
    <div class="tpl-grid mt" data-grid></div>`;
  const draw = () => {
    const shown = list.filter((t) => (S.plKind === "all" || t.kind === S.plKind) && matches(t, S.plQ));
    $("[data-grid]", el).innerHTML = shown.map((t) => `<div class="card tpl reveal in"><div class="grow"><small class="muted tpl-kind">${KINDS[t.kind].one}</small><b>${esc(t.name)}</b>${t.description ? `<small class="muted">${esc(t.description)}</small>` : ""}
        ${(t.tags || []).length ? `<div class="detect">${t.tags.map((x) => `<span class="dchip">${esc(x)}</span>`).join("")}</div>` : ""}${previewHTML(t)}
        ${t.updatedAt || t.at ? `<small class="muted">Editada ${timeAgo(t.updatedAt || t.at)}</small>` : ""}</div>
      <div class="row gap-s wrap tpl-actions"><button type="button" class="btn btn-metal sm" data-assign="${esc(t.id)}">${icon("users")} Asignar</button>
        <button type="button" class="btn btn-ghost sm" data-edit="${esc(t.id)}">${icon("edit")} Editar</button>
        <button type="button" class="btn btn-ghost sm" data-dup="${esc(t.id)}">${icon("copy")} Duplicar</button>
        <button type="button" class="icon-btn sm danger" data-del="${esc(t.id)}" aria-label="Eliminar ${esc(t.name)}">${icon("trash")}</button></div></div>`).join("")
      || `<div class="card center muted pad">${list.length ? "Ninguna plantilla coincide con tu búsqueda." : "Aún no hay plantillas. Crea una, o abre el plan de un cliente y elige «Guardar como plantilla»."}</div>`;
    const of = (id) => list.find((x) => x.id === id);
    $$("[data-assign]", el).forEach((b) => (b.onclick = () => assignDialog(S, of(b.dataset.assign))));
    $$("[data-edit]", el).forEach((b) => (b.onclick = () => templateEditor(of(b.dataset.edit), reload)));
    $$("[data-dup]", el).forEach((b) => (b.onclick = async () => {
      const t = of(b.dataset.dup); setBusy(b, true);
      try { await addDoc(collection(db, "templates"), { kind: t.kind, name: `${t.name} (copia)`.slice(0, 80), description: t.description || "", tags: t.tags || [], data: t.data || {}, at: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: ME.uid }); toast("Plantilla duplicada"); reload(); }
      catch (e) { console.error(e); setBusy(b, false); toast("No se pudo duplicar", "err"); }
    }));
    $$("[data-del]", el).forEach((b) => (b.onclick = async () => {
      const t = of(b.dataset.del);
      if (!(await confirmDialog(`¿Eliminar la plantilla «${t.name}»? Los clientes que ya la tienen no cambian.`, "Eliminar"))) return;
      try { await deleteDoc(doc(db, "templates", t.id)); toast("Plantilla eliminada"); reload(); } catch (e) { console.error(e); toast("No se pudo eliminar", "err"); }
    }));
  };
  $$("[data-k]", el).forEach((b) => (b.onclick = () => { S.plKind = b.dataset.k; $$("[data-k]", el).forEach((x) => x.classList.toggle("on", x === b)); draw(); }));
  $("[data-q]", el).oninput = (e) => { S.plQ = e.target.value; draw(); };
  $("[data-new]", el).onclick = () => {
    const d = modal(`<h3 class="h3">¿Qué plantilla quieres crear?</h3><div class="stack mt-s">${Object.entries(KINDS).map(([k, v]) => `<button type="button" class="pc-choice" data-c="${k}"><b>${v.one}</b><small>${v.hint}</small></button>`).join("")}</div>`);
    $$("[data-c]", d.el).forEach((b) => (b.onclick = () => { d.close(); templateEditor({ kind: b.dataset.c, name: "", data: {} }, reload); }));
  };
  draw();
}

/* ================= Editar ================= */
function templateEditor(t, onSaved) {
  const p = templatePlans(t), single = SINGLE[t.kind];
  if (single && !p[single].tabs.length) p[single].tabs.push(single === "diet" ? newDietTab({ name: "Protocolo", meals: blankMeals() }) : newSession({ name: "Sesión" }));
  const parts = Object.keys(p); let part = parts[0], dirty = false;
  const d = modal(`<h3 class="h3">${t.id ? "Editar" : "Nueva"} plantilla · ${KINDS[t.kind].one.toLowerCase()}</h3>
    <div class="form"><div class="grid2"><label class="field"><span>Nombre *</span><input class="inp" data-n maxlength="80" value="${esc(t.name || "")}" placeholder="Déficit mujer 5 días"></label>
      <label class="field"><span>Etiquetas <em>(separadas por coma)</em></span><input class="inp" data-tags maxlength="140" value="${esc((t.tags || []).join(", "))}" placeholder="déficit, mujer, 5 días"></label></div>
      <label class="field"><span>Descripción</span><input class="inp" data-desc maxlength="140" value="${esc(t.description || "")}" placeholder="Para quién o cuándo usarla"></label>
      ${parts.length > 1 ? `<div class="seg">${parts.map((k) => `<button type="button" data-part="${k}">${k === "diet" ? "Nutrición" : "Entrenamiento"}</button>`).join("")}</div>` : ""}
      <div data-core></div></div>
    <div class="pc-save"><button type="button" class="btn btn-metal w100 lg" data-save>${icon("check")} Guardar plantilla</button></div>`, { wide: true, guard: () => !dirty || confirmDialog("¿Cerrar sin guardar los cambios de la plantilla?", "Cerrar sin guardar") });
  const draw = () => {
    $$("[data-part]", d.el).forEach((b) => b.classList.toggle("on", b.dataset.part === part));
    const host = document.createElement("div"); $("[data-core]", d.el).replaceChildren(host);
    planCore(host, { kind: part, data: p[part], single: !!single, getRoutine: part === "diet" && p.routine ? () => p.routine : null, onChange: () => { dirty = true; } });
  };
  $$("[data-part]", d.el).forEach((b) => (b.onclick = () => { part = b.dataset.part; draw(); }));
  ["[data-n]", "[data-tags]", "[data-desc]"].forEach((s) => $(s, d.el).addEventListener("input", () => { dirty = true; }));
  draw();
  $("[data-save]", d.el).onclick = async (e) => {
    const name = $("[data-n]", d.el).value.trim() || (single ? p[single].tabs[0].name.trim() : "");
    if (name.length < 3) { $("[data-n]", d.el).focus(); return toast("Ponle nombre a la plantilla", "err"); }
    const btn = e.currentTarget; setBusy(btn, true, "Guardando…");
    try { await saveTemplate({ ...t, name, description: $("[data-desc]", d.el).value, tags: $("[data-tags]", d.el).value.split(","), data: toData(t.kind, p) }); dirty = false; toast("Plantilla guardada"); d.close(); onSaved?.(); }
    catch (err) { console.error(err); setBusy(btn, false); toast(err.code === "permission-denied" ? "Tu rol no puede editar plantillas" : "No se pudo guardar", "err"); }
  };
}
async function saveTemplate({ id, kind, name, description = "", tags = [], data }) {
  const payload = { kind, name: name.slice(0, 80), description: description.trim().slice(0, 140), tags: tags.map((x) => x.trim()).filter(Boolean).slice(0, 8), data, updatedAt: serverTimestamp() };
  if (id) await updateDoc(doc(db, "templates", id), payload);
  else await addDoc(collection(db, "templates"), { ...payload, at: serverTimestamp(), createdBy: ME.uid });
}

/** Desde el plan de un cliente: guardar todo, solo una pestaña o el programa integral. getOther() = el otro plan (para el integral) */
export function saveAsTemplateDialog({ kind, data, tab, getOther }) {
  const one = kind === "diet" ? "protocol" : "session";
  const opts = [[kind, KINDS[kind].one, "Todas las pestañas y la semana"], ...(tab ? [[one, `Solo «${tab.name}»`, KINDS[one].one]] : []), ["program", "Programa integral", "Nutrición y entrenamiento de este cliente"]];
  const d = modal(`<h3 class="h3">Guardar como plantilla</h3><form class="form" novalidate>
      <div class="stack">${opts.map(([k, l, h], i) => `<label class="pc-choice"><input type="radio" name="k" value="${k}" ${i ? "" : "checked"}><span><b>${esc(l)}</b><small>${h}</small></span></label>`).join("")}</div>
      <label class="field"><span>Nombre *</span><input class="inp" name="n" maxlength="80" placeholder="${kind === "diet" ? "Déficit 1,800 kcal" : "Hipertrofia 5 días"}"></label>
      <label class="field"><span>Etiquetas <em>(separadas por coma)</em></span><input class="inp" name="t" maxlength="140" placeholder="déficit, mujer"></label>
      <p class="tiny muted">No pongas el nombre ni datos del cliente: la plantilla la ve todo el equipo.</p>
      <button class="btn btn-metal w100 lg">${icon("check")} Guardar plantilla</button></form>`);
  const f = $("form", d.el);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const k = f.k.value, name = f.n.value.trim(); if (name.length < 3) return toast("Ponle nombre a la plantilla", "err");
    const btn = $("button.btn-metal", f); setBusy(btn, true, "Guardando…");
    try {
      const other = kind === "diet" ? "routine" : "diet";
      const p = k === "program" ? { [kind]: data, [other]: await getOther() } : k === one ? { [kind]: { ...empty(), tabs: [tab] } } : { [kind]: data };
      await saveTemplate({ kind: k, name, tags: f.t.value.split(","), data: toData(k, p) });
      toast("Plantilla guardada en la biblioteca"); d.close();
    } catch (err) { console.error(err); setBusy(btn, false); toast(err.code === "permission-denied" ? "Tu rol no puede crear plantillas" : "No se pudo guardar", "err"); }
  };
}

/* ================= Elegir una plantilla (dentro del plan de un cliente) ================= */
export function pickTemplate(kinds) {
  return new Promise((res) => {
    let picked = null;
    const d = modal(`<h3 class="h3">Cargar plantilla</h3><div class="input">${icon("search")}<input data-q placeholder="Buscar…" aria-label="Buscar plantilla"></div><div class="stack mt-s pc-picklist" data-l><div class="center pad"><span class="spinner"></span></div></div>`, { wide: true, onClose: () => res(picked) });
    loadTemplates(kinds).then((list) => {
      const draw = (q = "") => {
        $("[data-l]", d.el).innerHTML = list.filter((t) => matches(t, q)).map((t) => `<button type="button" class="pc-choice" data-id="${esc(t.id)}"><b>${esc(t.name)}</b><small>${KINDS[t.kind].one}${t.description ? ` · ${esc(t.description)}` : ""}</small>${previewHTML(t)}</button>`).join("") || `<p class="muted center pad">${list.length ? "Sin resultados." : "Todavía no hay plantillas de este tipo."}</p>`;
        $$("[data-id]", d.el).forEach((b) => (b.onclick = () => { picked = list.find((t) => t.id === b.dataset.id); d.close(); }));
      };
      $("[data-q]", d.el).oninput = (e) => draw(e.target.value); draw();
    }).catch((e) => { console.warn(e); $("[data-l]", d.el).innerHTML = `<p class="muted center pad">No se pudieron cargar.</p>`; });
  });
}

/* ================= Asignar directo a uno o varios clientes ================= */
function assignDialog(S, t) {
  const members = [...S.members.values()].filter((m) => (m.status || "activo") === "activo").sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const single = SINGLE[t.kind], days = new Set();
  const d = modal(`<h3 class="h3">Asignar «${esc(t.name)}»</h3>
    <p class="muted small">${single ? `Se agrega como una pestaña más al ${single === "diet" ? "plan de nutrición" : "entrenamiento"} de cada cliente. Lo que ya tienen se queda, salvo los días que elijas aquí.`
      : `Reemplaza ${t.kind === "program" ? "la nutrición y el entrenamiento" : t.kind === "diet" ? "la nutrición" : "el entrenamiento"} que tenga cada cliente elegido. Después puedes personalizarlo por cliente.`}</p>
    ${single ? `<div class="field mt-s"><span>¿Qué días le toca?</span><div class="pc-days">${DAYS_ORDER.map((k) => `<button type="button" data-day="${k}" aria-pressed="false" aria-label="${DAY_LABEL[k]}">${DAY_SHORT[k]}</button>`).join("")}</div></div>` : ""}
    <div class="input mt-s">${icon("search")}<input data-q placeholder="Buscar cliente…" aria-label="Buscar cliente"></div>
    <div class="assign-list mt-s">${members.map((m) => `<label class="check" data-row="${esc(strip(`${m.name} ${m.id}`))}"><input type="checkbox" value="${esc(m.id)}"><span></span>${esc(m.name)} <small class="muted">${esc(m.id)}</small></label>`).join("") || `<p class="muted">No tienes clientes activos.</p>`}</div>
    <button type="button" class="btn btn-metal w100 lg mt" data-go>${icon("check")} Asignar y avisar</button>`, { wide: true });
  $$("[data-day]", d.el).forEach((b) => (b.onclick = () => { const k = b.dataset.day; days.has(k) ? days.delete(k) : days.add(k); b.classList.toggle("on", days.has(k)); b.setAttribute("aria-pressed", String(days.has(k))); }));
  $("[data-q]", d.el).oninput = (e) => { const q = strip(e.target.value); $$("[data-row]", d.el).forEach((r) => (r.hidden = !!q && !r.dataset.row.includes(q))); };
  $("[data-go]", d.el).onclick = async (e) => {
    const btn = e.currentTarget, ids = $$("input[type=checkbox]:checked", d.el).map((i) => i.value);
    if (!ids.length) return toast("Elige al menos un cliente", "err");
    if (single && !days.size) return toast("Elige al menos un día de la semana", "err");
    setBusy(btn, true, "Asignando…");
    let ok = 0;
    for (const id of ids) {
      try {
        for (const [kind, plan] of Object.entries(templatePlans(t))) {
          if (!plan.tabs.length) continue;
          const ref = doc(db, "members", id, "plan", kind);
          const old = (await getDoc(ref)).data();
          let next = plan;
          if (single) { plan.week = Object.fromEntries(DAYS_ORDER.map((k) => [k, days.has(k) ? plan.tabs[0].id : null])); next = mergePlan(normalize(kind, old), plan, { useWeek: true }); }
          await setDoc(ref, { ...toDoc(kind, next), fromTemplate: t.name, fromTemplateId: t.id, updatedAt: serverTimestamp() }, { merge: true });
          // El PDF del plan anterior ya no corresponde al programa nuevo
          if (!single && old?.pdf) await removePlanPdf(id, kind, old.pdf).catch((err) => console.warn("pdf", err.code));
        }
        S.tgtCache?.delete(id);
        notify(id, "Tu programa está listo", `Tu coach te asignó: ${t.name}`, (single || t.kind) === "routine" ? "rutina" : "dieta", (single || t.kind) === "routine" ? "#/app/rutina" : t.kind === "program" ? "#/app/hoy" : "#/app/dieta");
        ok++;
      } catch (err) { console.warn(id, err.code || err); }
    }
    setBusy(btn, false);
    toast(ok === ids.length ? `Asignada a ${ok} cliente(s)` : `Asignada a ${ok} de ${ids.length}. En los demás no se pudo guardar.`, ok === ids.length ? "ok" : "err");
    if (ok === ids.length) d.close();
  };
}
