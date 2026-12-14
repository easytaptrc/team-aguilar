// Núcleo de coaching online: clasificación de clientes, fechas de check y criterios de riesgo.
// Las tareas automáticas (barrido) viven en js/tasks.js. Ver docs/DISENO-v2.md §2 y §4.
import { CONFIG, toDate, ymd, parseYmd, gymNow } from "./ui.js";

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

/** Días entre checks de este cliente */
export const checkEvery = (m, cfg = CONFIG) => Math.max(1, Number(m?.checkEvery) || automationCfg(cfg).checkEveryDays);
/** Fecha (AAAA-MM-DD) del próximo check: último check enviado (o alta) + frecuencia */
export function nextCheckKey(m, cfg = CONFIG) {
  const base = keyOf(m?.lastCheckAt) || keyOf(m?.activatedAt) || keyOf(m?.createdAt) || todayKey();
  return addDays(base, checkEvery(m, cfg));
}
export const paidUntilKey = (m) => keyOf(m?.paidUntil);
export const lastSeenKey = (m) => keyOf(m?.lastSeen);

/** Motivos por los que un cliente está en riesgo (lista vacía = sin riesgo) */
export function riskReasons(m, cfg = CONFIG, today = todayKey()) {
  const a = automationCfg(cfg), out = [];
  if (!m || m.status && m.status !== "activo") return out;
  const lastCheck = keyOf(m.lastCheckAt);
  const since = lastCheck || keyOf(m.activatedAt) || keyOf(m.createdAt);
  if (since && daysBetween(since, today) >= a.riskNoCheckDays) out.push(lastCheck ? `Sin check desde hace ${daysBetween(since, today)} días` : `No ha enviado ningún check (${daysBetween(since, today)} días)`);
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
