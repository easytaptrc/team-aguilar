// Lectura de textos (pegados, o sacados de un PDF / Word / Excel) → protocolos de nutrición y sesiones de entrenamiento.
// Aquí se lee la nutrición y se decide qué renglones son de cada cosa; el entrenamiento lo lee routine-parser.js.
// Funciona con reglas, sin IA ni servicios externos: el resultado SIEMPRE lo revisa el coach antes de publicar.
// Funciones puras: se prueban con `node pruebas/planes.test.mjs`.
import { str, strip, cap } from "./text.js";
import { DAYS_ORDER, DAY_LABEL, MAX_MEALS, MUSCLE_RX, newId, emptyWeek, cleanWeek, daysText, suggestDietWeek, parseKcal, parseMacroText } from "./plan-model.js";
import { DAY, DAY_LIST, daysIn, onlyDays } from "./plan-days.js";
import { parseRoutine } from "./routine-parser.js";
import { mergeMenuTabs, parseMealText, mealText, normalizeMeal } from "./nutri-model.js";
export { parseExercise, formatExercise } from "./exercise-line.js";
export { daysIn } from "./plan-days.js";

const BULLET_RX = /^(?:[•*▪●○·]\s*|[-–]\s+)/;

/* ================= Comidas ↔ texto (modo «Texto» de un protocolo) ================= */
const MEAL_RX = /^(?:\d{1,2}[.)]\s+)?(desayuno|almuerzo|colacion(?:\s*(?:\d|am\b|pm\b|matutina|vespertina|nocturna))?|media\s+(?:manana|tarde)|comida\s*#?\s*\d{1,2}(?![:.]\d{2}|\s*(?:am|pm|a\.\s?m|p\.\s?m|hrs?\b|h\b))|(?:primera|segunda|tercera|cuarta|quinta|sexta|1ra|2da|3ra|4ta|5ta|6ta)\s+comida|(?:comida\s+)?(?:pre|post|intra)[\s-]?(?:entren\w*|workout)|comida|merienda|cena|snack(?:\s*\d)?|antes de (?:dormir|entrenar)|despues de entrenar|en ayunas|ayunas|al despertar|suplement(?:os|acion))(?![a-z0-9])/;
const TIME_RX = /^\(?\s*\d{1,2}(?::\d{2})?\s*(?:am|pm|a\.?\s?m\.?|p\.?\s?m\.?|hrs?|h)?\s*\)?(?=\s*(?:$|[:\-–—|]))/i;
const LEAD_SEP = /^[\s:.\-–—)|]+/;

/** ¿El renglón es encabezado de una comida? → { name, rest } */
export function matchMeal(line) {
  const raw = str(line).normalize("NFC").trim(), bullet = BULLET_RX.test(raw) && !/^\*\*/.test(raw);
  const l = raw.replace(/^[•*▪●○#_\-–\s]+/, "").replace(/[*_]+$/, "").trim();
  const m = strip(l).match(MEAL_RX); if (!m) return null;
  let name = l.slice(0, m[0].length), rest = l.slice(m[0].length);
  // Horario o paréntesis pegados al nombre: "Comida 1 (8:00 am)", "Desayuno 7:30"
  const paren = rest.match(/^\s*\([^)]{1,30}\)/), time = rest.trimStart().match(TIME_RX);
  if (paren) { name += rest.slice(0, paren[0].length); rest = rest.slice(paren[0].length); }
  else if (time && /[:apmh]/i.test(time[0])) { name += ` ${time[0].trim()}`; rest = rest.trimStart().slice(time[0].length); }
  if (rest.trim() && !/^\s*[:.\-–—)|]/.test(rest)) {
    if (bullet) return null; // "- Comida libre el sábado" es un renglón, no un encabezado
    if (rest.length <= 30 && !/\d/.test(rest)) { name += rest; rest = ""; } // "Cena ligera"
  }
  name = name.replace(/^\d{1,2}[.)]\s+/, "").replace(/\s+/g, " ").replace(/:$/, "").trim();
  if (name === name.toUpperCase()) name = name.toLowerCase();
  return { name: cap(name), rest: rest.replace(LEAD_SEP, "").replace(/\s*\|\s*/g, " — ").trim() };
}

const bareMeal = (name) => { const m = matchMeal(name); return !!m && !m.rest && m.name === name; };
export const mealsToText = (meals) => meals.map((m) => `${bareMeal(m.name) ? m.name : `# ${m.name}`}\n${m.text.trim()}`.trim()).join("\n\n");
/** Cada comida empieza con su nombre (Desayuno, Comida 1…) o con "# Nombre". Sin nombres = una sola comida con todo el texto. */
export function textToMeals(text) {
  const meals = [], lead = []; let cur = null;
  str(text).split(/\r?\n/).forEach((raw) => {
    const l = raw.trim(); if (!l) return;
    const h = l.match(/^#+\s*(.+)$/), m = h ? { name: h[1].trim(), rest: "" } : matchMeal(l);
    if (m) { cur = { name: m.name, text: m.rest ? [m.rest] : [] }; meals.push(cur); }
    else (cur ? cur.text : lead).push(l);
  });
  if (!meals.length) return lead.length ? [{ name: "Plan del día", text: lead.join("\n") }] : [];
  if (lead.length) meals.unshift({ name: "Antes de empezar", text: lead });
  return meals.map((m) => ({ name: m.name, text: m.text.join("\n") }));
}

/* ================= Días ================= */
const DAY_HEAD_RX = new RegExp(`^(?:dias?\\s*:?\\s*)?(${DAY_LIST})\\s*`);
const NUM_HEAD_RX = /^dias?\s*(?:#|no\.?\s*)?([1-7](?:\s*(?:,|y|\/|-|&)\s*(?:dia\s*)?[1-7])*)\b(?!\s*(?:x|veces|por|comidas|g\b|kg|litros))\s*/;
const DA = "(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?|lun|mar|mi[eé]|jue|vie|s[aá]b|dom)\\.?";
/** "Bajo en carbos mar jue sab" → "Bajo en carbos" */
const TAIL_DAYS_RX = new RegExp(`[\\s,:\\-–—]+(?:los\\s+)?${DA}(?:(?:\\s*[,/&]\\s*|\\s+)(?:(?:y|e|al?)\\s+)?${DA})*\\s*$`, "i");

/* ================= Encabezados ================= */
const REST_DAY_RX = /^(?:dias?\s+de\s+)?(?:descanso(?:\s*(?:activo|total|completo))?|rest(?:\s*day)?|off|libre|recuperacion(?:\s+activa)?)\s*[:.]?$/;
const NOTES_RX = /^(?:notas?|observaciones|indicaciones|recomendaciones|instrucciones|importante|consideraciones|comentarios)(?:\s+(?:generales|adicionales|del coach|importantes|especificas))?(?=\s*(?:[:.\-–—|]|$))/;
const DIET_SEC_RX = /^(?:\d+[.)]\s*)?(?:mi |tu )?(?:plan|programa|protocolos?|guia|parte|seccion)?\s*(?:de\s+)?(?:nutricion(?:al(?:es)?)?|alimentacion|alimentici[oa]|alimentari[oa]|dieta|menus?)(?:\s+(?:semanal|personalizad[oa]|general))?\s*:?$/;
const ROUT_SEC_RX = /^(?:\d+[.)]\s*)?(?:mi |tu )?(?:plan|programa|protocolo|rutina|parte|seccion|split)?\s*(?:de\s+)?(?:entrenamientos?|entreno|ejercicios|rutina|gimnasio|gym|pesas)(?:\s+(?:semanal|personalizad[oa]|de fuerza))?\s*:?$/;
const PROTO_RX = [
  /^(?:protocolo|plan|menu|dieta|nutricion|alimentacion|dias?)\b.*\b(?:entren\w*|descans\w*|alt[oa]s?|medi[oa]s?|moderad[oa]s?|baj[oa]s?|carb\w*|cardio|refeed|recarga|off|on)\b/,
  /^descanso(?:\s+(?:activo|total|completo))?\b/,
  /^(?:alt|medi|baj|moderad)[oa]s?\s+(?:en\s+|de\s+)?(?:carb|cho\b|hidrat)/, /^carb\w*\s+(?:alt|medi|baj)/, /^(?:refeed|recarga)\b/,
  /^(?:protocolo|menu|dieta|plan)\s*(?:nutricional\s*)?(?:#|no\.?\s*)?(?:\d{1,2}(?![\d.,]|\s*k?cal)|[a-f](?![a-z0-9]))/,
];
const EX_RX = /\d{1,2}\s*(?:x|×|\*)\s*(?:\d|al fallo|fallo|amrap|max)|\b\d{1,2}\s*series?\b|\bseries?\s*:?\s*\d|\d+\s*reps?\b|\d+\s*repeticiones/;

const typeOfProtocol = (n) => {
  const t = strip(n);
  return /descanso\s*activo|recuperacion|cardio/.test(t) ? "activo" : /descanso|\boff\b/.test(t) ? "descanso" : /\balt[oa]s?\b|refeed|recarga/.test(t) ? "alto"
    : /\b(?:medi|moderad)[oa]s?\b/.test(t) ? "medio" : /\bbaj[oa]s?\b/.test(t) ? "bajo" : /entren/.test(t) ? "entreno" : "custom";
};
const nice = (s) => { const t = str(s).replace(/[*_#]+/g, "").replace(/^[\s:.\-–—|•▪●○]+/, "").replace(/[\s:.\-–—|]+$/, "").replace(/\s+/g, " ").trim(); return cap(t.length > 3 && t === t.toUpperCase() ? t.toLowerCase() : t); };

const JUNK_RX = /^(?:(?:pag(?:ina)?\.?\s*)?\d+\s*(?:\/|de)\s*\d+|pag(?:ina)?\.?\s*\d+|team aguilar\b.{0,45}|\d{1,2})$/;
const PERSONAL_RX = /^(?:cliente|nombre|atleta|fecha|edad|peso(?:\s+(?:actual|inicial|objetivo))?|estatura|altura|objetivo|meta|coach|id|correo|telefono|vigencia|inicio|duracion)\s*[:|]/;
const kcalIn = (n) => { const m = n.match(/(\d[\d.,\s]*\d|\d)\s*(?:kcal|calorias)/) || n.match(/(?:kcal|calorias)(?:\s+totales)?\s*[:|]?\s*(\d[\d.,]*)/); return m ? parseKcal(m[1]) : null; };

/** Comidas que solo aparecen en un plan de nutrición («antes de entrenar» o «suplementos» también salen en las indicaciones de una rutina) */
const CORE_MEAL = /^(?:desayuno|almuerzo|colacion|comida|merienda|cena|snack|(?:primera|segunda|tercera|cuarta|quinta) comida|media (?:manana|tarde))/;

/**
 * Separa un texto en protocolos de nutrición y un programa de entrenamiento.
 * `only` = "diet" | "routine" obliga a leerlo todo como un solo tipo.
 * → { diet, routine, loose: renglones sin clasificar, notices: avisos de texto, warnings: avisos del entrenamiento [{ code, text, tab? }] }
 */
export function parseProgram(text, { only = null } = {}) {
  const L = str(text).normalize("NFC").replace(/\u00a0/g, " ").split(/\r?\n/).map((l) => l.trim());
  const bare = (l) => l.replace(/^[•*▪●○#_\s]+/, "").replace(/^[-–]\s+/, "").replace(/[*_]+$/, "").trim();
  const N = L.map((l) => strip(bare(l)));
  if (!only) { // sin comidas no hay nutrición que separar: todo el texto es del entrenamiento
    const dose = N.some((n) => EX_RX.test(n)), meals = L.filter((l, i) => (!dose || CORE_MEAL.test(N[i])) && matchMeal(l)).length;
    if (!meals || (meals < 2 && dose && !N.some((n) => n.length < 60 && DIET_SEC_RX.test(n)))) only = "routine";
  }
  const diet = { tabs: [], week: emptyWeek(), notes: [] }, loose = [], notices = new Set();
  const raw = str(text).split(/\r?\n/), gym = only === "routine" ? raw : raw.map(() => ""); // renglones para el lector de entrenamiento, en su lugar
  const pend = {};
  if (only !== "routine") readMixed();
  const R = parseRoutine(gym.join("\n"));

  /* Texto con nutrición (sola o mezclada con entrenamiento) */
  function readMixed() {
    let sec = only, tab = null, meal = null, ses = false, mode = "";
    const toGym = (i) => { gym[i] = raw[i]; sec = "routine"; ses = true; };
    const isEx = (i) => EX_RX.test(N[i]) || (/ejercicio/.test(N[i]) && /serie|reps?\b|repeticion/.test(N[i]));
    // Qué tipo de contenido viene después de un encabezado ambiguo ("Lunes", "Descanso activo")
    const ahead = (i) => {
      for (let j = i + 1, n = 0; j < L.length && n < 14; j++) {
        if (!N[j]) continue; n++;
        if (matchMeal(L[j]) || DIET_SEC_RX.test(N[j])) return "diet";
        if (isEx(j) || MUSCLE_RX.test(N[j]) || ROUT_SEC_RX.test(N[j])) return "routine";
      }
      return null;
    };
    const assign = (t, days) => days.forEach((k) => {
      if (diet.week[k] && diet.week[k] !== t.id) notices.add(`${DAY_LABEL[k]} aparece en más de un protocolo de nutrición; quedó el último.`);
      diet.week[k] = t.id;
    });
    const openTab = (name, days = [], type) => {
      sec = "diet"; meal = null; mode = "";
      tab = { id: newId(), name: nice(name) || "Plan diario", type: type || typeOfProtocol(name), meals: [], notes: [], target: { ...pend } };
      diet.tabs.push(tab); assign(tab, days);
    };
    const addNote = (t) => (mode === "notesAll" || !tab ? diet : tab).notes.push(t);
    const dayHead = (i) => {
      const d = N[i].match(DAY_HEAD_RX), n = !d && N[i].match(NUM_HEAD_RX); if (!d && !n) return null;
      const l = bare(L[i]), raw = l.slice((d || n)[0].length), rest = raw.replace(LEAD_SEP, "").trim(), r = strip(rest);
      if (raw.trim() && !/^\s*[:.\-–—)|(]/.test(raw) && !/[:\-–—|]\s*$/.test(l.slice(0, (d || n)[0].length)) && !MUSCLE_RX.test(r) && !REST_DAY_RX.test(r) && rest.length > 28) return null; // es una frase
      const days = d ? daysIn(d[1]) : [...n[1].matchAll(/[1-7]/g)].map((x) => DAYS_ORDER[x[0] - 1]);
      return { days, rest: rest.replace(/^\(([^()]*)\)$/, "$1"), piped: raw.trim().startsWith("|"), numbered: !!n, label: d ? daysText(days) : nice(l.slice(0, n[0].length)) };
    };

    L.forEach((line, i) => {
      const n = N[i]; if (!n || JUNK_RX.test(n)) return;
      const txt = line.replace(/^#+\s*/, "").replace(BULLET_RX, "").replace(/\s*\|\s*/g, " — ");
      if (!tab && !ses && PERSONAL_RX.test(n)) { loose.push(txt); return; }
      const short = n.length <= 80 && n.split(" ").length <= 12 && !/[a-z]{3,}\.$/.test(n);

      // 1. Secciones: "Plan nutricional", "Entrenamiento"
      if (short && DIET_SEC_RX.test(n)) { if (!only) { sec = "diet"; meal = null; mode = ""; tab = null; } return; }
      if (short && ROUT_SEC_RX.test(n)) { if (!only) { sec = "routine"; mode = ""; } return; }

      // 2. Días: "Lunes", "Lunes y jueves — Pecho", "Día 1: Pierna"
      const dh = dayHead(i);
      if (dh) {
        const r = strip(dh.rest), m = dh.rest ? matchMeal(dh.rest) : null;
        const w = only || (EX_RX.test(r) || MUSCLE_RX.test(r) ? "routine" : m ? "diet" : ahead(i) && !REST_DAY_RX.test(r) ? ahead(i) : sec || ahead(i) || "routine");
        if (w === "diet") {
          if (dh.numbered) notices.add("Los «Día 1, Día 2…» de la nutrición se acomodaron a partir del lunes. Revisa los días.");
          if (tab && !tab.meals.length && !dh.rest) { assign(tab, dh.days); return; } // los días del protocolo que acaba de empezar
          openTab(dh.rest && !m ? dh.rest : dh.label, dh.days, dh.rest && !m ? undefined : "custom");
          if (m) { meal = { name: m.name, text: m.rest ? [m.rest] : [] }; tab.meals.push(meal); }
          return;
        }
        return toGym(i);
      }

      // 3. Indicaciones
      const nt = n.match(NOTES_RX);
      if (nt) {
        if (sec === "routine") return toGym(i);
        mode = /general/.test(nt[0]) ? "notesAll" : "notes"; meal = null;
        const rest = bare(line).slice(nt[0].length).replace(LEAD_SEP, "").trim();
        if (rest) addNote(rest);
        return;
      }

      // 4. Protocolos de nutrición, comidas y metas
      {
        // «OPCIÓN 2» / «Menú B» seguido de «Desayuno…»: es un día completo alterno (después se junta por comida)
        if (short && /^(?:opcion|alternativa|menu|dia tipo)\s*(?:#|no\.?\s*)?(?:\d{1,2}|[a-e])(?![a-z0-9])/.test(n) && matchMeal(L.slice(i + 1).find((x) => x.trim()) || "")) { openTab(bare(line).replace(/[:.]+$/, ""), []); return; }
        if (short && !EX_RX.test(n) && PROTO_RX.some((r) => r.test(n)) && (only || ahead(i) || sec) === "diet") {
          const kc = kcalIn(n);
          let name = bare(line).replace(/\s*\(([^)]*)\)/g, (x, a) => (onlyDays(a) ? "" : x)).replace(/\s*[:\-–—|]\s*([^:|]*)$/, (x, a) => (onlyDays(a) ? "" : x));
          if (kc) name = name.replace(/[\s\-–—|(:,·]*[\d.,]+\s*(?:kcal|calor[ií]as)\s*\)?/i, "");
          openTab(name.replace(TAIL_DAYS_RX, "") || name, daysIn(n)); if (kc) tab.target.kcal = kc;
          return;
        }
        const m = matchMeal(line);
        if (m && (sec !== "routine" || CORE_MEAL.test(strip(m.name)))) {
          if (!tab) openTab("Plan diario", [], "custom");
          sec = "diet"; mode = "";
          // Tablas: "Desayuno | 2 huevos" y "Desayuno | 1 taza de avena" son la misma comida
          if (meal && meal.name === m.name && m.rest && line.includes("|")) { meal.text.push(m.rest); return; }
          meal = { name: m.name, text: m.rest ? [m.rest] : [] }; tab.meals.push(meal);
          return;
        }
        if (sec !== "routine" || !ses) {
          // Dentro de una comida, las calorías y macros son de esa comida u opción, salvo que digan que son del día
          const dayLevel = /(?:del dia|diari[oa]s?|al dia|totales del|^meta|^requerimiento|^objetivo|^plan\b)/.test(n);
          const kc = kcalIn(n), isMac = n.length < 90 && /\d+\s*g\b/.test(n) && (meal ? dayLevel : /^macros?\b/.test(n) || /proteina|carbohidrato|grasa|\bp\s*:?\s*\d/.test(n));
          const total = meal ? dayLevel : /^(?:total|calor|plan|kcal|meta|requerimiento|macros?)/.test(n);
          if ((kc && n.length < 70 && (!meal || total)) || isMac) {
            const t = tab && sec === "diet" ? tab.target : pend;
            if (kc >= 500 && kc <= 10000) t.kcal ||= kc;
            if (/\d+\s*g\b/.test(n)) Object.entries(parseMacroText(txt)).forEach(([k, v]) => { if (v) t[k] ||= v; });
            return;
          }
        }
      }

      // 5. Entrenamiento
      if (only !== "diet" && (sec !== "diet" || isEx(i) || (short && MUSCLE_RX.test(n) && ahead(i) === "routine"))) {
        if (sec === "diet" && meal && !(/ejercicio/.test(n) && isEx(i)) && !(short && MUSCLE_RX.test(n))) { meal.text.push(txt); return; } // "Arroz 2x100" dentro de una comida
        if (sec === "routine" || isEx(i) || (short && MUSCLE_RX.test(n)) || REST_DAY_RX.test(n)) return toGym(i);
      }

      // 6. Lo demás va con lo que esté abierto
      if (mode.startsWith("notes")) addNote(txt);
      else if (meal) meal.text.push(txt);
      else if (tab) { if (!tab.meals.length && onlyDays(line)) assign(tab, daysIn(line)); else tab.notes.push(txt); }
      else if (sec === "diet" && !only) diet.notes.push(txt);
      else loose.push(txt);
    });
  }

  // Un encabezado que se quedó sin contenido ("Domingo libre") no se pierde: queda por revisar
  diet.tabs.filter((t) => !t.meals.length && !t.notes.length).forEach((t) => { const d = DAYS_ORDER.filter((k) => diet.week[k] === t.id); loose.push(d.length && daysText(d) !== t.name ? `${daysText(d)}: ${t.name}` : t.name); });
  const j = (a) => a.join("\n");
  const out = {
    diet: { tabs: diet.tabs.filter((t) => t.meals.length || t.notes.length).map((t) => ({ ...t, notes: j(t.notes), meals: t.meals.map((m) => ({ name: m.name, text: j(m.text) })) })), week: diet.week, notes: j(diet.notes) },
    routine: R.routine,
  };
  out.diet.week = cleanWeek(out.diet.week, out.diet.tabs);
  // «Menú 1 / Menú 2 / Menú 3» con el día completo → un solo protocolo con opciones por comida
  if (mergeMenuTabs(out.diet)) notices.add("Los menús completos se juntaron en un solo plan: cada comida quedó con sus opciones (Opción 1, 2, 3…). Revísalo.");
  if (out.diet.tabs.some((t) => t.meals.length > MAX_MEALS)) notices.add(`Hay un protocolo con más de ${MAX_MEALS} comidas; revisa que se haya separado bien.`);
  if (out.diet.tabs.length === 1 && !DAYS_ORDER.some((k) => out.diet.week[k])) DAYS_ORDER.forEach((k) => (out.diet.week[k] = out.diet.tabs[0].id));
  else if (suggestDietWeek(out.diet, out.routine)) notices.add("La nutrición de cada día se asignó según los días de entrenamiento y descanso. Revísala.");
  return { ...out, loose: [...loose, ...R.loose], notices: [...notices], warnings: R.warnings };
}
