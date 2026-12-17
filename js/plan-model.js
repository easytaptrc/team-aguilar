// Modelo de los programas: protocolos de nutrición y sesiones de entrenamiento por día de la semana.
// Solo funciones puras (sin Firebase ni DOM): se prueban con `node pruebas/planes.test.mjs`.
//
// plan/diet    → { schema:2, version, tolerance, tabs:[{id,name,type,meals:[comida],notes,target}], week:{lunes:idTab|null…}, notes, …espejo: meals,target,calories,macros }
//   comida: { id, name, time, notes, same, options:[{ id, name, kcal, p, c, f, ingredients:[…], prep… }], text } (ver nutri-model.js)
//   Los planes anteriores (comidas {name,text}) se leen igual: el texto se separa en opciones e ingredientes al abrirlos.
// plan/routine → { name, tabs:[{id,name,type,muscles,items,cardio,notes, …espejo: text}], week:{lunes:idTab|null…}, guides, notes, …espejo: days }
//   items: [{name,sets,reps,rest,tech,note}] — cada ejercicio con sus seis campos por separado; { name, heading:true } es un subtítulo
//   guides: indicaciones del programa por tema { warmup, progress, intensity, rest, technique, cardio }; notes: las demás
// El «espejo» son los campos de versiones anteriores: así siguen sirviendo los planes viejos y lo que aún los lea.
// La lectura de textos (pegados o sacados de un PDF) está en plan-parser.js (nutrición) y routine-parser.js (entrenamiento).
import { str, strip, rows } from "./text.js";
import { FIELDS, blankExercise, parseExercise, formatExercise } from "./exercise-line.js";
import { normalizeMeals, toMealDoc, blankMeal, DEFAULT_TOLERANCE } from "./nutri-model.js";
export { str, strip, rows, blankExercise };

export const DAYS_ORDER = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
export const DAY_LABEL = { lunes: "Lunes", martes: "Martes", miercoles: "Miércoles", jueves: "Jueves", viernes: "Viernes", sabado: "Sábado", domingo: "Domingo" };
export const DAY_SHORT = { lunes: "Lun", martes: "Mar", miercoles: "Mié", jueves: "Jue", viernes: "Vie", sabado: "Sáb", domingo: "Dom" };

export const DIET_TYPES = { entreno: "Día de entrenamiento", activo: "Descanso activo", descanso: "Descanso total", alto: "Alto en carbohidratos", medio: "Medio en carbohidratos", bajo: "Bajo en carbohidratos", custom: "Personalizado" };
export const SESSION_TYPES = { entreno: "Entrenamiento", cardio: "Cardio", activo: "Descanso activo", descanso: "Descanso total" };
/** Temas de las indicaciones de un programa de entrenamiento (lo que no es de un tema va en `notes`) */
export const GUIDES = { warmup: "Calentamiento", progress: "Progresión de cargas", intensity: "Intensidad", rest: "Descansos", technique: "Técnicas", cardio: "Cardio de la semana" };
export const MAX_MEALS = 20; // las reglas aceptan hasta 20 comidas marcadas por día
export const MAX_TABS = 20;

export const newId = () => "t" + Math.random().toString(36).slice(2, 9);
export const emptyWeek = () => Object.fromEntries(DAYS_ORDER.map((k) => [k, null]));

const M = "(?:(?:cadena|parte) posterior|posterior(?:es)?|oblicuos?|aductores|abductores|lumbar(?:es)?|zona media|serratos?|pechos?|pectoral(?:es)?|espaldas?|dorsal(?:es)?|piernas?|cuadriceps|femoral(?:es)?|isquio\\w*|gluteos?|pantorrillas?|gemelos|hombros?|deltoides|trapecios?|biceps|triceps|brazos?|antebrazos?|abdomen|abdominales|abs|core|full ?body|cuerpo completo|torso|tren (?:superior|inferior)|upper|lower|push|pull|legs?|empujes?|jalon(?:es)?|tiron(?:es)?|funcional|movilidad|estiramientos?)";
/** Renglón que solo nombra grupos musculares: "Pecho y tríceps", "Pierna (cuádriceps)" (sin acentos y en minúsculas) */
export const MUSCLE_RX = new RegExp(`^(?:(?:dia|sesion|rutina|entrenamiento)\\s*(?:de\\s+|:\\s*|-\\s*)?)?${M}(?:\\s*(?:,|y|e|\\/|\\+|-|–|&|con)?\\s*(?:${M}|pesad[oa]|ligero|fuerza|hipertrofia|completo|superior|inferior|enfoque|[ab12](?![a-z0-9])|\\([^)]*\\)))*\\s*:?$`);

const MUSCLE_WORD = /(?:cadena posterior|posterior(?:es)?|pechos?|pectoral(?:es)?|espaldas?|dorsal(?:es)?|piernas?|cuadriceps|femoral(?:es)?|isquio\w*|gluteos?|pantorrillas?|gemelos|hombros?|deltoides|trapecios?|biceps|triceps|brazos?|antebrazos?|abdomen|abdominales|core|oblicuos?|aductores|abductores|lumbar(?:es)?|torso|tren (?:superior|inferior)|cuerpo completo|full ?body)(?![a-z])/g;
/** "Pecho y tríceps pesado" → "Pecho, tríceps" */
export function musclesOf(text) {
  const t = str(text).normalize("NFC"), seen = new Set();
  const l = [...strip(t).matchAll(MUSCLE_WORD)].filter((m) => !seen.has(m[0]) && seen.add(m[0])).map((m) => t.slice(m.index, m.index + m[0].length).toLowerCase());
  return l.length ? (l[0][0].toUpperCase() + l.join(", ").slice(1)) : "";
}

/* ================= Metas en texto ================= */
const num = (v) => { const n = Number(str(v).replace(/[^\d.]/g, "")); return Number.isFinite(n) && n > 0 ? n : null; };
/** "1,900 kcal" · "1.900 kcal" · "1 900" · "1900" → 1900 */
export function parseKcal(text) {
  const s = str(text);
  const thousands = s.match(/\b\d{1,2}[.,\s]\d{3}\b/);
  const raw = thousands ? thousands[0].replace(/[.,\s]/g, "") : s.match(/\d+(?:[.,]\d+)?/)?.[0]?.replace(",", ".");
  return num(raw) ? Math.round(num(raw)) : null;
}
/** "P 150 g · C 190 g · G 55 g", "Proteína: 150 g, Carbs 190", "150 g de proteína"… → { p, c, f } */
export function parseMacroText(text) {
  // Se quitan las unidades primero: así la "g" de gramos nunca se confunde con "G" de grasa
  const s = strip(text).replace(/(\d)\s*(?:g|gr|grs|gramos)\b\.?/g, "$1");
  const key = (w) => (/^(p|prot|proteinas?)$/.test(w) ? "p" : /^(c|ch|hc|carbs?|carbohidratos?|hidratos?)$/.test(w) ? "c" : /^(g|f|l|grasas?|lipidos?|fat)$/.test(w) ? "f" : null);
  const out = { p: null, c: null, f: null };
  // Palabra y después número: "P 150", "Proteína: 150"
  for (const m of s.matchAll(/\b(proteinas?|prot|carbohidratos?|carbs?|hidratos?|grasas?|lipidos?|fat|ch|hc|[pcgfl])(?![a-z])\s*[:=]?\s*(\d+(?:[.,]\d+)?)/g)) {
    const k = key(m[1]); if (k && out[k] == null) out[k] = num(m[2].replace(",", "."));
  }
  // Número y después palabra: "150 de proteína"
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:de\s+)?(proteinas?|carbohidratos?|carbs?|hidratos?|grasas?|lipidos?)\b/g)) {
    const k = key(m[2]); if (k && out[k] == null) out[k] = num(m[1].replace(",", "."));
  }
  return out;
}

/* ================= Día de la semana ================= */
/** "2026-12-14" → "lunes" */
export const dayKeyOf = (ymd) => { const [y, m, d] = str(ymd).split("-").map(Number); return DAYS_ORDER[(new Date(y, m - 1, d).getDay() + 6) % 7]; };
/** ["lunes","martes"] → "Lunes y martes" */
export function daysText(keys, short = false) {
  const l = DAYS_ORDER.filter((k) => keys.includes(k)).map((k) => (short ? DAY_SHORT : DAY_LABEL)[k]);
  if (l.length === 7) return "Todos los días";
  if (short) return l.join(" · ");
  const x = l.map((s, i) => (i ? s.toLowerCase() : s));
  return x.length > 1 ? `${x.slice(0, -1).join(", ")} y ${x.at(-1)}` : x[0] || "";
}
export const daysOfTab = (data, id) => DAYS_ORDER.filter((k) => data.week[k] === id);
export const unassignedDays = (data) => DAYS_ORDER.filter((k) => !data.week[k]);
export const cleanWeek = (week, tabs) => Object.fromEntries(DAYS_ORDER.map((k) => [k, tabs.some((t) => t.id === week?.[k]) ? week[k] : null]));

/* ================= Leer planes (nuevos y anteriores) ================= */
export const blankMeals = () => ["Desayuno", "Colación", "Comida", "Colación", "Cena"].map((name) => blankMeal({ name }));
export const newDietTab = (o = {}) => ({ id: newId(), name: "Nuevo protocolo", type: "custom", meals: [], notes: "", target: {}, ...o });
export const newSession = (o = {}) => ({ id: newId(), name: "Nueva sesión", type: "entreno", muscles: "", items: [], cardio: "", notes: "", ...o });
export const emptyGuides = () => Object.fromEntries(Object.keys(GUIDES).map((k) => [k, ""]));
/** Ejercicios de una sesión guardada: con sus campos si los tiene; si es de una versión anterior, se leen de su texto */
const itemsOf = (t) => (Array.isArray(t?.items) ? t.items.map((x) => ({ ...blankExercise(Object.fromEntries(FIELDS.map((k) => [k, str(x?.[k])]))), ...(x?.heading ? { heading: true } : {}) })) : rows(t?.text).map(parseExercise));
export const itemsText = (s) => s.items.map(formatExercise).join("\n");
export const textToItems = (text) => rows(text).map(parseExercise);
export const exercisesOf = (s) => s.items.filter((x) => !x.heading);
const mealList = normalizeMeals;
const tolOf = (d) => (d?.tolerance !== "" && d?.tolerance != null && Number(d.tolerance) >= 0 && Number(d.tolerance) <= 50 ? Number(d.tolerance) : DEFAULT_TOLERANCE);
const dietMeta = (d) => ({ tolerance: tolOf(d), version: Number(d?.version) || 0 });

// Metas numéricas; si solo hay texto (planes anteriores: "2,000 kcal", "P 150 g · C 200 g") se leen de ahí
function targetOf(t) {
  const tg = { ...(t?.target || {}) };
  if (!(Number(tg.kcal) > 0) && t?.calories) tg.kcal = parseKcal(t.calories);
  if (t?.macros && ["p", "c", "f"].every((k) => !(Number(tg[k]) > 0))) Object.assign(tg, Object.fromEntries(Object.entries(parseMacroText(t.macros)).filter(([, v]) => v > 0)));
  return tg;
}
export function normalizeDiet(d) {
  if (Array.isArray(d?.tabs) && d.tabs.length) {
    const tabs = d.tabs.map((t) => ({ ...newDietTab(), ...t, meals: mealList(t.meals), notes: str(t.notes), target: targetOf(t) }));
    return { tabs, week: cleanWeek(d.week, tabs), notes: str(d.notes), ...dietMeta(d) };
  }
  const meals = mealList(d?.meals);
  const has = meals.some((m) => m.text.trim()) || d?.calories || d?.macros || Object.values(d?.target || {}).some(Boolean);
  if (!has) return { tabs: [], week: emptyWeek(), notes: str(d?.notes), ...dietMeta(d) };
  // Plan de la versión anterior: un solo protocolo para toda la semana
  const t = newDietTab({ id: "base", name: "Plan diario", meals, target: targetOf(d), calories: str(d.calories), macros: str(d.macros) });
  return { tabs: [t], week: Object.fromEntries(DAYS_ORDER.map((k) => [k, "base"])), notes: str(d.notes), ...dietMeta(d) };
}

export function normalizeRoutine(d) {
  if (Array.isArray(d?.tabs) && d.tabs.length) {
    const tabs = d.tabs.map((t) => newSession({ id: str(t.id) || newId(), name: str(t.name), type: SESSION_TYPES[t.type] ? t.type : "entreno", muscles: str(t.muscles), items: itemsOf(t), cardio: str(t.cardio), notes: str(t.notes) }));
    return { name: str(d.name), tabs, week: cleanWeek(d.week, tabs), notes: str(d.notes), guides: Object.fromEntries(Object.keys(GUIDES).map((k) => [k, str(d.guides?.[k])])) };
  }
  const tabs = [], week = emptyWeek(), byText = new Map();
  DAYS_ORDER.forEach((k) => {
    const text = str(d?.days?.[k]).trim(); if (!text) return;
    if (byText.has(text)) { week[k] = byText.get(text); return; }
    const l = rows(text), title = l.length > 1 && MUSCLE_RX.test(strip(l[0])) ? l[0].replace(/:$/, "") : "";
    tabs.push(newSession({ id: `d_${k}`, name: title || DAY_LABEL[k], items: textToItems(title ? l.slice(1).join("\n") : text) }));
    byText.set(text, `d_${k}`); week[k] = `d_${k}`;
  });
  if (tabs.length && DAYS_ORDER.some((k) => !week[k])) { // en la versión anterior, día vacío = descanso
    tabs.push(newSession({ id: "rest", name: "Descanso total", type: "descanso" }));
    DAYS_ORDER.forEach((k) => (week[k] ||= "rest"));
  }
  return { name: str(d?.name), tabs, week, notes: str(d?.notes), guides: emptyGuides() };
}

/** Protocolo / sesión que toca ese día ("lunes"…), o null. Sirve igual con planes viejos. */
export function dietForDay(d, day) { const n = normalizeDiet(d); return n.tabs.find((t) => t.id === n.week[day]) || null; }
export function sessionForDay(d, day) { const n = normalizeRoutine(d); return n.tabs.find((t) => t.id === n.week[day]) || null; }
export const isRest = (s) => s?.type === "descanso" || s?.type === "activo";

/* ================= Guardar ================= */
const cleanTarget = (t = {}) => Object.fromEntries(["kcal", "p", "c", "f", "water"].map((k) => [k, Number(t[k]) > 0 ? Number(t[k]) : null]));
const targetText = (t) => ({
  calories: t.kcal ? `${Number(t.kcal).toLocaleString("es-MX")} kcal` : "",
  macros: [["P", t.p], ["C", t.c], ["G", t.f]].filter(([, v]) => v).map(([k, v]) => `${k} ${v} g`).join(" · "),
});
export function toDietDoc(data) {
  const tabs = data.tabs.map((t) => {
    const target = cleanTarget(t.target), tx = targetText(target);
    return { id: t.id, name: str(t.name).trim().slice(0, 80) || "Protocolo", type: DIET_TYPES[t.type] ? t.type : "custom",
      meals: t.meals.filter((m) => str(m.name).trim() || str(m.text).trim() || m.options?.some((o) => o.name || o.desc || o.ingredients?.length)).slice(0, MAX_MEALS).map(toMealDoc),
      notes: str(t.notes).trim(), target, calories: tx.calories || str(t.calories), macros: tx.macros || str(t.macros) };
  });
  const week = cleanWeek(data.week, tabs);
  const main = tabs.find((t) => DAYS_ORDER.some((k) => week[k] === t.id)) || tabs[0];
  return { schema: 2, tolerance: tolOf(data), tabs, week, notes: str(data.notes).trim(), meals: main?.meals || [], target: main?.target || cleanTarget(), calories: main?.calories || "", macros: main?.macros || "" };
}
/** Texto completo de una sesión (ejercicios + cardio + indicaciones) */
export const sessionText = (s) => [isRest(s) && !s.items.length ? s.name : "", itemsText(s), s.cardio.trim() && `Cardio: ${s.cardio.trim()}`, s.notes.trim() && `Nota: ${s.notes.trim()}`].filter(Boolean).join("\n");
const cleanItems = (l) => l.map((x) => ({ ...blankExercise(Object.fromEntries(FIELDS.map((k) => [k, x.heading && k !== "name" ? "" : str(x[k]).replace(/\s+/g, " ").trim()]))), ...(x.heading ? { heading: true } : {}) })).filter((x) => FIELDS.some((k) => x[k]));
export function toRoutineDoc(data) {
  const tabs = data.tabs.map((t) => ({ id: t.id, name: str(t.name).trim().slice(0, 80) || "Sesión", type: SESSION_TYPES[t.type] ? t.type : "entreno", muscles: str(t.muscles).trim().slice(0, 120), items: cleanItems(t.items), cardio: str(t.cardio).trim(), notes: str(t.notes).trim() }));
  tabs.forEach((t) => { t.text = itemsText(t); });
  const week = cleanWeek(data.week, tabs);
  const days = Object.fromEntries(DAYS_ORDER.map((k) => { const s = tabs.find((t) => t.id === week[k]); return [k, s && s.type !== "descanso" ? sessionText(s) : ""]; }));
  return { name: str(data.name).trim().slice(0, 120), tabs, week, notes: str(data.notes).trim(), guides: Object.fromEntries(Object.keys(GUIDES).map((k) => [k, str(data.guides?.[k]).trim()])), days };
}
export const normalize = (kind, d) => (kind === "diet" ? normalizeDiet(d) : normalizeRoutine(d));
export const toDoc = (kind, d) => (kind === "diet" ? toDietDoc(d) : toRoutineDoc(d));

/** Agrega pestañas de otro plan con ids nuevos (no toca las actuales). `useWeek`: también toma sus días. */
export function mergePlan(data, other, { useWeek = false } = {}) {
  const ids = {};
  const add = other.tabs.map((t) => { const id = newId(); ids[t.id] = id; return { ...structuredClone(t), id }; });
  const week = { ...data.week };
  if (useWeek) DAYS_ORDER.forEach((k) => { if (other.week?.[k]) week[k] = ids[other.week[k]]; });
  const join = (a, b) => [a, b].filter((x, i, l) => str(x).trim() && l.indexOf(x) === i).join("\n");
  const out = { tabs: [...data.tabs, ...add], week, notes: join(data.notes, other.notes) };
  if ("tolerance" in data) { out.tolerance = data.tolerance; out.version = data.version; }
  if (data.guides || other.guides) { out.name = str(data.name) || str(other.name); out.guides = Object.fromEntries(Object.keys(GUIDES).map((k) => [k, join(data.guides?.[k], other.guides?.[k])])); }
  return out;
}

/* ================= Revisar un programa de entrenamiento ================= */
/** Indicaciones del programa en orden: [{ key, title, text }] (solo las que tienen contenido) */
export const guideList = (d) => [...Object.entries(GUIDES).map(([key, title]) => ({ key, title, text: str(d?.guides?.[key]).trim() })), { key: "notes", title: "Indicaciones generales", text: str(d?.notes).trim() }].filter((x) => x.text);
/** Nombre para avisos: «Lunes · Pecho y tríceps» */
export const sessionLabel = (data, t) => { const d = daysText(daysOfTab(data, t.id), true); return d && strip(d) !== strip(t.name) ? `${d} · ${t.name}` : t.name; };
/** Datos faltantes o dudosos del programa tal como está ahora: [{ code, text, tab?, item?, field? }]. Se recalcula al editar. */
export function checkRoutine(data) {
  const out = [];
  data.tabs.forEach((t) => {
    const where = sessionLabel(data, t), seen = new Map(); let group = "";
    t.items.forEach((x, i) => {
      if (x.heading) { group = x.name; return; }
      const add = (code, text, field) => out.push({ code, text: `${where}: ${text}`, tab: t.id, item: i, field });
      const name = x.name.trim() || `Ejercicio ${i + 1}`, rounds = /\d\s*(?:rondas?|vueltas?|series?)/i.test(group); // las rondas del circuito ya dicen cuántas series
      if (!x.name.trim()) add("name", `el ejercicio ${i + 1} no tiene nombre`, "name");
      const noSets = !x.sets.trim() && !rounds && !/\d\s*[-–,/]\s*\d+\s*[-–,/]\s*\d/.test(x.reps), noReps = !x.reps.trim() && !(rounds && /\d\s*(?:s|seg|min)\w*\.?\s+(?:de\s+)?trabajo/i.test(group)); // «12-10-8-6» ya dice cuántas son
      if (noSets && noReps) add("dose", `«${name}» no indica series ni repeticiones`, "sets");
      else if (noSets) add("sets", `«${name}» no indica las series`, "sets");
      else if (noReps) add("reps", `«${name}» no indica las repeticiones`, "reps");
      if (Number(x.sets) > 10) add("swap", `«${name}» tiene ${x.sets} series. ¿Están invertidas con las repeticiones?`, "sets");
      const k = strip(FIELDS.map((f) => x[f]).join("|"));
      if (x.name.trim() && seen.has(k)) add("dup", `«${name}» está repetido con los mismos datos`, "name"); seen.set(k, i);
    });
    if (t.type === "entreno" && !t.items.length && !t.cardio.trim()) out.push({ code: "empty", text: `${where}: no tiene ejercicios`, tab: t.id });
    if (!daysOfTab(data, t.id).length) out.push({ code: "noday", text: `«${t.name}» no tiene día de la semana`, tab: t.id });
  });
  const free = unassignedDays(data);
  if (data.tabs.length && free.length && free.length < 7) out.push({ code: "free", text: `Sin asignar: ${daysText(free)}.` });
  return out;
}
/** Reparte las sesiones sin día en los días libres, en el orden en que están. Devuelve cuántas asignó. */
export function assignInOrder(data) {
  let n = 0; const free = unassignedDays(data);
  data.tabs.filter((t) => !daysOfTab(data, t.id).length).forEach((t) => { const k = free.shift(); if (k) { data.week[k] = t.id; n++; } });
  return n;
}

/** Asigna la nutrición a los días libres según lo que toca entrenar. Devuelve cuántos días asignó. */
export function suggestDietWeek(diet, routine) {
  if (!diet.tabs.length || !DAYS_ORDER.some((k) => routine.week[k])) return 0;
  const of = (...types) => types.map((t) => diet.tabs.find((x) => x.type === t)).find(Boolean);
  let n = 0;
  DAYS_ORDER.forEach((k) => {
    if (diet.week[k]) return;
    const s = routine.tabs.find((t) => t.id === routine.week[k]);
    const t = !s || s.type === "descanso" ? of("descanso", "activo") : s.type === "entreno" ? of("entreno") : of("activo", "descanso");
    if (t) { diet.week[k] = t.id; n++; }
  });
  return n;
}
