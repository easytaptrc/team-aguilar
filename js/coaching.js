// Núcleo de coaching online: clasificación de clientes, fechas de check y criterios de riesgo.
// Las tareas automáticas (barrido) viven en js/tasks.js. Ver docs/DISENO-v2.md §2 y §4.
import { CONFIG, toDate, ymd, parseYmd, gymNow } from "./ui.js";
import { everyOf, nextCheck, checkOverdueForRisk } from "./check-schedule.js";

export const AUTOMATION_DEFAULTS = {
  checkEveryDays: 7, checkGraceDays: 2, reviewWithinDays: 2, programUpdateDays: 28,
  renewNoticeDays: 5, riskNoCheckDays: 14, riskInactiveDays: 10,
};
export const automationCfg = (cfg = CONFIG) => ({ ...AUTOMATION_DEFAULTS, ...(cfg?.automation || {}) });

export const CLIENT_STATUS = { activo: "Activo", vencido: "Vencido", inactivo: "Inactivo", riesgo: "En riesgo" };
export const todayKey = () => ymd(gymNow());
export const addDays = (k, n) => { const d = parseYmd(k); d.setDate(d.getDate() + n); return ymd(d); };
export const daysBetween = (a, b) => Math.round((parseYmd(b) - parseYmd(a)) / 864e5); // b − a en días
const keyOf = (t) => { const d = toDate(t); return d && !isNaN(d) ? ymd(d) : null; };

const msOf = (t) => { const d = toDate(t); return d && !isNaN(d) ? d.getTime() : 0; };
/** Días entre checks de este cliente (su frecuencia o la general) */
export const checkEvery = (m, cfg = CONFIG) => everyOf(m?.checkEvery, automationCfg(cfg).checkEveryDays);
/** Próximo check → { date, manual }: la fecha que reprogramó el coach o «último check enviado (o alta) + frecuencia» (ver check-schedule.js) */
export function nextCheckInfo(m, cfg = CONFIG) {
  const from = keyOf(m?.lastCheckAt) || keyOf(m?.activatedAt) || keyOf(m?.createdAt) || todayKey();
  return nextCheck({ from, lastMs: msOf(m?.lastCheckAt), every: checkEvery(m, cfg), manual: m?.nextCheckOn, manualBase: m?.nextCheckBase });
}
/** Fecha (AAAA-MM-DD) del próximo check */
export const nextCheckKey = (m, cfg = CONFIG) => nextCheckInfo(m, cfg).date;
/** lastCheckAt en milisegundos (para reprogramar solo el check que sigue) */
export const lastCheckMs = (m) => msOf(m?.lastCheckAt);
export const paidUntilKey = (m) => keyOf(m?.paidUntil);
export const lastSeenKey = (m) => keyOf(m?.lastSeen);

/** Motivos por los que un cliente está en riesgo (lista vacía = sin riesgo) */
export function riskReasons(m, cfg = CONFIG, today = todayKey()) {
  const a = automationCfg(cfg), out = [];
  if (!m || m.status && m.status !== "activo") return out;
  const lastCheck = keyOf(m.lastCheckAt);
  const since = lastCheck || keyOf(m.activatedAt) || keyOf(m.createdAt);
  // Riesgo por checks solo si además va atrasado según SU calendario (frecuencia propia o fecha reprogramada)
  if (checkOverdueForRisk({ since, next: nextCheckKey(m, cfg), today, riskDays: a.riskNoCheckDays, graceDays: a.checkGraceDays })) out.push(lastCheck ? `Sin check desde hace ${daysBetween(since, today)} días` : `No ha enviado ningún check (${daysBetween(since, today)} días)`);
  const seen = lastSeenKey(m);
  if (m.uid && seen && daysBetween(seen, today) >= a.riskInactiveDays) out.push(`No abre la app desde hace ${daysBetween(seen, today)} días`);
  if (!m.uid && since && daysBetween(since, today) >= 3) out.push("Aún no activa su cuenta");
  return out;
}

/** activo | vencido | inactivo | riesgo (en ese orden de prioridad) */
export function classify(m, cfg = CONFIG, today = todayKey()) {
  if (!m) return "inactivo";
  if (m.status && m.status !== "activo") return "inactivo";
  const paid = paidUntilKey(m);
  if (paid && paid < today) return "vencido";
  if (riskReasons(m, cfg, today).length) return "riesgo";
  return "activo";
}

export const statusBadge = (s) => `<span class="chip chip-cs-${s}">${CLIENT_STATUS[s] || s}</span>`;

/** Teléfono para WhatsApp: el del coach asignado (si se guardó en la ficha) o el general */
export const coachWhatsApp = (m) => String(m?.coachPhone || CONFIG.whatsapp || "").replace(/\D/g, "");
