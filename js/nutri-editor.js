// Editor del coach para las comidas de un protocolo: opciones por comida, ingredientes uno por uno, macros, fotos,
// horario, comparación de equivalencias y vista previa como la verá el atleta. Solo modifica `tab` (no guarda nada).
import { $, $$, esc, icon, toast, modal, confirmDialog } from "./ui.js";
import { MAX_MEALS } from "./plan-model.js";
import { UNITS, MAX_OPTIONS, MAX_INGREDIENTS, blankMeal, blankOption, parseIngredient, splitIngredientLine, ingredientText, fmtNum, KEYS, daySummary } from "./nutri-model.js";
import { compareHTML, mealCardHTML, dashboardHTML } from "./nutri-view.js";

const rid = (p) => p + Math.random().toString(36).slice(2, 9);
const cloneOption = (o) => ({ ...structuredClone(o), id: rid("o"), ingredients: o.ingredients.map((x) => ({ ...x, id: rid("i") })) });
const numVal = (s) => { if (String(s).trim() === "") return null; const n = Number(String(s).replace(",", ".")); return Number.isFinite(n) && n >= 0 ? n : null; };
const MAC = [["kcal", "Calorías", "kcal"], ["p", "Proteína", "g"], ["c", "Carbohidratos", "g"], ["f", "Grasa", "g"]];

/**
 * host: contenedor · tab: protocolo (se modifica en el lugar) · data: plan completo (tolerancia) · onChange: en cada cambio
 */
export function mealsEditor(host, tab, { data, onChange = () => {} }) {
  const ui = { opt: {}, open: new Set(tab.meals.slice(0, 1).map((m) => m.id)), more: new Map() };
  const changed = () => onChange();
  const curOpt = (m) => m.options.find((o) => o.id === ui.opt[m.id]) || m.options[0];

  function paint() {
    host.innerHTML = `${tab.meals.length ? `<div class="ne-tol row gap-s wrap"><label class="small muted" for="ne-tol-${esc(tab.id)}">Tolerancia entre opciones</label>
        <input id="ne-tol-${esc(tab.id)}" class="inp sm" type="number" min="0" max="50" step="1" inputmode="numeric" data-tol value="${esc(data.tolerance ?? 5)}" aria-describedby="ne-tol-h-${esc(tab.id)}"><span class="small muted">%</span>
        <span class="tiny muted" id="ne-tol-h-${esc(tab.id)}">Solo avisa si las calorías de una opción se alejan más que esto. Tú decides.</span>
        <button type="button" class="btn btn-ghost sm ml-auto" data-preview>${icon("eye")} Previsualizar programa</button></div>` : ""}
      <div class="ne-meals">${tab.meals.map(mealHTML).join("") || `<p class="muted small">Este protocolo aún no tiene comidas.</p>`}</div>
      <button type="button" class="btn btn-ghost sm mt-s" data-addmeal>${icon("plus")} Agregar comida</button>`;
    bind();
  }

  function mealHTML(m, i) {
    const open = ui.open.has(m.id), o = curOpt(m);
    return `<section class="ne-meal ${open ? "open" : ""}" data-m="${esc(m.id)}">
      <div class="ne-meal-head">
        <button type="button" class="icon-btn sm ne-fold" data-fold aria-expanded="${open}" aria-label="${open ? "Contraer" : "Expandir"} ${esc(m.name)}">${icon("chevron")}</button>
        <input class="inp ne-mname" data-mf="name" value="${esc(m.name)}" maxlength="80" aria-label="Nombre de la comida" placeholder="Desayuno">
        <input class="inp ne-mtime" data-mf="time" value="${esc(m.time)}" maxlength="40" aria-label="Horario" placeholder="Horario">
        <span class="ne-count small muted">${m.options.length} opción${m.options.length === 1 ? "" : "es"}</span>
        <div class="row gap-s ne-macts">
          <button type="button" class="icon-btn sm" data-mup ${i ? "" : "disabled"} aria-label="Subir comida"><span class="rot-up">${icon("chevron")}</span></button>
          <button type="button" class="icon-btn sm" data-mdown ${i < tab.meals.length - 1 ? "" : "disabled"} aria-label="Bajar comida"><span class="rot-down">${icon("chevron")}</span></button>
          <button type="button" class="icon-btn sm" data-mdup aria-label="Duplicar comida">${icon("copy")}</button>
          <button type="button" class="icon-btn sm danger" data-mdel aria-label="Eliminar comida">${icon("trash")}</button></div>
      </div>
      ${open ? `<div class="ne-meal-body">
        <div class="ne-opts" role="tablist" aria-label="Opciones de ${esc(m.name)}">${m.options.map((x, j) => `<button type="button" role="tab" data-otab="${esc(x.id)}" aria-selected="${x.id === o.id}" class="${x.id === o.id ? "on" : ""}">Opción ${j + 1}${x.name ? `<small>${esc(x.name)}</small>` : ""}</button>`).join("")}
          <button type="button" class="ne-addopt" data-addopt ${m.options.length >= MAX_OPTIONS ? "disabled" : ""}>${icon("plus")} Agregar opción</button></div>
        ${optionHTML(m, o)}
        <div data-cmp>${compareHTML(m, data.tolerance)}</div>
        <label class="field mt-s"><span>Indicaciones de esta comida <em>(opcional)</em></span><textarea class="inp" rows="2" data-mf="notes" placeholder="Elige una de las opciones">${esc(m.notes)}</textarea></label>
      </div>` : ""}
    </section>`;
  }

  function optionHTML(m, o) {
    const j = m.options.indexOf(o), more = ui.more.has(o.id) ? ui.more.get(o.id) : !!(o.desc || o.prep || o.special || o.coach);
    const sum = o.p != null && o.c != null && o.f != null ? Math.round(o.p * 4 + o.c * 4 + o.f * 9) : null;
    return `<div class="ne-opt" data-o="${esc(o.id)}">
      <div class="row gap-s wrap ne-ohead"><input class="inp grow" data-of="name" value="${esc(o.name)}" maxlength="100" placeholder="Nombre del platillo (opcional)" aria-label="Nombre del platillo">
        <div class="row gap-s"><button type="button" class="icon-btn sm" data-oleft ${j ? "" : "disabled"} aria-label="Mover opción antes">${icon("back")}</button>
          <button type="button" class="icon-btn sm" data-oright ${j < m.options.length - 1 ? "" : "disabled"} aria-label="Mover opción después">${icon("chevron")}</button>
          <button type="button" class="btn btn-ghost sm" data-odup ${m.options.length >= MAX_OPTIONS ? "disabled" : ""}>${icon("copy")} Duplicar opción</button>
          <button type="button" class="icon-btn sm danger" data-odel aria-label="Eliminar opción" ${m.options.length < 2 ? "disabled" : ""}>${icon("trash")}</button></div></div>
      <div class="ne-mac">${MAC.map(([k, l, u]) => `<label class="field"><span>${l} <em>${u}</em></span><input class="inp" type="number" min="0" step="any" inputmode="decimal" data-ok="${k}" value="${o[k] ?? ""}" placeholder="s/d"></label>`).join("")}</div>
      <p class="tiny muted" data-osum>${sum != null ? `Los macros suman ${sum} kcal${o.kcal != null && Math.abs(sum - o.kcal) > Math.max(40, o.kcal * 0.15) ? ` · <span class="txt-warn">no coincide con ${fmtNum(o.kcal)} kcal</span>` : ""}.` : "Deja vacío lo que no sepas: el atleta verá «no especificado»."}</p>
      <div class="ne-photo-row">${o.photo ? `<div class="nu-photo sm"><img data-photo="${esc(o.photo)}" alt=""></div>` : ""}
        <label class="btn btn-ghost sm">${icon("camera")} ${o.photo ? "Cambiar foto" : "Subir foto"}<input type="file" accept="image/*" data-ophoto hidden></label>
        ${o.photo ? `<button type="button" class="btn-text small danger" data-ophotodel>Quitar foto</button>` : ""}</div>
      <div class="ne-ings">
        <div class="row between wrap gap-s"><b class="small">Ingredientes</b>
          <label class="small row gap-s">Cantidades en <select class="inp sm" data-of="basis"><option value="">sin indicar</option><option value="crudo" ${o.basis === "crudo" ? "selected" : ""}>crudo</option><option value="cocido" ${o.basis === "cocido" ? "selected" : ""}>cocido</option></select></label></div>
        <div class="ne-ing-list">${o.ingredients.map((x, k) => ingRowHTML(x, k, o.ingredients.length)).join("") || `<p class="tiny muted">Sin ingredientes todavía.</p>`}</div>
        <div class="row gap-s wrap mt-s"><button type="button" class="btn btn-ghost sm" data-addi ${o.ingredients.length >= MAX_INGREDIENTS ? "disabled" : ""}>${icon("plus")} Agregar ingrediente</button>
          <button type="button" class="btn btn-ghost sm" data-pastei>${icon("list")} Pegar varios</button></div>
      </div>
      <button type="button" class="btn-text small mt-s" data-omore aria-expanded="${!!more}">${more ? "Ocultar detalles" : "Descripción, preparación e indicaciones"}</button>
      ${more ? `<div class="ne-more">${[["desc", "Descripción", 2, "Bowl de avena con fruta fresca"], ["prep", "Método de preparación", 3, "Cocina la avena con agua…"], ["special", "Instrucciones especiales", 2, "Toma la proteína después de entrenar"], ["coach", "Observaciones del coach", 2, "Puedes cambiar fresas por moras"]]
        .map(([k, l, r, ph]) => `<label class="field"><span>${l}</span><textarea class="inp" rows="${r}" data-of="${k}" placeholder="${esc(ph)}">${esc(o[k])}</textarea></label>`).join("")}</div>` : ""}
    </div>`;
  }

  const ingRowHTML = (x, k, n) => `<div class="ne-ing" data-i="${esc(x.id)}">
    <input class="inp ne-q" type="number" min="0" step="any" inputmode="decimal" data-if="qty" value="${x.qty ?? ""}" placeholder="Cant." aria-label="Cantidad">
    <select class="inp ne-u" data-if="unit" aria-label="Unidad"><option value="">—</option>${Object.entries(UNITS).map(([u, d]) => `<option value="${u}" ${x.unit === u ? "selected" : ""}>${d.many}</option>`).join("")}</select>
    <input class="inp ne-n" data-if="name" value="${esc(x.name)}" maxlength="120" placeholder="Alimento" aria-label="Alimento">
    <select class="inp ne-s" data-if="state" aria-label="Estado"><option value="">—</option><option value="crudo" ${x.state === "crudo" ? "selected" : ""}>crudo</option><option value="cocido" ${x.state === "cocido" ? "selected" : ""}>cocido</option></select>
    <input class="inp ne-note" data-if="note" value="${esc(x.note)}" maxlength="160" placeholder="Nota" aria-label="Observaciones">
    <div class="row ne-iacts"><button type="button" class="icon-btn sm" data-iup ${k ? "" : "disabled"} aria-label="Subir"><span class="rot-up">${icon("chevron")}</span></button>
      <button type="button" class="icon-btn sm danger" data-idel aria-label="Quitar ingrediente">${icon("x")}</button></div>
    ${x.qty === null && /\d/.test(x.raw || "") ? `<small class="ne-raw txt-warn">Texto original: «${esc(x.raw)}». Revisa la cantidad.</small>` : ""}
  </div>`;

  const mealOf = (el) => tab.meals.find((m) => m.id === el.closest("[data-m]")?.dataset.m);
  const optOf = (el) => { const m = mealOf(el); return m?.options.find((o) => o.id === el.closest("[data-o]")?.dataset.o); };
  const ingOf = (el) => optOf(el)?.ingredients.find((x) => x.id === el.closest("[data-i]")?.dataset.i);
  const repaintMeal = (m, focus) => { const sec = $(`[data-m="${CSS.escape(m.id)}"]`, host); if (!sec) return paint(); sec.outerHTML = mealHTML(m, tab.meals.indexOf(m)); bindPhotos(); if (focus) $(focus, $(`[data-m="${CSS.escape(m.id)}"]`, host))?.focus(); };
  const repaintCmp = (m) => { const box = $(`[data-m="${CSS.escape(m.id)}"] [data-cmp]`, host); if (box) box.innerHTML = compareHTML(m, data.tolerance); };
  const bindPhotos = () => import("./meal-photos.js").then((x) => x.hydratePhotos(host)).catch(() => {});

  function bind() {
    bindPhotos();
    // Un solo manejador por evento: el contenido se vuelve a dibujar seguido
    host.oninput = (e) => {
      const t = e.target;
      if (t.matches("[data-tol]")) { const n = numVal(t.value); data.tolerance = n === null ? 5 : Math.min(50, n); tab.meals.forEach(repaintCmp); return changed(); }
      if (t.matches("[data-mf]")) { const m = mealOf(t); m[t.dataset.mf] = t.value; return changed(); }
      if (t.matches("[data-of]")) { const o = optOf(t), m = mealOf(t); o[t.dataset.of] = t.value; if (t.dataset.of === "name") { const b = $(`[data-otab="${CSS.escape(o.id)}"] small`, host); if (b) b.textContent = t.value; else if (t.value) { const tb = $(`[data-otab="${CSS.escape(o.id)}"]`, host); tb?.insertAdjacentHTML("beforeend", `<small>${esc(t.value)}</small>`); } repaintCmp(m); } return changed(); }
      if (t.matches("[data-ok]")) {
        const o = optOf(t), m = mealOf(t); o[t.dataset.ok] = numVal(t.value);
        const sum = o.p != null && o.c != null && o.f != null ? Math.round(o.p * 4 + o.c * 4 + o.f * 9) : null, box = $(`[data-o="${CSS.escape(o.id)}"] [data-osum]`, host);
        if (box) box.innerHTML = sum != null ? `Los macros suman ${sum} kcal${o.kcal != null && Math.abs(sum - o.kcal) > Math.max(40, o.kcal * 0.15) ? ` · <span class="txt-warn">no coincide con ${fmtNum(o.kcal)} kcal</span>` : ""}.` : "Deja vacío lo que no sepas: el atleta verá «no especificado».";
        repaintCmp(m); return changed();
      }
      if (t.matches("[data-if]")) { const x = ingOf(t), k = t.dataset.if; x[k] = k === "qty" ? numVal(t.value) : t.value; if (k === "qty" && x.qty !== null && !x.unit) { x.unit = "pz"; const u = t.parentElement.querySelector('[data-if="unit"]'); if (u) u.value = "pz"; } x.raw = ingredientText(x); return changed(); }
    };
    host.onchange = (e) => {
      const t = e.target;
      if (t.matches("select[data-if]")) { host.oninput(e); return; }
      if (t.matches("select[data-of]")) { optOf(t)[t.dataset.of] = t.value; return changed(); }
      if (t.matches("[data-same]")) { const m = mealOf(t); m.same = t.checked; repaintCmp(m); return changed(); }
      if (t.matches("[data-ophoto]")) {
        const o = optOf(t), m = mealOf(t), file = t.files[0]; t.value = ""; if (!file) return;
        toast("Subiendo foto…", "info");
        import("./meal-photos.js").then((x) => x.uploadMealPhoto(file)).then((id) => { o.photo = id; changed(); repaintMeal(m); toast("Foto lista"); })
          .catch((err) => { console.error(err); toast(err.message || "No se pudo subir la foto", "err"); });
      }
    };
    host.onclick = async (e) => {
      const b = e.target.closest("button"); if (!b || !host.contains(b)) return;
      const m = mealOf(b), o = m && b.closest("[data-o]") ? optOf(b) : null;
      if (b.matches("[data-preview]")) return previewProtocol(tab, data);
      if (b.matches("[data-addmeal]")) {
        if (tab.meals.length >= MAX_MEALS) return toast(`Máximo ${MAX_MEALS} comidas por protocolo`, "err");
        const n = blankMeal({ name: `Comida ${tab.meals.length + 1}` }); tab.meals.push(n); ui.open.add(n.id); changed(); paint();
        return $(`[data-m="${CSS.escape(n.id)}"] [data-mf="name"]`, host)?.select();
      }
      if (!m) return;
      const mi = tab.meals.indexOf(m);
      if (b.matches("[data-fold]")) { ui.open.has(m.id) ? ui.open.delete(m.id) : ui.open.add(m.id); return repaintMeal(m); }
      if (b.matches("[data-mup],[data-mdown]")) { const j = mi + (b.matches("[data-mup]") ? -1 : 1); tab.meals.splice(mi, 1); tab.meals.splice(j, 0, m); changed(); return paint(); }
      if (b.matches("[data-mdup]")) {
        if (tab.meals.length >= MAX_MEALS) return toast(`Máximo ${MAX_MEALS} comidas por protocolo`, "err");
        const c = { ...structuredClone(m), id: rid("m"), name: `${m.name} (copia)`.slice(0, 80) }; c.options = m.options.map(cloneOption);
        tab.meals.splice(mi + 1, 0, c); ui.open.add(c.id); changed(); return paint();
      }
      if (b.matches("[data-mdel]")) { if (!(await confirmDialog(`¿Eliminar «${m.name}» y sus ${m.options.length} opción(es)?`, "Eliminar"))) return; tab.meals.splice(mi, 1); changed(); return paint(); }
      if (b.matches("[data-otab]")) { ui.opt[m.id] = b.dataset.otab; return repaintMeal(m); }
      if (b.matches("[data-addopt]")) { if (m.options.length >= MAX_OPTIONS) return toast(`Máximo ${MAX_OPTIONS} opciones por comida`, "err"); const n = blankOption(); m.options.push(n); ui.opt[m.id] = n.id; changed(); return repaintMeal(m, '[data-of="name"]'); }
      if (!o) return;
      const oi = m.options.indexOf(o);
      if (b.matches("[data-odup]")) { if (m.options.length >= MAX_OPTIONS) return toast(`Máximo ${MAX_OPTIONS} opciones por comida`, "err"); const c = cloneOption(o); c.name = o.name ? `${o.name} (copia)`.slice(0, 100) : ""; m.options.splice(oi + 1, 0, c); ui.opt[m.id] = c.id; changed(); toast("Opción duplicada: cambia lo que necesites"); return repaintMeal(m, '[data-of="name"]'); }
      if (b.matches("[data-odel]")) { if (m.options.length < 2) return; if (!(await confirmDialog(`¿Eliminar la opción ${oi + 1}${o.name ? ` «${o.name}»` : ""}?`, "Eliminar"))) return; m.options.splice(oi, 1); ui.opt[m.id] = m.options[Math.max(0, oi - 1)].id; changed(); return repaintMeal(m); }
      if (b.matches("[data-oleft],[data-oright]")) { const j = oi + (b.matches("[data-oleft]") ? -1 : 1); m.options.splice(oi, 1); m.options.splice(j, 0, o); changed(); return repaintMeal(m); }
      if (b.matches("[data-omore]")) { ui.more.set(o.id, b.getAttribute("aria-expanded") !== "true"); return repaintMeal(m); }
      if (b.matches("[data-ophotodel]")) { o.photo = ""; changed(); return repaintMeal(m); }
      if (b.matches("[data-addi]")) { if (o.ingredients.length >= MAX_INGREDIENTS) return; o.ingredients.push({ id: rid("i"), name: "", qty: null, unit: "", state: "", note: "", raw: "" }); changed(); repaintMeal(m); return $$(`[data-o="${CSS.escape(o.id)}"] .ne-q`, host).at(-1)?.focus(); }
      if (b.matches("[data-pastei]")) {
        const lines = await askLines(); if (!lines.length) return;
        const add = lines.flatMap(splitIngredientLine).map(parseIngredient).slice(0, MAX_INGREDIENTS - o.ingredients.length);
        o.ingredients.push(...add); changed(); repaintMeal(m); return toast(`${add.length} ingrediente(s) agregados. Revisa los que digan «Revisa la cantidad».`);
      }
      const x = b.closest("[data-i]") ? ingOf(b) : null; if (!x) return;
      const xi = o.ingredients.indexOf(x);
      if (b.matches("[data-idel]")) { o.ingredients.splice(xi, 1); changed(); return repaintMeal(m); }
      if (b.matches("[data-iup]") && xi > 0) { o.ingredients.splice(xi, 1); o.ingredients.splice(xi - 1, 0, x); changed(); return repaintMeal(m); }
    };
  }
  paint();
  return { paint, goto(mealId, optionId) { ui.open.add(mealId); if (optionId) ui.opt[mealId] = optionId; paint(); const el = $(`[data-m="${CSS.escape(mealId)}"]`, host); el?.scrollIntoView({ block: "center", behavior: "smooth" }); $("[data-of=name]", el)?.focus({ preventScroll: true }); } };
}

function askLines() {
  return new Promise((res) => {
    let out = [];
    const d = modal(`<h3 class="h3">Pegar ingredientes</h3><p class="muted small">Uno por renglón, por ejemplo «150 g de pechuga de pollo» o «2 tortillas de maíz».</p>
      <textarea class="inp mono-sm mt-s" rows="8" data-lines placeholder="3 claras + 1 huevo\n40 g de avena\n1 taza de fresas"></textarea>
      <button type="button" class="btn btn-metal w100 mt-s" data-ok>Agregar</button>`, { onClose: () => res(out) });
    $("[data-ok]", d.el).onclick = () => { out = $("[data-lines]", d.el).value.split(/\r?\n/).map((l) => l.trim()).filter(Boolean); d.close(); };
    setTimeout(() => $("[data-lines]", d.el)?.focus(), 50);
  });
}

/** Vista previa del protocolo tal como lo verá el atleta (solo lectura) */
export function previewProtocol(tab, data) {
  const st = { open: new Set(tab.meals.slice(0, 1).map((m) => m.id)), view: {} };
  const d = modal(`<div class="nu-preview"><p class="nu-eyebrow">Vista previa · así lo ve el atleta</p><div data-pv></div></div>`, { wide: true });
  const box = $("[data-pv]", d.el);
  const paint = () => {
    const s = daySummary(tab.meals, null, tab.target);
    box.innerHTML = `${dashboardHTML(s, { dateLabel: "Ejemplo", typeLabel: "", protoName: tab.name, browse: true })}
      <div class="nu-list">${tab.meals.map((m) => mealCardHTML(m, { view: st.view[m.id], sel: null, rec: null, open: st.open.has(m.id), mode: "preview" })).join("")}</div>
      ${tab.notes.trim() ? `<div class="nu-block mt"><b>Indicaciones de tu coach</b><p class="pre">${esc(tab.notes)}</p></div>` : ""}
      ${String(data.notes || "").trim() ? `<div class="nu-block"><b>Indicaciones generales</b><p class="pre">${esc(data.notes)}</p></div>` : ""}`;
    import("./meal-photos.js").then((x) => x.hydratePhotos(box)).catch(() => {});
  };
  box.onclick = (e) => {
    const card = e.target.closest("[data-meal]"); if (!card) return;
    const id = card.dataset.meal;
    if (e.target.closest("[data-toggle]")) { st.open.has(id) ? st.open.delete(id) : st.open.add(id); paint(); }
    const v = e.target.closest("[data-view]"); if (v) { st.view[id] = v.dataset.view; paint(); }
  };
  paint();
}
export { KEYS };
