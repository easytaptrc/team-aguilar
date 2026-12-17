// Revisión de un programa de entrenamiento antes de publicar: totales, semana completa y avisos.
// Lo usan la vista previa de la importación (plan-import.js) y el editor del cliente (plan-editor.js).
import { $$, esc, icon } from "./ui.js";
import { DAYS_ORDER, DAY_LABEL, exercisesOf, guideList, checkRoutine, daysOfTab, strip } from "./plan-model.js";
import { doseText } from "./exercise-line.js";

const n = (c, one, many = `${one}s`) => `${c} ${c === 1 ? one : many}`;
/** Totales del programa. Los descansos se cuentan por día; una sesión repetida en dos días cuenta una vez. */
export function routineStats(data) {
  const type = (k) => data.tabs.find((t) => t.id === data.week[k])?.type;
  return {
    exercises: data.tabs.reduce((s, t) => s + exercisesOf(t).length, 0),
    sessions: data.tabs.filter((t) => t.type === "entreno").length,
    cardio: data.tabs.filter((t) => t.cardio.trim()).length,
    rest: DAYS_ORDER.filter((k) => type(k) === "descanso").length,
    active: DAYS_ORDER.filter((k) => type(k) === "activo").length,
    guides: guideList(data).length,
  };
}
export function statsHTML(data) {
  const s = routineStats(data);
  return `<p class="pr-stats">${[n(s.sessions, "sesión", "sesiones"), n(s.exercises, "ejercicio"), s.rest && n(s.rest, "día de descanso total", "días de descanso total"), s.active && n(s.active, "día de descanso activo", "días de descanso activo"),
    s.cardio && `cardio en ${n(s.cardio, "sesión", "sesiones")}`, s.guides && n(s.guides, "apartado de indicaciones", "apartados de indicaciones")].filter(Boolean).map((x) => `<span>${x}</span>`).join("")}</p>`;
}

const exerciseHTML = (x, i, tab) => (x.heading ? `<li class="sub">${esc(x.name)}</li>` : `<li><button type="button" data-go="${esc(tab)}" data-item="${i}"><b>${esc(x.name || "Sin nombre")}</b>
    <span class="ex-chips">${doseText(x) ? `<i class="main">${esc(doseText(x))}</i>` : ""}${!x.sets.trim() ? `<i class="miss">faltan series</i>` : ""}${!x.reps.trim() ? `<i class="miss">faltan reps</i>` : ""}${x.rest ? `<i>Descanso ${esc(x.rest)}</i>` : ""}${x.tech ? `<i>${esc(x.tech)}</i>` : ""}</span>
    ${x.note ? `<small>${esc(x.note)}</small>` : ""}</button></li>`);
const textHTML = (title, text) => (text.trim() ? `<div class="pr-text"><b>${title}</b><p class="pre">${esc(text.trim())}</p></div>` : "");

/** La semana completa de lunes a domingo, con todo lo que detectó. Tocar un ejercicio o «Editar» lleva a corregirlo. */
export function overviewHTML(data) {
  const shown = new Map();
  const block = (title, t, warn) => {
    const c = t ? exercisesOf(t).length : 0, again = t && shown.get(t.id); if (t && !again) shown.set(t.id, title);
    const muscles = t?.muscles && strip(t.muscles).split(", ").some((m) => !strip(t.name).includes(m)) ? t.muscles : "";
    return `<section class="pr-day ${warn ? "warn" : ""}"><header><div class="grow"><small>${title}</small><h4>${t ? esc(t.name) : "Sin asignar"}</h4>${muscles ? `<small>${esc(muscles)}</small>` : ""}</div>
        ${t ? `<span class="muted small">${c ? n(c, "ejercicio") : ""}</span><button type="button" class="btn btn-ghost sm" data-go="${esc(t.id)}">${icon("edit")} Editar</button>` : ""}</header>
      ${!t ? "" : again ? `<p class="muted small">Misma sesión que ${again.toLowerCase()}.</p>` : `${t.items.length ? `<ol>${t.items.map((x, i) => exerciseHTML(x, i, t.id)).join("")}</ol>` : t.type === "entreno" ? `<p class="small txt-warn">No tiene ejercicios.</p>` : ""}${textHTML("Cardio", t.cardio)}${textHTML("Indicaciones de la sesión", t.notes)}`}</section>`;
  };
  const none = !DAYS_ORDER.some((k) => data.week[k]); // el texto no dice días: se muestran las sesiones, no siete tarjetas vacías
  return `<div class="pr-week">${none ? "" : DAYS_ORDER.map((k) => { const t = data.tabs.find((x) => x.id === data.week[k]); return block(DAY_LABEL[k], t, !t); }).join("")}
    ${data.tabs.filter((t) => !daysOfTab(data, t.id).length).map((t) => block("Sin día de la semana", t, true)).join("")}
    ${guideList(data).length ? `<section class="pr-day"><header><div class="grow"><small>Todo el programa</small><h4>Indicaciones generales</h4></div></header>${guideList(data).map((g) => textHTML(g.title, g.text)).join("")}</section>` : ""}</div>`;
}

/** Avisos actuales: lo que falta en el programa + lo que el lector no pudo asegurar */
export const allWarnings = (data, fromText = []) => [...fromText.filter((w) => (!w.tab || data.tabs.some((t) => t.id === w.tab)) && !(w.code === "order" && !data.tabs.some((t) => !daysOfTab(data, t.id).length))), ...checkRoutine(data)];
export function warningsHTML(list, { dismiss = false } = {}) {
  if (!list.length) return "";
  const order = list.some((w) => w.code === "order" || w.code === "noday");
  return `<details class="alert alert-warn pr-warn" ${list.length <= 6 ? "open" : ""}><summary><b>${n(list.length, "dato por revisar", "datos por revisar")}</b></summary>
    <ul>${list.map((w, i) => `<li>${w.tab ? `<button type="button" data-warn="${i}">${esc(w.text)}</button>` : esc(w.text)}</li>`).join("")}</ul>
    <div class="row gap-s wrap">${order ? `<button type="button" class="btn btn-ghost sm" data-inorder>Repartir en orden desde el lunes</button>` : ""}${dismiss ? `<button type="button" class="btn btn-ghost sm" data-okn>Ocultar avisos del texto</button>` : ""}</div></details>`;
}
/** go(tab, item, field) abre el editor en ese punto */
export function bindReview(root, list, go) {
  $$("[data-warn]", root).forEach((b) => (b.onclick = () => { const w = list[Number(b.dataset.warn)]; go(w.tab, w.item, w.field); }));
  $$("[data-go]", root).forEach((b) => (b.onclick = () => go(b.dataset.go, b.dataset.item === undefined ? undefined : Number(b.dataset.item))));
}
