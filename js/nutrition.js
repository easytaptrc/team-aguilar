// Diario de alimentación y macros del socio (compartido con el panel del coach)
import { db, doc, getDoc, getDocs, setDoc, addDoc, collection, onSnapshot, serverTimestamp } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, ymd, parseYmd, fmtDate, gymNow, DAYS, MONTHS } from "./ui.js";
import { tdee } from "./metrics.js";
import {
  BUILTIN, CATEGORIES, nutrientsFor, loadCoachFoods, loadMyFoods, clearMyFoods, searchFoods, parseMealText, lookupBarcode, scanBarcode, gramsFor, norm,
} from "./foods.js";
import { parseKcal, parseMacroText, dayKeyOf, normalizeDiet, normalizeRoutine, dietForDay } from "./plan-model.js";
import { sessionHTML, bindSession, notesHTML, weekTableHTML } from "./plan-view.js";
import { mealDone, plannedOption, dietTabForDay, dayIntake, planTabFor } from "./nutri-model.js";
import { completeMeal, undoMeal, chooseOption } from "./nutri-app.js";
export { parseKcal, parseMacroText };

export const MEALS = [["desayuno", "Desayuno"], ["colacion1", "Colación AM"], ["comida", "Comida"], ["colacion2", "Colación PM"], ["cena", "Cena"], ["extra", "Extras / snacks"]];
const MEAL_LABEL = Object.fromEntries(MEALS);
const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;
const num = (v) => { const n = Number(String(v ?? "").replace(/[^\d.]/g, "")); return Number.isFinite(n) && n > 0 ? n : null; };
export const todayKey = () => ymd(gymNow());
export const foodlogRef = (id, date) => doc(db, "members", id, "foodlog", date);
const uid = () => Math.random().toString(36).slice(2, 10);

/* ================= Metas ================= */
/** Metas del plan: primero las numéricas que pone el coach; si no, se leen del texto ("1,900 kcal", "P 150 g · C 190 g · G 55 g") */
export function parseTargets(diet) {
  if (!diet) return null;
  const t = diet.target || {};
  let kcal = num(t.kcal), p = num(t.p), c = num(t.c), f = num(t.f);
  if (!kcal && diet.calories) kcal = parseKcal(diet.calories);
  const m = parseMacroText(diet.macros);
  p ||= m.p; c ||= m.c; f ||= m.f;
  if (!kcal && p && c && f) kcal = Math.round(p * 4 + c * 4 + f * 9);
  if (!kcal || kcal < 500 || kcal > 10000) return null; // fuera de rango = texto mal leído, mejor sin meta
  return { kcal: Math.round(kcal), p: p || null, c: c || null, f: f || null, water: num(t.water) || null, fiber: num(t.fiber) || null, src: "coach" };
}

/** Ajuste según el objetivo del socio */
export function goalFactor(goal = "") {
  const g = norm(goal);
  if (/bajar|grasa|deficit/.test(g)) return 0.8;
  if (/ganar|masa|volumen/.test(g)) return 1.1;
  return 1;
}

/** Reparto de macros: proteína en g/kg, grasa en % de las calorías y el resto carbohidratos */
export function macroSplit({ kcal, weight, pPerKg = 2, fatPct = 25 }) {
  kcal = Math.round(kcal || 0);
  const p = Math.round((weight || 70) * pPerKg);
  const f = Math.round((kcal * fatPct) / 100 / 9);
  const c = Math.max(0, Math.round((kcal - p * 4 - f * 9) / 4));
  return { kcal, p, c, f };
}

/** Meta estimada con el perfil (cuando el coach aún no define una) */
export function estimateTargets(m, weight) {
  const T = tdee(m, weight);
  if (!T || !weight) return null;
  const k = goalFactor(m.goal);
  const kcal = Math.round((T * k) / 10) * 10;
  return { ...macroSplit({ kcal, weight, pPerKg: k === 1 ? 1.6 : 2, fatPct: 27 }), water: r1(weight * 0.035), src: "estimado" };
}

export function sumItems(items = []) {
  const t = { kcal: 0, p: 0, c: 0, f: 0 };
  items.forEach((i) => { t.kcal += Number(i.kcal) || 0; t.p += Number(i.p) || 0; t.c += Number(i.c) || 0; t.f += Number(i.f) || 0; });
  return { kcal: Math.round(t.kcal), p: r1(t.p), c: r1(t.c), f: r1(t.f) };
}

/** % de apego del día (100 = exacto). Se usa en el panel del coach. */
export function adherence(tot, tgt) {
  if (!tgt?.kcal || !tot?.kcal) return null;
  return Math.round((tot.kcal / tgt.kcal) * 100);
}
export function adherenceClass(pct) {
  if (pct == null) return "";
  if (pct >= 90 && pct <= 110) return "ok";
  if (pct >= 80 && pct <= 120) return "warn";
  return "err";
}

/* ================= Bloques visuales ================= */
export function ringHTML(tot, tgt, { size = 168, label = true } = {}) {
  const goal = tgt?.kcal || 0, val = tot.kcal || 0;
  const pct = goal ? val / goal : 0;
  const R = 70, C = 2 * Math.PI * R;
  const over = pct > 1.05;
  const left = goal - val;
  return `<div class="ring ${over ? "over" : ""}" style="--size:${size}px">
    <svg viewBox="0 0 168 168" aria-hidden="true">
      <circle cx="84" cy="84" r="${R}" class="ring-bg"/>
      <circle cx="84" cy="84" r="${R}" class="ring-fg" style="--dash:${(Math.min(pct, 1) * C).toFixed(1)};--c:${C.toFixed(1)}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}"/>
      ${pct > 1 ? `<circle cx="84" cy="84" r="${R}" class="ring-over" style="--dash:${(Math.min(pct - 1, 1) * C).toFixed(1)};--c:${C.toFixed(1)}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}"/>` : ""}
    </svg>
    ${label ? `<div class="ring-txt"><b>${goal ? Math.abs(left).toLocaleString("es-MX") : val.toLocaleString("es-MX")}</b><small>${goal ? (left >= 0 ? "kcal restantes" : "kcal de más") : "kcal hoy"}</small>
      ${goal ? `<span>${val.toLocaleString("es-MX")} / ${goal.toLocaleString("es-MX")}</span>` : ""}</div>` : ""}
  </div>`;
}

export function macroBarsHTML(tot, tgt) {
  const row = (k, l, cls) => {
    const v = tot[k] || 0, g = tgt?.[k] || 0;
    const pct = g ? Math.min(100, (v / g) * 100) : 0;
    return `<div class="mbar ${cls}"><div class="mbar-top"><b>${l}</b><span>${r1(v)}${g ? ` / ${g}` : ""} g</span></div>
      <div class="mbar-track"><i style="--w:${pct}%"></i></div>${g ? `<small>${v > g * 1.1 ? `${r1(v - g)} g de más` : `faltan ${r1(Math.max(0, g - v))} g`}</small>` : ""}</div>`;
  };
  return `<div class="mbars">${row("p", "Proteína", "mp")}${row("c", "Carbohidratos", "mc")}${row("f", "Grasa", "mf")}</div>`;
}

const itemLine = (i, editable) => `<div class="fitem" ${editable ? `data-item="${esc(i.id)}" role="button" tabindex="0"` : ""}>
  <div class="grow"><b>${esc(i.name)}</b><small>${esc(fmtQty(i))} · P ${r1(i.p)} · C ${r1(i.c)} · G ${r1(i.f)}</small></div>
  <span class="fkcal">${Math.round(i.kcal)}<small>kcal</small></span></div>`;
export const fmtQty = (i) => {
  const q = r1(i.qty);
  if (i.unit === "g" || i.unit === "ml") return `${q} ${i.unit}`;
  return `${q} ${i.unit || ""}${i.grams && i.unit !== "g" ? ` (${Math.round(i.grams)} g)` : ""}`.trim();
};

/** Lista de comidas de un día (lectura para el coach o edición para el socio) */
export function mealsHTML(items = [], { editable = false } = {}) {
  return MEALS.map(([k, l]) => {
    const list = items.filter((i) => (i.meal || "extra") === k);
    if (!editable && !list.length) return "";
    const t = sumItems(list);
    return `<div class="meal-block" data-meal="${k}">
      <div class="meal-head"><b>${l}</b><span class="muted small">${list.length ? `${t.kcal} kcal · P ${t.p} · C ${t.c} · G ${t.f}` : ""}</span>
        ${editable ? `<button type="button" class="icon-btn sm metal" data-add="${k}" aria-label="Agregar a ${l}">${icon("plus")}</button>` : ""}</div>
      ${list.map((i) => itemLine(i, editable)).join("") || (editable ? `<button type="button" class="meal-empty" data-add="${k}">${icon("plus")} Agregar alimento</button>` : "")}
    </div>`;
  }).join("") || `<p class="muted center pad">Sin alimentos registrados</p>`;
}

/** Barras de la semana con la meta marcada */
export function weekBarsHTML(days, tgt) {
  const tg = (d) => ("tgt" in d ? d.tgt : tgt); // meta de ese día (días altos/bajos/descanso) o la general
  const max = Math.max(...days.map((d) => Math.max(d.kcal || 0, tg(d)?.kcal || 0)), tgt?.kcal || 0, 1);
  return `<div class="wbars">${days.map((d) => {
    const t = tg(d), pct = adherence({ kcal: d.kcal }, t);
    return `<div class="wbar ${adherenceClass(pct)} ${d.today ? "today" : ""}" title="${esc(fmtDate(d.date))}: ${d.kcal || 0} kcal${t?.kcal ? ` de ${t.kcal}` : ""}">
      <div class="wbar-col"><i style="--h:${((d.kcal || 0) / max) * 100}%"></i>${t?.kcal ? `<em style="--t:${(t.kcal / max) * 100}%"></em>` : ""}</div>
      <span>${DAYS[parseYmd(d.date).getDay()].slice(0, 2)}</span></div>`;
  }).join("")}</div>`;
}

/* ================= Pantalla del socio ================= */
/** tgt = metas de hoy; tgtFor("AAAA-MM-DD") = metas del protocolo que toca ese día (cambian entre días altos, bajos, descanso…) */
export async function loadTargets(S) {
  const [dietSnap, progSnap, routSnap] = await Promise.all([
    getDoc(doc(db, "members", S.id, "plan", "diet")).catch(() => null),
    getDocs(collection(db, "members", S.id, "progress")).then((s) => s.docs.map((d) => d.data()).sort((a, b) => String(a.date).localeCompare(String(b.date)))).catch(() => []),
    getDoc(doc(db, "members", S.id, "plan", "routine")).catch(() => null),
  ]);
  const diet = dietSnap?.data() || null;
  // Protocolo de cada fecha: el que asignó el coach o, si no, el del tipo de sesión de entrenamiento de ese día (igual que «Mi día»)
  const nd = normalizeDiet(diet), nr = normalizeRoutine(routSnap?.data() || null);
  const tabFor = (date) => planTabFor(nd, nr, date);
  const weight = progSnap.filter((p) => p.weight).at(-1)?.weight || S.member.initWeight;
  const tgtFor = (date) => {
    const tgt = parseTargets(tabFor(date)) || estimateTargets(S.member, weight);
    if (tgt && !tgt.water && weight) tgt.water = r1(weight * 0.035);
    return tgt;
  };
  return { diet, tgt: tgtFor(todayKey()), tgtFor, tabFor, weight };
}

/** Desglose del consumo del día: comidas del plan + fuera del plan = total (dayIntake de nutri-model) */
export function intakeHTML(t) {
  if (!t.plan.n && !t.extra.kcal) return `<p class="small muted center reveal in">Aún no hay nada registrado este día. Las comidas que marques como completadas en «Mi día» se suman aquí solas.</p>`;
  const k = (v) => Math.round(Number(v) || 0).toLocaleString("es-MX"), ge = t.partial ? "≥ " : "";
  return `<div class="card intake reveal in" aria-label="Consumo del día">
    <div class="intake-row"><span>Del plan<small>${t.plan.n} comida${t.plan.n === 1 ? "" : "s"} completada${t.plan.n === 1 ? "" : "s"}</small></span><b>${ge}${k(t.plan.kcal)} kcal</b></div>
    <div class="intake-row"><span>Fuera del plan<small>lo que registras aquí</small></span><b>+ ${k(t.extra.kcal)} kcal</b></div>
    <div class="intake-row total"><span>Total del día</span><b>${ge}${k(t.kcal)} kcal</b></div>
    ${t.partial ? `<p class="tiny muted">Alguna comida del plan no tiene calorías especificadas: el total es «al menos».</p>` : ""}</div>`;
}

/** Tarjeta compacta para el inicio del socio */
export async function mountTodayCard(box, S) {
  try {
    const [{ tgt, tabFor }, snap] = await Promise.all([loadTargets(S), getDoc(foodlogRef(S.id, todayKey()))]);
    const log = snap.data() || {};
    // Comidas del plan completadas + lo registrado fuera del plan
    const tot = dayIntake(log, tabFor(todayKey())?.meals, sumItems(log.items));
    box.innerHTML = `<div class="row between"><h3 class="h3">Mis macros de hoy</h3><a href="#/app/macros" class="link small">Abrir</a></div>
      <div class="today-macros">${ringHTML(tot, tgt, { size: 128 })}${macroBarsHTML(tot, tgt)}</div>
      <a href="#/app/macros" class="btn btn-metal w100 mt-s">${icon("plus")} Registrar lo que comí</a>`;
  } catch (e) { console.warn(e); box.remove(); }
}

/* ================= «Hoy»: comidas del plan marcadas como hechas ================= */
// foodlog/{día}.meals = { idComida: registro con la opción y sus valores } y done = { idComida: true } (ver nutri-model.js).
// Días registrados con la versión anterior: done = { "<índice>": true }. mealsTotal = comidas del plan ese día.
// El % del día = marcadas / mealsTotal. Semana = promedio de 7 días (día sin registro = 0 %).

/** Comidas del plan con su índice original (las vacías no cuentan) */
export function planMeals(diet) {
  return (Array.isArray(diet?.meals) ? diet.meals : []).map((m, i) => ({
    i, id: m?.id || `m${i}`, meal: m, name: String(m?.name || "").trim(), text: String(m?.text || "").trim(),
  })).filter((m) => m.name || m.text || m.meal?.options?.length).map((m) => ({ ...m, name: m.name || `Comida ${m.i + 1}` }));
}
/** ¿La comida de la lista está hecha? (registros nuevos por id y anteriores por posición) */
const isDone = (log, m) => (m.meal?.options ? mealDone(log, m.meal, m.i) : log?.done?.[String(m.i)] === true);
/** Índices marcados como hechos */
export const doneKeys = (log) => Object.entries(log?.done || {}).filter(([, v]) => v === true).map(([k]) => k);
/** Total de comidas del día: hoy manda el plan actual; días pasados usan el total guardado ese día */
export const mealsTotalFor = (log, planTotal, isToday) => (isToday ? planTotal || Number(log?.mealsTotal) || 0 : Number(log?.mealsTotal) || planTotal || 0);
/** % de cumplimiento de un día (0–100). Sin registro o sin comidas = 0 */
export function dayCompliance(log, total) {
  if (!log || !total) return 0;
  return Math.min(100, Math.round((doneKeys(log).length / total) * 100));
}
/** Promedio de los 7 días. Sin marcar = 0 %; null = día sin protocolo asignado, no cuenta */
export const weekCompliance = (pcts) => { const l = pcts.slice(0, 7).filter((p) => p !== null); return l.length ? Math.round(l.reduce((a, b) => a + (Number(b) || 0), 0) / l.length) : 0; };
/** Comidas del protocolo que toca en una fecha */
export const mealsOn = (diet, date, routine) => planMeals(routine !== undefined ? planTabFor(normalizeDiet(diet), normalizeRoutine(routine), date) : dietForDay(diet, dayKeyOf(date)));
/** % de una fecha, o null si ese día no tenía comidas que cumplir */
export const compliancePct = (diet, date, log, isToday, routine) => { const t = mealsTotalFor(log, mealsOn(diet, date, routine).length, isToday); return t ? dayCompliance(log, t) : null; };
export const complianceClass = (pct) => (pct >= 80 ? "ok" : pct >= 50 ? "warn" : pct > 0 ? "err" : "");
/** Las 7 claves AAAA-MM-DD que terminan en endKey */
export const weekKeys = (endKey) => Array.from({ length: 7 }, (_, i) => { const d = parseYmd(endKey); d.setDate(d.getDate() - (6 - i)); return ymd(d); });

/** Anillo de porcentaje (mismo estilo que el de calorías) */
export function pctRingHTML(pct, { size = 128, sub = "hoy" } = {}) {
  const R = 70, C = 2 * Math.PI * R, p = Math.max(0, Math.min(100, Number(pct) || 0)) / 100;
  return `<div class="ring pct-ring" style="--size:${size}px">
    <svg viewBox="0 0 168 168" aria-hidden="true"><circle cx="84" cy="84" r="${R}" class="ring-bg"/>
      <circle cx="84" cy="84" r="${R}" class="ring-fg" style="--dash:${(p * C).toFixed(1)};--c:${C.toFixed(1)}" stroke-dasharray="${C.toFixed(1)}" stroke-dashoffset="${C.toFixed(1)}"/></svg>
    <div class="ring-txt"><b>${Math.round(p * 100)}%</b><small>${esc(sub)}</small></div></div>`;
}

/** ¿Hay que crear `items` vacío al escribir este día? (las reglas exigen la lista). Solo si el servidor
 *  confirmó que el día no la tiene: así nunca se borran alimentos registrados en otro dispositivo. */
export const needsItems = (snap) => !snap.metadata.fromCache && !(snap.exists() && Array.isArray(snap.data().items));
/** Escribe en el diario sin pisar lo demás (mergeFields: cada campo listado se reemplaza completo) */
export async function writeFoodlog(id, date, patch, { addItems = false } = {}) {
  const data = { date, ...patch, updatedAt: serverTimestamp() };
  if (addItems) data.items = [];
  // mergeFields reemplaza completo cada campo listado (así `done` pierde las comidas desmarcadas)
  await setDoc(foodlogRef(id, date), data, { mergeFields: Object.keys(data) });
}

const dayLabel = (k) => {
  const t = todayKey(), d = parseYmd(k);
  if (k === t) return "Hoy";
  const y = parseYmd(t); y.setDate(y.getDate() - 1);
  return k === ymd(y) ? "Ayer" : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
};

/** Lee los días de la semana que faltan en la caché (una sola vez cada uno) */
async function fillWeek(id, keys, cache, noItems = new Set()) {
  await Promise.all(keys.filter((k) => !cache.has(k)).map((k) =>
    getDoc(foodlogRef(id, k)).then((s) => {
      cache.set(k, s.exists() ? s.data() : null);
      if (needsItems(s)) noItems.add(k);
    }).catch(() => cache.set(k, null))));
}

/** Pantalla «Hoy»: checklist de las comidas del plan, % del día y de la semana, agua y comentario del coach.
 *  Devuelve una función para dejar de escuchar. waHTML = botón de WhatsApp para el estado vacío. */
export async function mountHoy(el, S, back, startDate, { waHTML = "" } = {}) {
  const t0 = todayKey();
  const st = { date: /^\d{4}-\d{2}-\d{2}$/.test(startDate || "") && startDate <= t0 ? startDate : t0, log: null, unsub: null, wk: new Map(), open: new Set() };
  el.innerHTML = `${back}
    <div class="date-nav reveal"><button type="button" class="icon-btn sm" data-prev aria-label="Día anterior">${icon("back")}</button>
      <label class="date-lbl"><b data-dlabel>Hoy</b><input type="date" data-dpick max="${t0}" aria-label="Elegir día"></label>
      <button type="button" class="icon-btn sm" data-next aria-label="Día siguiente">${icon("chevron")}</button></div>
    <div data-hoy-body><div class="center pad"><span class="spinner"></span></div></div>`;
  const body = $("[data-hoy-body]", el);
  const [tg, routSnap] = await Promise.all([loadTargets(S).catch(() => ({ diet: null, tgt: null, tgtFor: () => null })), getDoc(doc(db, "members", S.id, "plan", "routine")).catch(() => null)]);
  if (!body.isConnected) return () => {};
  const diet = tg.diet, dietN = normalizeDiet(diet), routN = normalizeRoutine(routSnap?.data?.());
  // Lo que toca según el día de la semana de la fecha elegida
  let proto = null, session = null, meals = [], waterGoal = 2500;
  const pickDay = () => {
    const k = dayKeyOf(st.date);
    proto = dietTabForDay(dietN, routN, k).tab;
    session = routN.tabs.find((t) => t.id === routN.week[k]) || null;
    meals = planMeals(proto); st.open.clear();
    waterGoal = Math.round((tg.tgtFor(st.date)?.water || 2.5) * 1000);
  };

  const isToday = () => st.date === todayKey();
  const total = () => mealsTotalFor(st.log, meals.length, isToday());

  const save = async (patch) => {
    const prev = st.log;
    st.log = { ...(st.log || { date: st.date }), ...patch };
    draw();
    const addItems = st.needItems; st.needItems = false;
    try { await writeFoodlog(S.id, st.date, patch, { addItems }); }
    catch (e) {
      console.error(e);
      toast(e.code === "permission-denied" ? "No se pudo guardar (permiso denegado)" : "Sin conexión: se guardará al reconectar", "err");
      if (e.code === "permission-denied") { st.log = prev; st.needItems ||= addItems; draw(); }
    }
  };
  const toggle = async (i) => {
    const m = meals.find((x) => String(x.i) === String(i)); if (!m) return;
    const fail = (e) => { console.error(e); toast(e.code === "permission-denied" ? "No se pudo guardar (permiso denegado)" : "No se pudo guardar. Revisa tu conexión.", "err"); };
    const all = proto.meals;
    if (isDone(st.log, m)) { undoMeal(S.id, st.date, { meals: all, meal: m.meal, log: st.log, index: m.i }).catch(fail); return; }
    const opt = plannedOption(m.meal, st.log?.sel) || (await chooseOption(m.meal)); if (!opt) return;
    completeMeal(S.id, st.date, { tab: proto, meals: all, meal: m.meal, option: opt, version: diet?.version, log: st.log }).catch(fail);
  };

  const listen = () => {
    st.unsub?.();
    body.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
    $("[data-dlabel]", el).textContent = dayLabel(st.date);
    $("[data-dpick]", el).value = st.date;
    $("[data-next]", el).disabled = st.date >= todayKey();
    st.log = null; st.ready = false; pickDay();
    st.unsub = onSnapshot(foodlogRef(S.id, st.date), (snap) => {
      st.log = snap.exists() ? snap.data() : null;
      st.needItems = needsItems(snap);
      st.wk.set(st.date, st.log);
      st.ready = true;
      draw();
    }, (e) => { console.warn(e); st.ready = true; draw(); });
  };
  const go = (k) => { if (!k || k > todayKey()) return; st.date = k; history.replaceState(null, "", `#/app/hoy${k === todayKey() ? "" : "/" + k}`); listen(); };
  const shift = (n) => { const d = parseYmd(st.date); d.setDate(d.getDate() + n); go(ymd(d)); };
  $("[data-prev]", el).onclick = () => shift(-1);
  $("[data-next]", el).onclick = () => shift(1);
  $("[data-dpick]", el).onchange = (e) => go(e.target.value);

  function draw() {
    if (!st.ready || !body.isConnected) return;
    const log = st.log || {};
    const tot = total(), pct = dayCompliance(st.log, tot);
    const done = new Set(meals.filter((m) => isDone(log, m)).map((m) => String(m.i)));
    const water = Number(log.water) || 0;
    const glasses = Math.max(6, Math.min(16, Math.ceil(waterGoal / 250)));
    const firstLine = (s) => s.split("\n").find((l) => l.trim()) || "";
    body.innerHTML = `${meals.length ? `
      <div class="card hoy-hero reveal in">
        ${pctRingHTML(pct, { size: 112, sub: isToday() ? "hoy" : "del día" })}
        <div class="grow">${dietN.tabs.length > 1 ? `<small class="pv-proto">${esc(proto.name)}</small>` : ""}<b class="hoy-count">${done.size > tot ? tot : done.size} de ${tot} comidas</b>
          <small class="muted">${pct >= 100 ? "¡Día completo!" : isToday() ? "Toca cada comida cuando la hagas." : "Puedes corregir días pasados."}</small>
          <div class="hoy-week-line" data-wline><small class="muted">Semana: …</small></div></div>
      </div>
      ${log.coachNote ? `<div class="card coach-note reveal in">${icon("chat")}<div><b>Comentario de tu coach</b><p class="pre">${esc(log.coachNote)}</p></div></div>` : ""}
      <div class="card reveal in hoy-list">${meals.map((m) => `
        <div class="hoy-meal ${done.has(String(m.i)) ? "on" : ""}">
          <button type="button" class="hoy-check" data-toggle="${m.i}" aria-pressed="${done.has(String(m.i))}" aria-label="${done.has(String(m.i)) ? "Desmarcar" : "Marcar"} ${esc(m.name)}">${icon("check")}</button>
          <details ${st.open.has(m.i) ? "open" : ""} data-det="${m.i}"><summary><b>${esc(m.name)}</b>${eatenName(log, m) ? `<small>${icon("check")} ${esc(eatenName(log, m))}</small>` : m.meal?.options?.length > 1 ? `<small>${m.meal.options.length} opciones · <a class="link" href="#/app/dieta/${st.date}">ver menú</a></small>` : m.text ? `<small>${esc(firstLine(m.text))}</small>` : ""}</summary>
            ${m.text ? `<p class="pre small">${esc(m.text)}</p>` : ""}</details>
        </div>`).join("")}${notesHTML("Indicaciones de tu coach", [proto.notes, dietN.notes].filter((x) => x.trim()).join("\n"))}</div>`
      : dietN.tabs.length ? `<div class="card center reveal in"><p class="muted">${proto ? "Este día no tiene comidas para marcar." : "Tu coach no asignó nutrición para este día."}</p>${proto ? notesHTML(proto.name, proto.notes) : ""}<a class="btn btn-ghost w100 mt-s" href="#/app/dieta">${icon("apple")} Ver mi plan completo</a></div>`
      : `<div class="card center reveal in"><p class="muted">${diet?.pdf ? "Tu dieta está en PDF: revísala en «Dieta». Cuando tu coach cargue tus comidas aquí podrás marcarlas." : "Tu coach aún no carga las comidas de tu plan."}</p>
          ${diet?.pdf ? `<a class="btn btn-ghost w100 mt-s" href="#/app/dieta">${icon("apple")} Ver mi dieta</a>` : ""}<div class="mt-s">${waHTML}</div></div>`}
      ${routN.tabs.length ? `<div class="card reveal in"><div class="row between wrap gap-s"><h3 class="h3">${icon("dumbbell")} ${esc(session?.name || "Entrenamiento")}</h3><a href="#/app/rutina/${dayKeyOf(st.date)}" class="link small">Ver rutina</a></div>
        ${sessionHTML(session)}</div>` : ""}
      <a href="#/app/macros/${st.date}" class="card link-card accent reveal in">${icon("flame")}<span class="grow"><b>¿Comiste algo fuera del plan?</b><small>Regístralo en el contador de macros</small></span>${icon("chevron")}</a>
      <div class="card water reveal in"><div class="row between"><h3 class="h3">${icon("drop")} Agua</h3><b>${(water / 1000).toFixed(2).replace(/\.?0+$/, "")} / ${(waterGoal / 1000).toFixed(1)} L</b></div>
        <div class="glasses">${Array.from({ length: glasses }, (_, i) => `<button type="button" class="glass ${(i + 1) * 250 <= water ? "on" : ""}" data-g="${i + 1}" aria-label="${(i + 1) * 250} ml">${icon("drop")}</button>`).join("")}</div>
        <p class="tiny muted">Cada vaso = 250 ml. Toca para marcar.</p></div>
      ${dietN.tabs.length ? `<div class="card reveal in" data-week><h3 class="h3">Últimos 7 días</h3><div class="center pad"><span class="spinner"></span></div></div>` : ""}
      ${dietN.tabs.length > 1 || routN.tabs.length ? `<div class="card reveal in"><h3 class="h3">Mi semana</h3>${weekTableHTML(dietN, routN, dayKeyOf(todayKey()))}</div>` : ""}`;
    bindSession(body, isToday() ? S.id : "", st.date);
    $$("[data-toggle]", body).forEach((b) => (b.onclick = () => toggle(b.dataset.toggle)));
    $$("[data-det]", body).forEach((d) => (d.ontoggle = () => { const i = Number(d.dataset.det); d.open ? st.open.add(i) : st.open.delete(i); }));
    $$("[data-g]", body).forEach((b) => (b.onclick = () => { const v = Number(b.dataset.g) * 250; save({ water: v === water ? v - 250 : v }); }));
    if (dietN.tabs.length) drawWeek();
  }

  function eatenName(log, m) { const r = log?.meals?.[m.id]; return r ? r.n : ""; }
  async function drawWeek() {
    const keys = weekKeys(st.date);
    await fillWeek(S.id, keys, st.wk);
    const box = $("[data-week]", body), line = $("[data-wline]", body);
    if (!box?.isConnected) return;
    const tk = todayKey();
    const pcts = keys.map((k) => compliancePct(diet, k, k === st.date ? st.log : st.wk.get(k), k === tk, routSnap?.data?.() || null));
    const avg = weekCompliance(pcts);
    if (line) line.innerHTML = `<small class="muted">Semana</small> <b>${avg}%</b><span class="hoy-bar"><i style="--w:${avg}%"></i></span>`;
    box.innerHTML = `<div class="row between"><h3 class="h3">Últimos 7 días</h3><span class="chip-mini ${complianceClass(avg)}">${avg}% semanal</span></div>
      <div class="wbars sm">${keys.map((k, i) => `<button type="button" class="wbar ${complianceClass(pcts[i])} ${k === st.date ? "today" : ""}" data-day="${k}" title="${esc(fmtDate(k))}: ${pcts[i] ?? "sin plan"}${pcts[i] === null ? "" : "%"}" aria-label="${esc(fmtDate(k))}: ${pcts[i] === null ? "sin plan asignado" : pcts[i] + "%"}">
        <div class="wbar-col"><i style="--h:${pcts[i] ?? 0}%"></i></div><span>${DAYS[parseYmd(k).getDay()].slice(0, 2)}</span></button>`).join("")}</div>
      <p class="tiny muted mt-s">Los días sin marcar cuentan 0 %. Toca un día para verlo.</p>`;
    $$("[data-day]", box).forEach((b) => (b.onclick = () => { if (b.dataset.day !== st.date) go(b.dataset.day); }));
  }

  listen();
  return () => st.unsub?.();
}

/** Tarjeta compacta de «Hoy» para el inicio: % del día, semana y la siguiente comida por marcar */
export async function mountHoyCard(box, S) {
  try {
    const t = todayKey(), keys = weekKeys(t), cache = new Map(), noItems = new Set();
    const [dietSnap, routSnap] = await Promise.all([...["diet", "routine"].map((k) => getDoc(doc(db, "members", S.id, "plan", k)).catch(() => null)), fillWeek(S.id, keys, cache, noItems)]);
    if (!box.isConnected) return;
    const diet = dietSnap?.data?.() || null, dietN = normalizeDiet(diet), routN = normalizeRoutine(routSnap?.data?.()), dk = dayKeyOf(t);
    const proto = dietTabForDay(dietN, routN, dk).tab, session = routN.tabs.find((x) => x.id === routN.week[dk]);
    const meals = planMeals(proto);
    const toca = `<div class="pv-today">${dietN.tabs.length > 1 ? `<a href="#/app/dieta">${icon("apple")}<span><small>Nutrición</small><b>${esc(proto?.name || "Sin asignar")}</b></span></a>` : ""}${routN.tabs.length ? `<a href="#/app/rutina">${icon("dumbbell")}<span><small>Entrenamiento</small><b>${esc(session?.name || "Sin asignar")}</b></span></a>` : ""}</div>`;
    const draw = () => {
      const log = cache.get(t);
      const tot = mealsTotalFor(log, meals.length, true), pct = dayCompliance(log, tot);
      const done = new Set(meals.filter((m) => isDone(log, m)).map((m) => String(m.i)));
      const next = meals.find((m) => !done.has(String(m.i)));
      const week = weekCompliance(keys.map((k) => compliancePct(diet, k, cache.get(k), k === t, routSnap?.data?.() || null)));
      box.innerHTML = `<div class="row between"><h3 class="h3">Hoy</h3><a href="#/app/hoy" class="link small">Abrir</a></div>
        ${toca}
        ${meals.length ? `<div class="hoy-hero">${pctRingHTML(pct, { size: 92 })}
          <div class="grow"><b class="hoy-count">${Math.min(done.size, tot)} de ${tot} comidas</b>
            <div class="hoy-week-line"><small class="muted">Semana</small> <b>${week}%</b><span class="hoy-bar"><i style="--w:${week}%"></i></span></div></div></div>
          ${next ? `<div class="hoy-next"><span class="grow"><small class="muted">Siguiente</small><b>${esc(next.name)}</b></span>
            <button type="button" class="btn btn-metal" data-mark="${next.i}">${icon("check")} Hecha</button></div>` : `<p class="small center mt-s">${icon("check")} ¡Completaste todas tus comidas de hoy!</p>`}`
        : dietN.tabs.length ? `<p class="muted small">Hoy no tienes comidas asignadas.</p>` : `<p class="muted small">Cuando tu coach cargue las comidas de tu plan podrás marcarlas aquí.</p>`}`;
      $("[data-mark]", box)?.addEventListener("click", async (e) => {
        const i = e.currentTarget.dataset.mark, prev = cache.get(t), m = meals.find((x) => String(x.i) === i);
        const opt = plannedOption(m.meal, prev?.sel) || (await chooseOption(m.meal)); if (!opt) return;
        cache.set(t, { ...(prev || { date: t }), meals: { ...(prev?.meals || {}), [m.id]: { o: opt.id, n: opt.name || m.name } }, done: { ...(prev?.done || {}), [m.id]: true } });
        draw();
        completeMeal(S.id, t, { tab: proto, meals: proto.meals, meal: m.meal, option: opt, version: diet?.version, log: prev })
          .catch((err) => { console.error(err); cache.set(t, prev); draw(); toast("No se pudo guardar", "err"); });
      });
    };
    draw();
  } catch (e) { console.warn(e); box.remove(); }
}

const RECENT_KEY = (id) => `ta_recent_${id}`;
const getRecent = (id) => { try { return JSON.parse(localStorage.getItem(RECENT_KEY(id)) || "[]"); } catch { return []; } };
const pushRecent = (id, food, grams, unit, qty) => {
  try {
    const list = getRecent(id).filter((x) => x.food.name !== food.name);
    list.unshift({ food: { ...food, id: food.id || `r:${norm(food.name)}` }, grams, unit, qty });
    localStorage.setItem(RECENT_KEY(id), JSON.stringify(list.slice(0, 24)));
  } catch {}
};

export async function mountMacros(el, S, back, startDate) {
  const st = { date: /^\d{4}-\d{2}-\d{2}$/.test(startDate || "") && startDate <= todayKey() ? startDate : todayKey(), log: { items: [], water: 0 }, unsub: null, tgt: null, weight: null, pool: [...BUILTIN] };
  el.innerHTML = `${back}
    <div class="date-nav reveal"><button type="button" class="icon-btn sm" data-prev aria-label="Día anterior">${icon("back")}</button>
      <label class="date-lbl"><b data-dlabel>Hoy</b><input type="date" data-dpick max="${todayKey()}"></label>
      <button type="button" class="icon-btn sm" data-next aria-label="Día siguiente">${icon("chevron")}</button></div>
    <div data-macro-body><div class="center pad"><span class="spinner"></span></div></div>`;
  const body = $("[data-macro-body]", el);
  const loaded = await loadTargets(S);
  // Si mientras cargaba el socio cambió de pantalla, esta instancia no se activa (evita escuchas duplicadas)
  if (!body.isConnected) return () => {};
  st.tgt = loaded.tgtFor(st.date); st.tgtFor = loaded.tgtFor; st.tabFor = loaded.tabFor; st.weight = loaded.weight; st.diet = loaded.diet;
  Promise.all([loadCoachFoods(), loadMyFoods(S.id)]).then(([c, m]) => { st.pool = [...m, ...c, ...BUILTIN]; });

  const save = async (patch) => {
    st.log = { ...st.log, ...patch };
    draw();
    try {
      await setDoc(foodlogRef(S.id, st.date), { date: st.date, items: st.log.items || [], water: st.log.water || 0, note: st.log.note || "", updatedAt: serverTimestamp() }, { merge: true });
    } catch (e) { console.error(e); toast(e.code === "permission-denied" ? "No tienes permiso para guardar (revisa las reglas)" : "Sin conexión: se guardará al reconectar", "err"); }
  };
  const addItems = (items) => save({ items: [...(st.log.items || []), ...items] });

  const listen = () => {
    st.unsub?.();
    body.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
    const d = parseYmd(st.date), t = todayKey();
    st.tgt = st.tgtFor(st.date);
    $("[data-dlabel]", el).textContent = st.date === t ? "Hoy" : st.date === ymd(new Date(parseYmd(t).getTime() - 864e5)) ? "Ayer" : `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`;
    $("[data-dpick]", el).value = st.date;
    $("[data-next]", el).disabled = st.date >= t;
    st.unsub = onSnapshot(foodlogRef(S.id, st.date), (snap) => {
      // Mientras se escribe la nota no se redibuja
      const data = snap.data() || { items: [], water: 0 };
      st.log = { ...data, items: data.items || [] };
      st.wk?.set(st.date, st.log); // la gráfica de 7 días no se queda con lo de antes al volver de otro día
      if (document.activeElement?.matches?.("[data-note]")) return;
      draw();
    }, (e) => { console.warn(e); draw(); });
  };
  const shift = (n) => { const d = parseYmd(st.date); d.setDate(d.getDate() + n); const k = ymd(d); if (k > todayKey()) return; st.date = k; listen(); };
  $("[data-prev]", el).onclick = () => shift(-1);
  $("[data-next]", el).onclick = () => shift(1);
  $("[data-dpick]", el).onchange = (e) => { if (e.target.value && e.target.value <= todayKey()) { st.date = e.target.value; listen(); } };

  function draw() {
    const items = st.log.items || [];
    // Total del día = comidas del plan marcadas como completadas + lo de fuera del plan (no empieza en cero)
    const tot = dayIntake(st.log, st.tabFor(st.date)?.meals, sumItems(items)), tgt = st.tgt;
    const water = Number(st.log.water) || 0, wGoal = Math.round((tgt?.water || 2.5) * 1000);
    const glasses = Math.max(6, Math.min(16, Math.ceil(wGoal / 250)));
    body.innerHTML = `
      <div class="card macro-hero reveal in">
        ${ringHTML(tot, tgt)}
        <div class="macro-side">${macroBarsHTML(tot, tgt)}
          ${tgt ? `<p class="tiny muted">${tgt.src === "coach" ? "Metas de tu plan" : "Meta estimada con tu perfil · tu coach puede ajustarla"}</p>` : `<p class="small muted">Tu coach aún no define tus metas de calorías. Puedes registrar igual lo que comes.</p>`}
        </div>
      </div>
      ${intakeHTML(tot)}
      ${st.log.coachNote ? `<div class="card coach-note reveal in">${icon("chat")}<div><b>Comentario de tu coach</b><p class="pre">${esc(st.log.coachNote)}</p></div></div>` : ""}
      <div class="quick-add reveal in">
        <button type="button" class="qa" data-qa="text">${icon("edit")}<span>Escribir lo que comí</span></button>
        <button type="button" class="qa" data-qa="scan">${icon("barcode")}<span>Escanear</span></button>
        <button type="button" class="qa" data-qa="search">${icon("search")}<span>Buscar</span></button>
        <button type="button" class="qa" data-qa="copy">${icon("copy")}<span>Copiar ayer</span></button>
      </div>
      <div class="card reveal in"><div class="meals">${mealsHTML(items, { editable: true })}</div></div>
      ${suggestHTML(tot, tgt)}
      <div class="card water reveal in"><div class="row between"><h3 class="h3">${icon("drop")} Agua</h3><b>${(water / 1000).toFixed(2).replace(/\.?0+$/, "")} / ${(wGoal / 1000).toFixed(1)} L</b></div>
        <div class="glasses">${Array.from({ length: glasses }, (_, i) => `<button type="button" class="glass ${(i + 1) * 250 <= water ? "on" : ""}" data-g="${i + 1}" aria-label="${(i + 1) * 250} ml">${icon("drop")}</button>`).join("")}</div>
        <p class="tiny muted">Cada vaso = 250 ml. Toca para marcar.</p></div>
      <div class="card reveal in"><h3 class="h3">Notas del día</h3>
        <textarea class="inp" rows="2" data-note maxlength="500" placeholder="¿Cómo te sentiste? ¿Comiste fuera? Tu coach lo verá.">${esc(st.log.note || "")}</textarea></div>
      <div class="card reveal in" data-week><h3 class="h3">Últimos 7 días</h3><div class="center pad"><span class="spinner"></span></div></div>`;
    $$("[data-add]", body).forEach((b) => (b.onclick = () => addDialog(b.dataset.add, "search")));
    $$("[data-item]", body).forEach((b) => (b.onclick = () => editItem(b.dataset.item)));
    $$("[data-qa]", body).forEach((b) => (b.onclick = () => {
      const k = b.dataset.qa;
      if (k === "copy") return copyPrev();
      addDialog(guessMeal(), k);
    }));
    $$("[data-g]", body).forEach((b) => (b.onclick = () => { const v = Number(b.dataset.g) * 250; save({ water: v === water ? v - 250 : v }); }));
    $("[data-note]", body).onchange = (e) => save({ note: e.target.value.trim().slice(0, 500) });
    $$("[data-sug]", body).forEach((b) => (b.onclick = () => {
      const s = st.sug[Number(b.dataset.sug)];
      addItems([makeItem(s.food, s.qty, s.unit, s.grams, guessMeal())]); toast(`${s.food.name} agregado`);
    }));
    drawWeek();
  }

  // Comida probable según la hora
  const guessMeal = () => {
    if (st.date !== todayKey()) return "comida";
    const h = gymNow().getHours();
    return h < 11 ? "desayuno" : h < 13 ? "colacion1" : h < 17 ? "comida" : h < 19 ? "colacion2" : h < 23 ? "cena" : "extra";
  };

  function suggestHTML(tot, tgt) {
    st.sug = [];
    if (!tgt?.kcal || st.date !== todayKey()) return "";
    const left = tgt.kcal - tot.kcal;
    if (left < 120) return "";
    const need = { p: tgt.p ? Math.max(0, tgt.p - tot.p) / tgt.p : 0, c: tgt.c ? Math.max(0, tgt.c - tot.c) / tgt.c : 0, f: tgt.f ? Math.max(0, tgt.f - tot.f) / tgt.f : 0 };
    const focus = Object.entries(need).sort((a, b) => b[1] - a[1])[0][0];
    const label = { p: "proteína", c: "carbohidratos", f: "grasas saludables" }[focus];
    const okCats = new Set(["Proteína", "Lácteo", "Cereal", "Leguminosa", "Fruta", "Verdura", "Grasa"]);
    const cands = st.pool.filter((f) => okCats.has(f.cat) && f.kcal > 20 && !/frit|empaniz|tocino|chorizo|mayonesa|azucar|cola/i.test(norm(f.name)));
    const score = (f) => (f[focus] * { p: 4, c: 4, f: 9 }[focus]) / Math.max(f.kcal, 1);
    const seen = new Set();
    for (const f of cands.sort((a, b) => score(b) - score(a))) {
      if (seen.has(f.cat) || st.sug.length >= 4) continue;
      const por = f.portions?.[0];
      let grams = por ? por.g : 100, qty = 1, unit = por ? por.n : "g";
      const kc = (f.kcal * grams) / 100;
      if (kc > left * 0.6) { const k = (left * 0.5) / kc; if (por) { qty = Math.max(0.5, Math.round(k * 2) / 2); grams = por.g * qty; } else { grams = Math.round((grams * k) / 10) * 10; qty = grams; } }
      if ((f.kcal * grams) / 100 > left) continue;
      // Que la porción aporte una cantidad útil del macro que falta
      if (nutrientsFor(f, grams)[focus] < { p: 12, c: 18, f: 7 }[focus]) continue;
      if (!por) { unit = "g"; qty = grams; }
      seen.add(f.cat);
      st.sug.push({ food: f, grams, qty, unit });
    }
    if (!st.sug.length) return "";
    return `<div class="card suggest reveal in"><h3 class="h3">${icon("bulb")} Te quedan ${left} kcal · prioriza ${label}</h3>
      <div class="sug-list">${st.sug.map((s, i) => { const n = nutrientsFor(s.food, s.grams); return `<button type="button" class="sug" data-sug="${i}">
        <b>${esc(s.food.name)}</b><small>${esc(fmtQty({ qty: s.qty, unit: s.unit, grams: s.grams }))} · ${n.kcal} kcal · P ${n.p}</small>${icon("plus")}</button>`; }).join("")}</div>
      <p class="tiny muted">Ideas que encajan en lo que te falta. Sigue siempre las indicaciones de tu plan.</p></div>`;
  }

  async function drawWeek() {
    const box = $("[data-week]", body); if (!box) return;
    const end = parseYmd(st.date);
    const keys = Array.from({ length: 7 }, (_, i) => { const d = new Date(end); d.setDate(d.getDate() - (6 - i)); return ymd(d); });
    // Los otros 6 días se leen una sola vez (antes se volvían a leer en cada toque: agua, alimentos…)
    st.wk ||= new Map();
    await Promise.all(keys.filter((k) => k !== st.date && !st.wk.has(k)).map((k) =>
      getDoc(foodlogRef(S.id, k)).then((s) => st.wk.set(k, s.data() || {})).catch(() => {})));
    if (!box.isConnected) return;
    const dayTot = (k, log) => dayIntake(log, st.tabFor(k)?.meals, sumItems(log?.items));
    const days = keys.map((k) => ({ date: k, today: k === st.date, tgt: st.tgtFor(k), ...dayTot(k, k === st.date ? st.log : st.wk.get(k)) }));
    const logged = days.filter((d) => d.kcal > 0);
    const avg = logged.length ? sumItems(logged.map((d) => ({ kcal: d.kcal / logged.length, p: d.p / logged.length, c: d.c / logged.length, f: d.f / logged.length }))) : null;
    // Cada día se compara con SU meta (un día de descanso no se mide con la meta de un día de entreno)
    const inRange = logged.filter((d) => adherenceClass(adherence(d, d.tgt)) === "ok").length;
    box.innerHTML = `<div class="row between"><h3 class="h3">Últimos 7 días</h3>${st.tgt?.kcal && logged.length ? `<span class="chip-mini ${inRange >= logged.length * 0.7 ? "ok" : "warn"}">${inRange}/${logged.length} días en meta</span>` : ""}</div>
      ${weekBarsHTML(days, st.tgt)}
      ${avg ? `<p class="small muted mt-s">Promedio: <b>${avg.kcal} kcal</b> · P ${avg.p} g · C ${avg.c} g · G ${avg.f} g (${logged.length} día${logged.length === 1 ? "" : "s"} registrados)</p>` : `<p class="small muted mt-s">Registra tus comidas para ver tu semana.</p>`}`;
  }

  async function copyPrev() {
    const d = parseYmd(st.date); d.setDate(d.getDate() - 1);
    const prev = (await getDoc(foodlogRef(S.id, ymd(d))).catch(() => null))?.data();
    if (!prev?.items?.length) return toast("El día anterior no tiene alimentos", "err");
    if (!(await confirmDialog(`¿Copiar los ${prev.items.length} alimentos del día anterior a este día?`, "Copiar"))) return;
    addItems(prev.items.map((i) => ({ ...i, id: uid() })));
    toast("Día copiado");
  }

  function makeItem(food, qty, unit, grams, meal) {
    const n = nutrientsFor(food, grams);
    pushRecent(S.id, food, grams, unit, qty);
    return { id: uid(), name: food.brand ? `${food.name} · ${food.brand}`.slice(0, 80) : food.name.slice(0, 80), meal, qty: r1(qty), unit: String(unit || "g").slice(0, 40), grams: r1(grams), ...n, ref: String(food.id || "").slice(0, 60) };
  }

  function editItem(itemId) {
    const it = (st.log.items || []).find((x) => x.id === itemId); if (!it) return;
    const per = it.grams ? { kcal: (it.kcal / it.grams) * 100, p: (it.p / it.grams) * 100, c: (it.c / it.grams) * 100, f: (it.f / it.grams) * 100 } : null;
    const d = modal(`<h3 class="h3">${esc(it.name)}</h3>
      <form class="form" novalidate>
        <div class="grid2"><label class="field"><span>Cantidad (g / ml)</span><input class="inp" type="number" step="any" min="0" inputmode="decimal" name="g" value="${r1(it.grams)}" ${per ? "" : "disabled"}></label>
        <label class="field"><span>Comida</span><select class="inp" name="meal">${MEALS.map(([k, l]) => `<option value="${k}" ${k === it.meal ? "selected" : ""}>${l}</option>`).join("")}</select></label></div>
        <p class="small muted" data-prev></p>
        <div class="row gap mt"><button type="button" class="btn btn-ghost danger" data-del>${icon("trash")} Quitar</button><button class="btn btn-metal grow">${icon("check")} Guardar</button></div>
      </form>`);
    const f = $("form", d.el), pv = $("[data-prev]", d.el);
    const calc = () => { const g = Number(f.g.value) || 0; const n = per ? nutrientsFor(per, g) : it; pv.textContent = `${n.kcal} kcal · P ${n.p} · C ${n.c} · G ${n.f}`; return { g, n }; };
    f.g.oninput = calc; calc();
    $("[data-del]", d.el).onclick = () => { save({ items: st.log.items.filter((x) => x.id !== itemId) }); d.close(); };
    f.onsubmit = (e) => {
      e.preventDefault();
      const { g, n } = calc();
      if (per && !(g > 0)) return toast("Escribe una cantidad", "err");
      const upd = per && g !== it.grams ? { grams: r1(g), qty: r1(g), unit: "g", ...n } : {};
      save({ items: st.log.items.map((x) => (x.id === itemId ? { ...x, ...upd, meal: f.meal.value } : x)) });
      d.close();
    };
  }

  /* ---------- Agregar alimentos ---------- */
  function addDialog(meal, mode = "search") {
    const d = modal(`<div class="add-head"><h3 class="h3">Agregar a <select class="inp inline-sel" data-meal aria-label="Comida del día">${MEALS.map(([k, l]) => `<option value="${k}" ${k === meal ? "selected" : ""}>${l}</option>`).join("")}</select></h3></div>
      <div class="seg add-tabs">${[["search", "search", "Buscar"], ["text", "edit", "Escribir"], ["scan", "barcode", "Escanear"], ["new", "plus", "Crear"]].map(([k, ic, l]) => `<button type="button" data-tab="${k}">${icon(ic)} ${l}</button>`).join("")}</div>
      <div data-pane class="add-pane"></div>`, { wide: true });
    const pane = $("[data-pane]", d.el);
    const mealNow = () => $("[data-meal]", d.el).value;
    const tab = (k) => {
      $$("[data-tab]", d.el).forEach((b) => b.classList.toggle("on", b.dataset.tab === k));
      ({ search: paneSearch, text: paneText, scan: paneScan, new: paneNew })[k]();
    };
    $$("[data-tab]", d.el).forEach((b) => (b.onclick = () => tab(b.dataset.tab)));

    const foodRow = (f, extra = "") => `<button type="button" class="food-row" data-fid="${esc(f.id)}">
      <div class="grow"><b>${esc(f.name)}</b><small>${f.brand ? esc(f.brand) + " · " : ""}${esc(f.cat || "")}${f.src === "coach" ? " · de tu coach" : f.src === "mine" ? " · mío" : ""}${extra}</small></div>
      <span class="fkcal">${Math.round(f.kcal)}<small>kcal/100 g</small></span></button>`;

    function paneSearch() {
      const recent = getRecent(S.id);
      pane.innerHTML = `<div class="input">${icon("search")}<input data-q placeholder="Busca: pollo, tortilla, yogur…" autocomplete="off" enterkeyhint="search"></div>
        <div class="seg scroll mt-s cat-chips">${CATEGORIES.map((c) => `<button type="button" data-cat="${esc(c)}">${esc(c)}</button>`).join("")}</div>
        <div class="food-list" data-res>${recent.length ? `<p class="tiny muted mt-s">Recientes</p>${recent.slice(0, 10).map((r) => foodRow(r.food, ` · ${esc(fmtQty(r))}`)).join("")}` : `<p class="muted small center pad">Escribe para buscar entre ${st.pool.length}+ alimentos.</p>`}</div>`;
      const res = $("[data-res]", pane), q = $("[data-q]", pane);
      const bind = (list) => $$("[data-fid]", res).forEach((b) => (b.onclick = () => {
        const r = recent.find((x) => x.food.id === b.dataset.fid);
        const f = list.find((x) => x.id === b.dataset.fid) || r?.food;
        if (f) paneQty(f, r);
      }));
      bind([]);
      const run = () => {
        const v = q.value.trim();
        if (!v) return;
        const list = searchFoods(v, st.pool, 40);
        res.innerHTML = list.map((f) => foodRow(f)).join("") || `<div class="center pad"><p class="muted small">Sin resultados para «${esc(v)}».</p><button type="button" class="btn btn-ghost sm" data-mk>${icon("plus")} Crear «${esc(v)}»</button></div>`;
        $("[data-mk]", res)?.addEventListener("click", () => { tab("new"); $("[name=name]", pane).value = v; });
        bind(list);
      };
      let t; q.oninput = () => { clearTimeout(t); t = setTimeout(run, 120); };
      $$("[data-cat]", pane).forEach((b) => (b.onclick = () => {
        $$("[data-cat]", pane).forEach((x) => x.classList.toggle("on", x === b));
        const list = st.pool.filter((f) => f.cat === b.dataset.cat).sort((a, b2) => a.name.localeCompare(b2.name));
        res.innerHTML = list.map((f) => foodRow(f)).join(""); bind(list);
      }));
      if (matchMedia("(pointer:fine)").matches) q.focus();
    }

    function paneQty(food, recent) {
      const opts = [...(food.portions || []).map((p) => ({ v: p.n, g: p.g, l: `${p.n} (${p.g} g)` })), { v: "g", g: 1, l: "gramos / ml" }];
      const match = recent && opts.find((o) => o.v === recent.unit);
      const init = recent ? match || opts.at(-1) : opts[0];
      // Si la unidad reciente no existe aquí (kg, L, "cucharada" genérica…), se parte de sus gramos
      const initQty = recent ? (match ? recent.qty : Math.round(recent.grams) || 100) : init.v === "g" ? 100 : 1;
      pane.innerHTML = `<button type="button" class="btn btn-text sm" data-back>${icon("back")} Volver</button>
        <div class="qty-card"><h4>${esc(food.name)}</h4><p class="tiny muted">${food.brand ? esc(food.brand) + " · " : ""}Por 100 g: ${Math.round(food.kcal)} kcal · P ${food.p} · C ${food.c} · G ${food.f}</p>
          <div class="qty-row"><button type="button" class="icon-btn" data-m aria-label="Menos">${icon("minus")}</button>
            <input class="inp qty-inp" aria-label="Cantidad" type="number" step="any" min="0" inputmode="decimal" data-qty value="${initQty}">
            <button type="button" class="icon-btn" data-p aria-label="Más">${icon("plus")}</button>
            <select class="inp" data-unit aria-label="Unidad">${opts.map((o) => `<option value="${esc(o.v)}" ${o === init ? "selected" : ""}>${esc(o.l)}</option>`).join("")}</select></div>
          <div class="qty-prev" data-prev></div>
          <button type="button" class="btn btn-metal w100 lg mt" data-ok>${icon("check")} Agregar</button></div>`;
      const qi = $("[data-qty]", pane), us = $("[data-unit]", pane), pv = $("[data-prev]", pane);
      const calc = () => {
        const o = opts.find((x) => x.v === us.value); const q = Number(qi.value) || 0;
        const g = o.v === "g" ? q : q * o.g; const n = nutrientsFor(food, g);
        pv.innerHTML = `<div><b>${n.kcal}</b><small>kcal</small></div><div><b>${n.p}</b><small>prot</small></div><div><b>${n.c}</b><small>carbs</small></div><div><b>${n.f}</b><small>grasa</small></div>`;
        return { o, q, g };
      };
      const step = (k) => { const o = opts.find((x) => x.v === us.value); const s = o.v === "g" ? 10 : 0.5; qi.value = Math.max(0, r1((Number(qi.value) || 0) + k * s)); calc(); };
      $("[data-m]", pane).onclick = () => step(-1); $("[data-p]", pane).onclick = () => step(1);
      qi.oninput = calc;
      us.onchange = () => { qi.value = us.value === "g" ? 100 : 1; calc(); };
      calc();
      $("[data-back]", pane).onclick = () => tab("search");
      $("[data-ok]", pane).onclick = () => {
        const { o, q, g } = calc();
        if (!(g > 0)) return toast("Escribe una cantidad", "err");
        addItems([makeItem(food, q, o.v === "g" ? "g" : o.v, g, mealNow())]);
        toast(`${food.name} agregado`); d.close();
      };
    }

    function paneText() {
      pane.innerHTML = `<p class="small muted">Escribe con tus palabras lo que comiste. Ej: <i>2 tacos de pastor, 1 coca y medio aguacate</i></p>
        <textarea class="inp" rows="3" data-t placeholder="3 huevos con 2 tortillas y un café con leche"></textarea>
        <button type="button" class="btn btn-metal w100 mt-s" data-go>${icon("flame")} Calcular calorías</button>
        <div data-out class="mt-s"></div>`;
      const ta = $("[data-t]", pane), out = $("[data-out]", pane);
      setTimeout(() => ta.focus(), 50);
      $("[data-go]", pane).onclick = () => {
        const rows = parseMealText(ta.value, st.pool);
        if (!rows.length) return toast("Escribe lo que comiste", "err");
        const draw = () => {
          const tot = sumItems(rows.filter((r) => r.food).map((r) => nutrientsFor(r.food, r.grams)));
          out.innerHTML = `<div class="parse-list">${rows.map((r, i) => `<div class="parse-row ${r.food ? "" : "miss"}">
            <div class="grow"><small class="muted">«${esc(r.raw)}»</small>
              ${r.matches.length ? `<select class="inp" data-pick="${i}" aria-label="Alimento">${r.matches.map((f) => `<option value="${esc(f.id)}" ${f === r.food ? "selected" : ""}>${esc(f.name)}</option>`).join("")}</select>` : `<p class="small txt-err">No lo encontré. Búscalo o créalo.</p>`}</div>
            ${r.food ? `<label class="pr-g"><input class="inp" aria-label="Gramos" type="number" step="any" min="0" data-gr="${i}" value="${Math.round(r.grams)}"><small>g</small></label><span class="fkcal">${nutrientsFor(r.food, r.grams).kcal}<small>kcal</small></span>` : ""}
            <button type="button" class="icon-btn sm danger" data-rm="${i}" aria-label="Quitar">${icon("x")}</button></div>`).join("")}</div>
            <div class="parse-total"><b>Total: ${tot.kcal} kcal</b><span>P ${tot.p} · C ${tot.c} · G ${tot.f}</span></div>
            <button type="button" class="btn btn-metal w100 lg mt-s" data-addall ${rows.some((r) => r.food) ? "" : "disabled"}>${icon("check")} Agregar todo</button>
            <p class="tiny muted mt-s">Los valores son aproximados. Ajusta los gramos si conoces la porción exacta.</p>`;
          $$("[data-pick]", out).forEach((s) => (s.onchange = () => {
            const r = rows[s.dataset.pick]; r.food = r.matches.find((f) => f.id === s.value);
            r.grams = gramsFor(r.food, r.qty, r.unit).grams; r.unitLabel = gramsFor(r.food, r.qty, r.unit).unitLabel; draw();
          }));
          $$("[data-gr]", out).forEach((s) => (s.onchange = () => { rows[s.dataset.gr].grams = Number(s.value) || 0; rows[s.dataset.gr].unit = "g"; rows[s.dataset.gr].qty = Number(s.value) || 0; rows[s.dataset.gr].unitLabel = "g"; draw(); }));
          $$("[data-rm]", out).forEach((b) => (b.onclick = () => { rows.splice(Number(b.dataset.rm), 1); draw(); }));
          $("[data-addall]", out).onclick = () => {
            const ok = rows.filter((r) => r.food && r.grams > 0);
            if (!ok.length) return;
            // En gramos se guarda la cantidad en gramos (evita "1 g" cuando en realidad son 100 g)
            const inGrams = (r) => r.unit === "g" || r.unit === "ml" || !r.unitLabel || r.unitLabel === "g" || r.unitLabel === "ml";
            addItems(ok.map((r) => makeItem(r.food, inGrams(r) ? r.grams : r.qty, inGrams(r) ? "g" : r.unitLabel, r.grams, mealNow())));
            toast(`${ok.length} alimento(s) agregados`); d.close();
          };
        };
        draw();
      };
    }

    async function paneScan() {
      pane.innerHTML = `<div class="center pad"><p class="muted small">Escanea el código de barras de un producto empaquetado. La información viene de la base abierta Open Food Facts.</p>
        <button type="button" class="btn btn-metal lg" data-sc>${icon("barcode")} Abrir cámara</button></div>`;
      $("[data-sc]", pane).onclick = async () => {
        const code = await scanBarcode(); if (!code) return;
        // ¿Ya lo tengo guardado?
        const known = st.pool.find((f) => f.barcode === code);
        if (known) return paneQty(known);
        pane.innerHTML = `<div class="center pad"><span class="spinner"></span><p class="muted small">Buscando ${esc(code)}…</p></div>`;
        try {
          const food = await lookupBarcode(code);
          // Se guarda en «mis alimentos» para la próxima vez (sin internet también)
          try {
            const ref = await addDoc(collection(db, "members", S.id, "myfoods"), { name: food.name.slice(0, 80), brand: food.brand.slice(0, 60), barcode: code, kcal: food.kcal, p: food.p, c: food.c, f: food.f, cat: "Empaquetado", portions: food.portions, at: serverTimestamp() });
            food.id = `m:${ref.id}`; food.src = "mine"; st.pool.unshift(food); clearMyFoods(S.id);
          } catch (e) { console.warn(e); }
          paneQty(food);
        } catch (e) {
          pane.innerHTML = `<div class="center pad"><p class="small txt-err">${esc(e.message)}</p><p class="muted small">Puedes crearlo con los datos de la etiqueta.</p>
            <div class="row gap-s center-row"><button type="button" class="btn btn-ghost" data-again>${icon("barcode")} Otro código</button><button type="button" class="btn btn-metal" data-new>${icon("plus")} Crear alimento</button></div></div>`;
          $("[data-again]", pane).onclick = paneScan;
          $("[data-new]", pane).onclick = () => { tab("new"); $("[name=barcode]", pane).value = code; };
        }
      };
    }

    function paneNew() {
      pane.innerHTML = `<form class="form" novalidate>
        <p class="small muted">Copia los datos de la etiqueta nutrimental. Queda guardado en «mis alimentos».</p>
        <label class="field"><span>Nombre *</span><input class="inp" name="name" maxlength="80" required placeholder="Ej. Barra de avena con chocolate"></label>
        <div class="grid2"><label class="field"><span>Marca</span><input class="inp" name="brand" maxlength="60"></label>
          <label class="field"><span>Los datos son por</span><select class="inp" name="basis"><option value="100">100 g / 100 ml</option><option value="portion">1 porción</option></select></label></div>
        <div class="grid2" data-por hidden><label class="field"><span>Nombre de la porción</span><input class="inp" name="pn" placeholder="barra, pieza, taza…" value="porción"></label>
          <label class="field"><span>Peso de la porción (g)</span><input class="inp" type="number" step="any" min="1" name="pg" inputmode="decimal"></label></div>
        <div class="grid4"><label class="field"><span>Calorías</span><input class="inp" type="number" step="any" min="0" name="kcal" inputmode="decimal" required></label>
          <label class="field"><span>Proteína g</span><input class="inp" type="number" step="any" min="0" name="p" inputmode="decimal"></label>
          <label class="field"><span>Carbs g</span><input class="inp" type="number" step="any" min="0" name="c" inputmode="decimal"></label>
          <label class="field"><span>Grasa g</span><input class="inp" type="number" step="any" min="0" name="f" inputmode="decimal"></label></div>
        <input type="hidden" name="barcode">
        <button class="btn btn-metal w100 lg">${icon("check")} Guardar y usar</button></form>`;
      const f = $("form", pane);
      f.basis.onchange = () => ($("[data-por]", f).hidden = f.basis.value !== "portion");
      f.onsubmit = async (e) => {
        e.preventDefault();
        const name = f.name.value.trim(); if (name.length < 2) return toast("Escribe el nombre", "err");
        const kcal = Number(f.kcal.value); if (!(kcal >= 0) || f.kcal.value === "") return toast("Escribe las calorías", "err");
        let k = 1, portions = [];
        if (f.basis.value === "portion") {
          const pg = Number(f.pg.value); if (!(pg > 0)) return toast("Escribe el peso de la porción", "err");
          k = 100 / pg; portions = [{ n: (f.pn.value.trim() || "porción").slice(0, 30), g: pg }];
        }
        const data = { name: name.slice(0, 80), brand: f.brand.value.trim().slice(0, 60), kcal: Math.round(kcal * k), p: r1((Number(f.p.value) || 0) * k), c: r1((Number(f.c.value) || 0) * k), f: r1((Number(f.f.value) || 0) * k), cat: "Mis alimentos", portions, barcode: f.barcode.value || "" };
        const btn = $("button", f); setBusy(btn, true, "Guardando…");
        try {
          const ref = await addDoc(collection(db, "members", S.id, "myfoods"), { ...data, at: serverTimestamp() });
          const food = { ...data, id: `m:${ref.id}`, src: "mine" };
          st.pool.unshift(food); clearMyFoods(S.id);
          paneQty(food);
        } catch (err) { console.error(err); setBusy(btn, false); toast("No se pudo guardar", "err"); }
      };
    }

    tab(mode);
  }

  listen();
  return () => st.unsub?.();
}
