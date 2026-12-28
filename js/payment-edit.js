// Corregir plan, vigencia y costo (lógica pura, sin Firebase ni pantalla). Pruebas: pruebas/cobros.test.mjs
const DATE_RX = /^\d{4}-\d{2}-\d{2}$/;
export const MAX_AMOUNT = 1000000;

const validDate = (k) => {
  if (!DATE_RX.test(k || "")) return false;
  const [y, m, d] = k.split("-").map(Number), t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
};
export const addDaysTo = (k, n) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };

/** Monto escrito por la persona → número con 2 decimales, o null si no es válido */
export function readAmount(v) {
  const s = String(v ?? "").trim(), n = Number(s);
  if (!s || !Number.isFinite(n) || n <= 0 || n > MAX_AMOUNT) return null;
  return Math.round(n * 100) / 100;
}

/**
 * Cambios de un pago. Devuelve { data } solo con lo que cambió (vacío = sin cambios) o { error }.
 * El pago guarda en «prev» cómo estaba antes de la última corrección.
 */
export function paymentPatch(old, next) {
  const amount = readAmount(next.amount);
  if (amount === null) return { error: "Escribe un monto válido" };
  if (!validDate(next.date)) return { error: "Escribe una fecha válida" };
  const concept = String(next.concept || "").trim();
  if (!concept) return { error: "Elige el concepto" };
  const want = { concept, amount, method: next.method || old.method || "", date: next.date, note: String(next.note ?? old.note ?? "").trim() };
  const data = {};
  for (const k of Object.keys(want)) if (want[k] !== (k === "amount" ? Number(old[k]) : old[k] ?? "")) data[k] = want[k];
  if (!Object.keys(data).length) return { data };
  if (data.concept) data.service = concept; // los reportes agrupan por servicio
  data.prev = { concept: old.concept ?? "", amount: Number(old.amount) || 0, method: old.method ?? "", date: old.date ?? "" };
  return { data };
}

/** Último pago del plan actual del cliente (el que se corrige junto con el plan), o null */
export function planPayment(pays, plan) {
  if (!plan) return null;
  const ms = (p) => p.createdAt?.toMillis?.() || 0;
  return pays.filter((p) => p.concept === plan).sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || ms(b) - ms(a))[0] || null;
}

/** Vigencia propuesta al cambiar de plan: se quitan los días del plan equivocado y se suman los del correcto */
export function shiftUntil(until, oldDays, newDays) {
  if (!validDate(until) || !(oldDays > 0) || !(newDays > 0)) return until || "";
  return addDaysTo(until, newDays - oldDays);
}

/** Valida lo que se escribió en «Corregir plan y costo». Vigencia vacía = sin vigencia. */
export function readPlan({ plan, until }) {
  if (until && !validDate(until)) return { error: "Escribe una vigencia válida" };
  return { plan: String(plan || "").trim(), until: until || null };
}
