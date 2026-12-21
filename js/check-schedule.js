// Calendario de checks (lógica pura, sin Firebase ni DOM: se prueba en pruebas/checks.test.mjs).
// Ficha del cliente (members/{id}):
//   checkEvery     días entre checks (vacío = el general de Configuración → Automatizaciones)
//   nextCheckOn    "AAAA-MM-DD" fecha manual del PRÓXIMO check (reprogramado por el coach)
//   nextCheckBase  milisegundos de lastCheckAt cuando se reprogramó (0 si aún no había checks)
// La fecha manual vale solo para el check que sigue: en cuanto el cliente envía uno (lastCheckAt cambia),
// se vuelve al cálculo normal «último check + frecuencia». Así se mueve un check sin cambiar la frecuencia.

export const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;
const pad = (n) => String(n).padStart(2, "0");
export const addDaysKey = (k, n) => { const [y, m, d] = k.split("-").map(Number); const t = new Date(y, m - 1, d + n); return `${t.getFullYear()}-${pad(t.getMonth() + 1)}-${pad(t.getDate())}`; };
export const daysBetweenKeys = (a, b) => { const p = (k) => { const [y, m, d] = k.split("-").map(Number); return Date.UTC(y, m - 1, d); }; return Math.round((p(b) - p(a)) / 864e5); };

/** Días entre checks: los del cliente (1–90) o los generales */
export const everyOf = (value, fallback = 7) => { const n = Math.round(Number(value)); return n >= 1 && n <= 90 ? n : Math.max(1, Math.round(Number(fallback)) || 7); };

/** Fecha manual vigente (o null): solo si no ha llegado un check nuevo desde que se reprogramó */
export function manualNext({ manual, manualBase, lastMs }) {
  if (typeof manual !== "string" || !DATE_RX.test(manual)) return null;
  return (Number(lastMs) || 0) === (Number(manualBase) || 0) ? manual : null;
}

/**
 * Próximo check. from = fecha de referencia (último check, activación o alta) · lastMs = lastCheckAt en ms (0 si no hay)
 * → { date, manual } (manual = true si es una fecha reprogramada por el coach)
 */
export function nextCheck({ from, lastMs = 0, every, manual = null, manualBase = 0 }) {
  const m = manualNext({ manual, manualBase, lastMs });
  return m ? { date: m, manual: true } : { date: addDaysKey(from, every), manual: false };
}

/** ¿El check ya está tan atrasado que cuenta como riesgo? Respeta la frecuencia y las fechas reprogramadas de cada cliente. */
export const checkOverdueForRisk = ({ since, next, today, riskDays, graceDays }) =>
  !!since && daysBetweenKeys(since, today) >= riskDays && daysBetweenKeys(next, today) > graceDays;

/** Valida lo que el coach captura al programar checks → { data } (campos para la ficha) o { error } */
export function readSchedule({ date, every, today, lastMs = 0, keepManual = true }) {
  const out = {};
  if (every !== "" && every != null) {
    const n = Number(every);
    if (!Number.isInteger(n) || n < 1 || n > 90) return { error: "La frecuencia debe ser de 1 a 90 días" };
    out.checkEvery = n;
  }
  if (keepManual && date) {
    if (!DATE_RX.test(date)) return { error: "Fecha no válida" };
    if (date < today) return { error: "La fecha del próximo check no puede ser anterior a hoy" };
    if (daysBetweenKeys(today, date) > 365) return { error: "Elige una fecha dentro del próximo año" };
    out.nextCheckOn = date;
    out.nextCheckBase = Number(lastMs) || 0;
  }
  return { data: out };
}
