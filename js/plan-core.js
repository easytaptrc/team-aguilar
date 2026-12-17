// Editor por pestañas de protocolos de nutrición y sesiones de entrenamiento.
// Lo usan el programa de cada cliente (plan-editor.js) y las plantillas (templates.js). No guarda nada: solo edita `data`.
import { $, $$, esc, icon, toast, confirmDialog } from "./ui.js";
import {
  DAYS_ORDER, DAY_LABEL, DAY_SHORT, DIET_TYPES, SESSION_TYPES, GUIDES, MAX_TABS, MAX_MEALS, newId, newDietTab, newSession, blankMeals, blankExercise, unassignedDays, suggestDietWeek, isRest, exercisesOf, itemsText, textToItems,
} from "./plan-model.js";
import { textToMeals } from "./plan-parser.js";
import { normalizeMeals, mealText } from "./nutri-model.js";
import { mealsEditor } from "./nutri-editor.js";

const TX = {
  diet: { one: "protocolo", add: "Nuevo protocolo", a: "Comidas", types: DIET_TYPES, presets: [["entreno", "Días de entrenamiento"], ["activo", "Descanso activo"], ["descanso", "Descanso total"], ["alto", "Alto en carbohidratos"], ["medio", "Medio en carbohidratos"], ["bajo", "Bajo en carbohidratos"], ["custom", "Personalizado"]] },
  routine: { one: "sesión", add: "Nueva sesión", a: "Ejercicios", types: SESSION_TYPES, presets: [["entreno", "Entrenamiento"], ["cardio", "Cardio"], ["activo", "Descanso activo"], ["descanso", "Descanso total"]] },
};
export const PLACEHOLDER = {
  diet: "Desayuno (7:00 am)\nOpción 1: Huevos con avena\n3 claras + 1 huevo\n40 g de avena\nOpción 2: Yogurt con fruta\n200 g de yogurt griego\n1 taza de fresas\n\nComida\n150 g de pollo (peso crudo)\n1 taza de arroz cocido\n\nCena\n1 lata de atún con verduras",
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
  const ui = { sel: data.tabs[0]?.id || null, mode: "rows", adding: false, topics: new Set() };
  const cur = () => data.tabs.find((t) => t.id === ui.sel) || data.tabs[0] || null;
  const change = () => { onChange(); paintWeek(); };

  function draw() {
    const t = cur(); ui.sel = t?.id || null;
    host.innerHTML = `
      ${single ? "" : `${isDiet ? "" : `<label class="field mb-s"><span>Nombre del programa <em>(opcional)</em></span><input class="inp" data-pname maxlength="120" value="${esc(data.name)}" placeholder="Hipertrofia 5 días"></label>`}<div class="pc-week" data-week></div>
      <div class="pc-tabs"><div class="seg scroll" role="tablist">${data.tabs.map((x) => `<button type="button" role="tab" aria-selected="${x.id === ui.sel}" data-tabid="${esc(x.id)}" class="${x.id === ui.sel ? "on" : ""}">${esc(x.name || "Sin nombre")}</button>`).join("")}
        <button type="button" data-addtab aria-expanded="${ui.adding}">${icon("plus")} ${T.add}</button></div></div>
      ${ui.adding || !data.tabs.length ? `<div class="pc-presets">${T.presets.map(([k, l]) => `<button type="button" class="dchip" data-preset="${k}">${l}</button>`).join("")}</div>` : ""}`}
      ${t ? tabHTML(t) : ""}
      ${single || isDiet ? "" : guidesHTML()}
      ${single ? "" : `<label class="field mt-s"><span>${isDiet ? "Indicaciones generales" : "Otras indicaciones generales"} <em>(aplican a toda la semana)</em></span><textarea class="inp" rows="3" data-gnotes placeholder="${isDiet ? "3 L de agua al día, sal al gusto…" : "Calienta 10 min antes de cada sesión…"}">${esc(data.notes)}</textarea></label>`}`;
    bind(t);
    paintWeek();
  }

  /** Indicaciones del programa por tema: se ven los temas con contenido; los demás se agregan con un toque */
  function guidesHTML() {
    const on = (k) => (data.guides[k] || "").trim() || ui.topics.has(k), off = Object.entries(GUIDES).filter(([k]) => !on(k));
    return `<h4 class="sub-h mt">Indicaciones del programa</h4>${Object.entries(GUIDES).filter(([k]) => on(k)).map(([k, l]) => `<label class="field mt-s"><span>${l}</span><textarea class="inp" rows="${Math.min(8, Math.max(2, (data.guides[k] || "").split("\n").length))}" data-guide="${k}">${esc(data.guides[k])}</textarea></label>`).join("")}
      ${off.length ? `<div class="pc-presets mt-s">${off.map(([k, l]) => `<button type="button" class="dchip" data-topic="${k}">${icon("plus")} ${l}</button>`).join("")}</div>` : ""}`;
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
      ${isDiet ? targetHTML(t) : t.type === "entreno" ? `<label class="field mt-s"><span>Grupos musculares</span><input class="inp" data-muscles maxlength="120" value="${esc(t.muscles)}" placeholder="Pecho, tríceps"></label>` : ""}
      ${!isDiet && t.type === "descanso" && !t.items.length ? `<p class="muted small">Día de descanso total: el cliente verá que hoy descansa. Puedes dejarle indicaciones abajo.</p>` : `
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
    const pn = $("[data-pname]", host); if (pn) pn.oninput = () => { data.name = pn.value; change(); };
    $$("[data-guide]", host).forEach((x) => (x.oninput = () => { data.guides[x.dataset.guide] = x.value; change(); }));
    $$("[data-topic]", host).forEach((b) => (b.onclick = () => { ui.topics.add(b.dataset.topic); draw(); $(`[data-guide="${b.dataset.topic}"]`, host)?.focus(); }));
    if (!t) return;
    const on = (sel, fn, ev = "oninput") => { const x = $(sel, host); if (x) x[ev] = () => fn(x); };
    on("[data-name]", (x) => { t.name = x.value; const b = $$("[data-tabid]", host).find((y) => y.dataset.tabid === t.id); if (b) b.textContent = x.value || "Sin nombre"; change(); });
    on("[data-type]", (x) => { t.type = x.value; onChange(); draw(); }, "onchange");
    on("[data-muscles]", (x) => { t.muscles = x.value; change(); });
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
    const body = $("[data-body]", host); ui.meals = null; if (body) (ui.mode === "text" ? textMode : isDiet ? mealRows : exRows)(body, t);
  }

  const count = (t) => { const c = $("[data-count]", host); if (c) c.textContent = isDiet ? `${plural(t.meals.length, "comida")} · ${plural(t.meals.reduce((a, m) => a + m.options.length, 0), "opción", "opciones")}` : plural(exercisesOf(t).length, "ejercicio"); };

  function textMode(body, t) {
    body.innerHTML = `<textarea class="inp mono-sm" rows="14" data-text placeholder="${esc(PLACEHOLDER[kind])}" aria-label="Texto completo">${esc(isDiet ? dietText(t.meals) : itemsText(t))}</textarea>
      <p class="tiny muted mt-s">${isDiet ? "Pega o escribe todo. Cada comida empieza con su nombre (Desayuno, Comida 1, Cena…); para un nombre distinto usa <b># Nombre</b>. Las alternativas van como <b>Opción 1:</b>, <b>Opción 2:</b>… y cada alimento en su renglón." : "Un ejercicio por renglón, por ejemplo «Press banca | 4 x 8-10 | Descanso: 90 s | Técnica: RIR 2 | Nota: …». Un renglón que termina en «:» se ve como subtítulo."}</p>`;
    const ta = $("[data-text]", body);
    ta.oninput = () => { if (isDiet) t.meals = keepIds(t.meals, normalizeMeals(textToMeals(ta.value)).map(({ legacy, ...m }) => m)); else t.items = textToItems(ta.value); count(t); change(); };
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

  function mealRows(body, t) { ui.meals = mealsEditor(body, t, { data, onChange: () => { count(t); change(); } }); count(t); }

  function exRows(body, t) {
    const list = t.items, others = data.tabs.filter((x) => x !== t && x.type !== "descanso");
    const commit = () => { count(t); change(); }, redraw = () => exRows(body, t);
    const F = [["sets", "Series", "—"], ["reps", "Reps", "—"], ["rest", "Descanso", "—"], ["tech", "Técnica", "—"], ["note", "Notas", "—"]];
    const miss = (e, k) => (k === "sets" || k === "reps") && !e[k].trim();
    body.innerHTML = `${list.map((e, i) => `<div class="ex-edit ${e.heading ? "head" : ""}" data-row="${i}">
        <div class="ex-top"><input class="inp" data-f="name" value="${esc(e.name)}" placeholder="${e.heading ? "Subtítulo" : "Nombre del ejercicio"}" aria-label="${e.heading ? "Subtítulo" : "Ejercicio"}"><div class="row gap-s">${single || !others.length ? "" : `<label class="icon-btn sm ex-to" title="Pasar a otra sesión">${icon("logout")}<select data-to="${i}" aria-label="Pasar a otra sesión"><option value="">Pasar a…</option>${others.map((o) => `<option value="${esc(o.id)}">${esc(o.name)}</option>`).join("")}</select></label>`}${moveBtns(i, list.length)}</div></div>
        ${e.heading ? "" : `<div class="ex-fields">${F.map(([k, lb, ph]) => `<label class="f-${k}"><small>${lb}</small><input class="inp ${miss(e, k) ? "miss" : ""}" data-f="${k}" value="${esc(e[k])}" placeholder="${ph}"></label>`).join("")}</div>`}</div>`).join("")
      || `<p class="muted small">Agrega ejercicios uno por uno, o cambia a «Texto» para pegar la sesión completa.</p>`}
      <div class="row gap-s wrap mt-s"><button type="button" class="btn btn-ghost sm" data-add>${icon("plus")} Ejercicio</button><button type="button" class="btn btn-ghost sm" data-lib>${icon("dumbbell")} De la biblioteca</button><button type="button" class="btn btn-ghost sm" data-addsub>${icon("plus")} Subtítulo</button></div>`;
    $$("[data-row]", body).forEach((r) => { const e = list[+r.dataset.row]; $$("[data-f]", r).forEach((x) => (x.oninput = () => { e[x.dataset.f] = x.value; if (x.dataset.f === "sets" || x.dataset.f === "reps") x.classList.toggle("miss", miss(e, x.dataset.f)); commit(); })); });
    $$("[data-to]", body).forEach((x) => (x.onchange = () => { const o = data.tabs.find((y) => y.id === x.value); if (!o) return; o.items.push(...list.splice(+x.dataset.to, 1)); toast(`Pasó a «${o.name}»`); commit(); redraw(); }));
    const add = (e) => { list.push(e); commit(); redraw(); const x = $$("[data-row]", body).at(-1); (e.name && !e.heading ? $('[data-f="sets"]', x) : $("[data-f]", x))?.focus(); };
    $("[data-add]", body).onclick = () => add(blankExercise());
    $("[data-addsub]", body).onclick = () => add(blankExercise({ heading: true }));
    $("[data-lib]", body).onclick = async () => { const { pickExercise } = await import("./exercises.js"); const e = await pickExercise(); if (e) add(blankExercise({ name: e.name })); };
    bindMove(body, list, commit, redraw); count(t);
  }

  draw();
  return {
    draw,
    current: cur,
    /** Abre una pestaña y, si se pide, el campo exacto de un ejercicio (lo usan los avisos) */
    goto(id, item, field = "name") {
      if (!data.tabs.some((t) => t.id === id)) return;
      if (isDiet) { ui.sel = id; ui.mode = "rows"; ui.adding = false; draw(); if (item) ui.meals?.goto(item, field); else $("[data-panel]", host)?.scrollIntoView({ block: "center", behavior: "smooth" }); return; }
      ui.sel = id; ui.mode = "rows"; ui.adding = false; draw();
      const x = item === undefined ? $("[data-panel]", host) : $(`[data-row="${item}"] [data-f="${field}"]`, host);
      x?.scrollIntoView({ block: "center", behavior: "smooth" }); if (item !== undefined) x?.focus({ preventScroll: true });
    },
    /** Cambia todo el contenido (importar, plantilla) */
    load(next) { data.tabs = next.tabs; data.week = next.week; data.notes = next.notes; if (isDiet && next.tolerance != null) data.tolerance = next.tolerance; if (!isDiet) { data.name = next.name || ""; data.guides = next.guides; } ui.sel = data.tabs[0]?.id || null; ui.mode = "rows"; ui.adding = false; onChange(); draw(); },
  };
}

const plural = (n, w, many) => `${n} ${n === 1 ? w : many || w + "s"}`;
/** Texto de todas las comidas (modo «Texto»): se vuelve a leer igual */
const dietText = (meals) => meals.map((m) => `# ${m.name}${m.time ? ` (${m.time})` : ""}\n${mealText(m)}`.trim()).join("\n\n");
/** Al editar como texto se conservan los ids de comidas y opciones (los registros del atleta dependen de ellos) */
function keepIds(old, next) {
  const used = new Set();
  return next.map((m, i) => {
    const o = old.find((x) => !used.has(x.id) && x.name.trim().toLowerCase() === m.name.trim().toLowerCase()) || (!used.has(old[i]?.id) ? old[i] : null);
    if (!o) return { ...m, id: "m" + Math.random().toString(36).slice(2, 9) };
    used.add(o.id);
    return { ...m, id: o.id, options: m.options.map((x, j) => ({ ...x, id: o.options[j]?.id || "o" + Math.random().toString(36).slice(2, 9), photo: x.photo || o.options[j]?.photo || "" })) };
  });
}
/** Resumen de un plan para listas y vistas previas */
export function planSummary(kind, data) {
  return data.tabs.map((t) => ({ name: t.name, days: DAYS_ORDER.filter((k) => data.week?.[k] === t.id).map((k) => DAY_SHORT[k]),
    detail: kind === "diet" ? `${plural(t.meals.length, "comida")}${t.meals.some((m) => m.options?.length > 1) ? ` · ${plural(t.meals.reduce((a, m) => a + (m.options?.length || 1), 0), "opción", "opciones")}` : ""}${t.target?.kcal ? ` · ${t.target.kcal} kcal` : ""}`
      : isRest(t) && !t.items.length ? (t.cardio.trim() ? "solo cardio" : "descanso") : `${plural(exercisesOf(t).length, "ejercicio")}${t.cardio ? " + cardio" : ""}` }));
}
export const summaryHTML = (kind, data) => `<ul class="pc-sum">${planSummary(kind, data).map((x) => `<li><b>${esc(x.name)}</b><small>${esc(x.detail)}${x.days.length ? ` · ${x.days.join(", ")}` : ` · <span class="txt-warn">sin día</span>`}</small></li>`).join("")}</ul>`;
