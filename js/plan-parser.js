// Lectura de textos (pegados, o sacados de un PDF / Word / Excel) → protocolos de nutrición y sesiones de entrenamiento.
// Funciona con reglas, sin IA ni servicios externos: el resultado SIEMPRE lo revisa el coach antes de publicar.
// Funciones puras: se prueban con `node pruebas/planes.test.mjs`.
import {
  DAYS_ORDER, DAY_LABEL, MAX_MEALS, MUSCLE_RX, newId, str, strip, emptyWeek, cleanWeek, daysText, suggestDietWeek, parseKcal, parseMacroText,
} from "./plan-model.js";

const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
const BULLET_RX = /^(?:[•*▪●○·]\s*|[-–]\s+)/;

/* ================= Ejercicios: un renglón ↔ sus partes ================= */
const SETS_RX = /(\d{1,2})\s*(?:series?\s*(?:de|x|por|[-–—·|])?|sets?\s*(?:of|x|de)?|x|×|\*)\s*((?:\d{1,3}(?:\s*(?:,|\/|-|–|\ba\b)\s*\d{1,3})*(?:\s*(?:seg(?:undos)?|s|min(?:utos)?|")(?![a-záéíóú]))?|(?:al\s+)?fallo|amrap|m[aá]x(?:imo|imas)?))\s*(?:reps?\b\.?|repeticiones\b|c\/u\b|por (?:lado|pierna|brazo)\b)?/i;
const TIME = "\\d+(?:[:.]\\d+)?(?:\\s*(?:-|–|a)\\s*\\d+)?\\s*(?:segundos|segs?\\.?|minutos|mins?\\.?|s\\b|m\\b|''|\"|'|”|’)?";
const REST_RX = new RegExp(`(?:\\bdesc(?:ansos?|ansar)?\\b\\.?|\\brest\\b(?![ -]?pause)|\\bpausas?\\b)\\s*(?:de|:|=)?\\s*(${TIME})`, "i"); // "descanso 90 s"
const REST2_RX = new RegExp(`(${TIME})\\s*(?:de\\s+)?(?:descanso|desc\\b\\.?|rest\\b(?![ -]?pause)|pausa)`, "i"); // "90 s de descanso"
const TECH_RX = /\b(drop[ -]?sets?|super[ -]?series?|super[ -]?sets?|bi[ -]?series?|tri[ -]?series?|series? gigantes?|rest[ -]?pause|myo[ -]?reps?|cluster(?: sets?)?|fst[ -]?7|pir[aá]mid\w+|negativas?|exc[eé]ntric\w+(?: lent\w+)?|isom[eé]tric\w+|parciales|repeticiones forzadas|al fallo|hasta el fallo|tempo\s*[\dx][\dx\-.:\/]*|rir\s*\d(?:\s*[-–]\s*\d)?|rpe\s*\d+(?:[.,]5)?|bfr|21s)(?![a-záéíóú])/gi;
const EDGE = "[\\s·|,;:+(\\[\\-–—]";
const trimSep = (s) => str(s).replace(/\(\s*\)|\[\s*\]/g, " ").replace(new RegExp(`^(?:${EDGE}|[)\\]])+|${EDGE}+$`, "g"), "").replace(/\s*(?:[·|;,]\s*){2,}/g, " · ").replace(/\s{2,}/g, " ").trim();
const fixTime = (s) => str(s).trim().replace(/["”]$|''$/, " s").replace(/['’]$/, " min").replace(/\s+/g, " ");

/** "Sentadilla 4x12 · desc 90 s · drop set" → { name, sets, reps, rest, tech, note }. Un renglón que termina en ":" es subtítulo. */
export function parseExercise(line) {
  let t = str(line).trim().replace(BULLET_RX, "").replace(/^\d{1,2}\s*[.)]\s+/, "");
  const out = { name: "", sets: "", reps: "", rest: "", tech: "", note: "" };
  if (/:$/.test(t) && !/\d/.test(t)) return { ...out, name: t.slice(0, -1).trim(), heading: true };
  const hole = " · ", techs = [];
  t = t.replace(/·\s*t[eé]cnica:?\s+([^·]+)/i, (m, v) => { techs.push(v.trim()); return hole; }).replace(/·\s*desc\s+([^·]+)/i, (m, v) => { out.rest = fixTime(v); return hole; });
  const r = !out.rest && (t.match(REST_RX) || t.match(REST2_RX));
  if (r) { out.rest = fixTime(r[1]); t = t.slice(0, r.index) + hole + t.slice(r.index + r[0].length); }
  const s = t.match(SETS_RX);
  if (s) { out.sets = s[1]; out.reps = s[2].replace(/\s*([,\/\-–])\s*/g, "$1").replace(/\s+/g, " ").trim(); t = t.slice(0, s.index) + hole + t.slice(s.index + s[0].length); }
  else { // solo series o solo repeticiones
    t = t.replace(/(\d{1,2})\s*series?\b/i, (m, v) => { out.sets = v; return hole; });
    t = t.replace(/(\d{1,3}(?:\s*[-–,]\s*\d{1,3})*)\s*(?:reps?\b\.?|repeticiones\b)/i, (m, v) => { out.reps = v.replace(/\s+/g, ""); return hole; });
  }
  t = t.replace(TECH_RX, (m) => { techs.push(m.trim()); return hole; });
  out.tech = techs.join(" + ");
  const cut = t.indexOf("·") >= 0 ? t.indexOf("·") : t.length;
  out.name = trimSep(t.slice(0, cut)); out.note = trimSep(t.slice(cut));
  if (!out.name && out.note) { out.name = out.note; out.note = ""; }
  return out;
}
export function formatExercise(e) {
  if (e.heading) return `${e.name.trim()}:`;
  const sr = e.sets && e.reps ? `${e.sets}x${e.reps}` : e.sets ? `${e.sets} series` : e.reps ? `${e.reps} reps` : "";
  const rest = /^\d+$/.test(str(e.rest).trim()) ? `${e.rest.trim()} s` : str(e.rest).trim();
  const tech = str(e.tech).replace(/·/g, ",").trim();
  return [[e.name.trim(), sr].filter(Boolean).join(" "), rest && `desc ${rest}`, tech && (tech.replace(TECH_RX, "").replace(/[\s+]/g, "") ? `técnica ${tech}` : tech), str(e.note).trim()].filter(Boolean).join(" · ");
}

/* ================= Comidas ↔ texto (modo «Texto» de un protocolo) ================= */
const MEAL_RX = /^(?:\d{1,2}[.)]\s+)?(desayuno|almuerzo|colacion(?:\s*(?:\d|am\b|pm\b|matutina|vespertina|nocturna))?|media\s+(?:manana|tarde)|comida\s*#?\s*\d{1,2}|(?:primera|segunda|tercera|cuarta|quinta|sexta|1ra|2da|3ra|4ta|5ta|6ta)\s+comida|(?:comida\s+)?(?:pre|post|intra)[\s-]?(?:entren\w*|workout)|comida|merienda|cena|snack(?:\s*\d)?|antes de (?:dormir|entrenar)|despues de entrenar|en ayunas|ayunas|al despertar|suplement(?:os|acion))(?![a-z0-9])/;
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
const D = "(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|lun|mar|mie|jue|vie|sab|dom)";
const DAY_HEAD_RX = new RegExp(`^(?:dias?\\s*:?\\s*)?(${D}\\b\\.?(?:\\s*(?:,\\s*y|,|y|e|\\/|-|–|al?|&|\\+)\\s*${D}\\b\\.?)*)\\s*`);
const NUM_HEAD_RX = /^dias?\s*(?:#|no\.?\s*)?([1-7](?:\s*(?:,|y|\/|-|&)\s*(?:dia\s*)?[1-7])*)\b(?!\s*(?:x|veces|por|comidas|g\b|kg|litros))\s*/;
const toDay = (w) => DAYS_ORDER.find((k) => k.slice(0, 3) === w.slice(0, 3));
/** Días mencionados en un texto: "lunes a viernes", "Lun, Mié y Vie" */
export function daysIn(text) {
  const t = strip(text), out = new Set();
  if (/todos los dias/.test(t)) return DAYS_ORDER.slice();
  for (const m of t.matchAll(new RegExp(`\\b(${D})\\b\\.?\\s+al?\\s+\\b(${D})\\b`, "g"))) {
    let i = DAYS_ORDER.indexOf(toDay(m[1])); const j = DAYS_ORDER.indexOf(toDay(m[2]));
    for (let n = 0; n < 7; n++) { out.add(DAYS_ORDER[i]); if (i === j) break; i = (i + 1) % 7; }
  }
  for (const m of t.matchAll(new RegExp(`\\b${D}\\b`, "g"))) out.add(toDay(m[0]));
  return DAYS_ORDER.filter((k) => out.has(k));
}
const DA = "(?:lunes|martes|mi[eé]rcoles|jueves|viernes|s[aá]bados?|domingos?|lun|mar|mi[eé]|jue|vie|s[aá]b|dom)\\.?";
/** "Bajo en carbos mar jue sab" → "Bajo en carbos" */
const TAIL_DAYS_RX = new RegExp(`[\\s,:\\-–—]+(?:los\\s+)?${DA}(?:(?:\\s*[,/&]\\s*|\\s+)(?:(?:y|e|al?)\\s+)?${DA})*\\s*$`, "i");
const onlyDays = (text) => daysIn(text).length > 0 && !strip(text).replace(new RegExp(`\\b${D}\\b`, "g"), "").replace(/\b(dias?|y|e|a|al|de|los|todos|semana|asignados?)\b/g, "").replace(/[^a-z0-9]/g, "");

/* ================= Encabezados ================= */
const SESSION_RX = /^(?:sesion|rutina|entrenamiento|entreno|workout)\s*(?:#|no\.?\s*)?([a-h]|\d{1,2})(?![a-z0-9])\s*/;
const REST_DAY_RX = /^(?:dias?\s+de\s+)?(?:descanso(?:\s*(?:activo|total|completo))?|rest(?:\s*day)?|off|libre|recuperacion(?:\s+activa)?)\s*[:.]?$/;
const CARDIO_RX = /^(?:protocolo\s+de\s+|sesion\s+de\s+)?cardio(?:vascular)?\b\s*/;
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
const typeOfSession = (n) => { const t = strip(n).trim(); return REST_DAY_RX.test(t) ? (/activ|recuperacion/.test(t) ? "activo" : "descanso") : /^descanso\s*activo|^recuperacion/.test(t) ? "activo" : /^cardio/.test(t) ? "cardio" : "entreno"; };
const nice = (s) => { const t = str(s).replace(/[*_#]+/g, "").replace(/^[\s:.\-–—|•▪●○]+/, "").replace(/[\s:.\-–—|]+$/, "").replace(/\s+/g, " ").trim(); return cap(t.length > 3 && t === t.toUpperCase() ? t.toLowerCase() : t); };

// Columnas de una tabla de ejercicios: "Ejercicio | Series | Reps | Descanso"
const COLS = [[/^(?:ejercicios?|movimientos?)/, "name"], [/^(?:series?|sets?)/, "sets"], [/^(?:reps?|repeticiones)/, "reps"], [/^(?:descansos?|desc|pausa|rest)/, "rest"], [/^(?:tecnicas?|intensidad|metodo)/, "tech"], [/^(?:tempo|rir|rpe)/, "label"], [/^(?:peso|carga|notas?|observ\w*|indicac\w*|comentarios?)/, "note"]];
function tableHead(line) {
  const t = strip(line); if (!/ejercicio|movimiento/.test(t) || !/serie|\bsets?\b|\breps?\b|repeticion/.test(t) || /\d/.test(t) || t.length > 110) return null;
  const piped = t.includes("|");
  return (piped ? t.split("|") : t.split(/\s+/)).map((c) => { const x = c.trim(), f = COLS.find(([r]) => r.test(x)); return f ? { k: f[1], l: x.toUpperCase().length <= 3 ? x.toUpperCase() : cap(x) } : null; }).filter((c) => c || piped);
}
function tableRow(line, cols) {
  const cells = line.split("|").map((c) => c.trim()), e = { name: "", sets: "", reps: "", rest: "", tech: "", note: "" };
  const add = (k, v) => { if (v && !/^[-–—]+$/.test(v)) e[k] = e[k] ? `${e[k]} · ${v}` : v; };
  if (cells.length > 1 && cells.length === cols.length) cells.forEach((v, i) => { const c = cols[i]; if (!c) add("note", v); else if (c.k === "label") add("tech", v && `${c.l} ${v}`); else add(c.k, v); });
  else if (cells.length > 1) { // faltan celdas: se reconocen por su contenido
    e.name = cells[0];
    cells.slice(1).forEach((v) => {
      if (!e.sets && /^\d{1,2}$/.test(v)) e.sets = v;
      else if (!e.reps && /^\d{1,3}(?:\s*(?:-|–|a|,|\/)\s*\d{1,3})*$/.test(v)) e.reps = v;
      else if (!e.rest && /^\d+[\d:.\-– ]*\s*(?:s|seg|min|"|')/i.test(v)) e.rest = v;
      else add("note", v);
    });
  } else {
    const m = line.match(/^(.+?)\s+(\d{1,2})\s+(\d{1,3}(?:\s*(?:-|–|a|,|\/)\s*\d{1,3})*)(?:\s+(.*))?$/);
    if (!m || EX_RX.test(strip(line))) return null;
    [, e.name, e.sets, e.reps] = m;
    const rest = str(m[4]).match(new RegExp(`^(${TIME})\\s*`, "i"));
    if (rest && /[a-z"']/i.test(rest[1])) { e.rest = rest[1].trim(); add("note", m[4].slice(rest[0].length)); } else add("note", m[4]);
  }
  if (!e.name || !(e.sets || e.reps)) return null;
  e.rest = fixTime(e.rest);
  return formatExercise(e);
}

const JUNK_RX = /^(?:(?:pag(?:ina)?\.?\s*)?\d+\s*(?:\/|de)\s*\d+|pag(?:ina)?\.?\s*\d+|team aguilar\b.{0,45}|\d{1,2})$/;
const PERSONAL_RX = /^(?:cliente|nombre|atleta|fecha|edad|peso(?:\s+(?:actual|inicial|objetivo))?|estatura|altura|objetivo|meta|coach|id|correo|telefono|vigencia|inicio|duracion)\s*[:|]/;
const kcalIn = (n) => { const m = n.match(/(\d[\d.,\s]*\d|\d)\s*(?:kcal|calorias)/) || n.match(/(?:kcal|calorias)(?:\s+totales)?\s*[:|]?\s*(\d[\d.,]*)/); return m ? parseKcal(m[1]) : null; };

/**
 * Separa un texto en protocolos de nutrición y sesiones de entrenamiento.
 * `only` = "diet" | "routine" obliga a leerlo todo como un solo tipo.
 * → { diet, routine, loose: renglones sin clasificar, notices: avisos para revisar }
 */
export function parseProgram(text, { only = null } = {}) {
  const L = str(text).normalize("NFC").replace(/ /g, " ").split(/\r?\n/).map((l) => l.trim());
  const bare = (l) => l.replace(/^[•*▪●○#_\s]+/, "").replace(/^[-–]\s+/, "").replace(/[*_]+$/, "").trim();
  const N = L.map((l) => strip(bare(l)));
  const diet = { tabs: [], week: emptyWeek(), notes: [] }, routine = { tabs: [], week: emptyWeek(), notes: [] };
  const loose = [], notices = new Set();
  let sec = only, tab = null, meal = null, ses = null, mode = "", cols = null, dayCols = null; // dayCols: tabla cuya primera columna es el día
  const pend = {};

  const isEx = (i) => EX_RX.test(N[i]) || !!tableHead(L[i]);
  // Qué tipo de contenido viene después de un encabezado ambiguo ("Lunes", "Descanso activo")
  const ahead = (i) => {
    for (let j = i + 1, n = 0; j < L.length && n < 14; j++) {
      if (!N[j]) continue; n++;
      if (matchMeal(L[j]) || DIET_SEC_RX.test(N[j])) return "diet";
      if (isEx(j) || MUSCLE_RX.test(N[j]) || ROUT_SEC_RX.test(N[j])) return "routine";
    }
    return null;
  };
  const assign = (plan, t, days) => days.forEach((k) => {
    if (plan.week[k] && plan.week[k] !== t.id) notices.add(`${DAY_LABEL[k]} aparece en más de un ${plan === diet ? "protocolo de nutrición" : "entrenamiento"}; quedó el último.`);
    plan.week[k] = t.id;
  });
  const openTab = (name, days = [], type) => {
    sec = "diet"; meal = null; mode = "";
    tab = { id: newId(), name: nice(name) || "Plan diario", type: type || typeOfProtocol(name), meals: [], notes: [], target: { ...pend } };
    diet.tabs.push(tab); assign(diet, tab, days);
  };
  const openSes = (name, days = [], type, auto = false) => {
    sec = "routine"; mode = ""; cols = null;
    const t = type || typeOfSession(name);
    const same = t === "descanso" && routine.tabs.find((x) => x.type === "descanso" && !x.text.length); // un solo «Descanso total»
    ses = same || { id: newId(), name: t === "descanso" ? "Descanso total" : nice(name) || "Sesión", type: t, text: [], cardio: [], notes: [], auto, byDay: days.length > 0 };
    if (!same) routine.tabs.push(ses);
    assign(routine, ses, days);
  };
  const addEx = (line) => { if (ses.type === "descanso") { ses.type = "activo"; ses.name = "Descanso activo"; } ses.auto = false; ses.text.push(line.replace(BULLET_RX, "").replace(/\s*\|\s*/g, " · ").trim()); };
  const addNote = (t) => {
    const plan = sec === "routine" ? routine : diet, cur = sec === "routine" ? ses : tab;
    (mode === "notesAll" || !cur ? plan : cur).notes.push(t);
  };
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
    if (short && ROUT_SEC_RX.test(n)) { if (!only) { sec = "routine"; mode = ""; ses = null; cols = null; } return; }

    // 2. Días: "Lunes", "Lunes y jueves — Pecho", "Día 1: Pierna"
    const dh = dayHead(i);
    if (dh) {
      const r = strip(dh.rest), m = dh.rest ? matchMeal(dh.rest) : null;
      const w = only || (EX_RX.test(r) || MUSCLE_RX.test(r) ? "routine" : m ? "diet" : ahead(i) && !REST_DAY_RX.test(r) ? ahead(i) : sec || ahead(i) || "routine");
      if (dh.numbered) notices.add("Los «Día 1, Día 2…» se acomodaron a partir del lunes. Revisa los días.");
      if (w === "diet") {
        if (tab && !tab.meals.length && !dh.rest) { assign(diet, tab, dh.days); return; } // los días del protocolo que acaba de empezar
        openTab(dh.rest && !m ? dh.rest : dh.label, dh.days, dh.rest && !m ? undefined : "custom");
        if (m) { meal = { name: m.name, text: m.rest ? [m.rest] : [] }; tab.meals.push(meal); }
        return;
      }
      const inTable = dayCols && dh.piped && dh.rest.includes("|");
      const ex = inTable || dh.rest && (EX_RX.test(r) || (dh.piped && !MUSCLE_RX.test(r) && !REST_DAY_RX.test(r)));
      if (ex) { // tabla con el día repetido en cada renglón: es la misma sesión
        if (!ses || !dh.days.every((k) => routine.week[k] === ses.id)) openSes(dh.label, dh.days, "entreno");
        if (inTable) cols = dayCols;
        addEx((inTable && tableRow(dh.rest, dayCols)) || dh.rest); return;
      }
      openSes(dh.rest || dh.label, dh.days, dh.rest ? undefined : "entreno", !dh.rest);
      return;
    }

    // 3. Indicaciones
    const nt = n.match(NOTES_RX);
    if (nt) {
      mode = /general/.test(nt[0]) ? "notesAll" : "notes"; meal = null;
      const rest = bare(line).slice(nt[0].length).replace(LEAD_SEP, "").trim();
      if (rest) addNote(rest);
      return;
    }

    // 4. Protocolos de nutrición, comidas y metas
    if (only !== "routine") {
      if (short && !EX_RX.test(n) && PROTO_RX.some((r) => r.test(n)) && (only || ahead(i) || sec) === "diet") {
        const kc = kcalIn(n);
        let name = bare(line).replace(/\s*\(([^)]*)\)/g, (x, a) => (onlyDays(a) ? "" : x)).replace(/\s*[:\-–—|]\s*([^:|]*)$/, (x, a) => (onlyDays(a) ? "" : x));
        if (kc) name = name.replace(/[\s\-–—|(:,·]*[\d.,]+\s*(?:kcal|calor[ií]as)\s*\)?/i, "");
        openTab(name.replace(TAIL_DAYS_RX, "") || name, daysIn(n)); if (kc) tab.target.kcal = kc;
        return;
      }
      const m = matchMeal(line);
      if (m) {
        if (!tab) openTab("Plan diario", [], "custom");
        sec = "diet"; mode = "";
        // Tablas: "Desayuno | 2 huevos" y "Desayuno | 1 taza de avena" son la misma comida
        if (meal && meal.name === m.name && m.rest && line.includes("|")) { meal.text.push(m.rest); return; }
        meal = { name: m.name, text: m.rest ? [m.rest] : [] }; tab.meals.push(meal);
        return;
      }
      if (sec !== "routine" || !ses) {
        const kc = kcalIn(n), isMac = n.length < 90 && /\d+\s*g\b/.test(n) && (/^macros?\b/.test(n) || (!meal && /proteina|carbohidrato|grasa|\bp\s*:?\s*\d/.test(n)));
        const total = /^(?:total|calor|plan|kcal|meta|requerimiento|macros?)/.test(n);
        if ((kc && n.length < 70 && (!meal || total)) || isMac) {
          const t = tab && sec === "diet" ? tab.target : pend;
          if (kc >= 500 && kc <= 10000) t.kcal ||= kc;
          if (/\d+\s*g\b/.test(n)) Object.entries(parseMacroText(txt)).forEach(([k, v]) => { if (v) t[k] ||= v; });
          return;
        }
      }
    }

    // 5. Sesiones de entrenamiento
    if (only !== "diet" && (sec !== "diet" || isEx(i) || (short && MUSCLE_RX.test(n) && ahead(i) === "routine"))) {
      if (sec === "diet" && meal && !tableHead(line) && !(short && MUSCLE_RX.test(n))) { meal.text.push(txt); return; } // "Arroz 2x100" dentro de una comida
      const c = n.match(CARDIO_RX);
      if (c) {
        const rest = bare(line).slice(c[0].length).replace(LEAD_SEP, "").replace(/\s*\|\s*/g, " — ").trim();
        if (!ses) { if (rest) routine.notes.push(`Cardio: ${rest}`); else openSes("Cardio", [], "cardio"); return; }
        if (rest) { ses.cardio.push(rest); mode = ""; } else mode = "cardio";
        ses.auto = false; return;
      }
      const th = tableHead(line);
      if (th && /^dias?\s*\|/.test(strip(line).trim())) { dayCols = th.slice(1); return; }
      if (th) { dayCols = null; if (!ses) openSes("Sesión 1"); cols = th; return; }
      const sx = short && n.match(SESSION_RX);
      if (sx) { const rest = bare(line).slice(sx[0].length).replace(LEAD_SEP, "").trim(); openSes(rest || bare(line)); return; }
      if (short && REST_DAY_RX.test(n)) {
        if (ses?.auto) { // "Miércoles" y en el siguiente renglón "Descanso"
          const days = DAYS_ORDER.filter((k) => routine.week[k] === ses.id);
          routine.tabs.splice(routine.tabs.indexOf(ses), 1); days.forEach((k) => (routine.week[k] = null));
          openSes(bare(line), days);
        } else openSes(bare(line));
        return;
      }
      if (short && MUSCLE_RX.test(n)) {
        if (ses?.auto) { ses.name = nice(line); ses.auto = false; return; }
        if (ses?.byDay && sec === "routine") { ses.text.push(`${nice(line)}:`); return; } // subtítulo dentro del mismo día
        openSes(bare(line)); return;
      }
      if (sec === "routine" || isEx(i)) {
        if (mode.startsWith("notes") && !isEx(i)) { addNote(txt); return; }
        if (mode === "cardio" && !EX_RX.test(n)) { ses.cardio.push(txt); return; }
        mode = "";
        if (!ses) { if (!isEx(i)) { routine.notes.push(txt); return; } openSes("Sesión 1"); }
        sec = "routine";
        const row = cols && cols === dayCols ? line.replace(/^\s*\|\s*/, "") : line; // celda del día vacía: sigue siendo el mismo día
        addEx((cols && tableRow(row, cols)) || row);
        return;
      }
    }

    // 6. Lo demás va con lo que esté abierto
    if (mode.startsWith("notes")) addNote(txt);
    else if (meal) meal.text.push(txt);
    else if (tab) { if (!tab.meals.length && onlyDays(line)) assign(diet, tab, daysIn(line)); else tab.notes.push(txt); }
    else if (sec === "diet" && !only) diet.notes.push(txt);
    else loose.push(txt);
  });

  // Un encabezado que se quedó sin contenido ("Domingo libre") no se pierde: queda por revisar
  diet.tabs.filter((t) => !t.meals.length && !t.notes.length).forEach((t) => { const d = DAYS_ORDER.filter((k) => diet.week[k] === t.id); loose.push(d.length && daysText(d) !== t.name ? `${daysText(d)}: ${t.name}` : t.name); });
  const j = (a) => a.join("\n");
  const out = {
    diet: { tabs: diet.tabs.filter((t) => t.meals.length || t.notes.length).map((t) => ({ ...t, notes: j(t.notes), meals: t.meals.map((m) => ({ name: m.name, text: j(m.text) })) })), week: diet.week, notes: j(diet.notes) },
    routine: { tabs: routine.tabs.map(({ auto, byDay, ...t }) => ({ ...t, text: j(t.text), cardio: j(t.cardio), notes: j(t.notes) })), week: routine.week, notes: j(routine.notes) },
  };
  out.diet.week = cleanWeek(out.diet.week, out.diet.tabs); out.routine.week = cleanWeek(out.routine.week, out.routine.tabs);
  if (out.diet.tabs.some((t) => t.meals.length > MAX_MEALS)) notices.add(`Hay un protocolo con más de ${MAX_MEALS} comidas; revisa que se haya separado bien.`);
  if (out.diet.tabs.length === 1 && !DAYS_ORDER.some((k) => out.diet.week[k])) DAYS_ORDER.forEach((k) => (out.diet.week[k] = out.diet.tabs[0].id));
  else if (suggestDietWeek(out.diet, out.routine)) notices.add("La nutrición de cada día se asignó según los días de entrenamiento y descanso. Revísala.");
  return { ...out, loose, notices: [...notices] };
}
