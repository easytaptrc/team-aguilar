// Días de la semana escritos en un texto (los usan los lectores de nutrición y de entrenamiento).
import { strip } from "./text.js";
import { DAYS_ORDER } from "./plan-model.js";

export const DAY = "(?:lunes|martes|miercoles|jueves|viernes|sabados?|domingos?|lun|mar|mie|jue|vie|sab|dom)";
/** Uno o varios días seguidos: "Lunes", "Lunes y jueves", "Lun / Mié / Vie", "Lunes a viernes" */
export const DAY_LIST = `${DAY}\\b\\.?(?:\\s*(?:,\\s*y|,|y|e|\\/|-|–|al?|&|\\+)\\s*${DAY}\\b\\.?)*`;
const toDay = (w) => DAYS_ORDER.find((k) => k.slice(0, 3) === w.slice(0, 3));
/** Días mencionados en un texto: "lunes a viernes", "Lun, Mié y Vie" */
export function daysIn(text) {
  const t = strip(text), out = new Set();
  if (/todos los dias/.test(t)) return DAYS_ORDER.slice();
  for (const m of t.matchAll(new RegExp(`\\b(${DAY})\\b\\.?\\s+al?\\s+\\b(${DAY})\\b`, "g"))) {
    let i = DAYS_ORDER.indexOf(toDay(m[1])); const j = DAYS_ORDER.indexOf(toDay(m[2]));
    for (let n = 0; n < 7; n++) { out.add(DAYS_ORDER[i]); if (i === j) break; i = (i + 1) % 7; }
  }
  for (const m of t.matchAll(new RegExp(`\\b${DAY}\\b`, "g"))) out.add(toDay(m[0]));
  return DAYS_ORDER.filter((k) => out.has(k));
}
export const onlyDays = (text) => daysIn(text).length > 0 && !strip(text).replace(new RegExp(`\\b${DAY}\\b`, "g"), "").replace(/\b(dias?|y|e|a|al|de|los|todos|semana|asignados?)\b/g, "").replace(/[^a-z0-9]/g, "");
