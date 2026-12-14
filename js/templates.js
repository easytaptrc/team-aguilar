// Plantillas de menús (dietas) y rutinas: crear, duplicar, editar, borrar y asignar (copia) a uno o varios clientes.
import { db, doc, getDocs, addDoc, updateDoc, deleteDoc, setDoc, collection, query, where, serverTimestamp } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, timeAgo, notify } from "./ui.js";
import { ME } from "./roles.js";
import { DAYS_ORDER, DAY_LABEL } from "./docs.js";

const KIND = { diet: "Menús / dietas", routine: "Rutinas" };
const blank = (kind) => (kind === "diet"
  ? { meals: [{ name: "Desayuno", text: "" }, { name: "Colación", text: "" }, { name: "Comida", text: "" }, { name: "Colación", text: "" }, { name: "Cena", text: "" }], notes: "", target: {} }
  : { days: {}, notes: "" });

export async function plantillasSection(el, S) {
  S.plKind ??= "diet";
  el.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
  const snap = await getDocs(query(collection(db, "templates"), where("kind", "==", S.plKind))).catch((e) => { toast(e.code === "permission-denied" ? "Sin permiso para ver plantillas" : "No se pudieron cargar", "err"); return { docs: [] }; });
  const list = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  el.innerHTML = `
    <div class="row between wrap gap">
      <div class="seg">${Object.entries(KIND).map(([k, l]) => `<button data-k="${k}" class="${S.plKind === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <button class="btn btn-metal" data-new>${icon("plus")} Nueva plantilla</button></div>
    <p class="muted small mt-s">Al asignar una plantilla se copia al cliente: puedes ajustarla para él sin cambiar la plantilla original.</p>
    <div class="tpl-grid mt">${list.map((t) => `<div class="card tpl reveal in">
        <div class="grow"><b>${esc(t.name)}</b><small class="muted">${esc(t.description || "")}</small>
          <small class="muted">${summary(t)}${t.updatedAt || t.at ? ` · editada ${timeAgo(t.updatedAt || t.at)}` : ""}</small></div>
        <div class="row gap-s wrap tpl-actions">
          <button class="btn btn-metal sm" data-assign="${esc(t.id)}">${icon("users")} Asignar</button>
          <button class="btn btn-ghost sm" data-edit="${esc(t.id)}">${icon("edit")} Editar</button>
          <button class="btn btn-ghost sm" data-dup="${esc(t.id)}">${icon("copy")} Duplicar</button>
          <button class="icon-btn sm danger" data-del="${esc(t.id)}" aria-label="Eliminar plantilla">${icon("trash")}</button></div></div>`).join("")
      || `<div class="card center muted pad">Aún no hay plantillas. Crea una o guarda la de un cliente con «Guardar plantilla».</div>`}</div>`;
  const reload = () => plantillasSection(el, S);
  $$("[data-k]", el).forEach((b) => (b.onclick = () => { S.plKind = b.dataset.k; reload(); }));
  $("[data-new]", el).onclick = () => templateEditor({ kind: S.plKind, name: "", description: "", data: blank(S.plKind) }, reload);
  $$("[data-edit]", el).forEach((b) => (b.onclick = () => templateEditor(list.find((x) => x.id === b.dataset.edit), reload)));
  $$("[data-dup]", el).forEach((b) => (b.onclick = async () => {
    const t = list.find((x) => x.id === b.dataset.dup);
    await addDoc(collection(db, "templates"), { kind: t.kind, name: `${t.name} (copia)`.slice(0, 80), description: t.description || "", data: t.data, at: serverTimestamp(), updatedAt: serverTimestamp(), createdBy: ME.uid });
    toast("Plantilla duplicada"); reload();
  }));
  $$("[data-del]", el).forEach((b) => (b.onclick = async () => {
    const t = list.find((x) => x.id === b.dataset.del);
    if (!(await confirmDialog(`¿Eliminar la plantilla «${t.name}»? Los clientes que ya la tienen asignada no cambian.`, "Eliminar"))) return;
    await deleteDoc(doc(db, "templates", t.id)); toast("Plantilla eliminada"); reload();
  }));
  $$("[data-assign]", el).forEach((b) => (b.onclick = () => assignDialog(S, list.find((x) => x.id === b.dataset.assign))));
}

function summary(t) {
  const d = t.data || {};
  if (t.kind === "diet") {
    const tg = d.target || {};
    return `${(d.meals || []).length} comidas${tg.kcal ? ` · ${tg.kcal} kcal` : d.calories ? ` · ${esc(d.calories)}` : ""}`;
  }
  const days = DAYS_ORDER.filter((k) => String(d.days?.[k] || "").trim()).length;
  return `${days} día(s) de entrenamiento`;
}

function templateEditor(t, onSaved) {
  const isDiet = t.kind === "diet";
  const data = structuredClone(t.data || blank(t.kind));
  let meals = (data.meals || []).slice();
  const tg = data.target || {};
  const d = modal(`<h3 class="h3">${t.id ? "Editar" : "Nueva"} plantilla · ${isDiet ? "menú" : "rutina"}</h3>
    <form class="form" novalidate>
      <div class="grid2"><label class="field"><span>Nombre *</span><input class="inp" name="name" maxlength="80" value="${esc(t.name || "")}" placeholder="${isDiet ? "Déficit 1,800 kcal" : "Hipertrofia 5 días"}" required></label>
        <label class="field"><span>Descripción</span><input class="inp" name="description" maxlength="140" value="${esc(t.description || "")}" placeholder="Para quién o cuándo usarla"></label></div>
      ${isDiet ? `<h4 class="sub-h">Metas</h4><div class="grid5">
          ${[["kcal", "kcal"], ["p", "Proteína g"], ["c", "Carbs g"], ["f", "Grasa g"], ["water", "Agua L"]].map(([k, l]) => `<label class="field"><span>${l}</span><input class="inp" type="number" min="0" step="any" name="t_${k}" value="${tg[k] ?? ""}"></label>`).join("")}</div>
        <h4 class="sub-h">Comidas</h4><div data-meals></div><button type="button" class="btn btn-ghost sm" data-addm>${icon("plus")} Agregar comida</button>`
      : `<div class="grid2">${DAYS_ORDER.map((k) => `<label class="field"><span>${DAY_LABEL[k]}</span><textarea class="inp" rows="4" name="d_${k}" placeholder="Un ejercicio por línea (vacío = descanso)">${esc(data.days?.[k] || "")}</textarea></label>`).join("")}</div>`}
      <label class="field mt"><span>${isDiet ? "Indicaciones" : "Notas"}</span><textarea class="inp" rows="3" name="notes">${esc(data.notes || "")}</textarea></label>
      <button class="btn btn-metal w100 lg mt">${icon("check")} Guardar plantilla</button></form>`, { wide: true });
  const f = $("form", d.el);
  const sync = () => { meals = meals.map((x, i) => ({ name: $(`[data-mn="${i}"]`, d.el)?.value ?? x.name, text: $(`[data-mt="${i}"]`, d.el)?.value ?? x.text })); };
  const drawMeals = () => {
    const box = $("[data-meals]", d.el); if (!box) return;
    box.innerHTML = meals.map((x, i) => `<div class="meal-edit"><div class="row gap-s"><input class="inp grow" data-mn="${i}" value="${esc(x.name)}" aria-label="Nombre de la comida">
      <button type="button" class="icon-btn sm danger" data-rm="${i}" aria-label="Quitar comida">${icon("trash")}</button></div>
      <textarea class="inp" rows="3" data-mt="${i}" placeholder="Alimentos y porciones">${esc(x.text)}</textarea></div>`).join("");
    $$("[data-rm]", box).forEach((b) => (b.onclick = () => { sync(); meals.splice(+b.dataset.rm, 1); drawMeals(); }));
  };
  if (isDiet) { drawMeals(); $("[data-addm]", d.el).onclick = () => { sync(); meals.push({ name: "Comida", text: "" }); drawMeals(); }; }
  f.onsubmit = async (e) => {
    e.preventDefault();
    const name = f.name.value.trim(); if (name.length < 3) return toast("Ponle nombre a la plantilla", "err");
    let out;
    if (isDiet) {
      sync();
      const num = (k) => { const v = Number(f[`t_${k}`].value); return f[`t_${k}`].value !== "" && v > 0 ? v : null; };
      const target = { kcal: num("kcal"), p: num("p"), c: num("c"), f: num("f"), water: num("water") };
      out = { meals: meals.filter((x) => x.name.trim()), notes: f.notes.value, target,
        calories: target.kcal ? `${target.kcal.toLocaleString("es-MX")} kcal` : "",
        macros: [["P", target.p], ["C", target.c], ["G", target.f]].filter(([, v]) => v).map(([k, v]) => `${k} ${v} g`).join(" · ") };
    } else out = { days: Object.fromEntries(DAYS_ORDER.map((k) => [k, f[`d_${k}`].value])), notes: f.notes.value };
    const btn = $("button.btn-metal", f); setBusy(btn, true, "Guardando…");
    try {
      const payload = { kind: t.kind, name: name.slice(0, 80), description: f.description.value.trim().slice(0, 140), data: out, updatedAt: serverTimestamp() };
      if (t.id) await updateDoc(doc(db, "templates", t.id), payload);
      else await addDoc(collection(db, "templates"), { ...payload, at: serverTimestamp(), createdBy: ME.uid });
      toast("Plantilla guardada"); d.close(); onSaved?.();
    } catch (err) { console.error(err); setBusy(btn, false); toast(err.code === "permission-denied" ? "Tu rol no puede editar plantillas" : "No se pudo guardar", "err"); }
  };
}

function assignDialog(S, t) {
  const members = [...S.members.values()].filter((m) => (m.status || "activo") === "activo").sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const what = t.kind === "diet" ? "dieta" : "rutina";
  const d = modal(`<h3 class="h3">Asignar «${esc(t.name)}»</h3>
    <p class="muted small">Se copia como la ${what} actual de cada cliente elegido (reemplaza la que tenga). Después puedes ajustarla por cliente.</p>
    <div class="input mt-s">${icon("search")}<input data-q placeholder="Buscar cliente…" aria-label="Buscar cliente"></div>
    <div class="assign-list mt-s" data-list>${members.map((m) => `<label class="check" data-row="${esc((m.name + " " + m.id).toLowerCase())}"><input type="checkbox" value="${esc(m.id)}"><span></span>${esc(m.name)} <small class="muted">${esc(m.id)}</small></label>`).join("") || `<p class="muted">No tienes clientes activos.</p>`}</div>
    <button class="btn btn-metal w100 lg mt" data-go>${icon("check")} Asignar</button>`, { wide: true });
  $("[data-q]", d.el).oninput = (e) => { const q = e.target.value.toLowerCase(); $$("[data-row]", d.el).forEach((r) => (r.hidden = q && !r.dataset.row.includes(q))); };
  $("[data-go]", d.el).onclick = async (e) => {
    const ids = $$("input[type=checkbox]:checked", d.el).map((i) => i.value);
    if (!ids.length) return toast("Elige al menos un cliente", "err");
    const btn = e.currentTarget; setBusy(btn, true, "Asignando…");
    let ok = 0;
    for (const id of ids) {
      try {
        await setDoc(doc(db, "members", id, "plan", t.kind), { ...structuredClone(t.data || {}), fromTemplate: t.name, fromTemplateId: t.id, updatedAt: serverTimestamp() });
        notify(id, t.kind === "diet" ? "Nuevo plan de alimentación" : "Nueva rutina", `Tu coach te asignó: ${t.name}`, t.kind === "diet" ? "dieta" : "rutina", t.kind === "diet" ? "#/app/dieta" : "#/app/rutina");
        ok++;
      } catch (err) { console.warn(id, err.code); }
    }
    setBusy(btn, false);
    toast(ok === ids.length ? `Asignada a ${ok} cliente(s)` : `Asignada a ${ok} de ${ids.length} (sin permiso en los demás)`, ok ? "ok" : "err");
    if (ok) d.close();
  };
}
