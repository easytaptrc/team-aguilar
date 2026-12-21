// Menús nutricionales: cada comida tiene una o varias opciones, y cada opción sus ingredientes por separado.
// Solo funciones puras (sin Firebase ni DOM): se prueban con `node pruebas/nutricion.test.mjs`.
//
// Comida  { id, name, time, notes, same, options:[Opción], text }   (text = espejo en texto para versiones anteriores de la app)
// Opción  { id, name, desc, photo, kcal, p, c, f, basis, ingredients:[Ingrediente], prep, special, coach }
//         kcal/p/c/f: número o null. null = «no especificado» (nunca 0 por falta de dato)
//         basis: "crudo" | "cocido" | "" (si el plan dice en qué peso están las cantidades)
// Ingrediente { id, name, qty, unit, state, note, raw }
//         qty número o null · unit clave de UNITS o "" · raw = texto original (se conserva si algo no se pudo leer con certeza)
//
// Registro del día (members/{id}/foodlog/{AAAA-MM-DD}):
//   sel   { idComida: idOpción }              opción elegida para ese día (planificación; no cuenta como consumida)
//   meals { idComida: { o, n, m, k, p, c, f, at, v, t } }  comida completada con COPIA de sus valores (el historial no cambia
//                                              aunque el coach edite el menú después)
//   done  { idComida: true }                  espejo para el % de cumplimiento (y para versiones anteriores)
import { str, strip, cap, rows } from "./text.js";

export const MAX_OPTIONS = 10;
export const MAX_INGREDIENTS = 60;
export const DEFAULT_TOLERANCE = 5; // % de diferencia de calorías entre opciones antes de avisar (lo ajusta el coach)

const rid = (p = "x") => p + Math.random().toString(36).slice(2, 9);
const nOrNull = (v, max = 100000) => { if (v === null || v === undefined || v === "") return null; const n = Number(String(v).replace(",", ".")); return Number.isFinite(n) && n >= 0 && n <= max ? Math.round(n * 100) / 100 : null; };
const clip = (s, n) => str(s).replace(/\s+/g, " ").trim().slice(0, n);
const clipText = (s, n) => str(s).replace(/\r/g, "").replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim().slice(0, n);

/* ================= Unidades ================= */
// fam: unidades de la misma familia se pueden sumar (g con kg, ml con L). Las demás solo con la misma unidad.
export const UNITS = {
  g: { one: "g", many: "g", fam: "masa", k: 1 }, kg: { one: "kg", many: "kg", fam: "masa", k: 1000 },
  ml: { one: "ml", many: "ml", fam: "vol", k: 1 }, l: { one: "L", many: "L", fam: "vol", k: 1000 },
  pz: { one: "pieza", many: "piezas" }, taza: { one: "taza", many: "tazas" }, cda: { one: "cucharada", many: "cucharadas" },
  cdta: { one: "cucharadita", many: "cucharaditas" }, porcion: { one: "porción", many: "porciones" }, scoop: { one: "scoop", many: "scoops" },
  reb: { one: "rebanada", many: "rebanadas" }, lata: { one: "lata", many: "latas" }, sobre: { one: "sobre", many: "sobres" }, oz: { one: "oz", many: "oz" },
};
export const UNIT_KEYS = Object.keys(UNITS);
const UNIT_ALIAS = [
  ["kg", "kg|kgs|kilo|kilos|kilogramos?"], ["g", "g|gr|grs|gramos?|grams?"], ["ml", "ml|mililitros?|cc"], ["l", "l|lt|lts|litros?"],
  ["cdta", "cdta|cdtas|cdita|cditas|cucharaditas?|cucharadita cafetera"], ["cda", "cda|cdas|cucharadas?|cuch|cs"],
  ["taza", "tazas?|tz"], ["pz", "pzas?|pz|piezas?|unidades?|u"], ["porcion", "porciones|porcion|porc|raciones|racion|equivalentes?|eq"],
  ["scoop", "scoops?|medidas?|cazos?|servicios? de proteina"], ["reb", "rebanadas?|reb"], ["lata", "latas?"], ["sobre", "sobres?"], ["oz", "oz|onzas?"],
];
const UNIT_RX = new RegExp(`^(${UNIT_ALIAS.map(([, a]) => a).join("|")})(?![a-z])\\.?`);
const unitOf = (w) => UNIT_ALIAS.find(([, a]) => new RegExp(`^(?:${a})$`).test(w))?.[0] || "";

/** "1 1/2" · "½" · "1,5" · "media" → número (null si no es una cantidad clara) */
const WORDS = { un: 1, una: 1, uno: 1, dos: 2, tres: 3, cuatro: 4, cinco: 5, seis: 6, siete: 7, ocho: 8, nueve: 9, diez: 10, media: 0.5, medio: 0.5 };
const FRAC = { "½": 0.5, "¼": 0.25, "¾": 0.75, "⅓": 1 / 3, "⅔": 2 / 3 };
const QTY_RX = /^(\d+\s+\d\/\d|\d+\/\d+|\d+(?:[.,]\d+)?\s*[½¼¾⅓⅔]?|[½¼¾⅓⅔]|(?:una|uno|un|dos|tres|cuatro|cinco|seis|siete|ocho|nueve|diez)(?:\s+y\s+media)?(?![a-z])|media(?![a-z])|medio(?![a-z]))(?![\d/])/;
export function qtyOf(t) {
  const s = strip(t).trim(); if (!s) return null;
  let m;
  if ((m = s.match(/^(\d+)\s+(\d)\/(\d)$/))) return +m[1] + m[2] / m[3];
  if ((m = s.match(/^(\d+)\/(\d+)$/))) return +m[2] ? m[1] / m[2] : null;
  if ((m = s.match(/^(\d+(?:[.,]\d+)?)\s*([½¼¾⅓⅔])$/))) return +m[1].replace(",", ".") + FRAC[m[2]];
  if (FRAC[s] !== undefined) return FRAC[s];
  if ((m = s.match(/^([a-z]+) y media$/))) return WORDS[m[1]] ? WORDS[m[1]] + 0.5 : null;
  if (WORDS[s] !== undefined) return WORDS[s];
  const n = Number(s.replace(",", "."));
  return Number.isFinite(n) ? n : null;
}
const r2 = (n) => Math.round(n * 100) / 100;
/** 0.5 → "½", 1.5 → "1½", 150 → "150" */
export function fmtNum(n) {
  if (n === null || n === undefined) return "";
  const w = Math.floor(n), f = r2(n - w), sym = { 0.5: "½", 0.25: "¼", 0.75: "¾", 0.33: "⅓", 0.67: "⅔" }[f];
  if (sym && n < 20) return `${w || ""}${sym}`;
  return String(r2(n)).replace(".", ".");
}
/** { qty: 2, unit: "taza" } → "2 tazas" */
export function qtyText(i) {
  if (i.qty === null || i.qty === undefined) return "";
  const u = UNITS[i.unit];
  if (!u) return fmtNum(i.qty);
  return `${fmtNum(i.qty)} ${i.qty > 1 && !u.fam ? u.many : u.one}`;
}

/* ================= Ingredientes ================= */
const STATE_RX = /\(?\s*\b(?:peso\s+(?:en\s+)?)?(?:en\s+)?(crud[oa]s?|cocid[oa]s?|cocinad[oa]s?)\b\s*\)?/i;
const stateOf = (s) => (/crud/i.test(s) ? "crudo" : /coci/i.test(s) ? "cocido" : "");
const TASTE_RX = /\b(?:al gusto|libre|a libre demanda|opcional)\b/i;

/** Un renglón → ingrediente. Lo que no se entiende con certeza queda tal cual en `name` y en `raw`. */
export function parseIngredient(line) {
  const raw = str(line).replace(/^\s*(?:[-–•*▪●○·]|\d{1,2}[.)](?=\s))\s*/, "").replace(/\s+/g, " ").trim();
  const out = { id: rid("i"), name: raw, qty: null, unit: "", state: "", note: "", raw };
  if (!raw) return out;
  let t = raw;
  // Estado: «(peso crudo)», «cocido», «en crudo»
  const st = t.match(STATE_RX);
  if (st) { out.state = stateOf(st[1]); t = (t.slice(0, st.index) + t.slice(st.index + st[0].length)).replace(/\s+/g, " ").trim(); }
  // Notas entre paréntesis que no son la cantidad: «(10 ml)», «(sin piel)»
  const notes = [];
  t = t.replace(/\s*\(([^()]{1,60})\)/g, (x, a) => { notes.push(a.trim()); return ""; }).trim();
  if (TASTE_RX.test(t)) { notes.push(t.match(TASTE_RX)[0]); t = t.replace(TASTE_RX, "").replace(/\s+/g, " ").trim(); }
  const s = strip(t);
  // 1) Cantidad al inicio: «150 g de pollo», «2 huevos», «1/2 taza de avena», «1 scoop de proteína»
  let m = s.match(QTY_RX);
  if (m && !/^\d+\s*(?:-|a)\s*\d/.test(s)) {
    const q = qtyOf(m[1]); let rest = s.slice(m[0].length).trimStart(), restO = t.slice(t.length - rest.length);
    const u = rest.match(UNIT_RX);
    if (q !== null && q > 0) {
      if (u) { out.unit = unitOf(u[1]); rest = rest.slice(u[0].length).trimStart(); restO = t.slice(t.length - rest.length); }
      else if (/^\d/.test(rest)) return finish(out, raw, notes); // «2 3 huevos»: no es claro
      else out.unit = "pz";
      const name = restO.replace(/^(?:de|del)\s+/i, "").replace(/^[:\-–—,]\s*/, "").trim();
      if (name && /[a-záéíóúñ]/i.test(name)) { out.qty = q; out.name = name; return finish(out, raw, notes); }
      if (!name && notes.length) { out.qty = q; out.name = notes.shift(); return finish(out, raw, notes); }
      out.unit = ""; // «2 g» sin alimento: se deja como texto
    }
  }
  // 2) Cantidad al final: «Pechuga de pollo 150 g», «Avena: 40 g», «Tortillas de maíz — 2 piezas», «Huevo x2»
  m = s.match(/^(.*?[a-z].*?)\s*(?:[:\-–—|,]\s*|\s)(?:x\s*)?(\d+\s+\d\/\d|\d+\/\d+|\d+(?:[.,]\d+)?|[½¼¾])\s*([a-z]+\.?)?\s*$/);
  if (m) {
    const q = qtyOf(m[2]), unitW = m[3] ? m[3].replace(/\.$/, "") : "", u = unitW ? unitOf(unitW) : "pz";
    if (q !== null && q > 0 && (u || !unitW)) { out.qty = q; out.unit = u; out.name = t.slice(0, m[1].length).trim(); return finish(out, raw, notes); }
  }
  // 3) Cantidad entre paréntesis: «Tortillas de maíz (2 piezas)»
  const pi = notes.findIndex((x) => { const q = strip(x).match(QTY_RX); return q && UNIT_RX.test(strip(x).slice(q[0].length).trim()) && !strip(x).slice(q[0].length).trim().replace(UNIT_RX, "").trim(); });
  if (pi >= 0) {
    const x = strip(notes[pi]), q = x.match(QTY_RX), u = x.slice(q[0].length).trim().match(UNIT_RX);
    out.qty = qtyOf(q[1]); out.unit = unitOf(u[1]); out.name = t; notes.splice(pi, 1);
    return finish(out, raw, notes);
  }
  out.name = t || raw;
  return finish(out, raw, notes);
}
function finish(out, raw, notes) {
  out.name = cap(out.name.replace(/^[,;:\-–—\s]+|[,;:\-–—\s]+$/g, "").trim()) || cap(raw);
  out.note = notes.join(" · ");
  if (out.qty === null) { out.unit = ""; }
  return out;
}
/** Ingrediente → texto de una línea («150 g de pechuga de pollo (crudo)») */
export function ingredientText(i) {
  const q = qtyText(i), name = str(i.name).trim();
  const head = !q ? name : i.unit === "pz" || !UNITS[i.unit] ? `${q.replace(/ piezas?$/, "")} ${lowerFirst(name)}` : `${q} de ${lowerFirst(name)}`;
  return [head, i.state && `(${i.state})`, i.note && `(${i.note})`].filter(Boolean).join(" ");
}
const lowerFirst = (s) => (/^[A-ZÁÉÍÓÚÑ][a-záéíóúñ]/.test(s) ? s[0].toLowerCase() + s.slice(1) : s);
/** Una línea con varios alimentos: «3 claras + 1 huevo», «150 g de pollo, 1 taza de arroz» */
export function splitIngredientLine(line) {
  const l = str(line).trim();
  const plus = l.split(/\s+\+\s+|\s*;\s*/).filter(Boolean);
  if (plus.length > 1) return plus;
  const comma = l.split(/\s*,\s*/);
  if (comma.length > 1 && comma.filter((x) => QTY_RX.test(strip(x))).length >= 2 && comma.every((x) => x.trim())) return comma;
  return [l];
}

/* ================= Opciones dentro del texto de una comida ================= */
const OPT_HEAD = /^(?:[-–•*▪●○·#>]\s*)*\**\s*(?:opci[oó]n|opc\.?|op\.?|alternativa|variante|men[uú])\s*(?:#|n[o°º]\.?\s*)?(\d{1,2}|[a-e](?![a-z])|uno|dos|tres|cuatro|cinco)\b\s*\**\s*(?:[:.)\-–—|]\s*)?/i;
const LABEL = {
  prep: /^(?:modo de )?(?:preparaci[oó]n|prep\.?|procedimiento|c[oó]mo (?:se )?prepar\w*|receta)\s*[:.\-–—]\s*/i,
  special: /^(?:instrucciones(?: especiales)?|importante|indicaci[oó]n(?:es)?|tip)\s*[:.\-–—]\s*/i,
  coach: /^(?:notas?(?: del coach)?|observaci[oó]n(?:es)?|comentarios?(?: del coach)?)\s*[:.\-–—]\s*/i,
  desc: /^(?:descripci[oó]n)\s*[:.\-–—]\s*/i,
  ingr: /^(?:ingredientes|lista de ingredientes|lleva)\s*[:.\-–—]?\s*/i,
  time: /^(?:horario|hora)\s*[:.\-–—]\s*/i,
};
const KCAL_RX = /(\d{2,4}(?:[.,]\d)?)\s*(?:kcal|calor[ií]as|cal\b)|(?:kcal|calor[ií]as|energ[ií]a)\s*[:=]?\s*(\d{2,4}(?:[.,]\d)?)/i;
const MACRO_LINE = /^(?:\(?\s*)?(?:(?:aporte|macros?|valor(?:es)? nutrimental(?:es)?|total)\s*[:.\-–—]?\s*)?(?:(?:\d{2,4}(?:[.,]\d)?\s*(?:kcal|calor[ií]as)|(?:kcal|calor[ií]as)\s*[:=]?\s*\d{2,4})|(?:prote[ií]nas?|prot|carbohidratos?|carbs?|hidratos|grasas?|lip|[pcgf])\s*[:=]?\s*\d)/i;
/** "420 kcal · P 30 g · C 45 g · G 12 g" → { kcal, p, c, f } (solo lo que aparece) */
export function macrosIn(text) {
  const s = strip(text).replace(/(\d)\s*(?:g|gr|grs|gramos)\b\.?/g, "$1");
  const out = {};
  const k = s.match(KCAL_RX); if (k) out.kcal = nOrNull(k[1] || k[2], 5000);
  const key = (w) => (/^(p|prot|proteinas?)$/.test(w) ? "p" : /^(c|ch|hc|carbs?|carbohidratos?|hidratos?)$/.test(w) ? "c" : /^(g|f|l|lip|grasas?|lipidos?)$/.test(w) ? "f" : null);
  for (const m of s.matchAll(/\b(proteinas?|prot|carbohidratos?|carbs?|hidratos?|grasas?|lipidos?|lip|ch|hc|[pcgf])(?![a-z])\s*[:=]?\s*(\d+(?:[.,]\d+)?)/g)) { const x = key(m[1]); if (x && out[x] == null) out[x] = nOrNull(m[2], 1000); }
  for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:de\s+)?(proteinas?|carbohidratos?|carbs?|hidratos?|grasas?|lipidos?|[pcgf])(?![a-z])/g)) { const x = key(m[2]); if (x && out[x] == null) out[x] = nOrNull(m[1], 1000); }
  return out;
}
const isMacroLine = (l) => MACRO_LINE.test(strip(l).trim()) && !/[a-z]{4,}\s+[a-z]{4,}\s+[a-z]{4,}/.test(strip(l).replace(/proteinas?|carbohidratos?|grasas?|calorias|kcal|aporte|macros?|total/g, ""));

/** Nombre del platillo a partir del encabezado «Opción 1: Huevos con avena» (si trae cantidades, son ingredientes) */
const looksLikeIngredients = (t) => { const s = strip(t); return QTY_RX.test(s) && /\d/.test(s) || /\d+\s*(?:g|gr|ml|kg|tazas?|cdas?|pzas?|piezas?|scoops?)\b/.test(s) || /\s\+\s/.test(s); };

export const blankOption = (o = {}) => ({ id: rid("o"), name: "", desc: "", photo: "", kcal: null, p: null, c: null, f: null, basis: "", ingredients: [], prep: "", special: "", coach: "", ...o });
export const blankMeal = (o = {}) => ({ id: rid("m"), name: "Comida", time: "", notes: "", same: false, options: [blankOption()], ...o });

/** Separa la hora del nombre: «Desayuno (7:30 am)» → { name: "Desayuno", time: "7:30 am" } */
export function splitTime(name) {
  const n = str(name).trim();
  const m = n.match(/^(.*?)\s*[(\-–—|·,]?\s*\(?\s*((?:\d{1,2}(?::\d{2})?\s*(?:a\.?\s?m\.?|p\.?\s?m\.?|hrs?\.?|h)|\d{1,2}:\d{2})(?:\s*(?:-|a)\s*\d{1,2}(?::\d{2})?\s*(?:a\.?\s?m\.?|p\.?\s?m\.?|hrs?\.?|h)?)?)\s*\)?\s*$/i);
  return m && m[1].trim() ? { name: m[1].trim(), time: m[2].replace(/\s+/g, " ").trim() } : { name: n, time: "" };
}

/**
 * Texto de una comida → { options, notes, time, kcal }. Reconoce «Opción 1/2/3», «Opción A», «Alternativa 2», «Menú 1»…
 * Sin encabezados de opción = una sola opción con todo el texto. Nada se inventa: lo que no se reconoce va a notas o a `raw`.
 */
export function parseMealText(text, idBase = "") {
  const L = rows(text);
  const heads = L.map((l) => strip(l).match(OPT_HEAD) ? l : null);
  const multi = heads.filter(Boolean).length >= 1 && (heads.filter(Boolean).length >= 2 || !heads.slice(heads.findIndex(Boolean) + 1).some(Boolean) && heads.findIndex(Boolean) >= 0 && L.length > 1);
  const out = { options: [], notes: [], time: "" };
  let cur = null, field = "ingr";
  const open = (name = "") => { cur = { ...blankOption({ id: idBase ? `${idBase}o${out.options.length}` : rid("o"), name }), _notes: [] }; out.options.push(cur); field = "ingr"; };
  L.forEach((line) => {
    const s = strip(line).trim();
    const h = s.match(OPT_HEAD);
    if (h && (multi || !cur)) {
      const restO = line.replace(/^[\s\-–•*▪●○·#>]*\**\s*/, "").slice(h[0].replace(/^(?:[-–•*▪●○·#>]\s*)*\**\s*/, "").length).replace(/\*+/g, "").trim();
      open();
      if (!restO) return;
      const mac = macrosIn(restO);
      const clean = restO.replace(/\s*\(([^()]*(?:kcal|calor)[^()]*)\)/i, "").trim();
      Object.entries(mac).forEach(([k, v]) => { if (v != null && cur[k] == null && /kcal|calor|prote|carb|grasa/i.test(restO)) cur[k] = v; });
      if (looksLikeIngredients(clean)) splitIngredientLine(clean).forEach((x) => cur.ingredients.push(parseIngredient(x)));
      else cur.name = cap(clean.replace(/[.:]+$/, ""));
      return;
    }
    if (!cur) {
      // Antes de la primera opción: indicaciones de la comida («Elige una opción»), horario, o una sola opción sin encabezado
      if (LABEL.time.test(line)) { out.time = line.replace(LABEL.time, "").trim(); return; }
      if (multi) { out.notes.push(line); return; }
      open();
    }
    for (const k of ["prep", "special", "coach", "desc", "time"]) {
      if (LABEL[k].test(line)) {
        const v = line.replace(LABEL[k], "").trim();
        if (k === "time") { out.time = v; return; }
        field = k; if (v) cur[k] = [cur[k], v].filter(Boolean).join("\n");
        return;
      }
    }
    if (LABEL.ingr.test(line) && !/\d/.test(line.replace(LABEL.ingr, ""))) { field = "ingr"; const v = line.replace(LABEL.ingr, "").trim(); if (v) splitIngredientLine(v).forEach((x) => cur.ingredients.push(parseIngredient(x))); return; }
    if (/^\(?\s*(?:pesos?|cantidades|gramajes?)\s+(?:en\s+)?(?:crudo|cocido)/i.test(s)) { cur.basis = stateOf(s); return; }
    if (isMacroLine(line)) { const mac = macrosIn(line); Object.entries(mac).forEach(([k, v]) => { if (v != null && cur[k] == null) cur[k] = v; }); return; }
    if (field !== "ingr") { cur[field] = [cur[field], line].filter(Boolean).join("\n"); return; }
    // Un renglón sin cantidades seguido de ingredientes, al inicio de la opción, es el nombre del platillo
    if (!cur.name && !cur.ingredients.length && !looksLikeIngredients(line) && line.length <= 60 && /:$/.test(line.trim())) { cur.name = cap(line.replace(/:$/, "").trim()); return; }
    splitIngredientLine(line).forEach((x) => cur.ingredients.push(parseIngredient(x)));
  });
  out.options.forEach((o) => { delete o._notes; o.desc = o.desc.trim(); });
  return { options: out.options.length ? out.options : [blankOption({ id: idBase ? `${idBase}o0` : rid("o") })], notes: out.notes.join("\n"), time: out.time };
}

/* ================= Normalizar (planes nuevos y anteriores) ================= */
const cleanIng = (i, k) => ({
  id: clip(i?.id, 24) || `i${k}`, name: clip(i?.name, 120), qty: nOrNull(i?.qty), unit: UNITS[i?.unit] ? i.unit : "",
  state: ["crudo", "cocido"].includes(i?.state) ? i.state : clip(i?.state, 30), note: clip(i?.note, 160), raw: clip(i?.raw, 200),
});
export function normalizeOption(o, id) {
  return {
    id: clip(o?.id, 24) || id, name: clip(o?.name, 100), desc: clipText(o?.desc, 600), photo: /^[A-Za-z0-9_-]{4,40}$/.test(str(o?.photo)) ? o.photo : "",
    kcal: nOrNull(o?.kcal, 5000), p: nOrNull(o?.p, 1000), c: nOrNull(o?.c, 1000), f: nOrNull(o?.f, 1000),
    basis: ["crudo", "cocido"].includes(o?.basis) ? o.basis : "",
    ingredients: (Array.isArray(o?.ingredients) ? o.ingredients : []).slice(0, MAX_INGREDIENTS).map(cleanIng).map((x) => (x.unit && x.qty === null ? { ...x, unit: "" } : x)).filter((x) => x.name || x.raw),
    prep: clipText(o?.prep, 2000), special: clipText(o?.special, 800), coach: clipText(o?.coach, 800),
  };
}
/** Comida guardada (nueva o de una versión anterior con solo {name,text}) → formato completo. `i` = su posición (id estable para planes anteriores). */
export function normalizeMeal(m, i = 0) {
  const id = clip(m?.id, 24) || `m${i}`;
  if (Array.isArray(m?.options) && m.options.length) {
    const t = splitTime(m.name);
    const meal = { id, name: clip(t.name, 80) || `Comida ${i + 1}`, time: clip(m.time, 40) || t.time, notes: clipText(m.notes, 1500), same: !!m.same,
      options: m.options.slice(0, MAX_OPTIONS).map((o, j) => normalizeOption(o, `${id}o${j}`)) };
    return { ...meal, text: mealText(meal) };
  }
  // Versión anterior: el texto de la comida se separa en opciones e ingredientes. El texto original se queda en `text`.
  const t = splitTime(m?.name), r = parseMealText(m?.text, id);
  const meal = { id, name: clip(t.name, 80) || `Comida ${i + 1}`, time: t.time || clip(r.time, 40), notes: clipText(r.notes, 1500), same: false,
    options: r.options.map((o, j) => normalizeOption({ ...o, ingredients: o.ingredients.map((x, k) => ({ ...x, id: `${id}o${j}i${k}` })) }, `${id}o${j}`)) };
  return { ...meal, text: str(m?.text).trim() || mealText(meal), legacy: true };
}
export const normalizeMeals = (l) => (Array.isArray(l) ? l : []).filter((m) => str(m?.name).trim() || str(m?.text).trim() || m?.options?.length).map(normalizeMeal);

/** Comida → texto (espejo para versiones anteriores, WhatsApp, PDF y el modo «Texto» del editor). Se vuelve a leer igual con parseMealText. */
export function optionText(o, { head = "" } = {}) {
  return [head, o.desc && `Descripción: ${o.desc}`, ...o.ingredients.map((x) => `- ${ingredientText(x)}`),
    o.basis && `(Pesos en ${o.basis})`, macroText(o) && `Aporte: ${macroText(o)}`, o.prep && `Preparación: ${o.prep}`, o.special && `Importante: ${o.special}`, o.coach && `Nota: ${o.coach}`].filter(Boolean).join("\n");
}
export function mealText(m) {
  const many = m.options.length > 1;
  return [m.notes, ...m.options.map((o, j) => optionText(o, { head: many ? `Opción ${j + 1}${o.name ? `: ${o.name}` : ""}` : o.name ? `${o.name}:` : "" }))].filter((x) => str(x).trim()).join("\n").trim();
}
/** "420 kcal · P 30 g · C 45 g · G 12 g" (solo los datos que existen) */
export function macroText(o) {
  return [o.kcal != null && `${fmtNum(o.kcal)} kcal`, o.p != null && `P ${fmtNum(o.p)} g`, o.c != null && `C ${fmtNum(o.c)} g`, o.f != null && `G ${fmtNum(o.f)} g`].filter(Boolean).join(" · ");
}
/** Para guardar: limpia la comida y regenera su espejo de texto */
export function toMealDoc(m, i) {
  const n = normalizeMeal({ ...m, options: (m.options?.length ? m.options : [blankOption()]) }, i);
  delete n.legacy;
  return { ...n, text: mealText(n) };
}

/* ================= Cálculos ================= */
export const KEYS = ["kcal", "p", "c", "f"];
/** Opción de una comida por id (o la única que hay) */
export const optionById = (meal, id) => meal?.options.find((o) => o.id === id) || null;
/** Opción planeada para el día: la elegida, o la única si solo hay una. null = sin planear */
export const plannedOption = (meal, sel) => optionById(meal, sel?.[meal.id]) || (meal?.options.length === 1 ? meal.options[0] : null);
/** ¿La comida está completada ese día? Sirve con registros nuevos y anteriores (índice de la comida) */
export function mealDone(log, meal, index) {
  if (!log) return false;
  if (log.meals && log.meals[meal.id]) return true;
  if (log.done?.[meal.id] === true) return true;
  return !log.meals && log.done?.[String(index)] === true;
}
/** Suma de valores; `missing` = cuántas partes no tenían dato (el total es entonces «al menos») */
export function sumValues(list) {
  const t = { kcal: 0, p: 0, c: 0, f: 0, missing: { kcal: 0, p: 0, c: 0, f: 0 }, n: 0 };
  list.forEach((o) => { if (!o) return; t.n++; KEYS.forEach((k) => { const v = o[k] ?? o[{ kcal: "k" }[k]]; if (v === null || v === undefined) t.missing[k]++; else t[k] += Number(v) || 0; }); });
  KEYS.forEach((k) => (t[k] = Math.round(t[k] * 10) / 10));
  return t;
}
/** Registro de comida completada (copia de los valores: si el coach cambia el menú, el historial no cambia) */
export const completionRecord = (meal, opt, extra = {}) => ({ o: opt?.id || "", n: clip(opt?.name || meal.name, 100), m: clip(meal.name, 80), k: opt?.kcal ?? null, p: opt?.p ?? null, c: opt?.c ?? null, f: opt?.f ?? null, ...extra });
/** Valores de un registro guardado con nombres completos */
export const recordValues = (r) => ({ kcal: r?.k ?? null, p: r?.p ?? null, c: r?.c ?? null, f: r?.f ?? null });

/**
 * Resumen de un día: objetivo del coach, lo planeado con los menús elegidos y lo registrado como completado.
 * meals = comidas del protocolo del día; log = registro del día
 */
export function daySummary(meals, log, target = {}) {
  const sel = log?.sel || {};
  const planned = sumValues(meals.map((m) => plannedOption(m, sel)).filter(Boolean));
  const doneMeals = meals.filter((m, i) => mealDone(log, m, i));
  const recs = doneMeals.map((m) => (log?.meals?.[m.id] ? recordValues(log.meals[m.id]) : plannedOption(m, sel) || { kcal: null, p: null, c: null, f: null }));
  return {
    target: Object.fromEntries(KEYS.map((k) => [k, Number(target?.[k]) > 0 ? Number(target[k]) : null])),
    planned: { ...planned, unplanned: meals.filter((m) => !plannedOption(m, sel)).length },
    logged: sumValues(recs), done: doneMeals.length, total: meals.length,
  };
}

/**
 * Lo que va comido en el día con el plan: copia guardada de cada comida completada (aunque el coach cambie el menú después)
 * y, para días marcados con la versión anterior (sin copia), los valores de la opción planeada. meals = comidas del protocolo del día.
 */
export function planIntake(log, meals = []) {
  const recs = Object.values(log?.meals || {}).filter(Boolean).map(recordValues);
  (meals || []).forEach((m, i) => { if (!log?.meals?.[m.id] && mealDone(log, m, i)) recs.push(plannedOption(m, log?.sel) || { kcal: null, p: null, c: null, f: null }); });
  return sumValues(recs);
}
/** Total de lo registrado fuera del plan (contador de macros: log.items) */
export function extraTotal(items = []) {
  const t = { kcal: 0, p: 0, c: 0, f: 0 };
  (items || []).forEach((i) => KEYS.forEach((k) => (t[k] += Number(i?.[k]) || 0)));
  return { kcal: Math.round(t.kcal), p: Math.round(t.p * 10) / 10, c: Math.round(t.c * 10) / 10, f: Math.round(t.f * 10) / 10 };
}
/**
 * Consumo total del día = comidas del plan completadas + lo registrado fuera del plan (contador de macros).
 * extra = { kcal, p, c, f } (sumItems de log.items). partial = alguna comida del plan sin calorías: el total es «al menos».
 */
export function dayIntake(log, meals = [], extra = null) {
  const plan = planIntake(log, meals), ex = { kcal: 0, p: 0, c: 0, f: 0, ...(extra || {}) };
  const t = Object.fromEntries(KEYS.map((k) => [k, Math.round(((Number(plan[k]) || 0) + (Number(ex[k]) || 0)) * 10) / 10]));
  t.kcal = Math.round(t.kcal);
  return { ...t, plan, extra: ex, partial: plan.missing.kcal > 0 };
}

/* ================= Equivalencia entre opciones ================= */
/**
 * Compara las opciones de una comida. → { ref, rows:[{ id, name, kcal, p, c, f, diff (%) }], warn, unknown }
 * ref = mediana de las calorías conocidas. Solo informa: nunca cambia cantidades.
 */
export function compareOptions(meal, tolerance = DEFAULT_TOLERANCE) {
  const known = meal.options.filter((o) => o.kcal != null).map((o) => o.kcal).sort((a, b) => a - b);
  const ref = known.length ? (known.length % 2 ? known[(known.length - 1) / 2] : (known[known.length / 2 - 1] + known[known.length / 2]) / 2) : null;
  const rows = meal.options.map((o, j) => ({ id: o.id, name: o.name || `Opción ${j + 1}`, kcal: o.kcal, p: o.p, c: o.c, f: o.f, diff: ref && o.kcal != null ? Math.round(((o.kcal - ref) / ref) * 1000) / 10 : null }));
  const tol = Number(tolerance) >= 0 ? Number(tolerance) : DEFAULT_TOLERANCE;
  const out = rows.filter((r) => r.diff != null && Math.abs(r.diff) > tol);
  return { ref, rows, tol, warn: meal.options.length > 1 && out.length > 0 && !meal.same, outside: out.map((r) => r.id), unknown: rows.filter((r) => r.kcal == null).length };
}

/* ================= Lista de supermercado ================= */
export const CATEGORIES = [
  ["proteinas", "Carnes y proteínas"], ["frutas", "Frutas"], ["verduras", "Verduras"], ["cereales", "Cereales y carbohidratos"],
  ["lacteos", "Lácteos"], ["grasas", "Grasas y aceites"], ["otros", "Otros"],
];
const CAT_RULES = [
  ["lacteos", /^(?:leche|yogurt?h?|bebida (?:vegetal|de \w+))\b/],
  ["grasas", /\b(?:crema de (?:cacahuate|mani|almendra)s?|mantequilla de \w+|aceites?|aceitunas?|aguacates?|mantequilla|ghee|mayonesa|cacahuates?|almendras?|nuez|nueces|pistaches?|semillas?|chia|linaza|ajonjoli|coco rallado|manteca)\b/],
  ["lacteos", /\b(?:leche|yogurt?h?|yogures|yoghurt|quesos?|cottage|panela|requeson|kefir|jocoque|crema(?! de))\b/],
  ["proteinas", /\b(?:pollo|pechugas?|muslos?|res|carnes?|bistec|bisteces|molida|cerdo|lomo|pavo|jamon|atun|salmon|pescados?|tilapia|camarones?|mariscos?|huevos?|claras?|whey|proteinas?|isolat\w*|tofu|sardinas?|filetes?|arrachera|chuleta|machaca|cecina|surimi|salchichas?)\b/],
  ["frutas", /\b(?:frutas?|manzanas?|platanos?|bananas?|fresas?|frutos rojos|moras?|arandanos?|frambuesas?|peras?|uvas?|mangos?|papayas?|melon(?:es)?|sandias?|pinas?|naranjas?|mandarinas?|kiwis?|duraznos?|guayabas?|toronjas?|ciruelas?|higos?|datiles?|pasas|limon(?:es)?)\b/],
  ["verduras", /\b(?:verduras?|lechugas?|espinacas?|brocolis?|calabazas?|calabacitas?|jitomates?|tomates?|cebollas?|pepinos?|zanahorias?|chiles?|nopal(?:es)?|champinones?|hongos?|pimientos?|ejotes?|coliflor(?:es)?|apio|ensaladas?|jicamas?|betabel(?:es)?|ajos?|cilantro|perejil|acelgas?|kale|arugula|esparragos?|berenjenas?|chayotes?|rabanos?|pico de gallo)\b/],
  ["cereales", /\b(?:arroz|avena|pan(?:es)?|tortillas?|pastas?|papas?|camotes?|quinoa|galletas?|cereal(?:es)?|granola|tostadas?|bolillos?|elotes?|maiz|harinas?|amaranto|frijol(?:es)?|lentejas?|garbanzos?|habas?|hot ?cakes?|wraps?|palomitas|tapioca|cuscus|bagels?|baguette|teleras?)\b/],
];
export function categoryOf(name) { const s = strip(name); return CAT_RULES.find(([, rx]) => rx.test(s))?.[0] || "otros"; }
const singular = (w) => (w.length <= 3 ? w : /ces$/.test(w) ? w.slice(0, -3) + "z" : /[aeiou]s$/.test(w) ? w.slice(0, -1) : /[^aeiou]es$/.test(w) ? w.slice(0, -2) : w);
/** Clave para juntar ingredientes equivalentes: sin acentos, en singular, sin signos */
export const ingredientKey = (name) => strip(name).replace(/[^a-z0-9ñ ]+/g, " ").split(/\s+/).filter(Boolean).map(singular).join(" ");

/**
 * Ingredientes de varias opciones → lista agrupada por categoría.
 * Suma solo unidades compatibles (g con kg, ml con L, y las demás con la misma unidad). Crudo y cocido van por separado.
 * items: [{ option, times }] (times = cuántas veces se va a preparar)
 */
export function groceryList(items) {
  const map = new Map();
  items.forEach(({ option, times = 1 }) => option?.ingredients.forEach((ing) => {
    const name = str(ing.name).trim() || str(ing.raw).trim(); if (!name) return;
    // «Pesos en crudo/cocido» de la opción solo cambia lo que se pesa y se cocina (carnes, cereales); una fruta o un scoop no
    const cooks = option.basis && UNITS[ing.unit]?.fam === "masa" && ["proteinas", "cereales"].includes(categoryOf(name));
    const state = ing.state || (cooks ? option.basis : "");
    const key = `${ingredientKey(name)}|${state}`;
    let e = map.get(key);
    if (!e) { e = { key, name: cap(name), state, cat: categoryOf(name), amounts: new Map(), unknown: 0, uses: 0 }; map.set(key, e); }
    e.uses += times;
    if (ing.qty === null || ing.qty === undefined) { e.unknown += times; return; }
    const u = UNITS[ing.unit], fam = u?.fam ? `fam:${u.fam}` : `u:${ing.unit || "pz"}`;
    e.amounts.set(fam, (e.amounts.get(fam) || 0) + ing.qty * (u?.k || 1) * times);
  }));
  const list = [...map.values()].map((e) => ({ key: e.key, name: e.name, state: e.state, cat: e.cat, uses: e.uses, unknown: e.unknown,
    amounts: [...e.amounts.entries()].map(([fam, v]) => amountText(fam, v)) }));
  return CATEGORIES.map(([k, label]) => ({ key: k, label, items: list.filter((x) => x.cat === k).sort((a, b) => a.name.localeCompare(b.name, "es")) })).filter((g) => g.items.length);
}
function amountText(fam, v) {
  if (fam === "fam:masa") return v >= 1000 ? `${fmtNum(r2(v / 1000))} kg` : `${fmtNum(Math.round(v))} g`;
  if (fam === "fam:vol") return v >= 1000 ? `${fmtNum(r2(v / 1000))} L` : `${fmtNum(Math.round(v))} ml`;
  const unit = fam.slice(2);
  return qtyText({ qty: r2(v), unit });
}
/** Lista → texto para copiar o compartir */
export function groceryText(groups, { title = "Lista de supermercado", checked = {} } = {}) {
  return [title, ...groups.flatMap((g) => ["", g.label.toUpperCase(), ...g.items.map((x) => `${checked[x.key] ? "✓" : "•"} ${x.name}${x.state ? ` (${x.state})` : ""}${x.amounts.length ? `: ${x.amounts.join(" + ")}` : ""}${x.unknown ? `${x.amounts.length ? " +" : ":"} cantidad no especificada` : ""}`)])].join("\n");
}

/* ================= Validar un plan importado (reglas o IA) ================= */
/**
 * Revisa un plan de nutrición ya convertido a comidas con opciones. Nunca agrega datos.
 * text = texto original: cualquier cifra (kcal, macros, cantidades) que no aparezca ahí se avisa como posible invento.
 * → [{ code, text, tab, meal, option }]
 */
export function checkDietPlan(diet, text = null) {
  const out = [], known = text === null ? null : new Set((str(text).normalize("NFKC").replace(/(\d),(\d{3})\b/g, "$1$2").match(/\d+(?:[.,]\d+)?/g) || []).flatMap((x) => [x, x.replace(",", "."), String(Number(x.replace(",", ".")))]));
  const extra = (v) => known && v !== null && v !== undefined && !known.has(String(v)) && !known.has(String(Math.round(v)));
  diet.tabs.forEach((t) => {
    const seenMeal = new Set();
    t.meals.forEach((m, mi) => {
      const where = `${t.name} · ${m.name}`;
      const key = strip(m.name); if (seenMeal.has(key)) out.push({ code: "dupmeal", text: `${where}: aparece dos veces en el mismo protocolo`, tab: t.id, meal: m.id }); seenMeal.add(key);
      const seenOpt = new Map();
      m.options.forEach((o, j) => {
        const on = o.name || (m.options.length > 1 ? `opción ${j + 1}` : "");
        const w = on ? `${where} (${on})` : where;
        if (!o.ingredients.length && !o.name && !o.desc) out.push({ code: "empty", text: `${w}: no tiene alimentos`, tab: t.id, meal: m.id, option: o.id });
        const sig = strip(o.ingredients.map(ingredientText).join("|") + o.name);
        if (sig && seenOpt.has(sig)) out.push({ code: "dupopt", text: `${where}: la ${on || "opción"} está repetida`, tab: t.id, meal: m.id, option: o.id }); seenOpt.set(sig, j);
        const unread = o.ingredients.filter((x) => x.qty === null && /\d/.test(x.raw));
        if (unread.length) out.push({ code: "qty", text: `${w}: ${unread.length === 1 ? `no entendí la cantidad de «${unread[0].raw}»` : `${unread.length} alimentos con cantidad por revisar`}`, tab: t.id, meal: m.id, option: o.id });
        const bad = KEYS.filter((k) => extra(o[k])).concat(o.ingredients.some((x) => extra(x.qty) && !/[½¼¾⅓⅔]/.test(x.raw) && !/\b(?:media|medio|un|una|dos|tres|cuatro|cinco)\b/i.test(x.raw)) ? ["qty"] : []);
        if (bad.length) out.push({ code: "extra", text: `${w}: trae cifras que no están en el texto original. Revísalas.`, tab: t.id, meal: m.id, option: o.id });
        if (o.kcal != null && o.p != null && o.c != null && o.f != null) { const sum = o.p * 4 + o.c * 4 + o.f * 9; if (o.kcal > 0 && Math.abs(sum - o.kcal) > Math.max(40, o.kcal * 0.15)) out.push({ code: "macros", text: `${w}: los macros suman ${Math.round(sum)} kcal y dice ${o.kcal} kcal`, tab: t.id, meal: m.id, option: o.id }); }
      });
    });
  });
  return out;
}

/* ================= Planes de «Menú 1 / Menú 2…» completos → opciones por comida ================= */
const MENU_TAB = /^(?:men[uú]|opci[oó]n|alternativa|d[ií]a tipo|plan)\s*(?:#|n[o°º]\.?\s*)?(\d{1,2}|[a-e](?![a-z])|uno|dos|tres|cuatro|cinco)\b/i;
/**
 * Muchos planes traen el día completo repetido («Menú 1», «Menú 2», «Menú 3»). Se convierten en UN protocolo con
 * opciones independientes por comida (desayuno opción 1 / 2 / 3…). Solo se juntan pestañas con los mismos días.
 * Modifica `diet` (forma del lector: meals con {name, text}) y devuelve cuántas pestañas se juntaron.
 */
export function mergeMenuTabs(diet) {
  const menus = diet.tabs.filter((t) => MENU_TAB.test(strip(t.name).trim()));
  if (menus.length < 2) return 0;
  const daysKey = (t) => Object.keys(diet.week || {}).filter((k) => diet.week[k] === t.id).join(",");
  if (new Set(menus.map(daysKey)).size > 1) return 0;
  const base = menus[0], byName = new Map();
  const head = (t) => cap(t.name.trim());
  base.name = "Plan diario"; base.type = base.type === "custom" ? "custom" : base.type;
  const order = [];
  menus.forEach((t) => t.meals.forEach((m) => {
    const k = strip(splitTime(m.name).name);
    if (!byName.has(k)) { byName.set(k, { name: m.name, parts: [] }); order.push(k); }
    byName.get(k).parts.push(`Opción ${byName.get(k).parts.length + 1}: ${head(t)}\n${m.text}`);
  }));
  base.meals = order.map((k) => ({ name: byName.get(k).name, text: byName.get(k).parts.length > 1 ? byName.get(k).parts.join("\n") : byName.get(k).parts[0].split("\n").slice(1).join("\n") }));
  base.notes = menus.map((t) => t.notes).filter((x) => str(x).trim()).join("\n");
  base.target = menus.map((t) => t.target).find((x) => x && Object.values(x).some(Boolean)) || base.target;
  const drop = new Set(menus.slice(1).map((t) => t.id));
  diet.tabs = diet.tabs.filter((t) => !drop.has(t.id));
  Object.keys(diet.week || {}).forEach((k) => { if (drop.has(diet.week[k])) diet.week[k] = base.id; });
  return menus.length - 1;
}

/* ================= Migración de planes anteriores ================= */
/**
 * Plan guardado → plan con comidas estructuradas. Idempotente: un plan ya migrado (schema 2) regresa sin cambios.
 * → { doc, changed, review: [textos por revisar], stats: { tabs, meals, options, ingredients, unread } }
 * No toca nada que no sea de las comidas: metas, semana, notas, PDF y demás campos se conservan.
 */
export function migrateDietDoc(d, { normalizeDiet, toDietDoc }) {
  const stats = { tabs: 0, meals: 0, options: 0, ingredients: 0, unread: 0 };
  if (!d || typeof d !== "object") return { doc: d, changed: false, review: [], stats, empty: true };
  if (d.schema === 2) return { doc: d, changed: false, review: [], stats, already: true };
  const n = normalizeDiet(d);
  if (!n.tabs.length) return { doc: d, changed: false, review: [], stats, empty: true };
  const review = [];
  n.tabs.forEach((t) => {
    stats.tabs++;
    t.meals.forEach((m) => {
      stats.meals++; stats.options += m.options.length;
      m.options.forEach((o) => { stats.ingredients += o.ingredients.length; const u = o.ingredients.filter((x) => x.qty === null).length; stats.unread += u; });
      const unread = m.options.flatMap((o) => o.ingredients.filter((x) => x.qty === null && /\d/.test(x.raw)));
      if (unread.length) review.push(`${t.name} · ${m.name}: ${unread.length} alimento(s) con cantidad por revisar`);
      if (!m.options.some((o) => o.ingredients.length || o.name)) review.push(`${t.name} · ${m.name}: sin alimentos reconocidos`);
    });
  });
  const out = toDietDoc(n);
  // Lo que no es del plan (PDF adjunto, fechas, autor) se conserva tal cual
  Object.keys(d).forEach((k) => { if (!(k in out)) out[k] = d[k]; });
  out.schema = 2;
  out.legacyMeals = (Array.isArray(d.tabs) ? d.tabs : [{ id: "base", meals: d.meals || [] }]).map((t) => ({ id: str(t.id), meals: (t.meals || []).map((m) => ({ name: str(m?.name), text: str(m?.text) })) }));
  return { doc: out, changed: true, review, stats };
}

/** Avisos de un plan de nutrición para revisar antes de publicar (formato de plan-review: { code, text, tab, item: comida, field: opción }) */
export function dietWarnings(diet, text = null) {
  const out = checkDietPlan(diet, text).map((w) => ({ code: w.code, text: w.text, tab: w.tab, item: w.meal, field: w.option }));
  diet.tabs.forEach((t) => t.meals.forEach((m) => {
    const c = compareOptions(m, diet.tolerance);
    if (c.warn) out.push({ code: "equiv", text: `${t.name} · ${m.name}: hay opciones con más de ±${c.tol}% de diferencia en calorías (solo es un aviso)`, tab: t.id, item: m.id, field: c.outside[0] });
  }));
  return out;
}

/**
 * Protocolo que toca en un día de la semana. Manda lo que asignó el coach; si ese día quedó sin asignar y el atleta
 * tiene entrenamiento programado, se toma el protocolo del mismo tipo (entrenamiento / descanso activo / descanso total).
 * → { tab, auto } (tab null = sin nutrición ese día)
 */
export function dietTabForDay(diet, routine, day) {
  const set = diet.tabs.find((t) => t.id === diet.week?.[day]);
  if (set) return { tab: set, auto: false };
  const s = routine?.tabs?.find((t) => t.id === routine.week?.[day]);
  if (!s) return { tab: null, auto: false };
  const of = (...types) => types.map((x) => diet.tabs.find((t) => t.type === x)).find(Boolean) || null;
  const tab = s.type === "entreno" ? of("entreno") : s.type === "descanso" ? of("descanso", "activo") : of("activo", "descanso");
  return { tab, auto: !!tab };
}

/** Protocolo que toca en una fecha (AAAA-MM-DD) con diet/routine ya normalizados: el asignado por el coach o, si no, el del tipo de sesión */
const DOW = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"];
const dayOfKey = (k) => { const [y, m, d] = k.split("-").map(Number); return DOW[new Date(y, m - 1, d).getDay()]; };
export const planTabFor = (diet, routine, k) => (diet?.tabs?.length ? dietTabForDay(diet, routine, dayOfKey(k)).tab : null);
/** Protocolo con el que se registró ese día (log.proto) si aún existe; si no, el que toca hoy por calendario/rutina */
export const logTabFor = (diet, routine, k, log) => (log?.proto && diet?.tabs?.find((t) => t.id === log.proto)) || planTabFor(diet, routine, k);

/* ================= Adherencia (panel del coach) ================= */
const isoAdd = (k, n) => { const [y, m, d] = k.split("-").map(Number); const t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`; };
/** Lunes de la semana de una fecha (AAAA-MM-DD) */
export const weekOf = (k) => { const [y, m, d] = k.split("-").map(Number); const w = (new Date(y, m - 1, d).getDay() + 6) % 7; return isoAdd(k, -w); };

/**
 * Adherencia de un atleta en un periodo. No inventa consumo: un día sin registro se marca «sin registro», no «no comió».
 * { diet, routine } normalizados · logs: Map(fecha → foodlog) · from/to AAAA-MM-DD · today · type: tipo de día o "" (todos)
 * extraOf(log) → { kcal, p, c, f } de lo registrado fuera del plan (contador de macros), opcional.
 */
export function adherenceStats({ diet, routine = null, logs, from, to, today, type = "", extraOf = null }) {
  const days = [];
  for (let k = from; k <= to && days.length < 400; k = isoAdd(k, 1)) {
    if (k > today) break;
    const log = logs.get(k) || null;
    const tab = logTabFor(diet, routine, k, log);
    if (type && tab?.type !== type) continue;
    if (!tab || !tab.meals.length) { days.push({ date: k, status: "noplan", tab: tab || null, scheduled: 0, done: 0, pct: null }); continue; }
    const scheduled = Math.max(1, Number(log?.mealsTotal) || tab.meals.length);
    const doneMeals = tab.meals.filter((m, i) => mealDone(log, m, i));
    const recs = doneMeals.map((m) => log?.meals?.[m.id] || null);
    const vals = sumValues(recs.map((r) => (r ? recordValues(r) : { kcal: null, p: null, c: null, f: null })));
    const extra = extraOf ? extraOf(log) : null;
    const hasExtra = !!(extra && extra.kcal);
    const any = doneMeals.length || hasExtra || (log && (log.water || log.note));
    const done = Math.min(doneMeals.length, scheduled);
    days.push({
      date: k, tab, scheduled, done, pct: Math.round((done / scheduled) * 100),
      status: !any ? "norecord" : done >= scheduled ? "complete" : "partial",
      logged: { kcal: vals.kcal, p: vals.p, c: vals.c, f: vals.f, missing: vals.missing.kcal, n: doneMeals.length }, extra: hasExtra ? extra : null,
      // Consumo real del día: plan completado + fuera del plan
      total: Object.fromEntries(KEYS.map((x) => [x, Math.round(((vals[x] || 0) + (hasExtra ? Number(extra[x]) || 0 : 0)) * 10) / 10])),
      target: tab.target?.kcal ? tab.target : null, options: doneMeals.flatMap((m, j) => (recs[j] ? [{ meal: m.name, mealId: m.id, id: recs[j].o, name: recs[j].n || "" }] : [])),
    });
  }
  const plan = days.filter((d) => d.status !== "noplan"), rec = plan.filter((d) => d.status !== "norecord");
  const scheduled = plan.reduce((a, d) => a + d.scheduled, 0), done = plan.reduce((a, d) => a + d.done, 0);
  const pctOf = (l) => { const s = l.reduce((a, d) => a + d.scheduled, 0); return s ? Math.round((l.reduce((a, d) => a + d.done, 0) / s) * 100) : null; };
  const group = (keyOf) => { const m = new Map(); plan.forEach((d) => { const k = keyOf(d.date); if (!m.has(k)) m.set(k, []); m.get(k).push(d); });
    return [...m.entries()].map(([k, l]) => ({ key: k, days: l.length, recorded: l.filter((d) => d.status !== "norecord").length, scheduled: l.reduce((a, d) => a + d.scheduled, 0), done: l.reduce((a, d) => a + d.done, 0), pct: pctOf(l) })); };
  const counts = new Map();
  rec.forEach((d) => d.options.forEach((o) => { if (!o.name && !o.id) return; const k = `${o.mealId}|${o.id || o.name}`; const c = counts.get(k) || { meal: o.meal, name: o.name || "Opción sin nombre", count: 0 }; c.count++; counts.set(k, c); }));
  // Promedio de consumo (plan + fuera del plan) solo en días con calorías conocidas: sin registro no cuenta como 0
  const withVals = rec.filter((d) => d.total.kcal > 0);
  const avgOf = (f) => (withVals.length ? Math.round(withVals.reduce((a, d) => a + (d.total[f] || 0), 0) / withVals.length) : null);
  const half = Math.floor(plan.length / 2), first = pctOf(plan.slice(0, half)), last = pctOf(plan.slice(half));
  return {
    days, scheduled, done, pct: scheduled ? Math.round((done / scheduled) * 100) : null,
    recordedPct: pctOf(rec), planDays: plan.length, recordedDays: rec.length, noRecordDays: plan.length - rec.length, noPlanDays: days.length - plan.length,
    completeDays: plan.filter((d) => d.status === "complete").length,
    weeks: group(weekOf), months: group((k) => k.slice(0, 7)),
    top: [...counts.values()].sort((a, b) => b.count - a.count).slice(0, 8),
    avg: withVals.length ? { kcal: avgOf("kcal"), p: avgOf("p"), c: avgOf("c"), f: avgOf("f"), extra: Math.round(withVals.reduce((a, d) => a + (d.extra?.kcal || 0), 0) / withVals.length), days: withVals.length, partial: withVals.some((d) => d.logged.missing) } : null,
    trend: plan.length >= 6 && first != null && last != null ? last - first : null,
  };
}

/**
 * Respuesta de la importación inteligente (servidor) → plan para normalizeDiet. Los días que nadie reclamó quedan sin asignar;
 * un día reclamado por dos protocolos se queda con el primero y se avisa. Nada se calcula ni se completa aquí.
 */
export function aiDietToPlan(out) {
  const week = {}, notices = [];
  const tabs = (Array.isArray(out?.tabs) ? out.tabs : []).map((t, ti) => {
    const id = `ia${ti + 1}`;
    (Array.isArray(t.days) ? t.days : []).forEach((d) => { if (week[d] && week[d] !== id) notices.push(`El ${d} aparece en dos tipos de día; se dejó en el primero. Revísalo.`); else week[d] = id; });
    return {
      id, name: str(t.name) || `Plan ${ti + 1}`, type: t.type || "custom", notes: str(t.notes), target: t.target || {},
      meals: (Array.isArray(t.meals) ? t.meals : []).map((m, mi) => ({
        id: `m${mi}`, name: str(m.name) || `Comida ${mi + 1}`, time: str(m.time), notes: str(m.notes),
        options: (Array.isArray(m.options) && m.options.length ? m.options : [{}]).map((o, oi) => ({
          id: `m${mi}o${oi}`, name: str(o.name), desc: str(o.desc), kcal: o.kcal ?? null, p: o.p ?? null, c: o.c ?? null, f: o.f ?? null, basis: o.basis || "",
          ingredients: (Array.isArray(o.ingredients) ? o.ingredients : []).map((x, xi) => ({ id: `m${mi}o${oi}i${xi}`, name: str(x.name), qty: x.qty ?? null, unit: str(x.unit), state: str(x.state), note: str(x.note), raw: str(x.raw) })),
          prep: str(o.prep), special: str(o.special),
        })),
      })),
    };
  });
  // Un solo protocolo sin días: aplica toda la semana (igual que el lector sin IA)
  if (tabs.length === 1 && !Object.keys(week).length) ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"].forEach((d) => (week[d] = tabs[0].id));
  return { diet: { tabs, week, notes: str(out?.notes) }, notices: [...notices, ...(Array.isArray(out?.warnings) ? out.warnings.map(str).filter(Boolean) : [])] };
}
