// Lector de programas de entrenamiento: texto libre → sesiones con ejercicios de seis campos.
//
// Trabaja por etapas, sin IA ni servicios externos:
//   1. prepare()  limpia Markdown, tablas, viñetas, emojis y símbolos, y conserva sangrías y renglones vacíos.
//   2. Reader     recorre los renglones con contexto: sabe si está en una sesión, en el cardio, en el calentamiento o en las
//                 indicaciones generales. Un renglón solo es ejercicio si su contexto y su forma lo confirman.
//   3. finish()   junta los días (resumen semanal + detalle), los descansos y los avisos.
// Regla de oro: no inventa ni descarta. Lo que no se entiende se guarda como indicación o en `loose`, con un aviso.
// Funciones puras: se prueban con `node pruebas/entrenamiento.test.mjs`.
import { str, strip, cap } from "./text.js";
import { DAYS_ORDER, DAY_LABEL, MUSCLE_RX, musclesOf, newId, newSession, emptyWeek, emptyGuides, daysText, blankExercise } from "./plan-model.js";
import { DAY, DAY_LIST, daysIn, onlyDays } from "./plan-days.js";
import { parseExercise, putField, isBlockTitle, countFirst } from "./exercise-line.js";

/* ================= 1. Limpieza ================= */
const EMOJI = "(?:\\p{Extended_Pictographic}|[\\u{1F1E6}-\\u{1F1FF}\\u{1F3FB}-\\u{1F3FF}\\u200d\\ufe0f\\u20e3])+";
const EMOJI_RX = new RegExp(EMOJI, "gu"), LEAD_EMOJI_RX = new RegExp(`^(\\*\\*|__)?${EMOJI}\\s*`, "u");
const BULLET = /^(?:[•*▪●○◦‣▸►➤➜→✓✔✅☑·]\s+|[•▪●○◦‣▸►➤➜→✓✔✅☑·](?=\S)|[-–—+]\s+)/;
const CODE = /^(\*\*|__)?([A-H])(\d{1,2})\s*(?:[.):]|[-–—]\s|\s(?=[A-ZÁÉÍÓÚÑ]))\s*(\*\*|__)?\s*(?=[^\d\s.,)])/; // «A1. Press», «B2) Remo»
const NUMBER = /^(\*\*|__)?(?:#\s*)?(\d{1,2})\s*(?:\.-|[.)°º]|-(?=\s))\s*(\*\*|__)?\s*(?=[^\d\s.,)])/;
const LETTER = /^(\*\*|__)?([a-h])\)\s*(\*\*|__)?\s*(?=\p{L})/u; // «a) Curl con barra»
const clean = (s) => s
  .replace(/\[([^\]\n]+)\]\((?:https?:)[^)\s]*\)/g, "$1") // enlaces de Markdown
  .replace(/\*\*|__|`+|~~/g, "").replace(/(^|[\s(|:])[*_](?![\s*_])([^*_\n]+?)[*_](?=[\s).,:;|]|$)/g, "$1$2");

/** Texto → renglones con su forma: { t: texto limpio, n: sin acentos, md: nivel de título, bold, bul, num, ind, gap, cells } */
export function prepare(text) {
  const src = str(text).normalize("NFC").replace(/\r\n?/g, "\n").replace(/[​‌⁠﻿]/g, "").replace(/[  -  ]/g, " ").replace(/[‐‑−]/g, "-")
    .replace(/&nbsp;/gi, " ").replace(/&amp;/gi, "&").replace(/\\times\b/g, "x").replace(/(\d)️?⃣/g, "$1. ").split("\n");
  const out = []; let gap = true;
  for (const raw of src) {
    const line = raw.trim();
    if (!line) { gap = true; continue; }
    if (/^[\s|:\-–—=_*~`+]+$/.test(line)) { if (!line.includes("|")) gap = true; continue; } // líneas divisorias y bordes de tabla
    const md = line.match(/^(?:>\s*)*(#{1,6})\s+/);
    let s = line.replace(/^(?:>\s*)+/, "").replace(/^#{1,6}\s+/, "").replace(/^(?:[-*]\s+)?\[[ xX]?\]\s+/, "- ").replace(/<br\s*\/?>/gi, " / ").replace(/<\/?[a-z][^<>]{0,40}>/gi, "")
      .replace(/\s*\t+\s*/g, " | "); // una tabla copiada ya dibujada llega con tabuladores entre celdas
    const bul = BULLET.test(s); if (bul) s = s.replace(BULLET, "");
    s = s.replace(LEAD_EMOJI_RX, "$1");
    const bold = /^(\*\*|__)(?:(?!\1).)+\1\s*:?$/.test(s);
    const code = s.match(CODE), num = code || s.match(NUMBER) || s.match(LETTER); if (num) s = s.slice(num[0].length); // los asteriscos que sobren los quita clean()
    const toCells = (x) => x.map((c) => clean(c).replace(EMOJI_RX, " ").replace(/\s+/g, " ").trim());
    let cells = s.includes("|") ? toCells(s.replace(/^\|/, "").replace(/\|\s*$/, "").split("|")) : null;
    const t = cells ? cells.filter(Boolean).join(" | ") : clean(s).replace(EMOJI_RX, " ").replace(/\s+/g, " ").trim();
    if (!/[\p{L}\d]/u.test(t)) { gap = true; continue; }
    if (cells && line.includes("\t") && !line.includes("|")) cells = toCells(raw.split("\t")); // copiado de Excel: las celdas vacías cuentan como columna
    out.push({ t, n: strip(t), md: md ? md[1].length : 0, bold, bul, num: num ? Number(code ? num[3] : num[2]) || num[2].charCodeAt(0) - 96 : 0, code: code ? code[2] : "", ind: raw.match(/^\s*/)[0].replace(/\t/g, "   ").length, gap, cells });
    gap = false;
  }
  return out;
}

/* ================= Vocabulario (sin acentos y en minúsculas) ================= */
const PREFIX_RX = /^(?:dia|sesion|session|entrenamiento|entreno|rutina|workout|day)\s*(?:de\s+entrenamiento\s*)?(?:#|no\.?|n[°o]\.?)?\s*(\d{1,2}|[a-h])(?![a-z0-9%])(?!\s*(?:x|veces|dias|semanas|min|kg|series|sesiones|horas)\b)/;
const DAY_RX = new RegExp(`^(?:los\\s+)?(?:dias?\\s*:?\\s*)?(${DAY_LIST})`);
const REST_RX = /^(?:dias?\s+(?:de\s+)?)?(?:descanso|rest|off|libre|recuperacion)(?:\s+(total|complet[oa]|absolut[oa]|pasiv[oa]|activ[oa]))?(?:\s*(?:day|dia))?(?![a-z])/;
const TIME_AFTER = /^\s*(?:de\s+|entre\s+\w+\s*)?:?\s*\d+(?:\s*(?:-|–|a)\s*\d+)?\s*(?:s|seg|min|m|"|'|$)/;
const CARDIO_HEAD = /^(?:(?:trabajo|sesion|protocolo|bloque|entrenamiento)\s+(?:de\s+)?)?cardio(?:vascular)?(?:\s+(?:final|post\s*(?:entreno|entrenamiento|pesas)?|opcional|liss|hiit|miss|suave|ligero|moderado|de la sesion|de la semana|semanal|general))?(?![a-z])/;
const CARDIO_ACT = /(?:^|[^a-z])(?:caminatas?|caminadora|caminar|trotadora|bici(?:cleta)?|spinning|eliptica|escaladora|stair ?master|ergometro|hiit|liss|miss|intervalos|trote|trotar|correr|carrera|natacion|nadar|cuerda\s+para\s+saltar|saltar\s+(?:la\s+)?cuerda|air ?bike|assault ?bike|cinta\s+(?:inclinada|de\s+correr)|cardio)(?![a-z])/;
const EXLIST_RX = /^(?:ejercicios?(?:\s+(?:principales|del dia|de la sesion))?|rutina(?:\s+principal)?|parte principal|(?:trabajo|bloque|entrenamiento)\s+principal|entrenamiento(?:\s+de (?:fuerza|pesas))?|series efectivas)$/;
const WEEK_RX = /^(?:semana|week|microciclo)\s*(?:#\s*)?(\d{1,2})(?:\s*(?:-|–|a|y)\s*\d{1,2})?(?![a-z0-9])/;
const MUSCLE_LABEL = /^(?:grupos?\s+musculares?|musculos?(?:\s+(?:trabajados|principales|objetivo))?)\s*:\s*/;
const META_LABEL = /^(?:objetivos?|meta|nivel|duracion(?:\s+\w+)?|frecuencia|division|split|modalidad|equipo|equipamiento|enfoque|foco|dias por semana|tiempo(?:\s+estimado)?|volumen(?:\s+\w+)?|autor|version|metodologia|fase|mesociclo)\s*[:|]/;
const PERSONAL_RX = /^(?:cliente|nombre|atleta|alumn[oa]|fecha|edad|sexo|peso(?:\s+(?:actual|inicial|objetivo))?|estatura|altura|coach|entrenador(?:a)?|id|correo|telefono|vigencia|inicio)\s*[:|]/;
const TITLE_LABEL = /^(?:nombre(?:\s+del\s+(?:programa|plan))?|programa(?:\s+de\s+entrenamiento)?|plan(?:\s+de\s+entrenamiento)?|rutina|titulo)\s*[:|]\s*(?=\S)/;
const GENERIC_TITLE = /^(?:mi |tu )?(?:plan|programa|rutina|split|distribucion|resumen|calendario|estructura|organizacion)?\s*(?:de\s+|del?\s+)?(?:la\s+)?(?:entrenamientos?|entreno|ejercicios|rutina|gimnasio|gym|pesas|semana|semanal|programa)?(?:\s+(?:semanal|personalizad[oa]|complet[oa]|detallad[oa]|de la semana))*$/;
const CHAT_RX = /^(?:¡?(?:claro|perfecto|por supuesto|excelente|listo|aqui (?:tienes|esta|va)|te (?:dejo|comparto)|hola)\b|¿|si (?:quieres|deseas|necesitas|gustas)\b.*(?:puedo|dime|avisame|\?)|(?:te )?puedo\b.*\b(?:ayud|prepar|convert|ajust|hacer)|quieres que|avisame|espero que|cualquier duda)/;
/** Temas de las indicaciones del programa */
const TOPICS = [
  ["warmup", /^(?:(?:protocolo|rutina|series?)\s+(?:de\s+)?)?(?:calentamientos?|warm ?up|aproximacion(?:es)?|activacion|movilidad)(?:\s+(?:general|previo|especifico|y\s+(?:movilidad|activacion|aproximacion(?:es)?)))?/],
  ["progress", /^(?:(?:como|esquema de|metodo de|reglas? de|criterio de|sistema de)\s+)?(?:progres\w+|sobrecarga(?:\s+progresiva)?|aumento\s+de\s+(?:peso|carga)s?|periodizacion|deload|descargas?)(?:\s+(?:de\s+(?:las\s+)?(?:cargas?|pesos?)|semanal|progresiva))?/],
  ["rest", /^(?:tiempos?\s+de\s+)?(?:descansos?|pausas)(?:\s+entre\s+(?:series?|ejercicios?)(?:\s+y\s+ejercicios?)?)?(?!\s+(?:total|activ|complet|absolut|y\s+recup|y\s+sue|nocturn))/],
  ["intensity", /^(?:(?:nivel|escala|control|rango)\s+de\s+)?(?:intensidad|esfuerzo|rir|rpe|proximidad al fallo|cercania al fallo|fallo muscular)(?:\s+(?:y|\/|e)\s+(?:esfuerzo|rir|rpe))?/],
  ["technique", /^(?:(?:glosario|explicacion|descripcion|definicion(?:es)?|significado)\s+(?:de\s+)?(?:las\s+)?)?(?:tecnicas?(?:\s+(?:avanzadas?|de\s+(?:intensidad|intensificacion|ejecucion|entrenamiento)|utilizadas|especiales))?|tempos?|cadencia|metodos?\s+de\s+(?:intensidad|entrenamiento)|intensificadores|ejecucion|glosario)(?:\s+(?:y|\/)\s+(?:tempos?|ejecucion|cadencia|tecnicas?))?/],
  ["cardio", CARDIO_HEAD],
  ["notes", /^(?:notas?|observaciones|indicaciones|recomendaciones|instrucciones|importante|consideraciones|comentarios|consejos|tips|reglas|recuerda|recordatorios?|nutricion|alimentacion|hidratacion|suplementa\w+|recuperacion|descanso y (?:recuperacion|sueno)|sueno|seguimiento|registro|enfriamiento|vuelta a la calma|estiramientos?(?:\s+finales)?|cool ?down|advertencias?|precauciones|preguntas frecuentes|aclaraciones|lineamientos)(?:\s+(?:y\s+)?(?:generales|adicionales|finales|importantes|del\s+(?:coach|programa|entrenador|plan)|de\s+(?:uso|la\s+semana)|para\s+tod[oa]\s+.{1,25}|basicas|clave|especificas|recomendaciones|indicaciones|notas|consejos))*/],
];
/** Etiquetas que solo nombran el tema: al guardar el texto en su apartado ya no hace falta repetirlas */
const PLAIN_TOPIC = /^(?:calentamiento|progresion(?:es)?|descansos?|intensidad|tecnicas?|cardio|notas?|indicaciones|recomendaciones|observaciones|importante)(?: generales)?$/;
const COOL = /^(?:enfriamiento|vuelta a la calma|estiramiento|cool)/; // cierra la sesión, no el programa
const GENERAL_WORD = /general(?:es)?\b|del (?:programa|plan)\b|de la semana\b|semanal(?:es)?\b|para tod[oa]/;
const SESSION_WORD = /de (?:la|esta) sesion\b|del dia\b|de hoy\b|especific/;
/** Frases sueltas bajo «Indicaciones generales»: van a su apartado solo si empiezan diciendo de qué tratan */
const ROUTE = [
  ["warmup", /^(?:calienta|calentar|haz (?:un |tu )?calentamiento|realiza(?:r)? (?:un |el |tu )?calentamiento|(?:haz|realiza).{0,25}(?:aproximacion|movilidad))/],
  ["progress", /^(?:aumenta|incrementa|sube|agrega|progresa)\b.{0,40}(?:peso|carga|kg|repeticion|reps)|^cuando (?:completes|logres|llegues|alcances|puedas)/],
  ["rest", /^(?:descansa|respeta (?:los |el )?(?:tiempos? de )?descansos?).{0,60}(?:seg|min|series|ejercicio|descanso)/],
  ["intensity", /^(?:entrena|trabaja|llega|quedate|deja|manten).{0,30}(?:rir|rpe|fallo|reserva)/],
];
/** Palabras con las que empieza una instrucción, nunca el nombre de un ejercicio */
const SENTENCE_RX = /^(?:(?:el|la|los|las|un|una|este|esta|estos|estas|tu|tus|si|no|en|para|con|cuando|cada|todos?|todas?|solo|siempre|nunca|evita\w*|antes|despues|durante|al|entre|luego|ademas|tambien|recuerda\w*|importante|nota|es|son|hay|debes?|puedes?|se|te|lo|mas|menos|cualquier|segun|hasta|desde|por|usa\w*|utiliza\w*|haz|hacer|realiza\w*|ejecuta\w*|manten(?:er|ga|iendo)?|aumenta\w*|incrementa\w*|reduce|reducir|sube|subir|baja|bajar|busca\w*|procura\w*|prioriza\w*|controla\w*|concentra\w*|enfoca\w*|descansa\w*|respeta\w*|toma\w*|duerme|dormir|registra\w*|anota\w*|deja\w*|llega\w*|completa\w*|calienta|calentar|trabaja\w*|entrena(?:r|te)?|aprieta|apretar|cuida\w*|ajusta\w*|elige|elegir|empieza|empezar|comienza|comenzar|inicia\w*|termina\w*|repite|repetir|alterna\w*|combina\w*|agrega\w*|consulta\w*|avisa\w*|bebe|come|comer|estira(?:r)?|respira\w*|contrae\w*|junta\w*|acerca\w*|inclina|lleva\w*|pon(?:er)?|coloca\w*|sosten\w*|pausa(?:r)?|siente|sentir|aplica\w*|considera\w*|progresa\w*|suma\w*|quedate|intenta\w*|asegura\w*|ten|tener|trata\w*|equivale|significa|aproximacion(?:es)?|descarga|deload|calentamiento|objetivo|total)(?![a-z])|\d+\s*(?:minutos?|min|horas?|litros?|g|gramos|veces|dias|semanas|segundos?)(?![a-z]))/;
const VERB_INSIDE = /(?<![a-z])(?:debes?|puedes?|aumenta|aumentar|mantener|evita|evitar|deja|permite|significa|equivale|realiza|para que|hasta que|aunque|porque|tu coach|tus|te)(?![a-z])/;
/** Vocabulario de ejercicios: solo da confianza cuando falta la dosis («Aperturas», sin series) */
const EXERCISE_WORD = /(?<![a-z])(?:press|remos?|curls?|sentadillas?|squats?|pesos? muertos?|deadlift|jalon(?:es)?|dominadas?|fondos?|dips?|aperturas?|extension(?:es)?|elevacion(?:es)?|zancadas?|desplantes?|estocadas?|lunges?|hip thrusts?|puentes?|patadas?|prensa|abduccion(?:es)?|aduccion(?:es)?|pull ?overs?|face ?pulls?|pajaros|encogimientos?|planchas?|crunch(?:es)?|abdominales|copas?|rompecraneos|flexion(?:es)?|lagartijas?|push ?ups?|pull ?ups?|chin ?ups?|rows?|step ?ups?|subidas? al cajon|hack|buenos dias|good mornings?|hiperextension(?:es)?|rotacion(?:es)?|cruces?|crossovers?|contractora|pec ?deck|martillo|predicador|swings?|thrusters?|burpees?|snatch|clean|landmine|talones|gemelos?|leg (?:press|curl|extension)|kickbacks?|paseo del granjero|farmer|rueda abdominal|dead ?bug|bird ?dog|mountain climbers?|hollow|laterales?|frontales?|skull ?crushers?)(?![a-z])/;
const SESSION_WIDE = /entre (?:series|ejercicios)|(?:todos|todas|cada) (?:los |las )?(?:ejercicios?|series?)|en (?:esta|la) sesion|(?:^|\s)hoy\b|este dia/;
const DETAIL_LABEL = /^(?:notas?(?:\s+tecnicas?)?|observacion(?:es)?|indicacion(?:es)?|comentarios?|tips?|consejos?|ejecucion|claves?|tecnica|peso|carga|alternativas?|variantes?|sustitutos?|enfoque|agarre|equipo)\s*:\s*\S/;
const JUNK_RX = /^(?:(?:pag(?:ina)?\.?\s*)?\d+\s*(?:\/|de)\s*\d+|pag(?:ina)?\.?\s*\d+|team aguilar\b.{0,45}|\d{1,2}|copiar(?: codigo)?|markdown|sesion \| ejercicio)$/;
const FIELD_NAME = { sets: "series", reps: "repeticiones", rest: "descanso" };

const words = (n) => n.split(/\s+/).filter(Boolean).length;
const noColon = (s) => s.replace(/\s*:$/, "");
const unparen = (s) => str(s).trim().replace(/^\(([^()]*)\)$/, "$1");
const nice = (s) => { const t = str(s).replace(/^[\s:.,\-–—|/·]+|[\s:.,\-–—|/·]+$/g, "").replace(/\s+/g, " ").trim(), u = t.replace(/[^\p{L}]/gu, ""); return cap(u.length > 3 && u === u.toUpperCase() ? t.toLowerCase() : t); };
const isSentence = (n) => SENTENCE_RX.test(n) || words(n) > 12 || (words(n) > 7 && /[a-z]{3,}\.\s+[a-z]/.test(n)) || (VERB_INSIDE.test(n) && words(n) > 3);
const hasDose = (x) => !!(x.sets || x.reps);
/** ¿Parece el nombre de un ejercicio? (corto y sin forma de instrucción) */
const nameLike = (s) => { const n = strip(s); return !!n && n.length <= 90 && words(n) <= 12 && /[a-z]{2}/.test(n) && !isSentence(n) && !/[a-z]{3,}[.!?]$/.test(n); };
/** ¿Sigue un tiempo de pausa? «Descanso: 90 s» sí; «Descanso activo: 30 minutos de caminata» no */
const isPause = (m, after) => TIME_AFTER.test(after) && !(m[1] && /^\s*[:,(–—-]?\s*\d+(?:\s*(?:-|–|a)\s*\d+)?\s*min\w*\s+[a-z]/.test(after));
const isRestText = (r) => { const m = r.match(REST_RX); return !!m && !isPause(m, r.slice(m[0].length)); };
const restType = (m) => (/activ/.test(m[1] || "") || /^recuperacion/.test(m[0]) ? "activo" : "descanso");
const join = (a, b, sep = " · ") => [a, b].filter(Boolean).join(sep);

/* ================= Tablas ================= */
const COLS = [[/^(?:#|no\.?|n°|orden|num\w*)$/, "skip"], [/^dias?\b/, "day"], [/^(?:ejercicios?|movimientos?|nombre)/, "name"], [/^(?:series?|sets?)\s*(?:x|×|y|\/|por|-)\s*(?:reps?|repeticiones)|^(?:volumen|prescripcion)/, "both"], [/^(?:series?|sets?)/, "sets"], [/^(?:reps?|repeticiones|rango)/, "reps"],
  [/^(?:descansos?|desc|pausa|rest|recuperacion)/, "rest"], [/^(?:tecnicas?|intensidad|metodo|intensificador)/, "tech"], [/^(?:tempo|cadencia|rir|rpe)/, "effort"], [/^(?:notas?|observ\w*|indicac\w*|comentarios?|ejecucion|tips?)/, "note"], [/^(?:peso|carga|alternativas?|variante|equipo|musculos?|grupo\w*(?:\s+muscular\w*)?|enfoque)/, "keep"]];
const PLAN_COLS = /^(?:entrenamiento|sesion|rutina|grupos?(?:\s+musculares?)?|musculos?|enfoque|actividad|tipo|foco|duracion|cardio|descripcion|detalle|contenido|workout)$/;
const colOf = (c) => { const n = strip(c).trim(), f = n.length <= 30 && COLS.find(([r]) => r.test(n)); return f ? { k: f[1], label: c.trim() } : null; };
/** Encabezado de tabla → columnas. `plan`: tabla que solo reparte la semana («Día | Entrenamiento») */
function tableHead(l) {
  if (/\d/.test(l.n) || l.n.length > 160) return null;
  if (l.cells) {
    const cols = l.cells.map(colOf);
    if (cols.some((c) => c?.k === "name") && cols.filter(Boolean).length > 1) return { cols };
    if (cols[0]?.k === "day" && l.cells.length > 1 && l.cells.slice(1).every((c) => !c || PLAN_COLS.test(strip(c)) || colOf(c))) return { cols: [], plan: true };
    return null;
  }
  const w = l.t.split(/\s+/).map(colOf), k = w.filter(Boolean).map((c) => c.k); // sin barras: «Ejercicio Series Reps Descanso»
  return k[0] === "name" && (k.includes("sets") || k.includes("reps")) && k.length >= w.length - 1 ? { cols: w.filter(Boolean), loose: true } : null;
}
/** Renglón de tabla → ejercicio, leyendo cada celda según su columna */
function tableRow(l, head) {
  const { cols } = head;
  if (head.loose && !l.cells) { // «Remo con barra 4 10 90 seg»
    const m = !hasDose(parseExercise(l.t)) && l.t.match(/^(.+?)\s+(\d{1,2})\s+(\d{1,3}(?:\s*(?:-|–|a|,|\/)\s*\d{1,3})*)(?:\s+(.*))?$/);
    return m ? parseExercise(m.slice(1).filter(Boolean).join(" | ")) : null;
  }
  let cells = l.cells; if (!cells) return null;
  if (cells.length > cols.length) { const v = cells.filter(Boolean); cells = v.length === cols.length || !cells[0] ? (v.length === cols.length ? v : cells.slice(1)) : cells; }
  if (cells.length === cols.length - 1 && cols[0]?.k === "day" && cells[0] && !onlyDays(cells[0])) cells = ["", ...cells]; // celda del día combinada
  if (cells.length < 2) return null;
  if (cells.length > cols.length) return parseExercise(cells.join(" | "));
  const e = blankExercise(), times = [];
  cells.forEach((v, i) => { const c = cols[i]; if (!v || c?.k === "skip" || c?.k === "day") return; putField(e, c ? c.k : "note", v, c?.label || "", times); });
  times.forEach((t) => (e.rest ? putField(e, "note", t) : (e.rest = t)));
  if (e.name && !hasDose(e)) { const p = parseExercise(e.name); if (hasDose(p)) Object.entries(p).forEach(([k, v]) => { if (v) e[k] = k === "name" || !e[k] ? v : join(e[k], v); }); }
  return e;
}
/** Tabla copiada con una celda por renglón (pasa al copiar desde el teléfono): se vuelve a armar en filas */
function joinVerticalTables(L) {
  const out = [];
  for (let i = 0; i < L.length; i++) {
    let n = 0; while (L[i + n] && !L[i + n].cells && !L[i + n].md && L[i + n].n.length <= 24 && !/\d|:$/.test(L[i + n].n) && colOf(L[i + n].t)) n++;
    const cols = L.slice(i, i + n).map((l) => colOf(l.t).k), s = cols.findIndex((k) => k === "sets" || k === "both");
    if (n < 3 || !cols.includes("name") || s < 0) { out.push(L[i]); continue; }
    const row = (from) => { const c = L.slice(from, from + n); return { ...c[0], t: c.map((x) => x.t).join(" | "), n: c.map((x) => x.n).join(" | "), cells: c.map((x) => x.t), num: 0, bul: false }; };
    out.push(row(i)); let j = i + n;
    while (j + n <= L.length && /^\d/.test(L[j + s].n) && !L.slice(j, j + n).some((x) => x.md)) { out.push(row(j)); j += n; }
    i = j - 1;
  }
  return out;
}

const isCardioRow = (e) => { const n = strip(e.name); return !e.sets && (CARDIO_HEAD.test(n) || CARDIO_ACT.test(n)); };

/* ================= Un párrafo por día ================= */
const TWO_DAYS = new RegExp(`^${DAY_LIST}.{3,}?(\\s+y\\s+(?:el\\s+)?|[,;.]\\s+)(?=${DAY}\\b\\s*:?\\s*(?:descanso|cardio|off|libre|rest)(?![a-z]))`);
/** «Lunes pecho: press banca 4x10, aperturas 3x12» → encabezado y un renglón por ejercicio. «Sábado cardio … y domingo descanso» → dos días */
function splitParagraph(l) {
  if (l.cells) return [l];
  const two = l.n.match(TWO_DAYS);
  if (two && /[a-z]{3}/.test(two[0].replace(new RegExp(`\\b${DAY}\\b`, "g"), ""))) {
    const part = (t) => ({ ...l, t: t.trim(), n: strip(t).trim() });
    return [...splitParagraph(part(l.t.slice(0, two[0].length - two[1].length))), ...splitParagraph({ ...part(l.t.slice(two[0].length)), gap: true })];
  }
  const m = l.t.match(/^([^:]{2,80}):\s+(.+)$/) || l.t.match(/^(.{2,80}?)\s[-–—]\s+(.+)$/); if (!m) return [l];
  const head = strip(m[1]).trim(); if (!MUSCLE_RX.test(head) && !DAY_RX.test(head) && !PREFIX_RX.test(head)) return [l];
  const parts = [];
  m[2].split(/[;,.]\s+(?=\p{L})/u).forEach((p) => {
    const x = parseExercise(p), n = strip(p);
    if ((x.name && hasDose(x) && nameLike(x.name)) || !parts.length || CARDIO_ACT.test(n) || (EXERCISE_WORD.test(n) && nameLike(p))) parts.push(p); else parts[parts.length - 1] += `, ${p}`;
  });
  if (parts.filter((p) => { const x = parseExercise(p); return x.name && x.sets && nameLike(x.name); }).length < 2) return [l];
  return [{ ...l, t: m[1].trim(), n: head }, ...parts.map((p) => { const t = cap(p.replace(/[.,;]\s*$/, "").trim()); return { ...l, t, n: strip(t), md: 0, bold: false, bul: true, num: 0, code: "", ind: l.ind + 2, gap: false }; })];
}

/* ================= 2. Lectura con contexto ================= */
class Reader {
  constructor(lines) {
    this.L = joinVerticalTables(lines.flatMap(splitParagraph)).filter((l) => !JUNK_RX.test(l.n));
    this.sessions = []; this.loose = []; this.notes = []; this.warnings = []; this.name = "";
    this.guides = Object.fromEntries(Object.keys(emptyGuides()).map((k) => [k, []]));
    this.ses = null; this.ex = null; this.mode = "start"; this.topic = "notes"; this.table = null; this.week = 0; this.memo = new Map();
    this.heads = this.L.map((l) => this.dayHead(l));
    // ¿El texto usa encabezados de día o de sesión? Entonces un músculo dentro de un día es un subtítulo, no otra sesión
    this.hasHeads = this.heads.some(Boolean);
    this.lastHead = this.heads.findLastIndex ? this.heads.findLastIndex(Boolean) : this.heads.reduce((a, h, i) => (h ? i : a), -1);
  }
  x(i) { if (!this.memo.has(i)) this.memo.set(i, parseExercise(this.L[i].t)); return this.memo.get(i); }
  warn(text, tab) { if (!this.warnings.some((w) => w.text === text)) this.warnings.push({ code: "text", text, ...(tab ? { tab: tab.id } : {}) }); }

  /* ---------- Qué es cada renglón ---------- */
  /** Renglón que solo trae datos («Series: 3», «3 x 8-10», «Descanso: 90 s»), sin nombre */
  isField(i) {
    const l = this.L[i], next = this.L[i + 1]; if (!l || l.md || this.heads[i]) return false;
    if (isBlockTitle(l.n) && (l.gap || l.bold) && next && !next.gap && (next.bul || next.num) && this.isExercise(i + 1)) return false; // «Superserie de brazos» y abajo su lista
    const x = this.x(i); return !x.heading && !x.name && !!(x.sets || x.reps || x.rest || x.tech);
  }
  isCardio(i) { const x = this.x(i); const n = strip(x.name || this.L[i].t); return CARDIO_ACT.test(n) && !/abdominal|crunch|granjero|farmer/.test(n) && !(x.sets && x.reps && !/\d\s*(?:s|min|m|km)/.test(x.reps)); }
  isTopicLine(n) { const b = noColon(n).replace(/\.$/, ""); return TOPICS.some(([, rx]) => b.match(rx)?.[0].length === b.length); }
  /** Renglón que empieza un ejercicio: nombre con su dosis, o nombre seguido de renglones con sus datos */
  isExercise(i) {
    const l = this.L[i]; if (!l || this.heads[i]) return false;
    const x = this.x(i); if (x.heading || !x.name || isBlockTitle(l.n)) return false;
    if (/^(?:nombre(?: del ejercicio)?|ejercicio(?: \d+)?|movimiento)\s*:/.test(l.n)) return true;
    if (!nameLike(x.name) || CARDIO_HEAD.test(l.n)) return false;
    if (this.topicHead(l)?.inline) return false; // «Indicaciones: haz 2 series de 15…»
    if (hasDose(x)) return true;
    return this.isField(i + 1) && !META_LABEL.test(l.n) && !this.isTopicLine(l.n) && !MUSCLE_RX.test(noColon(l.n));
  }
  /** ¿Lo que sigue al renglón i (hasta `max` renglones, sin cruzar otro encabezado) es trabajo de gimnasio? */
  ahead(i, max = 4) {
    for (let j = i + 1; j < this.L.length && j <= i + max; j++) {
      if (this.heads[j]) return !!this.heads[j].inline;
      const th = tableHead(this.L[j]); if (th) return !th.plan && th.cols[0]?.k !== "day";
      if (this.isExercise(j) || isBlockTitle(this.L[j].n)) return true;
      if (isBlockTitle(this.L[i].n) && (this.L[j].bul || this.L[j].num) && (countFirst(this.L[j].t) || nameLike(this.L[j].t))) return true; // circuito: la dosis va en el título
    }
    return false;
  }

  /** Encabezado de día o de sesión: «Lunes», «Sesión 3 · Miércoles: Pierna», «Pecho (lunes)» → { days, num, rest } */
  dayHead(l) {
    let t = noColon(l.t), n = strip(t), num = "", days = [], sep = true, also = 0, when = "";
    if (n.length > 130) return null;
    const cut = (len) => { const after = t.slice(len); sep = !after.trim() || /^\s*[:.\-–—)|(/·,]/.test(after); t = after.replace(/^[\s:.\-–—|/·,)]+/, ""); n = strip(t); };
    const prefix = () => { const p = n.match(PREFIX_RX); if (!p) return false;
      num = p[1]; const m = n.slice(p[0].length).match(/^\s*(?:y|e|,|&)\s*(?:dia\s+)?(\d{1,2})(?=\s*(?:[:.)–—|-]|$))/); // «Día 6 y 7: Descanso»
      if (m) also = Number(m[1]); cut(p[0].length + (m ? m[0].length : 0)); return true;
    };
    const pre = prefix(), open = /^\(/.test(n), d = n.slice(open ? 1 : 0).match(DAY_RX);
    if (d) { days = daysIn(d[1]); cut(d[0].length + (open ? 1 : 0)); if (!pre) prefix();
      const m = t.match(/^(?:(?:por|en)\s+la\s+)?(mañana|tarde|noche|a\.?m\.?|p\.?m\.?)(\)\s*[:.\-–—|,]*|\s*[:.\-–—|,]+)\s*(?=\S)/i) || t.match(/^\((?:(?:por|en)\s+la\s+)?(mañana|tarde|noche|a\.?m\.?|p\.?m\.?)(\))\s*[:.\-–—|,]*\s*(?=\S)/i);
      if (m) { when = m[1].toLowerCase(); t = t.slice(m[0].length); n = strip(t); sep = true; } // «Lunes (tarde) — Empuje»
    }
    if (!days.length) { // «Pecho y tríceps (lunes)», «Pierna - Martes y viernes»
      const tail = t.match(/^(.{3,70}?)\s*(?:\(([^()]+)\)|[-–—|:]\s*([^-–—|:]+))$/);
      if (tail && onlyDays(tail[2] || tail[3]) && nameLike(tail[1]) && !hasDose(parseExercise(tail[1])) && !this.isTopicLine(strip(tail[1]))) { days = daysIn(tail[2] || tail[3]); t = tail[1].trim(); n = strip(t); }
    }
    if (!days.length && !num) return null;
    const rest = unparen(t), r = strip(rest);
    if (!r || MUSCLE_RX.test(r) || isRestText(r)) return { days, num, rest, also, when };
    const x = parseExercise(rest), dose = hasDose(x);
    if (!sep && (dose || words(r) > 4) && !(CARDIO_HEAD.test(r) && words(r) <= 12)) return null; // «Lunes y jueves aumenta el peso…»
    if (days.length && l.cells?.length > 1) return { days, num, rest, inline: dose };
    if (days.length && dose && x.sets && nameLike(x.name)) return { days, num, rest, inline: true }; // «Lunes: Press banca 4x10»
    if (days.length && CARDIO_ACT.test(r) && words(r) <= 12) return { days, num, rest, also, when };
    return dose || isSentence(r) ? null : { days, num, rest, also, when };
  }
  restHead(l) {
    const m = l.n.match(REST_RX); if (!m) return null;
    const after = l.t.slice(m[0].length), a = strip(after);
    if (a.trim() && !/^\s*(?:[:.(,;–—|/-]|o\s)/.test(a)) return null;
    if (isPause(m, a) || (!m[1] && /^\s*[:=]?\s*\d/.test(a))) return null; // «Descanso: 90 s»
    if (a.trim() && !m[1] && /^(?:recuperacion|libre|rest|off)/.test(m[0])) return null;
    if (/^\s*:\s*$/.test(a) && !m[1] && !/^dias?/.test(m[0])) return null; // «Descanso:» es un tema
    return { type: restType(m) };
  }
  /** Encabezado de un tema («Progresión de cargas», «Notas: …») → { key, label, inline: texto en el mismo renglón } */
  topicHead(l) {
    const at = l.t.search(/[:|]/), head = (at >= 0 ? l.t.slice(0, at) : l.t).trim(), hn = strip(head), inline = at >= 0 ? l.t.slice(at + 1).trim() : "";
    if (!hn || words(hn) > 9) return null;
    for (const [key, rx] of TOPICS) {
      const m = hn.match(rx); if (!m || /^[a-z]/.test(hn.slice(m[0].length))) continue;
      const left = hn.slice(m[0].length).trim();
      if (left && /^(?:movilidad|activacion|aproximacion|estiramiento)/.test(m[0]) && !/:$/.test(l.t)) continue; // «Movilidad de cadera» es un trabajo, no un tema
      if (!inline && (/[.!?]$/.test(hn) || /\d/.test(left) || (isSentence(hn) && key !== "warmup"))) return null; // es una frase, no un título
      if (left && (/\d/.test(left) || left.length > 45 || (inline && !/^(?:y|e|de|del|para|en|por|general|\/|\(|&)/.test(left)))) return null;
      return { key, label: nice(head), inline, exact: !left, general: GENERAL_WORD.test(hn), own: SESSION_WORD.test(hn) };
    }
    return null;
  }

  /* ---------- Guardar ---------- */
  open({ days = [], num = "", rest = "", level = 0, auto = false, also = 0, when = "" }) {
    this.mode = "session"; this.ex = null; this.table = null; this.perNote = false; this.warm = null; this.exBul = false; this.exInd = 0; this.lastNum = 0; this.block = false;
    const r = strip(rest), m = isRestText(r) && r.match(REST_RX), type = m ? restType(m) : CARDIO_HEAD.test(r) || (CARDIO_ACT.test(r) && !musclesOf(r)) ? "cardio" : "entreno";
    const s = { ...newSession({ name: "", type }), days, num, auto, level, also, when, cardio: [], notes: [], week: this.week };
    this.sessions.push(s); this.ses = s;
    if (m) { // «Descanso activo: caminata 30 min», «Descanso total (movilidad opcional)»
      const more = unparen(rest.slice(m[0].length).replace(/^[\s:.,;–—|/+-]+/, ""));
      if (more) this.restLine(s, more);
      if (/^o\s/.test(strip(more))) this.warn(`${daysText(days) || "Un día"}: el texto dice «${rest.trim()}». Confirma si es descanso total o activo.`, s);
    } else if (type === "cardio") { const c = r.match(CARDIO_HEAD), more = c ? rest.slice(c[0].length).replace(/^[\s:.,;–—|/-]+/, "") : rest; s.name = c ? "Cardio" : nice(rest); if (more) s.cardio.push(cap(more)); }
    else s.name = nice(rest);
    return s;
  }
  restLine(s, text) { (CARDIO_ACT.test(strip(text)) ? s.cardio : s.notes).push(cap(text)); }
  addEx(e) {
    const s = this.ses, l = this.L[this.at]; s.auto = false; this.exBul = l.bul; this.exInd = l.ind; this.lastNum = l.num;
    if (s.type === "descanso") { s.type = "activo"; this.warn(`${daysText(s.days) || "Un descanso"}: dice descanso total, pero trae ejercicios. Quedó como descanso activo; revísalo.`, s); }
    this.ex = { ...blankExercise(), ...e, ...(l.code && !this.block ? { code: l.code } : {}) }; s.items.push(this.ex);
  }
  sub(text) { this.ses.auto = false; this.ex = null; this.block = isBlockTitle(strip(text)); this.mode = "session"; this.ses.items.push(blankExercise({ name: nice(text), heading: true })); }
  note(text) { (this.mode === "general" ? (this.topic === "notes" ? this.notes : this.guides[this.topic]) : this.ses ? this.ses.notes : this.notes).push(text); }
  /** Empieza (o sigue) el apartado de indicaciones del programa */
  general(tp, line) {
    this.mode = "general"; this.ex = null; this.table = null; this.topic = tp?.key || "notes";
    if (!tp) return;
    if (tp.inline) { this.note(PLAIN_TOPIC.test(strip(tp.label)) ? cap(tp.inline) : line); this.topic = "notes"; }
    else if (tp.key === "notes" && (!tp.exact || COOL.test(strip(tp.label)))) this.notes.push(`${tp.label}:`);
  }
  /** Completa el ejercicio abierto con un renglón de datos. Nunca reemplaza lo que ya tenía. */
  fill(i) {
    const x = { ...this.x(i) }, e = this.ex; e.multi = true;
    if (x.rest && !x.tech && e.sets && !e.reps && /^\d/.test(this.L[i].t) && !/desc|paus/.test(this.L[i].n) && this.isField(i + 1) && /^\d[^x]*$/.test(this.L[i + 1].n)) { x.reps = x.rest; x.rest = ""; } // «3 series» / «45 s» / «60 s»
    for (const k of ["sets", "reps", "rest"]) {
      if (!x[k]) continue;
      if (!e[k]) e[k] = x[k];
      else if (strip(e[k]) !== strip(x[k])) { e.note = join(e.note, `${cap(FIELD_NAME[k])}: ${x[k]}`); this.warn(`«${e.name}» trae dos datos distintos de ${FIELD_NAME[k]} (${e[k]} y ${x[k]}). Quedó el primero, y el otro en sus notas.`, this.ses); }
    }
    e.tech = join(e.tech, x.tech, " + "); e.note = join(e.note, join(x.name, x.note));
  }

  /* ---------- Recorrido ---------- */
  run() { for (this.at = 0; this.at < this.L.length; this.at++) this.read(this.L[this.at], this.at); return this; }
  read(l, i) {
    const h = this.heads[i];
    if (this.mode === "general" && !this.reopens(l, i, h)) return this.readGeneral(l, i);
    if (h) return this.readDay(l, h);
    const wk = l.n.match(WEEK_RX);
    if (wk && words(l.n) <= 8 && this.heads.slice(i + 1, i + 4).some(Boolean)) { this.week = Number(wk[1]); this.ses = null; this.mode = "start"; return; }
    if (this.mode === "general") { this.ses = null; this.mode = "start"; }
    return this.ses ? this.readSession(l, i) : this.readStart(l, i);
  }
  /** Dentro de las indicaciones generales: ¿este renglón vuelve a abrir una sesión? */
  reopens(l, i, h) {
    if (h) {
      if (h.inline) return !l.bul && !!h.days.length && !this.sessions.length;
      if (this.ahead(i) || this.isField(i + 1) || (!l.bul && this.isField(i + 2))) return true;
      const r = strip(h.rest), taken = h.days.length && h.days.every((k) => this.sessions.some((s) => s.days.includes(k) && (s.items.length || s.type !== "entreno")));
      return !taken && !(l.bul && this.sessions.length) && (!r || isRestText(r) || MUSCLE_RX.test(r) || !!l.md);
    }
    if (WEEK_RX.test(l.n) && this.heads.slice(i + 1, i + 4).some((x, k) => x && this.ahead(i + 1 + k))) return true;
    if (l.bul || l.num || isSentence(l.n) || this.topicHead(l)) return false;
    return !!(l.md || l.bold || MUSCLE_RX.test(noColon(l.n))) && this.ahead(i, 1);
  }
  readGeneral(l, i) {
    const tp = this.topicHead(l), next = this.L[i + 1];
    if (tp && !tp.inline && (!l.bul || l.bold || l.md || /:$/.test(l.t)) && (!l.num || /:$/.test(l.t) || l.bold || l.md || next?.bul)) return this.general(tp, l.t);
    if (CHAT_RX.test(l.n) && (l.t.includes("?") || i >= this.L.length - 2)) return this.loose.push(l.t);
    // «Progresión: aumenta 2.5 kg…» en una lista general va a su apartado. Dentro de un tema ya abierto no se mueve.
    if (tp?.inline && (this.topic === "notes" || (!l.bul && !l.num))) {
      if (tp.key !== "notes") { this.guides[tp.key].push(PLAIN_TOPIC.test(strip(tp.label)) ? cap(tp.inline) : l.t); this.topic = "notes"; return; }
      this.topic = "notes"; return this.note(/^(?:notas?|indicaciones|recomendaciones|observaciones|importante)/.test(strip(tp.label)) ? cap(tp.inline) : l.t);
    }
    const route = this.topic === "notes" && ROUTE.find(([, rx]) => rx.test(l.n));
    if (route) this.guides[route[0]].push(l.t); else this.note(l.t);
  }

  readDay(l, h) {
    const tb = this.table, sameDay = !!this.ses && h.days.length > 0 && h.days.every((k) => this.ses.days.includes(k));
    if (tb?.plan && l.cells) { // tabla que reparte la semana: «Lunes | Pecho | 60 min»
      const c = l.cells.slice(1).filter(Boolean); this.open({ ...h, rest: c[0] || "", level: 0 }); c.slice(1).forEach((v) => this.restLine(this.ses, v)); this.table = tb; return;
    }
    const inTable = tb?.cols[0]?.k === "day" && l.cells, e = inTable && !isRestText(strip(h.rest)) && tableRow(l, tb);
    if (e?.name && isCardioRow(e)) { if (!sameDay) this.open({ ...h, rest: "" }); this.table = tb; this.ses.auto = false; return void this.ses.cardio.push(l.cells.slice(1).filter(Boolean).join(" · ")); }
    if (e?.name || h.inline) { // el día se repite en cada renglón: es la misma sesión
      if (!sameDay) this.open({ ...h, rest: "" });
      this.table = tb; return this.addEx(e?.name ? e : parseExercise(h.rest));
    }
    this.open({ ...h, rest: h.rest.replace(/\s*\|\s*/g, " — "), level: l.md, auto: !h.rest });
    if (inTable) this.table = tb;
  }

  /** Antes de la primera sesión: nombre del programa, datos generales, o una rutina sin encabezado */
  readStart(l, i) {
    const { t, n } = l, title = n.match(TITLE_LABEL), bare = noColon(n), first = !this.sessions.length;
    if (PERSONAL_RX.test(n)) return this.loose.push(t);
    if (title && !this.name && !hasDose(this.x(i))) { this.name = nice(t.slice(title[0].length)); return; }
    const th = tableHead(l);
    if (th) { if (!th.plan && th.cols[0]?.k !== "day") this.open({}); this.table = th; return; }
    if (EXLIST_RX.test(bare) && this.ahead(i, 1)) return void this.open({});
    if (!l.bul && !l.num && this.restHead(l)) return void this.open({ rest: t, level: l.md });
    const tp = !this.isExercise(i) && this.topicHead(l);
    if (tp) return this.general(tp, t);
    if (META_LABEL.test(n)) return this.notes.push(t);
    if (MUSCLE_RX.test(bare) && this.ahead(i, 3)) return void this.open({ rest: t, level: l.md });
    if (this.isExercise(i) || (isBlockTitle(n) && this.ahead(i, 2))) { this.open({}); return this.readSession(l, i); }
    const titleLike = !l.bul && !l.num && !isSentence(n) && words(n) <= 12 && n.length <= 90 && !/[.!?]$/.test(n) && !CHAT_RX.test(n);
    if (titleLike && this.ahead(i, 1) && (!first || this.name || this.hasHeads === false) && !GENERIC_TITLE.test(bare)) return void this.open({ rest: t, level: l.md });
    if (CHAT_RX.test(n)) return this.loose.push(t);
    if (GENERIC_TITLE.test(bare)) return;
    if (!this.name && first && titleLike) { this.name = nice(t); return; }
    this.notes.push(t);
  }

  readSession(l, i) {
    const { t, n } = l, s = this.ses, x = this.x(i), bare = noColon(n), later = i < this.lastHead; // later: todavía vienen más días
    const top = !!(l.md && s.level && l.md <= s.level), empty = !s.items.length;

    // 1. Lo que sigue a un día que venía solo («Miércoles» / «Descanso activo»)
    if (!l.num && this.restHead(l)) {
      const m = n.match(REST_RX), more = unparen(t.slice(m[0].length).replace(/^[\s:.,;–—|/-]+/, "")), type = restType(m);
      if (empty && (s.auto || s.type === type)) { s.type = type; s.auto = false; if (more) this.restLine(s, more); return; }
      if (top || !this.hasHeads) return void this.open({ rest: t, level: l.md });
      return void s.notes.push(t);
    }
    if (MUSCLE_LABEL.test(n)) { s.muscles = nice(t.slice(n.match(MUSCLE_LABEL)[0].length)); return; }
    if (EXLIST_RX.test(bare)) { this.warm = null; this.mode = "session"; this.ex = null; return; }
    const th = tableHead(l); if (th) { this.table = th; this.warm = null; this.mode = "session"; return; }

    if (this.cardioAt === i - 1 && this.isField(i)) { s.cardio[s.cardio.length - 1] += ` · ${t}`; return; } // «Caminata» / «30 min»
    if (this.block && /^descans/.test(n) && /rondas?|vueltas?|superseries?|biseries?|triseries?|circuitos?|bloques?/.test(n)) { // descanso del bloque, no del último ejercicio
      const h = s.items.filter((e) => e.heading).at(-1);
      if (h && !/(?:cada|entre) (?:superserie|biserie|triserie|circuito|bloque)/.test(n)) h.name = `${h.name} — ${t.replace(/\.$/, "")}`; else s.notes.push(t);
      this.ex = null; return;
    }

    // 2. Datos del ejercicio abierto
    if (this.ex && !l.md && this.mode === "session" && !(this.table && l.cells)) {
      const tp = l.gap && this.topicHead(l);
      const all = !this.ex.multi && s.items.length > 1 && /^(?:descansa|descansar)\b.*entre (?:series|ejercicios)/.test(n); // habla de todos, no del último
      if (this.isField(i) && !all && !(tp && (tp.general || !later))) return this.fill(i);
      if (DETAIL_LABEL.test(n) && !x.name && !l.gap && this.noteOfExercise(l, i)) { this.perNote = true; return this.fill(i); }
      if (x.after && !hasDose(this.ex) && !l.gap) return this.fill(i); // «4x8, controla la bajada» debajo del nombre
    }

    // 3. Temas: de esta sesión o del programa completo
    const tp = !this.isExercise(i) && !(this.table && l.cells) && this.topicHead(l);
    if (tp) {
      if (tp.general || top || (!later && this.closes(l, tp))) return this.general(tp, t);
      this.ex = null; s.auto = false;
      if (tp.key === "cardio") return this.readCardio(l, i, tp);
      if (tp.key === "warmup" && !tp.inline) { this.mode = "warm"; this.warm = { n: 0, last: 0, kind: "" }; return void s.notes.push("Calentamiento:"); }
      if (tp.inline) return void s.notes.push(tp.key === "notes" && tp.exact ? cap(tp.inline) : t);
      this.mode = "notes"; return void ((tp.key !== "notes" || COOL.test(strip(tp.label))) && s.notes.push(`${tp.label}:`));
    }
    if (this.mode === "warm") { // el calentamiento termina con un subtítulo o cuando empieza otra lista
      const w = this.warm, kind = l.bul ? "b" : l.num ? "n" : "t"; w.kind ||= kind;
      const other = w.n > 0 && this.isExercise(i) && (l.gap || kind !== w.kind), restart = l.num === 1 && w.last > 0;
      if (!other && !restart && !l.cells && !(MUSCLE_RX.test(bare) && this.ahead(i))) { w.n++; w.last = l.num; return void s.notes.push(t); }
      this.mode = "session"; this.warm = null;
    }

    // 4. Tablas
    if (this.table && (l.cells || this.table.loose)) {
      const e = tableRow(l, this.table);
      if (e?.name && isCardioRow(e)) return void s.cardio.push(l.cells.filter((c, k) => c && (k || !/^\d{1,2}$/.test(c))).join(" · "));
      if (e?.name && (hasDose(e) || nameLike(e.name))) return this.addEx(e);
    } else this.table = null;

    // 5. Subtítulos: «Superserie 1:», «Tríceps»
    if (isBlockTitle(n) && (/:$/.test(t) || this.ahead(i, 1))) return this.sub(t);
    if (MUSCLE_RX.test(bare) && !this.isField(i + 1)) {
      if (empty && (s.auto || (!s.name && s.type === "entreno"))) { s.name = nice(t); s.auto = false; return; }
      if (empty && strip(nice(t)) === strip(s.name)) { s.fromPlan = true; return; } // el detalle empieza justo después del resumen
      if (!this.ahead(i)) return void s.notes.push(t);
      return top || this.leaves(l) ? void this.open({ rest: t, level: l.md }) : this.sub(t);
    }

    // 6. Ejercicios
    const count = this.mode === "session" && (this.block || l.bul || l.num) && !hasDose(x) && countFirst(t);
    if (count && nameLike(count.name) && (this.block || EXERCISE_WORD.test(strip(count.name)))) return this.addEx(count); // «15 sentadillas»
    if (this.isExercise(i)) {
      if (this.isCardio(i)) { this.ex = null; s.auto = false; this.cardioAt = i; return void s.cardio.push(t); }
      if (this.mode === "notes" && !l.num && (l.bul || !l.gap)) return void s.notes.push(t);
      this.mode = "session";
      return this.pair(t) || this.addEx(x);
    }
    if (this.mode === "cardio" && !(l.gap && !l.bul && isSentence(n) && !CARDIO_ACT.test(n))) return void s.cardio.push(t);
    if (!later && CHAT_RX.test(n)) return this.loose.push(t);
    if (this.mode === "notes" && !(l.md || l.bold)) return void s.notes.push(t);
    if (CARDIO_ACT.test(n) && (s.type === "cardio" || (!isSentence(n) && words(n) <= 14))) { this.ex = null; s.auto = false; return void s.cardio.push(t); }

    // 7. Título de la sesión debajo del día, o título nuevo
    if (!l.bul && !l.num && !hasDose(x) && !isSentence(n) && words(n) <= 9 && !/[.!?]$/.test(n) && !META_LABEL.test(n)) {
      if (s.auto && empty) { s.name = nice(t); s.auto = false; return; }
      const own = this.leaves(l);
      if ((l.md || l.bold) && this.ahead(i, 3)) return top || own ? void this.open({ rest: t, level: l.md }) : this.sub(t);
      if (!this.hasHeads && l.gap && !empty && this.ahead(i, 1) && !EXERCISE_WORD.test(n)) return void this.open({ rest: t });
    }
    if (x.heading && this.ahead(i, 2)) return this.sub(t);
    if (s.type !== "entreno" && s.type !== "cardio") return !later && l.gap && s.type === "descanso" && isSentence(n) ? (this.general(), this.readGeneral(l, i)) : this.restLine(s, t);

    // 8. Nombre sin dosis: es ejercicio si está en la lista de ejercicios (después se avisa qué le falta)
    const detail = l.bul && this.ex && (!this.exBul || l.ind > this.exInd + 1);
    const inList = (this.block && l.bul) || (l.num ? empty || this.lastNum === l.num - 1 : l.bul ? empty || this.exBul : !!this.ex || this.ahead(i, 1));
    if (!detail && inList && nameLike(t) && !t.includes(":") && !META_LABEL.test(n) && (l.num || (this.block && l.bul) || EXERCISE_WORD.test(n))) return this.addEx(x);

    // 9. Instrucción: del ejercicio si va pegada a él; si no, de la sesión
    if (x.sets && hasDose(x)) this.warn(`Leí como indicación: «${t.length > 90 ? `${t.slice(0, 88)}…` : t}». Si es un ejercicio, agrégalo a la sesión.`, s);
    if (this.ex && !l.gap && !l.num && !SESSION_WIDE.test(n) && (!l.bul || detail)) { this.ex.multi = true; this.ex.note = join(this.ex.note, unparen(t)); return; }
    if (!later && l.gap && !empty && this.sessions.length > 1 && isSentence(n)) { this.general(); return this.readGeneral(l, i); }
    this.ex = null; s.notes.push(t);
  }
  /** Título con ejercicios debajo: ¿es otra sesión (y no un subtítulo de la que está abierta)? */
  leaves(l) {
    const s = this.ses; if (!s.days.length && !s.num) return true;
    if (s.items.length || (s.level && l.md > s.level)) return false;
    return s.type !== "entreno" || this.sessions.some((x) => x !== s && sameName(x.name, l.t)); // ya terminó el resumen de la semana
  }
  /** Después del último día: ¿este tema cierra las sesiones y empieza las indicaciones del programa? */
  closes(l, tp) {
    const s = this.ses; if (tp.own) return false;
    if (s.type === "descanso") return true;
    if (l.md && s.level) return l.md <= s.level; // un título más profundo pertenece a la sesión
    if (tp.key === "cardio" || COOL.test(strip(tp.label)) || this.sessions.length < 2) return false;
    if (tp.inline) return l.gap && !l.bul && s.items.length > 0 && !this.L[this.at - 1]?.gap; // párrafo aparte después de la última sesión
    return !!(l.gap || l.md) && (s.items.length > 0 || s.type !== "entreno");
  }
  /** «Nota: …» después de un ejercicio: ¿es del ejercicio o de toda la sesión? */
  noteOfExercise(l, i) {
    if (this.ex.multi || this.perNote || l.ind > this.exInd) return true;
    for (let j = i + 1; j < this.L.length && !this.heads[j]; j++) if (this.isExercise(j)) return true;
    return false;
  }
  /** «Superserie: Curl 3x10 + Copa 3x12»: son dos ejercicios si cada parte trae su nombre y su dosis */
  pair(t) {
    const parts = t.replace(/^[^:+]*(?:serie|set)\w*\s*\d*\s*:\s*/i, "").split(/\s+\+\s+/); if (parts.length < 2) return false;
    const xs = parts.map(parseExercise); if (!xs.every((e) => e.name && hasDose(e) && nameLike(e.name))) return false;
    const tech = t.match(/\b(?:super|bi|tri)[ -]?(?:series?|sets?)\b/i)?.[0] || "";
    xs.forEach((e) => { if (tech && !strip(e.tech).includes(strip(tech))) e.tech = join(cap(tech), e.tech, " + "); this.addEx(e); });
    return true;
  }
  readCardio(l, i, tp) {
    const s = this.ses; this.mode = "session";
    if (tp.inline) s.cardio.push(cap(tp.inline));
    else if (tp.exact || this.L[i + 1]?.bul) { this.mode = "cardio"; if (strip(tp.label) !== "cardio") s.cardio.push(tp.label); }
    else s.cardio.push(l.t);
  }
}

/* ================= 3. Cierre ================= */
const filled = (s) => s.items.length > 0 || s.cardio.length > 0;
const keyOf = (x) => strip(x).replace(/[^a-z0-9]+/g, " ").replace(/\b(?:y|e|de|con|dia|sesion)\b/g, " ").trim().split(/\s+/).sort().join(" ");
const sameName = (a, b) => !!keyOf(a) && keyOf(a) === keyOf(b);

function finish(r) {
  let S = r.sessions; const week = emptyWeek(), warnings = r.warnings;
  const drop = (s) => { S = S.filter((x) => x !== s); };
  // a) El resumen de la semana («Lunes: Pecho») cede su lugar al detalle del mismo día, de la misma sesión o del mismo nombre
  S.filter((s) => s.type === "entreno" && !filled(s)).forEach((e) => {
    const ref = strip(e.name).match(/^(?:dia|sesion|rutina|entrenamiento)\s*(\w{1,2})$/)?.[1], full = S.filter((s) => s !== e && filled(s));
    const twin = full.find((s) => e.days.length && e.days.every((k) => s.days.includes(k))) || (ref && full.find((s) => s.num === ref && (!s.days.length || s.fromPlan))) || full.find((s) => sameName(s.name, e.name) && (!s.days.length || !e.days.length || s.fromPlan));
    if (!twin) return;
    if (e.days.length && (!twin.days.length || twin.fromPlan)) { twin.days = [...new Set([...twin.days, ...e.days])]; twin.fromPlan = true; }
    if (!twin.name && !ref) twin.name = e.name;
    twin.notes.unshift(...e.notes.filter((x) => !twin.notes.includes(x))); drop(e);
  });
  S.forEach((s) => { if (s.type === "entreno" && !s.items.length && s.cardio.length) s.type = "cardio"; });
  // b) Cada día queda con una sola sesión; si hay dos con contenido se avisa y no se borra ninguna
  const rank = (s) => (s.items.length ? 3 : s.cardio.length ? 2 : s.type !== "entreno" ? 1 : 0);
  const several = (s) => S.some((x) => x !== s && x.when && x.days.some((k) => s.days.includes(k))); S.filter((s) => s.when && s.type === "entreno" && s.name && several(s)).forEach((s) => { s.label = `${s.name} (${s.when})`; });
  DAYS_ORDER.forEach((k) => {
    const c = S.filter((s) => s.days.includes(k)); if (!c.length) return;
    const best = c.reduce((a, b) => (rank(b) > rank(a) ? b : a)); week[k] = best.id;
    c.filter((s) => s !== best).forEach((s) => {
      s.days = s.days.filter((d) => d !== k); s.lost = true;
      if (!filled(s) && (s.type === best.type || !rank(s))) { best.notes.push(...s.notes.filter((x) => !best.notes.includes(x))); if (!s.days.length) drop(s); return; }
      if (s.type === "cardio" && best.items.length && !(s.week > best.week)) { // «Lunes (mañana): cardio» y «Lunes (tarde): pesas»: el mismo día
        if (s.when) best.cardio.push(`Por la ${s.when}:`.replace(/Por la ([ap])\.?m\.?:/, "$1.m.:")); best.cardio.push(...s.cardio); best.notes.push(...s.notes); if (!s.days.length) drop(s); return;
      }
      if (!(s.week > best.week)) warnings.push({ code: "twice", tab: s.id, text: `${DAY_LABEL[k]} aparece dos veces con contenido distinto. Revisa cuál va ese día y qué haces con la otra sesión.` });
    });
  });
  const weeks = [...new Set(S.map((s) => s.week).filter(Boolean))];
  if (weeks.length > 1) warnings.push({ code: "weeks", text: `El texto trae ${weeks.length} semanas distintas y la app maneja una a la vez: quedó asignada la primera. Las demás están como sesiones sin día.` });
  // c) Descansos iguales comparten una sola sesión en varios días
  for (const type of ["descanso", "activo"]) {
    const seen = new Map();
    S.filter((s) => s.type === type && !s.items.length && s.days.length).forEach((s) => {
      const key = JSON.stringify([s.cardio, s.notes]), a = seen.get(key); if (!a) return seen.set(key, s);
      a.days.push(...s.days); s.days.forEach((k) => (week[k] = a.id)); drop(s);
    });
  }
  // «Día 6 y 7: Descanso»: sin día de la semana cada descanso conserva su lugar, para poder repartirlos en orden
  S = S.flatMap((s) => {
    if (!s.also || s.days.length) return [s];
    if (s.type === "descanso" || s.type === "activo") return [s, { ...s, id: newId(), num: String(s.also), cardio: [...s.cardio], notes: [...s.notes] }];
    warnings.push({ code: "both", tab: s.id, text: `«${s.name || `Día ${s.num}`}» se hace dos días (Día ${s.num} y ${s.also}). Elige sus dos días de la semana.` }); return [s];
  });
  // d) «A1 / A2» sin título: la letra dice que van juntos; se conserva como técnica
  S.forEach((s) => s.items.forEach((e, i, l) => {
    if (!e.code || l[i - 1]?.code === e.code) return;
    let n = 1; while (l[i + n]?.code === e.code) n++;
    if (n > 1) l.slice(i, i + n).forEach((x) => { if (!/serie|set\b/i.test(x.tech)) x.tech = join(`${n === 2 ? "Superserie" : n === 3 ? "Triserie" : "Serie gigante"} ${e.code}`, x.tech, " + "); });
  }));
  // e) Nombres
  S.forEach((s, i) => {
    if (s.label) s.name = s.label;
    if (s.type === "descanso" || s.type === "activo") s.name = s.type === "descanso" ? "Descanso total" : "Descanso activo";
    else if (!s.name) s.name = s.type === "cardio" ? "Cardio" : s.days.length ? daysText(s.days) : `Sesión ${s.num ? s.num.toUpperCase() : i + 1}`;
    if (weeks.length > 1 && s.week > Math.min(...weeks)) s.name = `${s.name} (semana ${s.week})`;
    s.muscles ||= s.type === "entreno" ? musclesOf(s.name) : "";
  });
  if (S.some((s) => s.num && !s.days.length && !s.lost)) warnings.push({ code: "order", text: "El texto numera las sesiones («Día 1», «Sesión 2»…) pero no dice el día de la semana. Elige sus días, o repártelas en orden desde el lunes." });
  const text = (l) => l.join("\n");
  return {
    routine: {
      name: r.name, week, notes: text(r.notes), guides: Object.fromEntries(Object.entries(r.guides).map(([k, v]) => [k, text(v)])),
      tabs: S.map((s) => newSession({ id: s.id, name: s.name, type: s.type, muscles: s.muscles, items: s.items.map(({ multi, code, ...e }) => e), cardio: text(s.cardio), notes: text(s.notes) })),
    },
    loose: r.loose, warnings,
  };
}

/** Texto → { routine: { name, tabs, week, notes, guides }, loose: renglones sin clasificar, warnings: [{ code, text, tab? }] } */
export function parseRoutine(text) {
  const lines = prepare(text), r = new Reader(lines).run();
  if (!r.sessions.length) return { routine: { name: "", tabs: [], week: emptyWeek(), notes: "", guides: emptyGuides() }, loose: lines.filter((l) => !JUNK_RX.test(l.n)).map((l) => l.t), warnings: [] };
  return finish(r);
}
