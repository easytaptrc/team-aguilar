// Cómo se ve un menú nutricional: tarjetas de comida con opciones, resumen del día y comparación de opciones.
// Solo genera HTML (lo usan la app del atleta, la vista previa del coach y el editor). El comportamiento está en nutri-app.js.
import { esc, icon } from "./ui.js";
import { KEYS, fmtNum, qtyText, macroText, plannedOption, compareOptions } from "./nutri-model.js";

const LBL = { kcal: "kcal", p: "Proteína", c: "Carbs", f: "Grasa" };
const v = (x) => (x === null || x === undefined ? null : fmtNum(x));

/** Calorías y macros de una opción. Lo que no tiene dato dice «s/d» (sin dato), nunca 0. */
export function macroChipsHTML(o, { compact = false } = {}) {
  if (!o || KEYS.every((k) => o[k] == null)) return compact ? "" : `<p class="nu-nodata">Calorías y macros no especificados</p>`;
  return `<div class="nu-macros ${compact ? "compact" : ""}">${KEYS.map((k) => `<span class="nu-m ${k}" ${o[k] == null ? `title="No especificado"` : ""}><b>${o[k] == null ? "s/d" : v(o[k])}${k === "kcal" || o[k] == null ? "" : " g"}</b><small>${LBL[k]}</small></span>`).join("")}</div>`;
}

const ingHTML = (i) => {
  const q = qtyText(i);
  return `<li><span class="nu-ing-name">${esc(i.name || i.raw)}${i.state ? ` <em>${esc(i.state)}</em>` : ""}${i.note ? ` <small>${esc(i.note)}</small>` : ""}</span><span class="nu-ing-qty">${q ? esc(q) : i.raw && i.raw !== i.name ? `<small title="Texto original">${esc(i.raw)}</small>` : "<small>—</small>"}</span></li>`;
};
const textBlock = (title, text, cls = "") => (String(text || "").trim() ? `<div class="nu-block ${cls}"><b>${title}</b><p class="pre">${esc(String(text).trim())}</p></div>` : "");

/** Contenido de una opción (foto, nombre, macros, ingredientes, preparación e indicaciones) */
export function optionBodyHTML(o, meal, { fav = false, canFav = false } = {}) {
  if (!o) return "";
  const title = o.name || (meal.options.length > 1 ? `Opción ${meal.options.indexOf(o) + 1}` : meal.name);
  return `<div class="nu-opt" data-opt-body="${esc(o.id)}">
    ${o.photo ? `<div class="nu-photo"><img data-photo="${esc(o.photo)}" alt="${esc(title)}" decoding="async"></div>` : ""}
    <div class="nu-opt-head"><h4>${esc(title)}</h4>${canFav ? `<button type="button" class="nu-fav ${fav ? "on" : ""}" data-fav="${esc(o.id)}" aria-pressed="${fav}" aria-label="${fav ? "Quitar de favoritos" : "Guardar en favoritos"}">${icon("star")}</button>` : ""}</div>
    ${o.desc ? `<p class="nu-desc">${esc(o.desc)}</p>` : ""}
    ${macroChipsHTML(o)}
    ${o.ingredients.length ? `<div class="nu-ings"><b>Ingredientes y porciones${o.basis ? ` <em>· pesos en ${esc(o.basis)}</em>` : ""}</b><ul>${o.ingredients.map(ingHTML).join("")}</ul></div>` : ""}
    ${textBlock("Preparación", o.prep)}${textBlock("Importante", o.special, "warn")}${textBlock("Nota de tu coach", o.coach)}
  </div>`;
}

/**
 * Tarjeta de una comida.
 * st: { view: id opción que se está viendo, sel: id elegida para el día, rec: registro si está completada, open, favs:Set,
 *       mode: "day" (registro del día) | "browse" (solo consultar) | "preview" (vista previa del coach), busy,
 *       future: día que aún no llega (se puede elegir la opción, no marcarla como completada) }
 */
export function mealCardHTML(meal, st) {
  const many = meal.options.length > 1;
  const chosen = meal.options.find((o) => o.id === st.sel) || (!many ? meal.options[0] : null);
  const view = meal.options.find((o) => o.id === st.view) || chosen || meal.options[0];
  const done = !!st.rec, doneOpt = done ? meal.options.find((o) => o.id === st.rec.o) : null;
  const kcal = done ? st.rec.k : chosen?.kcal;
  const status = done ? `<span class="nu-st ok">${icon("check")} Completada</span>` : st.mode === "day" ? `<span class="nu-st">Pendiente</span>` : "";
  const sub = [meal.time && `${icon("clock")} ${esc(meal.time)}`, many ? `${meal.options.length} opciones` : "", done ? esc(st.rec.n || doneOpt?.name || "") : chosen ? esc(chosen.name || (many ? `Opción ${meal.options.indexOf(chosen) + 1}` : "")) : many ? "Sin elegir" : ""].filter(Boolean);
  const actions = st.mode === "day" ? `<div class="nu-actions">
      ${!done && many && view.id !== st.sel ? `<button type="button" class="btn btn-ghost sm" data-pick="${esc(view.id)}">Elegir para este día</button>` : ""}
      ${!done ? (st.future ? `<small class="muted">Podrás marcarla como completada ese día.</small>` : `<button type="button" class="btn btn-metal sm" data-done="${esc(view.id)}" ${st.busy ? "disabled" : ""}>${icon("check")} Marcar como completada</button>`)
        : view.id !== st.rec.o && many ? `<button type="button" class="btn btn-ghost sm" data-fix="${esc(view.id)}" ${st.busy ? "disabled" : ""}>Corregir: comí esta opción</button><button type="button" class="btn-text small" data-undo ${st.busy ? "disabled" : ""}>Desmarcar</button>`
        : `<span class="nu-done-at">${icon("check")} Registrada${st.rec.at ? ` · ${esc(st.rec.at)}` : ""}</span><button type="button" class="btn-text small" data-undo ${st.busy ? "disabled" : ""}>Desmarcar</button>`}</div>` : "";
  return `<article class="nu-card ${done ? "done" : ""} ${st.open ? "open" : ""}" data-meal="${esc(meal.id)}">
    <button type="button" class="nu-card-head" data-toggle aria-expanded="${!!st.open}">
      <span class="nu-dot" aria-hidden="true">${done ? icon("check") : ""}</span>
      <span class="nu-card-title"><b>${esc(meal.name)}</b><small>${sub.join(" · ")}</small></span>
      <span class="nu-card-side">${kcal != null ? `<b>${v(kcal)}</b><small>kcal</small>` : ""}${status}</span>
      <span class="nu-chev" aria-hidden="true">${icon("chevron")}</span>
    </button>
    <div class="nu-card-body" ${st.open ? "" : "hidden"}>
      ${many ? `<div class="nu-seg" role="tablist" aria-label="Opciones de ${esc(meal.name)}">${meal.options.map((o, j) => `<button type="button" role="tab" data-view="${esc(o.id)}" aria-selected="${o.id === view.id}" class="${o.id === view.id ? "on" : ""} ${o.id === st.sel ? "sel" : ""} ${done && o.id === st.rec.o ? "eaten" : ""}">Opción ${j + 1}${st.favs?.has(o.id) ? ` ${icon("star", "tiny")}` : ""}</button>`).join("")}</div>` : ""}
      ${meal.notes ? `<p class="nu-meal-note">${esc(meal.notes)}</p>` : ""}
      <div class="nu-swap">${optionBodyHTML(view, meal, { fav: st.favs?.has(view.id), canFav: st.mode !== "preview" && !!st.favs })}</div>
      ${actions}
    </div>
  </article>`;
}

/** Barra de progreso de un valor: registrado contra objetivo, con la marca de lo planeado */
function barHTML(k, s) {
  const tgt = s.target[k], got = s.logged[k], plan = s.planned[k];
  const pct = tgt ? Math.min(100, (got / tgt) * 100) : 0, ppct = tgt ? Math.min(100, (plan / tgt) * 100) : 0;
  const over = tgt && got > tgt * 1.05;
  return `<div class="nu-bar ${k}"><div class="row between"><small>${LBL[k]}</small><span><b>${v(got) ?? 0}</b>${tgt ? ` / ${v(tgt)}` : ""}${k === "kcal" ? "" : " g"}</span></div>
    <div class="nu-track ${over ? "over" : ""}" role="progressbar" aria-label="${LBL[k]} registrado" aria-valuemin="0" aria-valuemax="${tgt || 0}" aria-valuenow="${got || 0}"><i style="--w:${pct}%"></i>${tgt && plan ? `<em style="--x:${ppct}%" title="Planeado: ${v(plan)}"></em>` : ""}</div></div>`;
}

/** Resumen del día: objetivo del coach, planeado (opciones elegidas) y registrado (comidas completadas) */
export function dashboardHTML(s, { dateLabel = "", typeLabel = "", protoName = "", browse = false } = {}) {
  const pct = s.total ? Math.round((s.done / s.total) * 100) : 0;
  const missing = (o) => KEYS.some((k) => o.missing[k] && k === "kcal");
  return `<section class="nu-dash" aria-label="Resumen nutricional">
    <div class="nu-dash-top"><div><small class="nu-eyebrow">${esc(dateLabel)}${typeLabel ? ` · ${esc(typeLabel)}` : ""}</small><h3>${esc(protoName || "Plan del día")}</h3></div>
      ${browse ? `<span class="nu-pill">Solo consulta</span>` : `<div class="nu-ring" style="--p:${pct}" role="img" aria-label="${s.done} de ${s.total} comidas completadas"><b>${s.done}/${s.total}</b><small>comidas</small></div>`}</div>
    <div class="nu-trio">
      <div><small>Objetivo</small><b>${s.target.kcal ? v(s.target.kcal) : "—"}</b><span>kcal del coach</span></div>
      <div><small>Planeado</small><b>${s.planned.n ? `${missing(s.planned) ? "≥ " : ""}${v(s.planned.kcal)}` : "—"}</b><span>${s.planned.unplanned ? `${s.planned.unplanned} sin elegir` : "menús elegidos"}</span></div>
      <div><small>Registrado</small><b>${browse ? "—" : `${missing(s.logged) && s.done ? "≥ " : ""}${v(s.logged.kcal) ?? 0}`}</b><span>${browse ? "no aplica" : s.extra?.kcal ? `incluye ${v(s.extra.kcal)} fuera del plan` : "comidas completadas"}</span></div>
    </div>
    ${browse ? "" : `<div class="nu-bars">${KEYS.map((k) => barHTML(k, s)).join("")}</div>`}
    ${!browse && (s.logged.missing.kcal && s.done) ? `<p class="nu-foot">Algunas comidas no tienen calorías especificadas: el total registrado es «al menos».</p>` : ""}
  </section>`;
}

/** Comparación de las opciones de una comida (para el coach) */
export function compareHTML(meal, tolerance) {
  if (meal.options.length < 2) return "";
  const c = compareOptions(meal, tolerance);
  return `<div class="nu-cmp ${c.warn ? "warn" : ""}"><div class="row between wrap gap-s"><b class="small">Equivalencia entre opciones</b>
      <label class="nu-same small"><input type="checkbox" data-same ${meal.same ? "checked" : ""}> Diferencia intencional</label></div>
    <div class="nu-cmp-table" role="table"><div role="row" class="h"><span>Opción</span><span>kcal</span><span>P</span><span>C</span><span>G</span><span>Dif.</span></div>
      ${c.rows.map((r) => `<div role="row" class="${c.outside.includes(r.id) && !meal.same ? "out" : ""}"><span>${esc(r.name)}</span>${KEYS.map((k) => `<span>${r[k] == null ? "s/d" : v(r[k])}</span>`).join("")}<span>${r.diff == null ? "—" : `${r.diff > 0 ? "+" : ""}${r.diff}%`}</span></div>`).join("")}</div>
    <p class="tiny muted">${c.ref ? `Referencia: ${v(c.ref)} kcal (mediana). Tolerancia: ±${c.tol}%.` : "Agrega calorías a las opciones para compararlas."}${c.unknown ? ` ${c.unknown} sin calorías.` : ""}
      ${c.warn ? ` <span class="txt-warn">Hay opciones fuera de la tolerancia. Es solo un aviso: puedes guardarlo así.</span>` : ""}</p></div>`;
}

/** Texto corto de los valores de una opción para listas */
export const optionLine = (o) => macroText(o) || "Sin datos de calorías";
export { plannedOption };

/** Resumen de un plan de nutrición completo para revisar (importar / publicar): protocolos, días, metas, comidas y opciones */
export function dietOverviewHTML(data, { DAYS_ORDER, DAY_SHORT, DIET_TYPES }) {
  if (!data.tabs.length) return `<p class="muted small">Sin protocolos.</p>`;
  const opts = data.tabs.reduce((a, t) => a + t.meals.reduce((b, m) => b + m.options.length, 0), 0), meals = data.tabs.reduce((a, t) => a + t.meals.length, 0);
  return `<p class="pr-stats"><span>${data.tabs.length} tipo${data.tabs.length === 1 ? "" : "s"} de día</span><span>${meals} comida${meals === 1 ? "" : "s"}</span><span>${opts} opci${opts === 1 ? "ón" : "ones"} de menú</span></p>
    <div class="pr-week">${data.tabs.map((t) => { const days = DAYS_ORDER.filter((k) => data.week[k] === t.id).map((k) => DAY_SHORT[k]).join(" · ");
      return `<section class="pr-day ${days ? "" : "warn"}"><header><div class="grow"><small>${esc(DIET_TYPES[t.type] || "")}${days ? ` · ${days}` : " · sin día de la semana"}</small><h4>${esc(t.name)}</h4>
          ${t.target?.kcal ? `<small>${esc(macroText({ kcal: t.target.kcal, p: t.target.p ?? null, c: t.target.c ?? null, f: t.target.f ?? null }))}</small>` : ""}</div>
          <button type="button" class="btn btn-ghost sm" data-go="${esc(t.id)}">${icon("edit")} Editar</button></header>
        <ol class="nu-ov">${t.meals.map((m) => `<li><button type="button" data-go="${esc(t.id)}" data-meal-go="${esc(m.id)}"><b>${esc(m.name)}${m.time ? ` <small>${esc(m.time)}</small>` : ""}</b>
          <span>${m.options.map((o, j) => esc(o.name || (m.options.length > 1 ? `Opción ${j + 1}` : `${o.ingredients.length} alimento${o.ingredients.length === 1 ? "" : "s"}`))).join(" · ")}</span></button></li>`).join("")}</ol></section>`; }).join("")}</div>`;
}
