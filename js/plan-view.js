// Cómo ve el cliente su programa: sesión del día, protocolo del día y distribución de la semana.
import { $$, esc, icon } from "./ui.js";
import { DAYS_ORDER, DAY_LABEL, DAY_SHORT, DIET_TYPES, isRest, strip, guideList } from "./plan-model.js";
import { doseText } from "./exercise-line.js";
import { matchExercise, imgOf, bindExerciseButtons } from "./exercises.js";

/** Ejercicios de una sesión, con sus series, descanso, técnica y la imagen de cómo se hace */
export function exercisesHTML(items) {
  return `<div class="ex-list">${items.map((x) => {
    if (x.heading) return `<h5 class="ex-sub">${esc(x.name)}</h5>`;
    const e = matchExercise(x.name);
    const chips = [doseText(x), x.rest && `Descanso ${x.rest}`, x.tech].filter(Boolean);
    return `<div class="ex-row"><label class="ex"><input type="checkbox"><span class="ex-box">${icon("check")}</span><span class="ex-txt"><b>${esc(x.name || "Ejercicio")}</b>
        ${chips.length ? `<span class="ex-chips">${chips.map((c, i) => `<i class="${i ? "" : "main"}">${esc(c)}</i>`).join("")}</span>` : ""}${x.note ? `<small>${esc(x.note)}</small>` : ""}</span></label>
      ${e ? `<button type="button" class="ex-thumb" data-ex="${esc(e.id)}" aria-label="Cómo se hace ${esc(e.name)}"><img src="${esc(imgOf(e))}" alt="" loading="lazy"></button>` : ""}</div>`;
  }).join("")}</div>`;
}
const block = (title, text) => (String(text || "").trim() ? `<div class="pv-block"><b>${title}</b><p class="pre">${esc(text.trim())}</p></div>` : "");

/** Contenido completo de una sesión. null = ese día no tiene nada asignado */
export function sessionHTML(s) {
  if (!s) return `<p class="muted">Tu coach no asignó entrenamiento para este día.</p>`;
  const empty = !s.items.length && !s.cardio.trim();
  return `${empty && s.type === "descanso" ? `<p class="muted">Día de descanso total. Recupera y duerme bien.</p>` : empty && isRest(s) ? `<p class="muted">Día de descanso activo.</p>` : ""}
    ${s.items.length ? exercisesHTML(s.items) : ""}${block("Cardio", s.cardio)}${block("Indicaciones de tu coach", s.notes)}`;
}
/** Activa las imágenes y recuerda los ejercicios marcados de hoy en este teléfono (store = id del cliente; sin store no se guardan) */
export function bindSession(root, store = "", date = "") {
  bindExerciseButtons(root);
  if (!store) return;
  const key = `ta_ex_${store}`, boxes = $$(".ex input[type=checkbox]", root);
  let s = null;
  try { s = JSON.parse(localStorage.getItem(key)); } catch { /* sin datos */ }
  if (s?.date === date) boxes.forEach((b, i) => { b.checked = s.done.includes(i); });
  const save = () => { try { localStorage.setItem(key, JSON.stringify({ date, done: boxes.flatMap((x, i) => (x.checked ? [i] : [])) })); } catch { /* almacenamiento lleno */ } };
  boxes.forEach((b) => (b.onchange = save));
}
export const notesHTML = (title, text) => block(title, text);
/** Grupos musculares, si el nombre de la sesión no los dice ya */
export const musclesHTML = (s) => (s?.muscles && strip(s.muscles).split(/,\s*/).some((m) => !strip(s.name).includes(m)) ? `<p class="pv-proto">${esc(s.muscles)}</p>` : "");
/** Indicaciones del programa completo, cada tema en su apartado */
export const guidesHTML = (routine) => guideList(routine).map((g) => block(g.title, g.text)).join("");
export const protocolKind = (t) => (t.type !== "custom" && DIET_TYPES[t.type] !== t.name ? DIET_TYPES[t.type] : "");

/** Tira de 7 días para elegir cuál ver */
export function weekStripHTML(data, sel, today) {
  return `<div class="pv-week" role="group" aria-label="Días de la semana">${DAYS_ORDER.map((k) => { const t = data.tabs.find((x) => x.id === data.week[k]);
    return `<button type="button" data-wd="${k}" aria-pressed="${k === sel}" class="${k === sel ? "on" : ""} ${k === today ? "today" : ""}" aria-label="${DAY_LABEL[k]}${k === today ? " (hoy)" : ""}: ${esc(t?.name || "sin asignar")}"><small>${DAY_SHORT[k]}</small><i class="${t ? (isRest(t) ? "rest" : "has") : ""}"></i></button>`; }).join("")}</div>`;
}
export const bindWeekStrip = (root, fn) => $$("[data-wd]", root).forEach((b) => (b.onclick = () => fn(b.dataset.wd)));

/** Distribución semanal completa: qué se come y qué se entrena cada día */
export function weekTableHTML(diet, routine, today) {
  const of = (p, k) => p.tabs.find((t) => t.id === p.week[k]);
  const multi = diet.tabs.length > 1;
  return `<div class="pv-table">${DAYS_ORDER.map((k) => { const d = of(diet, k), r = of(routine, k); return `<div class="pv-tr ${k === today ? "today" : ""}"><b>${DAY_LABEL[k]}${k === today ? ` <small>hoy</small>` : ""}</b>
      <div>${r ? `<a href="#/app/rutina/${k}">${icon("dumbbell")}<span>${esc(r.name)}</span></a>` : routine.tabs.length ? `<span class="muted small">Sin entrenamiento asignado</span>` : ""}
      ${d ? `<a href="#/app/dieta/${k}">${icon("apple")}<span>${esc(multi ? d.name : "Plan diario")}</span></a>` : diet.tabs.length ? `<span class="muted small">Sin nutrición asignada</span>` : ""}</div></div>`; }).join("")}</div>`;
}
