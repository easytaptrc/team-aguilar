// Modelo de los programas: protocolos de nutrición y sesiones de entrenamiento por día de la semana.
// Solo funciones puras (sin Firebase ni DOM): se prueban con `node pruebas/planes.test.mjs`.
//
// plan/diet    → { tabs:[{id,name,type,meals:[{name,text}],notes,target}], week:{lunes:idTab|null…}, notes, …espejo: meals,target,calories,macros }
// plan/routine → { tabs:[{id,name,type,text,cardio,notes}],              week:{lunes:idTab|null…}, notes, …espejo: days }
// El «espejo» son los campos de la versión anterior: así siguen sirviendo los planes viejos y lo que aún los lea.
// La lectura de textos (pegados o sacados de un PDF) está en plan-parser.js.

export const DAYS_ORDER = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
export const DAY_LABEL = { lunes: "Lunes", martes: "Martes", miercoles: "Miércoles", jueves: "Jueves", viernes: "Viernes", sabado: "Sábado", domingo: "Domingo" };
export const DAY_SHORT = { lunes: "Lun", martes: "Mar", miercoles: "Mié", jueves: "Jue", viernes: "Vie", sabado: "Sáb", domingo: "Dom" };

export const DIET_TYPES = { entreno: "Día de entrenamiento", activo: "Descanso activo", descanso: "Descanso total", alto: "Alto en carbohidratos", medio: "Medio en carbohidratos", bajo: "Bajo en carbohidratos", custom: "Personalizado" };
export const SESSION_TYPES = { entreno: "Entrenamiento", cardio: "Cardio", activo: "Descanso activo", descanso: "Descanso total" };
export const MAX_MEALS = 20; // las reglas aceptan hasta 20 comidas marcadas por día
export const MAX_TABS = 20;

export const newId = () => "t" + Math.random().toString(36).slice(2, 9);
export const str = (v) => String(v ?? "");
export const strip = (s) => str(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const rows = (t) => str(t).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const emptyWeek = () => Object.fromEntries(DAYS_ORDER.map((k) => [k, null]));

const M = "(?:pechos?|pectoral(?:es)?|espaldas?|dorsal(?:es)?|piernas?|cuadriceps|femoral(?:es)?|isquio\\w*|gluteos?|pantorrillas?|gemelos|hombros?|deltoides|trapecios?|biceps|triceps|brazos?|antebrazos?|abdomen|abdominales|abs|core|full ?body|cuerpo completo|torso|tren (?:superior|inferior)|upper|lower|push|pull|legs?|empujes?|jalon(?:es)?|tiron(?:es)?|funcional|movilidad|estiramientos?)";
/** Renglón que solo nombra grupos musculares: "Pecho y tríceps", "Pierna (cuádriceps)" (sin acentos y en minúsculas) */
export const MUSCLE_RX = new RegExp(`^(?:(?:dia|sesion|rutina|entrenamiento)\\s*(?:de\\s+|:\\s*|-\\s*)?)?${M}(?:\\s*(?:,|y|e|\\/|\\+|-|–|&|con)?\\s*(?:${M}|pesad[oa]|ligero|fuerza|hipertrofia|completo|superior|inferior|enfoque|[ab12](?![a-z0-9])|\\([^)]*\\)))*\\s*:?$`);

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
export const blankMeals = () => ["Desayuno", "Colación", "Comida", "Colación", "Cena"].map((name) => ({ name, text: "" }));
export const newDietTab = (o = {}) => ({ id: newId(), name: "Nuevo protocolo", type: "custom", meals: [], notes: "", target: {}, ...o });
export const newSession = (o = {}) => ({ id: newId(), name: "Nueva sesión", type: "entreno", text: "", cardio: "", notes: "", ...o });
const mealList = (l) => (Array.isArray(l) ? l : []).map((m) => ({ name: str(m?.name), text: str(m?.text) }));

export function normalizeDiet(d) {
  if (Array.isArray(d?.tabs) && d.tabs.length) {
    const tabs = d.tabs.map((t) => ({ ...newDietTab(), ...t, meals: mealList(t.meals), notes: str(t.notes), target: t.target || {} }));
    return { tabs, week: cleanWeek(d.week, tabs), notes: str(d.notes) };
  }
  const meals = mealList(d?.meals);
  const has = meals.some((m) => m.text.trim()) || d?.calories || d?.macros || Object.values(d?.target || {}).some(Boolean);
  if (!has) return { tabs: [], week: emptyWeek(), notes: str(d?.notes) };
  // Plan de la versión anterior: un solo protocolo para toda la semana
  const t = newDietTab({ id: "base", name: "Plan diario", meals, target: d.target || {}, calories: str(d.calories), macros: str(d.macros) });
  return { tabs: [t], week: Object.fromEntries(DAYS_ORDER.map((k) => [k, "base"])), notes: str(d.notes) };
}

export function normalizeRoutine(d) {
  if (Array.isArray(d?.tabs) && d.tabs.length) {
    const tabs = d.tabs.map((t) => ({ ...newSession(), ...t, text: str(t.text), cardio: str(t.cardio), notes: str(t.notes) }));
    return { tabs, week: cleanWeek(d.week, tabs), notes: str(d.notes) };
  }
  const tabs = [], week = emptyWeek(), byText = new Map();
  DAYS_ORDER.forEach((k) => {
    const text = str(d?.days?.[k]).trim(); if (!text) return;
    if (byText.has(text)) { week[k] = byText.get(text); return; }
    const l = rows(text), title = l.length > 1 && MUSCLE_RX.test(strip(l[0])) ? l[0].replace(/:$/, "") : "";
    tabs.push(newSession({ id: `d_${k}`, name: title || DAY_LABEL[k], text: title ? l.slice(1).join("\n") : text }));
    byText.set(text, `d_${k}`); week[k] = `d_${k}`;
  });
  if (tabs.length && DAYS_ORDER.some((k) => !week[k])) { // en la versión anterior, día vacío = descanso
    tabs.push(newSession({ id: "rest", name: "Descanso total", type: "descanso" }));
    DAYS_ORDER.forEach((k) => (week[k] ||= "rest"));
  }
  return { tabs, week, notes: str(d?.notes) };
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
      meals: t.meals.filter((m) => m.name.trim() || m.text.trim()).map((m, i) => ({ name: m.name.trim() || `Comida ${i + 1}`, text: m.text.trim() })),
      notes: str(t.notes).trim(), target, calories: tx.calories || str(t.calories), macros: tx.macros || str(t.macros) };
  });
  const week = cleanWeek(data.week, tabs);
  const main = tabs.find((t) => DAYS_ORDER.some((k) => week[k] === t.id)) || tabs[0];
  return { tabs, week, notes: str(data.notes).trim(), meals: main?.meals || [], target: main?.target || cleanTarget(), calories: main?.calories || "", macros: main?.macros || "" };
}
/** Texto completo de una sesión (ejercicios + cardio + indicaciones) */
export const sessionText = (s) => [isRest(s) && !s.text.trim() ? s.name : "", s.text.trim(), s.cardio.trim() && `Cardio: ${s.cardio.trim()}`, s.notes.trim() && `Nota: ${s.notes.trim()}`].filter(Boolean).join("\n");
export function toRoutineDoc(data) {
  const tabs = data.tabs.map((t) => ({ id: t.id, name: str(t.name).trim().slice(0, 80) || "Sesión", type: SESSION_TYPES[t.type] ? t.type : "entreno", text: rows(t.text).join("\n"), cardio: str(t.cardio).trim(), notes: str(t.notes).trim() }));
  const week = cleanWeek(data.week, tabs);
  const days = Object.fromEntries(DAYS_ORDER.map((k) => { const s = tabs.find((t) => t.id === week[k]); return [k, s && s.type !== "descanso" ? sessionText(s) : ""]; }));
  return { tabs, week, notes: str(data.notes).trim(), days };
}
export const normalize = (kind, d) => (kind === "diet" ? normalizeDiet(d) : normalizeRoutine(d));
export const toDoc = (kind, d) => (kind === "diet" ? toDietDoc(d) : toRoutineDoc(d));

/** Agrega pestañas de otro plan con ids nuevos (no toca las actuales). `useWeek`: también toma sus días. */
export function mergePlan(data, other, { useWeek = false } = {}) {
  const ids = {};
  const add = other.tabs.map((t) => { const id = newId(); ids[t.id] = id; return { ...structuredClone(t), id }; });
  const week = { ...data.week };
  if (useWeek) DAYS_ORDER.forEach((k) => { if (other.week?.[k]) week[k] = ids[other.week[k]]; });
  return { tabs: [...data.tabs, ...add], week, notes: [data.notes, other.notes].filter((x) => str(x).trim()).join("\n") };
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
