// Editor por pestañas de protocolos de nutrición y sesiones de entrenamiento.
// Lo usan el programa de cada cliente (plan-editor.js) y las plantillas (templates.js). No guarda nada: solo edita `data`.
import { $, $$, esc, icon, toast, confirmDialog } from "./ui.js";
import {
  DAYS_ORDER, DAY_LABEL, DAY_SHORT, DIET_TYPES, SESSION_TYPES, MAX_TABS, MAX_MEALS, newId, newDietTab, newSession, blankMeals, unassignedDays, suggestDietWeek, isRest, rows,
} from "./plan-model.js";
import { mealsToText, textToMeals, parseExercise, formatExercise } from "./plan-parser.js";

const TX = {
  diet: { one: "protocolo", add: "Nuevo protocolo", a: "Comidas", types: DIET_TYPES, presets: [["entreno", "Días de entrenamiento"], ["activo", "Descanso activo"], ["descanso", "Descanso total"], ["alto", "Alto en carbohidratos"], ["medio", "Medio en carbohidratos"], ["bajo", "Bajo en carbohidratos"], ["custom", "Personalizado"]] },
  routine: { one: "sesión", add: "Nueva sesión", a: "Ejercicios", types: SESSION_TYPES, presets: [["entreno", "Entrenamiento"], ["cardio", "Cardio"], ["activo", "Descanso activo"], ["descanso", "Descanso total"]] },
};
export const PLACEHOLDER = {
  diet: "Desayuno\n3 claras + 1 huevo\n40 g de avena\n\nComida\n150 g de pollo\n1 taza de arroz\n\nCena\n1 lata de atún con verduras",
  routine: "Press banca 4x10 · desc 90 s\nAperturas 3x12 · drop set\nFondos 3x al fallo",
};
const tplOf = (kind, type, name) => (kind === "diet" ? newDietTab({ type, name, meals: blankMeals() }) : newSession({ type, name }));

/**
 * host: contenedor · data: { tabs, week, notes } (se modifica en el lugar)
 * single: una sola pestaña, sin semana (plantillas de un protocolo o sesión)
 * getRoutine: () => rutina normalizada, para asignar la nutrición según el entrenamiento
 * onChange: se llama en cada cambio
 */
export function planCore(host, { kind, data, single = false, getRoutine = null, onChange = () => {} }) {
  const T = TX[kind], isDiet = kind === "diet";
  const ui = { sel: data.tabs[0]?.id || null, mode: "rows", adding: false };
  const cur = () => data.tabs.find((t) => t.id === ui.sel) || data.tabs[0] || null;
  const change = () => { onChange(); paintWeek(); };

  function draw() {
    const t = cur(); ui.sel = t?.id || null;
    host.innerHTML = `
      ${single ? "" : `<div class="pc-week" data-week></div>
      <div class="pc-tabs"><div class="seg scroll" role="tablist">${data.tabs.map((x) => `<button type="button" role="tab" aria-selected="${x.id === ui.sel}" data-tabid="${esc(x.id)}" class="${x.id === ui.sel ? "on" : ""}">${esc(x.name || "Sin nombre")}</button>`).join("")}
        <button type="button" data-addtab aria-expanded="${ui.adding}">${icon("plus")} ${T.add}</button></div></div>
      ${ui.adding || !data.tabs.length ? `<div class="pc-presets">${T.presets.map(([k, l]) => `<button type="button" class="dchip" data-preset="${k}">${l}</button>`).join("")}</div>` : ""}`}
      ${t ? tabHTML(t) : ""}
      ${single ? "" : `<label class="field mt-s"><span>Indicaciones generales <em>(aplican a toda la semana)</em></span><textarea class="inp" rows="3" data-gnotes placeholder="${isDiet ? "3 L de agua al día, sal al gusto…" : "Calienta 10 min antes de cada sesión…"}">${esc(data.notes)}</textarea></label>`}`;
    bind(t);
    paintWeek();
  }

  function tabHTML(t) {
    const i = data.tabs.indexOf(t);
    return `<div class="card pc-panel" data-panel>
      <div class="pc-head"><input class="inp pc-name" data-name maxlength="80" value="${esc(t.name)}" aria-label="Nombre de${isDiet ? "l protocolo" : " la sesión"}">
        ${single ? "" : `<div class="row gap-s pc-acts">
          <button type="button" class="icon-btn sm" data-mv="-1" ${i ? "" : "disabled"} aria-label="Mover antes">${icon("back")}</button>
          <button type="button" class="icon-btn sm" data-mv="1" ${i < data.tabs.length - 1 ? "" : "disabled"} aria-label="Mover después">${icon("chevron")}</button>
          <button type="button" class="btn btn-ghost sm" data-dup>${icon("copy")} Duplicar</button>
          <button type="button" class="icon-btn sm danger" data-del aria-label="Eliminar ${T.one}">${icon("trash")}</button></div>`}</div>
      <div class="pc-meta"><label class="field"><span>Tipo</span><select class="inp" data-type>${Object.entries(T.types).map(([k, l]) => `<option value="${k}" ${t.type === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        ${single ? "" : `<div class="field"><span>Días de la semana</span><div class="pc-days">${DAYS_ORDER.map((k) => `<button type="button" data-day="${k}" aria-pressed="${data.week[k] === t.id}" aria-label="${DAY_LABEL[k]}" class="${data.week[k] === t.id ? "on" : ""}">${DAY_SHORT[k]}</button>`).join("")}</div></div>`}</div>
      ${isDiet ? targetHTML(t) : ""}
      ${!isDiet && t.type === "descanso" && !t.text.trim() ? `<p class="muted small">Día de descanso total: el cliente verá que hoy descansa. Puedes dejarle indicaciones abajo.</p>` : `
      <div class="row between wrap gap mt-s"><div class="seg"><button type="button" data-mode="rows" class="${ui.mode === "rows" ? "on" : ""}">${T.a}</button><button type="button" data-mode="text" class="${ui.mode === "text" ? "on" : ""}">Texto</button></div>
        <span class="muted small" data-count></span></div>
      <div data-body class="mt-s"></div>`}
      ${isDiet ? "" : `<label class="field mt-s"><span>Cardio</span><textarea class="inp" rows="2" data-cardio placeholder="20 min caminadora inclinada después de pesas">${esc(t.cardio)}</textarea></label>`}
      <label class="field mt-s"><span>Indicaciones de ${isDiet ? "este protocolo" : "esta sesión"}</span><textarea class="inp" rows="2" data-tnotes>${esc(t.notes)}</textarea></label></div>`;
  }
  function targetHTML(t) {
    const g = t.target || {};
    return `<details class="pc-target" ${g.kcal ? "open" : ""}><summary>Metas del día <span class="muted small" data-tcheck></span></summary>
      <div class="grid5">${[["kcal", "Calorías"], ["p", "Proteína g"], ["c", "Carbs g"], ["f", "Grasa g"], ["water", "Agua L"]].map(([k, l]) => `<label class="field"><span>${l}</span><input class="inp" type="number" min="0" step="any" inputmode="decimal" data-t="${k}" value="${g[k] ?? ""}"></label>`).join("")}</div></details>`;
  }

  function paintWeek() {
    const box = $("[data-week]", host); if (!box) return;
    const free = unassignedDays(data);
    box.innerHTML = `<div class="pc-wgrid">${DAYS_ORDER.map((k) => { const t = data.tabs.find((x) => x.id === data.week[k]); return `<button type="button" data-goto="${t ? esc(t.id) : ""}" class="pc-wday ${t ? "" : "free"} ${t && t.id === ui.sel ? "on" : ""}"><small>${DAY_SHORT[k]}</small><span>${t ? esc(t.name) : "Sin asignar"}</span></button>`; }).join("")}</div>
      ${data.tabs.length && free.length ? `<div class="row between wrap gap-s mt-s"><small class="txt-warn">${free.length === 7 ? `Elige qué días toca cada ${T.one}.` : `Sin ${T.one}: ${free.map((k) => DAY_LABEL[k]).join(", ")}.`}</small>
        ${isDiet && getRoutine ? `<button type="button" class="btn btn-ghost sm" data-suggest>Asignar según su rutina</button>` : ""}</div>` : ""}`;
    $$("[data-goto]", box).forEach((b) => (b.onclick = () => { if (b.dataset.goto) { ui.sel = b.dataset.goto; draw(); } }));
    $("[data-suggest]", box)?.addEventListener("click", async () => {
      const n = suggestDietWeek(data, await getRoutine());
      if (!n) return toast("No hubo días por asignar. Revisa que la rutina tenga días y que cada protocolo tenga su tipo (entrenamiento, descanso…).", "info");
      toast(`${n} día(s) asignados según la rutina`); onChange(); draw();
    });
  }

  function bind(t) {
    $$("[data-tabid]", host).forEach((b) => (b.onclick = () => { ui.sel = b.dataset.tabid; ui.adding = false; draw(); }));
    $("[data-tabid].on", host)?.scrollIntoView?.({ block: "nearest", inline: "nearest" });
    $("[data-addtab]", host)?.addEventListener("click", () => { ui.adding = !ui.adding; draw(); });
    $$("[data-preset]", host).forEach((b) => (b.onclick = () => {
      if (data.tabs.length >= MAX_TABS) return toast(`Máximo ${MAX_TABS} pestañas`, "err");
      const [k, l] = T.presets.find((p) => p[0] === b.dataset.preset);
      const n = tplOf(kind, k, data.tabs.some((x) => x.name === l) ? `${l} ${data.tabs.filter((x) => x.name.startsWith(l)).length + 1}` : l);
      data.tabs.push(n); ui.sel = n.id; ui.adding = false; onChange(); draw(); $("[data-name]", host)?.select();
    }));
    const g = $("[data-gnotes]", host); if (g) g.oninput = () => { data.notes = g.value; change(); };
    if (!t) return;
    const on = (sel, fn, ev = "oninput") => { const x = $(sel, host); if (x) x[ev] = () => fn(x); };
    on("[data-name]", (x) => { t.name = x.value; const b = $$("[data-tabid]", host).find((y) => y.dataset.tabid === t.id); if (b) b.textContent = x.value || "Sin nombre"; change(); });
    on("[data-type]", (x) => { t.type = x.value; onChange(); draw(); }, "onchange");
    on("[data-cardio]", (x) => { t.cardio = x.value; change(); });
    on("[data-tnotes]", (x) => { t.notes = x.value; change(); });
    $$("[data-day]", host).forEach((b) => (b.onclick = () => {
      const k = b.dataset.day, was = data.week[k] === t.id;
      data.week[k] = was ? null : t.id; // un día tiene un solo protocolo: si era de otro, se pasa a este
      b.classList.toggle("on", !was); b.setAttribute("aria-pressed", String(!was)); change();
    }));
    $$("[data-mv]", host).forEach((b) => (b.onclick = () => { const i = data.tabs.indexOf(t), j = i + Number(b.dataset.mv); data.tabs.splice(i, 1); data.tabs.splice(j, 0, t); onChange(); draw(); }));
    $("[data-dup]", host)?.addEventListener("click", () => {
      if (data.tabs.length >= MAX_TABS) return toast(`Máximo ${MAX_TABS} pestañas`, "err");
      const n = { ...structuredClone(t), id: newId(), name: `${t.name} (copia)`.slice(0, 80) };
      data.tabs.splice(data.tabs.indexOf(t) + 1, 0, n); ui.sel = n.id; onChange(); draw(); $("[data-name]", host)?.select(); toast("Copia lista: cambia lo que necesites y elige sus días");
    });
    $("[data-del]", host)?.addEventListener("click", async () => {
      if (!(await confirmDialog(`¿Eliminar «${t.name}»?`, "Eliminar"))) return;
      const i = data.tabs.indexOf(t); data.tabs.splice(i, 1);
      DAYS_ORDER.forEach((k) => { if (data.week[k] === t.id) data.week[k] = null; });
      ui.sel = data.tabs[Math.max(0, i - 1)]?.id || null; onChange(); draw();
    });
    $$("[data-mode]", host).forEach((b) => (b.onclick = () => { ui.mode = b.dataset.mode; draw(); }));
    if (isDiet) {
      const check = () => {
        const x = t.target, box = $("[data-tcheck]", host), sum = Math.round((x.p || 0) * 4 + (x.c || 0) * 4 + (x.f || 0) * 9);
        box.textContent = !x.kcal ? "(opcional)" : !sum ? `${x.kcal} kcal` : Math.abs(sum - x.kcal) > x.kcal * 0.05 ? `${x.kcal} kcal · los macros suman ${sum}` : `${x.kcal} kcal ✓`;
        box.classList.toggle("txt-warn", !!x.kcal && !!sum && Math.abs(sum - x.kcal) > x.kcal * 0.05);
      };
      t.target ||= {};
      $$("[data-t]", host).forEach((i) => (i.oninput = () => { const v = Number(i.value); t.target[i.dataset.t] = i.value !== "" && v > 0 ? v : null; t.calories = ""; t.macros = ""; check(); change(); }));
      check();
    }
    const body = $("[data-body]", host); if (body) (ui.mode === "text" ? textMode : isDiet ? mealRows : exRows)(body, t);
  }

  const count = (t) => { const c = $("[data-count]", host); if (c) c.textContent = isDiet ? `${t.meals.filter((m) => m.text.trim()).length} comida(s)` : `${rows(t.text).filter((l) => !parseExercise(l).heading).length} ejercicio(s)`; };

  function textMode(body, t) {
    body.innerHTML = `<textarea class="inp mono-sm" rows="14" data-text placeholder="${esc(PLACEHOLDER[kind])}" aria-label="Texto completo">${esc(isDiet ? (t.meals.some((m) => m.text.trim()) ? mealsToText(t.meals.filter((m) => m.name.trim() || m.text.trim())) : "") : t.text)}</textarea>
      <p class="tiny muted mt-s">${isDiet ? "Pega o escribe todo. Cada comida empieza con su nombre (Desayuno, Comida 1, Cena…); para un nombre distinto usa <b># Nombre</b>." : "Un ejercicio por renglón. Un renglón que termina en «:» se ve como subtítulo."}</p>`;
    const ta = $("[data-text]", body);
    ta.oninput = () => { if (isDiet) t.meals = textToMeals(ta.value); else t.text = ta.value; count(t); change(); };
    count(t);
  }

  const moveBtns = (i, n) => `<button type="button" class="icon-btn sm" data-up="${i}" ${i ? "" : "disabled"} aria-label="Subir"><span class="rot-up">${icon("chevron")}</span></button>
    <button type="button" class="icon-btn sm" data-down="${i}" ${i < n - 1 ? "" : "disabled"} aria-label="Bajar"><span class="rot-down">${icon("chevron")}</span></button>
    <button type="button" class="icon-btn sm danger" data-rm="${i}" aria-label="Quitar">${icon("trash")}</button>`;
  const bindMove = (body, list, commit, redraw) => {
    const mv = (i, j) => { const [x] = list.splice(i, 1); list.splice(j, 0, x); commit(); redraw(); };
    $$("[data-up]", body).forEach((b) => (b.onclick = () => mv(+b.dataset.up, +b.dataset.up - 1)));
    $$("[data-down]", body).forEach((b) => (b.onclick = () => mv(+b.dataset.down, +b.dataset.down + 1)));
    $$("[data-rm]", body).forEach((b) => (b.onclick = () => { list.splice(+b.dataset.rm, 1); commit(); redraw(); }));
  };

  function mealRows(body, t) {
    const redraw = () => mealRows(body, t);
    body.innerHTML = `${t.meals.map((m, i) => `<div class="meal-edit"><div class="row gap-s"><input class="inp grow" data-mn="${i}" value="${esc(m.name)}" aria-label="Nombre de la comida">${moveBtns(i, t.meals.length)}</div>
      <textarea class="inp" rows="${Math.min(9, Math.max(2, m.text.split("\n").length))}" data-mt="${i}" placeholder="Alimentos, cantidades y equivalencias" aria-label="Contenido de ${esc(m.name)}">${esc(m.text)}</textarea></div>`).join("")}
      <button type="button" class="btn btn-ghost sm" data-add>${icon("plus")} Agregar comida</button>`;
    $$("[data-mn]", body).forEach((x) => (x.oninput = () => { t.meals[+x.dataset.mn].name = x.value; change(); }));
    $$("[data-mt]", body).forEach((x) => (x.oninput = () => { t.meals[+x.dataset.mt].text = x.value; count(t); change(); }));
    $("[data-add]", body).onclick = () => { if (t.meals.length >= MAX_MEALS) return toast(`Máximo ${MAX_MEALS} comidas por protocolo`, "err"); t.meals.push({ name: `Comida ${t.meals.length + 1}`, text: "" }); change(); redraw(); $$("[data-mt]", body).at(-1)?.focus(); };
    bindMove(body, t.meals, () => change(), redraw); count(t);
  }

  function exRows(body, t) {
    const list = rows(t.text);
    const commit = () => { t.text = list.filter(Boolean).join("\n"); count(t); change(); };
    const redraw = () => exRows(body, t);
    const F = [["sets", "Series", "4"], ["reps", "Reps", "8-10"], ["rest", "Descanso", "90 s"], ["tech", "Técnica", "Drop set"], ["note", "Nota", "Peso, tempo…"]];
    body.innerHTML = `${list.map((l, i) => { const e = parseExercise(l); return `<div class="ex-edit ${e.heading ? "head" : ""}" data-row="${i}">
        <div class="row gap-s"><input class="inp grow" data-f="name" value="${esc(e.name)}" aria-label="${e.heading ? "Subtítulo" : "Ejercicio"}">${moveBtns(i, list.length)}</div>
        ${e.heading ? "" : `<div class="ex-fields">${F.map(([k, lb, ph]) => `<label class="f-${k}"><small>${lb}</small><input class="inp" data-f="${k}" value="${esc(e[k])}" placeholder="${ph}"></label>`).join("")}</div>`}</div>`; }).join("")
      || `<p class="muted small">Agrega ejercicios uno por uno, o cambia a «Texto» para pegar la sesión completa.</p>`}
      <div class="row gap-s wrap mt-s"><button type="button" class="btn btn-ghost sm" data-add>${icon("plus")} Ejercicio</button><button type="button" class="btn btn-ghost sm" data-lib>${icon("dumbbell")} De la biblioteca</button></div>`;
    $$("[data-row]", body).forEach((r) => {
      const i = +r.dataset.row, e = parseExercise(list[i]);
      $$("[data-f]", r).forEach((x) => (x.oninput = () => { e[x.dataset.f] = x.value; if (!e.name.trim() && !e.heading) return; list[i] = formatExercise(e); commit(); }));
    });
    const add = (l) => { list.push(l); commit(); redraw(); const x = $$("[data-row]", body).at(-1); $("[data-f]", x)?.select(); };
    $("[data-add]", body).onclick = () => add("Nuevo ejercicio 3x12");
    $("[data-lib]", body).onclick = async () => { const { pickExercise } = await import("./exercises.js"); const e = await pickExercise(); if (e) add(`${e.name} 3x12`); };
    bindMove(body, list, commit, redraw); count(t);
  }

  draw();
  return {
    draw,
    current: cur,
    /** Cambia todo el contenido (importar, plantilla) */
    load(next) { data.tabs = next.tabs; data.week = next.week; data.notes = next.notes; ui.sel = data.tabs[0]?.id || null; ui.mode = "rows"; ui.adding = false; onChange(); draw(); },
  };
}

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;
/** Resumen de un plan para listas y vistas previas */
export function planSummary(kind, data) {
  return data.tabs.map((t) => ({ name: t.name, days: DAYS_ORDER.filter((k) => data.week?.[k] === t.id).map((k) => DAY_SHORT[k]),
    detail: kind === "diet" ? `${t.meals.length} comida${t.meals.length === 1 ? "" : "s"}${t.target?.kcal ? ` · ${t.target.kcal} kcal` : ""}`
      : isRest(t) && !t.text.trim() ? (t.cardio.trim() ? "solo cardio" : "descanso") : `${plural(rows(t.text).filter((l) => !parseExercise(l).heading).length, "ejercicio")}${t.cardio ? " + cardio" : ""}` }));
}
export const summaryHTML = (kind, data) => `<ul class="pc-sum">${planSummary(kind, data).map((x) => `<li><b>${esc(x.name)}</b><small>${esc(x.detail)}${x.days.length ? ` · ${x.days.join(", ")}` : ` · <span class="txt-warn">sin día</span>`}</small></li>`).join("")}</ul>`;
