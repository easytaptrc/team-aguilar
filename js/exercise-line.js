// Un ejercicio ↔ sus seis campos: nombre, series, repeticiones, descanso, técnica y notas.
// Entiende campos explícitos («Series: 3»), barras («Press | 3 x 8-10 | 90 s») y texto corrido («Press 3x8-10 descanso 90 s»).
// Solo funciones puras. Nunca completa un dato que no esté escrito: lo que falta se queda vacío.
import { str, strip, cap } from "./text.js";

export const FIELDS = ["name", "sets", "reps", "rest", "tech", "note"];
export const blankExercise = (o = {}) => ({ name: "", sets: "", reps: "", rest: "", tech: "", note: "", ...o });
export const BULLET_RX = /^(?:[•*▪●○◦‣▸►➤➜→✓✔✅☑·]\s*|[-–—+]\s+)/;
export const INDEX_RX = /^(?:(?:#\s*)?\d{1,2}\s*(?:\.-|[.)°º]|[-–]\s)|[A-H]\d{1,2}\s*(?:[.):]|[-–]\s|\s(?=[A-ZÁÉÍÓÚÑ])))\s*(?=[^\d\s.,)])/;

/* ================= Vocabulario (siempre sobre texto sin acentos y en minúsculas) ================= */
const DASH = "(?:-|–|—|\\ba\\b|\\bal\\b|\\bto\\b)";
const UNIT_T = "(?:segundos?|segs?\\b\\.?|secs?\\b|minutos?|mins?\\b\\.?|s\\b|m\\b|''|[\"”″'’′])";
const T1 = `\\d{1,3}(?:[:.,]\\d{1,2})?(?:\\s*(?:${DASH}|\\bo\\b)\\s*\\d{1,3}(?:[:.,]\\d{1,2})?)?`;
const TIME = `${T1}\\s*${UNIT_T}(?:\\s*(?:${DASH}|\\by\\b)?\\s*(?:${T1}\\s*${UNIT_T}|medio\\b))?`;
const SIDE = "(?:lados?|piernas?|brazos?|manos?|pies?|lateral(?:es)?|extremidad)";
const PER = `\\s*\\(?\\s*(?:(?:por|con|cada|c\\/|x|\\/)\\s*(?:cada\\s+)?${SIDE}\\b|c\\/u\\b|cada\\s+un[oa]\\b)\\s*\\)?`;
const UNIT_R = "(?:segundos?|segs?\\b\\.?|s\\b|minutos?|mins?\\b\\.?|[\"”″]|metros?\\b|mts?\\b|m\\b|pasos?\\b|km\\b|cal(?:orias)?\\b)";
const ITEM = `\\d{1,4}(?:\\s*${DASH}\\s*\\d{1,4}(?!\\d|\\s*(?:kgs?\\b|lbs?\\b|%|x\\s*\\d(?![\\d\\s,.-]*(?:kgs?|lbs?)\\b)|rir\\b|rpe\\b)))?`;
const PYRAMID = "\\d{1,3}(?:\\s*[-–]\\s*\\d{1,3}(?!\\d|\\s*(?:s\\b|seg|min))){2,}"; // 12-10-8-6
const LIST = `(?:${PYRAMID}|${ITEM})(?:\\s*[,\\/]\\s*(?!${ITEM}\\s*(?:${UNIT_T}|kgs?\\b|lbs?\\b|%|x\\b|x\\d|rir|rpe|series?))${ITEM})*`;
const REPS = `(?:${LIST}(?:\\s*${UNIT_R})?\\+?(?:\\s*(?:reps?\\b\\.?|repeticion(?:es)?\\b))?(?:${PER})?|(?:(?:al|hasta(?:\\s+el)?)\\s+)?fallo\\b|amrap\\b|max(?:im[oa]s?)?\\b(?:\\s*(?:reps?|repeticiones)\\b)?)`;
const SETS = `\\d{1,2}(?:\\s*${DASH}\\s*\\d{1,2})?`;
const SWORD = "(?:series?|sets?|rondas?|vueltas?)(?:\\s+(?:efectivas?|de\\s+trabajo|totales|pesadas?))?";
const g = (src) => new RegExp(src, "g");
// «3 x 8-10», «3 series de 8 a 10 repeticiones», «3 series, 12 reps»
const DOSE_RX = new RegExp(`(?<![\\d.,:])(${SETS})\\s*(?:${SWORD}\\s*(?:(?:x|×|✕|\\*|de|por|of|a|:|,|\\/|-|–|—)\\s*)?(?:de\\s+)?|(?:x|×|✕|\\*)\\s*)(${REPS})`);
// «8-10 reps x 3 series»: primero las repeticiones
const REVERSE_RX = new RegExp(`(?<![\\d.,:])(${LIST})\\s*(?:reps?\\b\\.?|repeticion(?:es)?\\b)(?:${PER})?\\s*(?:x|×|por|,|en|-|–|—)?\\s*(${SETS})\\s*${SWORD}(?![a-z])`);
// «40 s x 3 series», «15 x 4 series»
const REVERSE_X_RX = new RegExp(`(?<![\\d.,:x×])(${LIST}(?:\\s*${UNIT_R})?(?:${PER})?)\\s*(?:x|×)\\s*(${SETS})\\s*${SWORD}(?![a-z])`);
const OPEN_SETS_RX = /(?<![\d.,:])(\d{1,2})\s*(?:x|×)\s*$/; // «Sentadilla 4x»: faltan las repeticiones
const OPEN_REPS_RX = new RegExp(`(?<=[a-z)]\\s*)(?:\\s|^)(?:x|×)\\s*(${LIST}(?:\\s*${UNIT_R})?(?:${PER})?)(?!\\s*(?:kgs?|lbs?)\\b)`); // «Remo x 12»: faltan las series
const PYRAMID_RX = new RegExp(`(?:(piramid\\w+)\\s*(?:de|:)?\\s*)?(?<![\\d.,:-])(${PYRAMID})`);
const SETS_RX = new RegExp(`(?<![\\d.,:]|ultim[ao]s?\\s|primer[ao]s?\\s)(${SETS})\\s*${SWORD}(?![a-z])|\\b(?:series?|sets?)\\s+(${SETS})(?![\\d%])`);
const REPS_RX = new RegExp(`(?<![\\d.,:])(${LIST}\\+?)\\s*(?:reps?\\b\\.?|repeticion(?:es)?\\b)(${PER})?|\\b(?:reps?|repeticiones)\\s+(${LIST}(?:${PER})?)`);
const NOUN = "(?:descans(?:os?|a|ar|ando)|desc\\b\\.?|rest\\b(?![ -]?paus)|recuperacion|pausas?)";
const AFTER = "(?:\\s*(?:entre|por|cada)\\s+(?:series?|sets?|ejercicios?|rondas?)\\b)?";
const REST_AFTER = new RegExp(`\\b${NOUN}${AFTER}\\s*(?:de|por|:|=)?\\s*(${TIME})${AFTER}`);
const REST_BEFORE = new RegExp(`(?<![\\d:.,-])(${TIME})\\s*(?:de\\s+)?${NOUN}${AFTER}`);
const REST_BARE = new RegExp(`\\b(?:descansos?|desc\\b\\.?)${AFTER}\\s*(?:de|:|=)?\\s*(${T1})(?!\\s*(?:x|×|kg|reps?|series?|\\d))`);
const REST_NONE = /\bsin\s+descansos?\b/;
// Técnicas. «En la última serie» forma parte de la técnica, no es una cantidad de series.
const ON_SET = "(?:\\s+(?:solo\\s+)?(?:en|a)\\s+(?:la\\s+|las\\s+|el\\s+|los\\s+|cada\\s+|todas\\s+las\\s+)?(?:(?:ultim|primer)[ao]s?\\s+)?(?:\\d\\s+)?(?:series?|sets?)\\b(?:\\s+final(?:es)?)?)?";
const LAST = "(?:(?:en\\s+)?(?:la\\s+|las\\s+|el\\s+)?ultim[ao]s?\\s+(?:\\d\\s+)?(?:series?|sets?)\\s*(?:en|con|a|:)?\\s*)?";
const EFFORT = `\\brm\\s*:?\\s*(?:al\\s+)?\\d{2,3}(?:\\s*-\\s*\\d{2,3})?\\s*%|(?:tempo|cadencia)\\s*:?\\s*(?:de\\s+)?(?:[\\dx](?:\\s*[-–.:\\/]\\s*[\\dx]){1,3}(?!\\d)|[\\dx]{3,4}\\b|(?:lent|controlad|normal|explosiv)\\w*)|(?:\\ba\\s+)?\\brir\\s*:?\\s*(?:de\\s+)?\\d(?:[.,]5)?(?:\\s*(?:${DASH}|\\bo\\b)\\s*\\d(?:[.,]5)?)?|(?<![\\d-]|[x×]\\s*)\\d(?:\\s*${DASH}\\s*\\d)?\\s*(?:de\\s+)?rir\\b(?!\\s*:?\\s*\\d)|@?\\s*\\brpe\\s*:?\\s*(?:de\\s+)?\\d{1,2}(?:[.,]5)?(?:\\s*${DASH}\\s*\\d{1,2}(?:[.,]5)?)?|@\\s*\\d(?:[.,]5)?(?![\\d%]|\\s*(?:kg|lb|%))|(?:\\bal\\s+|@\\s*)?\\d{2,3}(?:\\s*${DASH}\\s*\\d{2,3})?\\s*%\\s*(?:del?\\s+)?(?:tu\\s+)?1?\\s*rm\\b`;
const PAIR = "(?:\\s+(?:con|de)\\s+(?:el\\s+|la\\s+)?[^\\u0001|;,.(\\d]+)?";
const METHOD = `${LAST}(?:(?:(?:doble|triple)\\s+)?drop[ -]?sets?(?:\\s+(?:doble|triple|mecanico))?|series?\\s+descendentes?|(?:super[ -]?series?|super[ -]?sets?|bi[ -]?series?|tri[ -]?series?|tri[ -]?sets?|series?\\s+gigantes?|giant\\s+sets?)${PAIR}|rest[ -]?paus(?:e|a)(?:\\s+(?:de\\s+)?\\d+(?:\\s*-\\s*\\d+)?\\s*s(?:eg\\w*)?\\b)?|myo[ -]?reps?(?:\\s+match)?|cluster(?:\\s*sets?)?|fst[ -]?7|top\\s*sets?|back[ -]?off(?:\\s*sets?)?|(?:repeticiones|reps)\\s+forzadas|bfr\\b|(?<![x×\\d-])(?<![x×]\\s)21s\\b|emom\\b|tabata\\b)${ON_SET}`;
const TECH_RX = g(`(?:${EFFORT}|(?<![a-z])${METHOD}(?![a-z]))`);
// Palabras que también forman parte de nombres («plancha isométrica»): solo son técnica después de las series
const SOFT_RX = g(`(?<![a-z])${LAST}(?:piramid\\w+(?:\\s+(?:ascendente|descendente|invertida))?|descendentes?|(?:fase\\s+)?negativas?(?:\\s+lentas?)?|(?:fase\\s+)?excentric\\w+(?:\\s+(?:lent|controlad)\\w+)?|isometric\\w+(?:\\s+final)?|(?:(?:repeticiones|reps)\\s+)?parciales(?:\\s+al\\s+final)?|(?:hasta\\s+(?:el\\s+)?|al\\s+)fallo(?:\\s+tecnico|\\s+muscular)?|amrap)${ON_SET}(?![a-z])`);

/** Etiquetas «campo: valor», de la más específica a la más general */
const LABELS = [
  ["name", "nombre(?:\\s+del\\s+ejercicio)?|ejercicio(?:\\s*(?:#|n[o°º]\\.?)?\\s*\\d{1,2})?|movimiento"],
  ["both", "(?:series?|sets?)\\s*(?:y|x|×|\\/|por|&|-)\\s*(?:repeticiones|reps?)|volumen|prescripcion|esquema"],
  ["sets", "(?:(?:numero|no\\.?|n°)\\s*(?:de\\s+)?)?(?:series?|sets?|rondas?)(?:\\s+(?:efectivas?|de\\s+trabajo|totales))?"],
  ["rest", "(?:tiempos?\\s+de\\s+)?(?:descansos?|pausas?|recuperacion|rest)(?:\\s+(?:entre|por)\\s+(?:series?|sets?|ejercicios?))?|desc\\.?"],
  ["reps", "(?:rango\\s+de\\s+)?(?:reps?\\.?|repeticiones?)(?:\\s+(?:objetivo|por\\s+serie))?|rango|tiempo|duracion|distancia"],
  ["effort", "tempo|cadencia|rir|rpe"],
  ["tech", "tecnicas?(?:\\s+(?:de\\s+(?:intensidad|intensificacion)|avanzadas?|especial(?:es)?))?|metodos?|intensificador(?:es)?|intensidad|esfuerzo"],
  ["note", "notas?(?:\\s+(?:tecnicas?|del\\s+coach))?|observacion(?:es)?|indicacion(?:es)?|comentarios?|tips?|consejos?|ejecucion|claves?(?:\\s+tecnicas?)?"],
  ["keep", "pesos?(?:\\s+sugerido)?|cargas?|alternativas?|variantes?|sustitut[oa]s?|equipo|musculos?|enfoque|objetivo|agarre|video"],
];
const LABEL_RX = g(`(?<=^|[\\s|,;.(•·\\u0001–—-])(?:${LABELS.map(([k, r]) => `(?<${k}>${r})`).join("|")})\\s*[:=]\\s*`);
export const labelOf = (m) => LABELS.find(([k]) => m.groups[k] !== undefined)[0];

/* ================= Limpieza ================= */
const HOLE = "\u0001";
const balance = (s) => { const o = (s.match(/\(/g) || []).length, c = (s.match(/\)/g) || []).length; return o === c ? s : c > o ? s.replace(/\)(?!.*\))/, "") : s.replace(/\((?!.*\()/, ""); };
const trimSep = (s) => balance(str(s)).replace(/\(\s*\)|\[\s*\]/g, " ").replace(/^[\s·|,;:.+)\]\-–—/]+(?![\d%])|^[\s·|,;:.]+|[\s·|,;:+([\-–—/]+$/g, "").replace(/\s{2,}/g, " ").trim();
const fixTime = (s) => str(s).trim().replace(/^(?:de|:)\s+/i, "").replace(/''|["”″]/g, " s").replace(/['’′]/g, " min").replace(/(\d)\s*(?:-|–|—|\ba\b|\bal\b)\s*(?=\d)/g, "$1-").replace(/\s+/g, " ").replace(/\s*[.,;]$/, "").trim();
const fixReps = (s) => str(s).replace(/(\d)\s*(?:-|–|—|\ba\b|\bal\b)\s*(?=\d)/gi, "$1-").replace(/\s*\b(?:reps?\b\.?|repetici[oó]n(?:es)?\b)/gi, "").replace(/(\d)\s*["”″]/g, "$1 s").replace(/\(\s*((?:por|cada|c\/|x)[^()]*)\)/i, "$1").replace(/\s+/g, " ").trim();
const none = (v) => /^(?:[-–—.]*|n\/?a|ningun[oa]|no aplica)$/i.test(str(v).trim());
const seconds = (v) => { const n = parseFloat(str(v).replace(",", ".")); return /min|^\s*\d+[\d\s-]*m\b|['’′]/i.test(v) && !/''/.test(v) ? n * 60 : n; };
const TIMED_NAME = /planch|plank|hollow|isometric|puente lateral|wall sit|sentadilla en pared|farmer|granjero|walk|carry|trineo|sprint|colgarse|sost/; // ejercicios que se miden por tiempo o distancia
const isTime = (v) => new RegExp(`^${TIME}$`).test(strip(v).trim());

/* ================= Texto corrido ================= */
/** Extrae series, repeticiones, descanso y técnica de un texto; lo demás queda en `parts` (antes y después de lo extraído) */
function scan(text) {
  let t = str(text).replace(/[([]\s*(\d[\d\s\-–,/]*?(?:\s*(?:reps?|repeticiones))?)\s*[)\]]/gi, " $1 "), n = strip(t), dosed = false;
  const out = { sets: [], reps: [], rest: "", techs: [] };
  const cut = (i, len) => { const v = t.slice(i, i + len); t = `${t.slice(0, i)} ${HOLE} ${t.slice(i + len)}`; n = strip(t); return v; };
  const each = (rx, from, fn) => { const ms = [...n.matchAll(rx)].filter((m) => m.index >= from); const vals = ms.map((m) => t.slice(m.index, m.index + m[0].length)); ms.reverse().forEach((m) => cut(m.index, m[0].length)); vals.forEach(fn); };
  // Los índices del texto sin acentos valen en el original porque ambos miden lo mismo
  const grab = (m, k = 1) => { const at = m.index + m[0].lastIndexOf(m[k]); return t.slice(at, at + m[k].length); };
  each(TECH_RX, 0, (v) => out.techs.push(trimSep(v)));
  const none = n.match(REST_NONE); if (none) out.rest = cut(none.index, none[0].length).trim();
  for (const rx of [REST_AFTER, REST_BEFORE, REST_BARE]) {
    if (out.rest) break;
    const m = n.match(rx); if (!m) continue;
    let v = grab(m); const own = strip(v).match(new RegExp(`^.*?${UNIT_T}\\s+[-–—]\\s+(?=\\d)`));
    if (own && /(?:x|×|de|:)\s*$/.test(n.slice(0, m.index))) { m.index += m[0].indexOf(m[1]) + own[0].length; m[0] = m[0].slice(m[0].indexOf(m[1]) + own[0].length); v = v.slice(own[0].length); } // «3 series de 30 seg – 30 seg de descanso»
    if (/paus/.test(m[0]) && seconds(v) < 20) continue; // «pausa de 1 s abajo» es ejecución, no descanso
    out.rest = fixTime(v); cut(m.index, m[0].length);
  }
  const top = (v) => Math.max(...v.match(/\d+/g)), rx = n.match(REVERSE_X_RX), revX = rx && top(rx[2]) <= top(rx[1]) ? rx : null, rev = revX || n.match(REVERSE_RX);
  if (revX) { const sets = grab(revX, 2), reps = grab(revX, 1); out.sets.push(fixReps(sets)); out.reps.push(fixReps(reps)); cut(revX.index, revX[0].length); dosed = true; }
  else if (rev && !new RegExp(`^${SETS}\\s*(?:x|×)`).test(n.slice(rev.index))) {
    const v = t.slice(rev.index, rev.index + rev[0].length), sets = grab(rev, 2);
    out.sets.push(fixReps(sets)); out.reps.push(fixReps(v.slice(0, v.lastIndexOf(sets)).replace(/\s*(?:x|×|por|,|en|-|–|—)?\s*$/i, ""))); cut(rev.index, rev[0].length); dosed = true;
  }
  for (let m, i = 0; !rev && i < 4 && (m = n.match(DOSE_RX)); i++) { // «1x20 + 3x8-10» lleva dos
    const set0 = grab(m, 1), down = set0.match(/^(\d+)\s*[-–—]\s*(\d+)$/), skip = down && Number(down[1]) > Number(down[2]) ? set0.length - down[2].length : 0; // «Prensa 45 - 4x12»
    const sets = set0.slice(skip), between = m[0].slice(m[1].length, m[0].length - m[2].length);
    let reps = grab(m, 2), len = m[0].length;
    // «3 series, 2 min»: ese tiempo puede ser el descanso; se decide después, viendo el renglón completo
    if (/[a-z]/.test(between.replace(/x/g, "")) && /[,:/–—-]\s*$/.test(between) && isTime(reps)) break;
    // «3x10 - 90 s»: 90 s no es parte del rango de repeticiones
    const gap = reps.match(/^(\d{1,3})(\s+[-–—]\s+)(\d{1,4})/);
    const a = Number(gap?.[1]), b = Number(gap?.[3]), timed = gap && new RegExp(`^\\s*${UNIT_T}`).test(strip(reps.slice(gap[0].length))); // «4x8 – 2 min»
    if (gap && (b > a * 3 || (timed && (b < a || b > a * 2 || /^\s*m/i.test(reps.slice(gap[0].length)) || !TIMED_NAME.test(n.slice(0, m.index)))))) { len -= reps.length - gap[1].length; reps = gap[1]; }
    out.sets.push(fixReps(sets)); out.reps.push(fixReps(reps)); cut(m.index + skip, len - skip); dosed = true;
  }
  if (!out.sets.length) { const m = n.match(SETS_RX); if (m) { out.sets.push(fixReps(grab(m, m[1] ? 1 : 2))); cut(m.index, m[0].length); } }
  if (!out.reps.length) { const m = n.match(REPS_RX); if (m) { const v = m[1] ? t.slice(m.index, m.index + m[0].length) : grab(m, 3); out.reps.push(fixReps(v)); cut(m.index, m[0].length); } }
  if (!out.reps.length) {
    const m = n.match(PYRAMID_RX), x = !m && n.match(OPEN_REPS_RX);
    if (m && (m[1] || m[2].match(/\d+/g).some((v) => v >= 10))) { if (m[1]) out.techs.push(grab(m, 1)); out.reps.push(fixReps(grab(m, 2))); cut(m.index, m[0].length); }
    else if (x) { out.reps.push(fixReps(grab(x, 1))); cut(x.index, x[0].length); }
  }
  if (!out.sets.length && !out.reps.length) { const m = n.match(OPEN_SETS_RX); if (m) { out.sets.push(m[1]); cut(m.index, m[0].length); } }
  const first = n.indexOf(HOLE);
  if (first >= 0) each(SOFT_RX, first, (v) => out.techs.push(trimSep(v)));
  const at = t.indexOf(HOLE), join = (x) => trimSep(x).replace(/\s+(?:con|de|por|y|a|en|x)$/i, "").replace(/^(?:x|y|con|por)\s+(?=\d)/i, "").replace(/^(?:y|x)\s+/i, "");
  out.lead = at < 0 ? trimSep(t) : join(t.slice(0, at));
  out.tail = at < 0 ? [] : t.slice(at).split(HOLE).map((x) => join(x).replace(/^\(([^()]*)\)$/, "$1")).filter((x) => /[\p{L}\d]/u.test(x));
  out.hit = at >= 0; out.dosed = dosed;
  return out;
}

/** Escribe en el ejercicio lo que encontró scan(); regresa los tiempos sueltos para decidir después si son descanso */
function merge(e, s, { name = false, times }) {
  if (s.sets.length && !e.sets) e.sets = s.sets.join(" + ");
  if (s.reps.length && !e.reps) e.reps = s.reps.join(" + ");
  if (s.rest) e.rest ? addTo(e, "note", `Descanso ${s.rest}`) : (e.rest = s.rest);
  s.techs.forEach((v) => addTo(e, "tech", v, " + "));
  if (s.lead) name && !e.name ? (e.name = s.lead) : addTo(e, "note", s.lead);
  s.tail.flatMap(bits).forEach((v) => (isTime(v) ? times.push(v) : name && !e.name ? ((e.name = v), (e.after = true)) : addTo(e, "note", v)));
}
/** «90 seg - 40 kg»: varios datos con guion, si alguno es un tiempo */
const bits = (v) => { const p = v.split(/\s+[-–—]\s+|\s*;\s*|\s*,\s+(?=\d)/); return p.length > 1 && p.some(isTime) ? p : [v]; };
const addTo = (e, k, v, sep = " · ") => { v = str(v).trim(); if (v && !none(v)) e[k] = e[k] ? `${e[k]}${sep}${v}` : v; };

/** Guarda el valor de una etiqueta explícita. Se respeta tal cual; solo se separa si trae varios datos juntos. */
export function putField(e, kind, raw, label = "", times = []) {
  const v = balance(str(raw).trim().replace(/^[\s|,;·\-–—]+(?=\D)|[\s|,;·(–—-]+$/g, "")).trim();
  if (none(v)) return;
  const free = (x) => merge(e, scan(x), { times });
  if (kind === "name") { const s = scan(v); if (s.hit && (s.sets.length || s.reps.length)) merge(e, s, { name: true, times }); else e.name ||= v.replace(/\.$/, ""); }
  else if (kind === "both") { const s = scan(v); if (s.hit) free(v); else if (/^\d{1,2}$/.test(v)) e.sets ||= v; else addTo(e, "note", v); }
  else if (kind === "sets") {
    const m = v.match(new RegExp(`^(${SETS})\\s*(?:series?|sets?|rondas?)?\\s*\\.?$`, "i")), s = m ? null : scan(v);
    if (m) e.sets ? addTo(e, "note", `Series ${m[1]}`) : (e.sets = fixReps(m[1]));
    else if (s.dosed) free(v);
    else { const p = v.match(/^(\d{1,2}(?:\s*[-–]\s*\d{1,2})?)\s*(?:series?|sets?)?\s*[,;.]\s*(.+)$/i); if (p) { e.sets ||= fixReps(p[1]); free(p[2]); } else if (v.length <= 40) e.sets ||= v; else addTo(e, "note", v); }
  } else if (kind === "reps") {
    const s = scan(v.replace(/\b(?:reps?|repeticiones)\b\.?/gi, " "));
    if (e.reps) return addTo(e, "note", label ? `${label}: ${v}` : v);
    if (!s.techs.length && !s.rest && !s.dosed) e.reps = fixReps(v).replace(/\.$/, "");
    else { e.reps = fixReps(s.dosed ? s.reps.join(" + ") : s.lead || s.tail.shift() || v); if (s.dosed) e.sets ||= s.sets.join(" + "); if (s.rest) e.rest ||= s.rest; s.techs.forEach((x) => addTo(e, "tech", x, " + ")); s.tail.forEach((x) => addTo(e, "note", x)); }
  } else if (kind === "rest") {
    const m = strip(v).match(new RegExp(`^(${TIME})\\s*[-–—;,·]\\s+(?=[a-z@])`)); // «2 min – RIR 2»
    const x = fixTime(m ? v.slice(0, m[1].length) : v); if (m) free(v.slice(m[0].length)); e.rest ? addTo(e, "note", `Descanso: ${x}`) : (e.rest = x); }
  else if (kind === "effort") { const l = /^r/i.test(label) ? label.toUpperCase() : cap(label.toLowerCase()); addTo(e, "tech", strip(v).startsWith(strip(label)) ? v : `${l} ${v}`, " + "); }
  else if (kind === "tech") addTo(e, "tech", v.replace(/\.$/, ""), " + ");
  else addTo(e, "note", kind === "keep" ? `${cap(label)}: ${v}` : v);
}

function readCell(e, text, first, times) {
  const n = strip(text), marks = [...n.matchAll(LABEL_RX)];
  const pre = marks.length ? text.slice(0, marks[0].index) : text;
  if (/[\p{L}\d]/u.test(pre)) {
    const p = pre.trim(), pn = strip(p); let m;
    if (!first && (m = pn.match(/^desc(?:anso)?\.?\s+(?!activo|total)(.{1,30})$/)) && !new RegExp(`^${T1}\\s*[a-z]{4,}`).test(m[1].replace(/^\d.*(?:segundos?|minutos?).*$/, ""))) e.rest ||= fixTime(p.slice(p.length - m[1].length));
    else if (!first && /^tecnica\s+/.test(pn)) addTo(e, "tech", p.replace(/^\S+\s+/, ""), " + ");
    else if (!first && /^\d{1,2}(?:\s*[-–]\s*\d{1,2})?$/.test(p) && !e.sets) e.sets = fixReps(p);
    else if (!first && /^[\dx](?:\s*[-–]\s*[\dx]){2,3}$/i.test(p) && e.reps) addTo(e, "tech", p, " + ");
    else if (!first && new RegExp(`^${LIST}(?:${PER})?$`).test(pn) && !e.reps) e.reps = fixReps(p);
    else if (!first && isTime(p)) times.push(p);
    else {
      const s = scan(p);
      // Una celda que habla de una técnica se respeta completa («Drop set bajando 20%»)
      if (!first && s.techs.length && !s.sets.length && !s.reps.length && !s.rest && (s.lead || s.tail.length)) addTo(e, "tech", p, " + ");
      else merge(e, s, { name: first || !e.name, times });
    }
  }
  marks.forEach((m, i) => {
    const from = m.index + m[0].length, raw = text.slice(from, marks[i + 1]?.index ?? text.length);
    if (raw.trim()) putField(e, labelOf(m), raw, text.slice(m.index, from).replace(/\s*[:=]\s*$/, ""), times);
  });
}

const BLOCK_RX = /^(?:super[ -]?serie|super[ -]?set|bi[ -]?serie|tri[ -]?serie|tri[ -]?set|serie gigante|circuito|bloque|giant set)/;
/** Renglón que agrupa ejercicios: «Superserie 1:», «Bloque A», «Circuito (3 rondas)» */
export const isBlockTitle = (n) => BLOCK_RX.test(n) && n.replace(/\([^()]*\)/g, "").length <= 70 && n.length <= 160 && !/\d\s*(?:x|×)\s*\d/.test(n);

/** «Jalón neutro / 3 / 10-12 / 60 s», «Remo; 4; 10; 90 s»: campos en orden, separados siempre por el mismo signo */
const SPLIT_RX = new RegExp(`^([^|/;:]*?[a-zA-ZÀ-ÿ)])(\\s+[/–—-]\\s+|\\s*[;,]\\s+)(\\d{1,2})\\2(${LIST}(?:\\s*${UNIT_R})?(?:${PER})?|al fallo|fallo)(?:\\2(.+))?$`, "i");
/** Un renglón → { name, sets, reps, rest, tech, note }. Los subtítulos («Tríceps:») traen heading: true */
export function parseExercise(line) {
  const t = str(line).normalize("NFC").replace(/\s+/g, " ").trim().slice(0, 1200).replace(BULLET_RX, "").replace(INDEX_RX, "")
    .replace(SPLIT_RX, (m, name, sep, sets, reps, rest) => [name, sets, reps, rest].filter(Boolean).join(" | "));
  const e = blankExercise(), times = [];
  if (/:$/.test(t) && (!/\d/.test(t) || isBlockTitle(strip(t)))) return { ...e, name: t.slice(0, -1).trim(), heading: true };
  const cells = t.split(t.includes("|") ? /\s*\|\s*/ : /\s*·\s*/).map((c) => c.trim()).filter((c) => c && !none(c));
  if (cells.length > 1 && /^\d{1,2}$/.test(cells[0])) cells.shift(); // número de renglón de una tabla
  cells.forEach((c, i) => readCell(e, c, i === 0, times));
  // Tiempo suelto: es descanso si ya se sabe cuántas repeticiones van; si no, puede ser la duración («Plancha | 3 | 45 s»)
  times.forEach((v, i) => {
    if (!e.reps && e.sets && (times.length - i > 1 || seconds(v) <= 60)) e.reps = fixTime(v);
    else if (!e.rest) e.rest = fixTime(v); else addTo(e, "note", v);
  });
  if (!e.name && !e.sets && !e.reps && !e.rest && !e.tech && e.note && !LABEL_RX.test(strip(t))) { e.name = e.note; e.note = ""; }
  LABEL_RX.lastIndex = 0;
  if (e.name && !e.sets && !e.reps && !e.rest && !e.tech && !e.note && isTime(e.name)) { e.rest = fixTime(e.name); e.name = ""; } // renglón con puro tiempo
  const alt = e.name.match(/^(.+?)\s*\(((?:o|ó|u|alternativa:?)\s+[^()]+)\)$/i); // «Sentadilla (o prensa si no hay rack)»
  if (alt) { e.name = alt[1]; e.note = e.note ? `${alt[2]} · ${e.note}` : alt[2]; }
  const { after, ...clean } = e;
  return after ? Object.defineProperty(clean, "after", { value: true }) : clean; // `after`: el nombre venía después de las series
}

/** «15 sentadillas», «30 seg de plancha», «12 remos c/brazo» → ejercicio. Solo se usa dentro de listas y circuitos. */
const COUNT_RX = new RegExp(`^(${ITEM}(?:\\s*(?:segundos?|segs?\\b\\.?|s\\b))?)\\s+(?:(?:reps?|repeticiones)\\s+)?(?:de\\s+)?(?!(?:x|series?|sets?|rondas?|vueltas?|min\\w*|horas?|hrs?|dias?|semanas?|veces|kgs?|lbs?|litros?|l|g|gramos|ml|vasos?|km|m|metros?|reps?|repeticiones)\\b)(?=[a-z])`);
export function countFirst(text) {
  const t = str(text).trim(), m = strip(t).match(COUNT_RX); if (!m) return null;
  const e = parseExercise(t.slice(m[0].length)); if (e.heading || e.sets || e.reps || !e.name) return null;
  const side = strip(e.name).match(new RegExp(`${PER}$`)), per = side ? e.name.slice(side.index).trim() : "";
  return { ...e, name: cap(side ? e.name.slice(0, side.index).trim() : e.name), reps: [fixReps(t.slice(0, m[1].length)), per].filter(Boolean).join(" ") };
}

/* ================= Ejercicio → renglón ================= */
const withUnit = (r) => (/^\d+$/.test(str(r).trim()) ? `${str(r).trim()} s` : str(r).trim());
/** Renglón legible que se puede volver a leer sin perder nada. Si la forma corta no alcanza, escribe cada campo con su nombre. */
export function formatExercise(x) {
  const e = Object.fromEntries(FIELDS.map((k) => [k, str(x[k]).replace(/\s+/g, " ").trim()])); e.rest = withUnit(e.rest);
  if (x.heading) return `${e.name.replace(/:$/, "")}:`;
  const sr = e.sets && e.reps ? `${e.sets}x${e.reps}` : e.sets ? `${e.sets} series` : e.reps ? `${e.reps} reps` : "";
  const same = (l) => { const b = parseExercise(l); return !b.heading && FIELDS.every((k) => b[k] === e[k]); };
  const short = (tech) => [[e.name, sr].filter(Boolean).join(" "), e.rest && `desc ${e.rest}`, tech, e.note].filter(Boolean).join(" · ");
  for (const tech of [e.tech, e.tech && `técnica ${e.tech}`]) { const l = short(tech); if (same(l)) return l; }
  const v = (s) => s.replace(/\s*\|\s*/g, " / ");
  return [["Ejercicio", e.name], ["Series", e.sets], ["Reps", e.reps], ["Descanso", e.rest], ["Técnica", e.tech], ["Notas", e.note]].filter(([, y]) => y).map(([l, y]) => `${l}: ${v(y)}`).join(" | ");
}
/** «3 × 8-10», «3 series», «10 reps» para mostrar */
export const doseText = (e) => (e.sets && e.reps ? `${e.sets} × ${e.reps}` : e.sets ? `${e.sets} series` : e.reps ? `${e.reps} reps` : "");
