// Sección «Alimentos» del panel: base integrada + alimentos propios del coach, clasificados por grupos
// del Sistema Mexicano de Alimentos Equivalentes (SMAE), con equivalentes, porciones y código de barras.
import { db, doc, getDocs, addDoc, updateDoc, deleteDoc, collection, serverTimestamp } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, reveal } from "./ui.js";
import {
  BUILTIN, CATEGORIES, GROUPS, groupById, groupOf, inferGroup, equivalentGrams, equivalentHint,
  lookupBarcode, scanBarcode, clearCoachFoods, norm,
} from "./foods.js";

const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
const n1 = (v) => esc(String(r1(v)));
// Filtros de la tabla: se conservan al volver a dibujar (después de guardar o borrar)
const view = { q: "", grp: "", src: "todos" };

/* ================= Catálogo ================= */
export async function foodsCatalogSection(el) {
  el.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
  let list = [], failed = false;
  try {
    const snap = await getDocs(collection(db, "foods"));
    list = snap.docs.map((d) => ({ ...d.data(), id: d.id, docId: d.id, src: "coach" })).filter((f) => f.name)
      .sort((a, b) => String(a.name).localeCompare(String(b.name), "es"));
  } catch (e) { console.warn("foods", e); failed = true; }

  const all = [...list, ...BUILTIN];
  const count = {};
  for (const f of all) { const g = groupOf(f); count[g] = (count[g] || 0) + 1; }
  if (view.grp && !GROUPS.some((g) => g.id === view.grp)) view.grp = "";

  el.innerHTML = `<div class="row between wrap gap"><div><h2 class="h2">Alimentos</h2>
      <p class="muted small">Tus clientes buscan aquí al registrar lo que comen: ${BUILTIN.length} alimentos integrados + ${list.length} tuyos. Clasificados por grupo del SMAE con su equivalente.</p></div>
      <div class="row gap-s wrap"><button type="button" class="btn btn-ghost" data-scan>${icon("barcode")} Desde código de barras</button><button type="button" class="btn btn-metal" data-new>${icon("plus")} Nuevo alimento</button></div></div>
    ${failed ? `<div class="alert alert-warn mt-s">${icon("bell")} <span>No se pudieron cargar tus alimentos; se muestra solo la base integrada.</span></div>` : ""}
    <div class="row gap-s wrap mt">
      <div class="input grow" style="min-width:min(100%,220px);max-width:420px">${icon("search")}<input data-q placeholder="Buscar alimento, marca o sinónimo…" aria-label="Buscar" value="${esc(view.q)}"></div>
      <select class="inp" data-g aria-label="Grupo de alimentos" style="max-width:100%">
        <option value="">Todos los grupos (${all.length})</option>
        ${GROUPS.map((g) => `<option value="${esc(g.id)}" ${view.grp === g.id ? "selected" : ""}>${esc(g.name)} (${count[g.id] || 0})</option>`).join("")}
      </select>
    </div>
    <div class="seg mt-s" data-src>${[["todos", "Todos"], ["mios", `Míos (${list.length})`], ["base", `Base (${BUILTIN.length})`]].map(([k, l]) => `<button type="button" data-s="${k}" class="${view.src === k ? "on" : ""}">${esc(l)}</button>`).join("")}</div>
    <div class="card table-wrap mt reveal"><table class="table"><thead><tr><th>Alimento</th><th>Grupo</th><th>kcal</th><th>P</th><th>C</th><th>G</th><th>Porciones</th><th>1 equivalente</th><th></th></tr></thead><tbody data-rows></tbody></table>
      <p class="tiny muted" style="padding:10px 14px" data-foot></p></div>
    ${equivalentsCardHTML(count)}`;

  const rows = $("[data-rows]", el);
  const reload = () => foodsCatalogSection(el);

  const row = (f) => {
    const own = f.src === "coach";
    const gid = groupOf(f), g = groupById(gid), eq = equivalentGrams(f), hint = eq ? equivalentHint(f) : "";
    const pors = (Array.isArray(f.portions) ? f.portions : []).filter((p) => p && p.n);
    const sub = own
      ? [f.brand, f.barcode, f.cat].filter(Boolean).map((x) => esc(x)).join(" · ") || "Tuyo"
      : `Base integrada · ${esc(f.cat)}`;
    return `<tr>
      <td style="min-width:160px"><b>${esc(f.name)}</b><small class="block muted">${sub}</small></td>
      <td><span class="chip-mini" style="margin-left:0" title="${esc(g.name)}${own && !f.group ? " (deducido)" : ""}">${esc(g.short)}</span></td>
      <td>${esc(String(Math.round(Number(f.kcal) || 0)))}</td><td>${n1(f.p)}</td><td>${n1(f.c)}</td><td>${n1(f.f)}</td>
      <td class="small muted" style="min-width:120px">${pors.slice(0, 3).map((p) => `${esc(p.n)} ${n1(p.g)} g`).join(", ")}${pors.length > 3 ? "…" : ""}${pors.length ? "" : "—"}</td>
      <td class="small" style="white-space:nowrap">${eq ? `<b>${n1(eq)} g</b>${Number(f.eqGrams) > 0 ? ` <span class="muted">(manual)</span>` : ""}${hint ? `<small class="block muted">${esc(hint)}</small>` : ""}` : `<span class="muted">—</span>`}</td>
      <td class="actions" style="white-space:nowrap">${own
        ? `<button type="button" class="icon-btn sm" data-ed="${esc(f.docId)}" title="Editar" aria-label="Editar">${icon("edit")}</button><button type="button" class="icon-btn sm danger" data-del="${esc(f.docId)}" title="Eliminar" aria-label="Eliminar">${icon("trash")}</button>`
        : `<button type="button" class="icon-btn sm" data-cp="${esc(f.id)}" title="Crear una copia editable" aria-label="Crear una copia editable">${icon("copy")}</button>`}</td></tr>`;
  };

  const draw = () => {
    const nq = norm(view.q);
    const pool = view.src === "mios" ? list : view.src === "base" ? BUILTIN : all;
    const shown = pool.filter((f) => (!view.grp || groupOf(f) === view.grp)
      && (!nq || norm(`${f.name} ${f.alias || ""} ${f.brand || ""} ${f.barcode || ""} ${f.cat || ""}`).includes(nq)));
    rows.innerHTML = shown.map(row).join("")
      || `<tr><td colspan="9" class="center muted pad">${view.src === "mios" && !list.length && !nq && !view.grp ? "Aún no agregas alimentos propios. Crea uno o copia uno de la base." : "Sin resultados con estos filtros"}</td></tr>`;
    $("[data-foot]", el).textContent = `${shown.length} de ${all.length} alimentos · Valores por 100 g (o 100 ml). La base integrada son promedios aproximados y no se edita: crea una copia para ajustar valores, grupo o porciones.`;
    $$("[data-ed]", rows).forEach((b) => (b.onclick = () => foodDialog(list.find((x) => x.docId === b.dataset.ed), reload)));
    $$("[data-cp]", rows).forEach((b) => (b.onclick = () => {
      const f = BUILTIN.find((x) => x.id === b.dataset.cp); if (!f) return;
      const { id, src, ...copy } = f;
      foodDialog({ ...copy, portions: (f.portions || []).map((p) => ({ ...p })) }, reload);
    }));
    $$("[data-del]", rows).forEach((b) => (b.onclick = async () => {
      const f = list.find((x) => x.docId === b.dataset.del); if (!f) return;
      if (!(await confirmDialog(`¿Eliminar «${f.name}» de tus alimentos?`, "Eliminar"))) return;
      try { await deleteDoc(doc(db, "foods", f.docId)); clearCoachFoods(); toast("Alimento eliminado"); reload(); }
      catch (e) { console.error(e); toast(e.code === "permission-denied" ? "Sin permisos para borrar alimentos" : "No se pudo eliminar", "err"); }
    }));
  };

  $("[data-q]", el).oninput = (e) => { view.q = e.target.value; draw(); };
  $("[data-g]", el).onchange = (e) => { view.grp = e.target.value; draw(); };
  $$("[data-s]", el).forEach((b) => (b.onclick = () => {
    view.src = b.dataset.s; $$("[data-s]", el).forEach((x) => x.classList.toggle("on", x === b)); draw();
  }));
  $$("[data-pickg]", el).forEach((b) => (b.onclick = () => {
    view.grp = b.dataset.pickg; $("[data-g]", el).value = view.grp; draw();
    $("[data-q]", el).scrollIntoView({ behavior: "smooth", block: "center" });
  }));
  $("[data-new]", el).onclick = () => foodDialog(null, reload);
  $("[data-scan]", el).onclick = async () => {
    const code = await scanBarcode(); if (!code) return;
    toast("Buscando producto…", "info");
    try { const f = await lookupBarcode(code); const { id, src, ...data } = f; foodDialog(data, reload); }
    catch (e) { toast(e.message, "err"); foodDialog({ barcode: code }, reload); }
  };
  draw();
  reveal(el);
}

/* Tarjeta de referencia: aporte de 1 equivalente por grupo */
function equivalentsCardHTML(count = {}) {
  const v = (x) => (x == null ? "—" : esc(String(x)));
  return `<div class="card mt reveal"><h3 class="h3">${icon("list")} Equivalentes (SMAE)</h3>
    <p class="small muted">Aporte promedio de <b>1 equivalente</b> de cada grupo. En la tabla, «1 equivalente» son los gramos de ese alimento que lo forman.</p>
    <div class="table-wrap mt-s"><table class="table"><thead><tr><th>Grupo</th><th>kcal</th><th>P</th><th>C</th><th>G</th><th>Alimentos</th></tr></thead><tbody>
      ${GROUPS.map((g) => `<tr><td><button type="button" class="link" style="background:none;border:0;padding:0;cursor:pointer;text-align:left;font:inherit" data-pickg="${esc(g.id)}" title="Ver alimentos de este grupo">${esc(g.name)}</button></td>
        <td>${v(g.kcal)}</td><td>${v(g.p)}</td><td>${v(g.c)}</td><td>${v(g.f)}</td><td class="muted">${count[g.id] || 0}</td></tr>`).join("")}
    </tbody></table></div>
    <p class="tiny muted mt-s">Mixtos y bebidas alcohólicas no tienen un equivalente único: se registran por porción. Los libres de energía no se cuentan.</p></div>`;
}

/* ================= Alta / edición de un alimento propio ================= */
const porRowHTML = (p = {}) => `<div class="row gap-s mt-s" data-por>
  <input class="inp grow" data-pn maxlength="30" placeholder="Ej. taza, pieza, rebanada" aria-label="Nombre de la porción" value="${esc(p.n || "")}">
  <input class="inp" data-pg type="number" step="any" min="0" inputmode="decimal" placeholder="g" aria-label="Gramos" style="width:84px;flex:none" value="${p.g ? esc(String(p.g)) : ""}">
  <button type="button" class="icon-btn sm danger" data-prm title="Quitar porción" aria-label="Quitar porción">${icon("trash")}</button></div>`;

/**
 * Diálogo para crear o editar un alimento de la colección `foods`.
 * food: documento existente (con docId, o id sin «:»), una copia de la base / Open Food Facts (sin docId) o null.
 */
export function foodDialog(food, onSaved) {
  const f = food || {};
  const docId = f.docId || (f.id && !String(f.id).includes(":") ? String(f.id) : null);
  const gSel = f.group && groupById(f.group).id === f.group ? f.group : "";
  const d = modal(`<h3 class="h3">${docId ? "Editar" : "Nuevo"} alimento</h3>
    <form class="form" novalidate>
      <label class="field"><span>Nombre *</span><input class="inp" name="name" maxlength="80" value="${esc(f.name || "")}" required></label>
      <div class="grid2"><label class="field"><span>Marca</span><input class="inp" name="brand" maxlength="60" value="${esc(f.brand || "")}"></label>
        <label class="field"><span>Categoría</span><input class="inp" name="cat" maxlength="30" list="fa-cats" value="${esc(f.cat || "")}"><datalist id="fa-cats">${CATEGORIES.map((c) => `<option value="${esc(c)}">`).join("")}</datalist></label></div>
      <p class="small muted" style="margin:0">Valores por <b>100 g</b> (o 100 ml).</p>
      <div class="grid4"><label class="field"><span>kcal *</span><input class="inp" type="number" step="any" min="0" max="1000" inputmode="decimal" name="kcal" value="${esc(f.kcal ?? "")}" required></label>
        <label class="field"><span>Proteína g</span><input class="inp" type="number" step="any" min="0" max="100" inputmode="decimal" name="p" value="${esc(f.p ?? "")}"></label>
        <label class="field"><span>Carbs g</span><input class="inp" type="number" step="any" min="0" max="100" inputmode="decimal" name="c" value="${esc(f.c ?? "")}"></label>
        <label class="field"><span>Grasa g</span><input class="inp" type="number" step="any" min="0" max="100" inputmode="decimal" name="f" value="${esc(f.f ?? "")}"></label></div>
      <div class="grid2"><label class="field"><span>Grupo (SMAE)</span><select class="inp" name="group">
          <option value="">Automático (según categoría y macros)</option>
          ${GROUPS.map((g) => `<option value="${esc(g.id)}" ${gSel === g.id ? "selected" : ""}>${esc(g.name)}</option>`).join("")}</select></label>
        <label class="field"><span>Gramos de 1 equivalente</span><input class="inp" type="number" step="any" min="0" max="2000" inputmode="decimal" name="eqGrams" value="${Number(f.eqGrams) > 0 ? esc(String(f.eqGrams)) : ""}"></label></div>
      <p class="small muted" style="margin:0" data-eqinfo></p>
      <div class="field"><span>Porciones y medidas</span><div data-pors>${(Array.isArray(f.portions) ? f.portions : []).map((p) => porRowHTML(p)).join("")}</div>
        <button type="button" class="btn btn-ghost sm mt-s" data-addp>${icon("plus")} Agregar porción</button></div>
      <label class="field"><span>Sinónimos para la búsqueda</span><input class="inp" name="alias" maxlength="120" value="${esc(f.alias || "")}" placeholder="Ej. licuado proteico batido"></label>
      <div class="field"><span>Código de barras</span><div class="row gap-s"><input class="inp mono grow" name="barcode" inputmode="numeric" maxlength="20" aria-label="Código de barras" value="${esc(f.barcode || "")}">
        <button type="button" class="btn btn-ghost" data-bc>${icon("barcode")} Buscar</button></div>
        <small class="tiny muted">Con número escrito busca en Open Food Facts; vacío, abre la cámara.</small></div>
      <button class="btn btn-metal w100 lg" data-save>${icon("check")} Guardar</button></form>`);
  const form = $("form", d.el), pors = $("[data-pors]", form), info = $("[data-eqinfo]", form);

  const values = () => ({
    name: form.name.value.trim(), brand: form.brand.value.trim(), cat: form.cat.value.trim(),
    kcal: Number(form.kcal.value) || 0, p: r1(form.p.value), c: r1(form.c.value), f: r1(form.f.value),
  });
  const updateInfo = () => {
    const v = values(), sel = form.group.value;
    const gid = sel || inferGroup(v), g = groupById(gid);
    const auto = equivalentGrams({ ...v, group: gid });
    form.eqGrams.placeholder = auto ? `Auto: ${auto} g` : "No aplica";
    const manual = Number(form.eqGrams.value) > 0;
    info.innerHTML = form.kcal.value === ""
      ? "Escribe las calorías para calcular el grupo y el equivalente."
      : `Grupo: <b>${esc(g.name)}</b>${sel ? "" : " (deducido)"} · ${auto || manual ? `1 equivalente = <b>${esc(String(manual ? r1(form.eqGrams.value) : auto))} g</b>${manual ? " (manual)" : ""}` : "sin equivalente único"}`;
  };
  const bindPor = (r) => { $("[data-prm]", r).onclick = () => r.remove(); };
  $$("[data-por]", pors).forEach(bindPor);
  const addPor = (p) => { pors.insertAdjacentHTML("beforeend", porRowHTML(p)); const r = pors.lastElementChild; bindPor(r); return r; };
  $("[data-addp]", form).onclick = () => $("[data-pn]", addPor()).focus();
  ["name", "cat", "kcal", "p", "c", "f", "eqGrams"].forEach((k) => form[k].addEventListener("input", updateInfo));
  form.group.onchange = updateInfo;
  updateInfo();

  // Código de barras: busca el número escrito o abre la cámara
  const bc = $("[data-bc]", form);
  bc.onclick = async () => {
    let code = form.barcode.value.replace(/\D/g, "");
    if (code.length < 6) { code = (await scanBarcode())?.replace(/\D/g, "") || ""; if (!code) return; }
    form.barcode.value = code;
    setBusy(bc, true, "");
    try {
      const x = await lookupBarcode(code);
      if (!form.name.value.trim()) form.name.value = x.name || "";
      if (!form.brand.value.trim()) form.brand.value = x.brand || "";
      if (!form.cat.value.trim()) form.cat.value = x.cat || "";
      form.kcal.value = x.kcal ?? ""; form.p.value = x.p ?? ""; form.c.value = x.c ?? ""; form.f.value = x.f ?? "";
      const hasPor = $$("[data-pn]", pors).some((i) => i.value.trim());
      if (!hasPor) { pors.innerHTML = ""; (x.portions || []).forEach((p) => addPor(p)); }
      toast("Datos cargados de Open Food Facts. Revísalos antes de guardar.");
    } catch (e) { toast(e.message || "No se encontró el producto", "err"); }
    setBusy(bc, false);
    updateInfo();
  };

  form.onsubmit = async (e) => {
    e.preventDefault();
    const v = values();
    if (v.name.length < 2 || form.kcal.value === "") return toast("Nombre y calorías son obligatorios", "err");
    if (v.kcal < 0 || v.kcal > 1000 || [v.p, v.c, v.f].some((x) => x < 0 || x > 100)) return toast("Revisa los valores: son por 100 g (kcal 0–1000, macros 0–100 g)", "err");
    const portions = $$("[data-por]", pors).map((r) => ({ n: $("[data-pn]", r).value.trim().slice(0, 30), g: r1($("[data-pg]", r).value) }));
    if (portions.some((p) => (p.n && !(p.g > 0)) || (!p.n && p.g > 0))) return toast("Cada porción necesita nombre y gramos", "err");
    const eqRaw = Number(form.eqGrams.value);
    if (form.eqGrams.value !== "" && !(eqRaw > 0 && eqRaw <= 2000)) return toast("Los gramos del equivalente deben ser mayores a 0", "err");
    const base = { name: v.name.slice(0, 80), brand: v.brand.slice(0, 60), cat: v.cat.slice(0, 30) || "Del coach", kcal: Math.round(v.kcal), p: v.p, c: v.c, f: v.f };
    const data = {
      ...base,
      group: form.group.value || inferGroup(base),
      eqGrams: eqRaw > 0 ? r1(eqRaw) : null,
      portions: portions.filter((p) => p.n && p.g > 0).slice(0, 12),
      alias: form.alias.value.trim().slice(0, 120),
      barcode: form.barcode.value.replace(/\D/g, "").slice(0, 20),
      updatedAt: serverTimestamp(),
    };
    const btn = $("[data-save]", form); setBusy(btn, true, "Guardando…");
    try {
      if (docId) await updateDoc(doc(db, "foods", docId), data);
      else await addDoc(collection(db, "foods"), { ...data, createdAt: serverTimestamp() });
      clearCoachFoods(); toast("Alimento guardado"); d.close(); onSaved?.();
    } catch (err) {
      console.error(err); setBusy(btn, false);
      toast(err.code === "permission-denied" ? "Sin permisos para guardar alimentos" : "No se pudo guardar", "err");
    }
  };
  return d;
}
