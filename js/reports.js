// Reportes del panel (admin / asistente / coach): indicadores comerciales y de clientes.
// Filtros por periodo, servicio y coach. Ver docs/DISENO-v2.md §2 (payments.kind, stats/{AAAA-MM}, config.services) y §5.
// Las funciones de cálculo (computeReport y compañía) son puras: no tocan Firestore ni el DOM.
import { db, collection, getDocs, query, where } from "./firebase.js";
import { CONFIG, $, $$, esc, money, fmtDate, ymd, pad, toDate, MONTHS, lineChart, saveBlob } from "./ui.js";
import { classify, todayKey, addDays, daysBetween } from "./coaching.js";

export const NO_COACH = "__none";
export const PERIODS = [["mes", "Este mes"], ["mesAnt", "Mes anterior"], ["3m", "Últimos 3 meses"], ["anio", "Este año"], ["rango", "Rango"]];
export const KIND_LABEL = { nueva: "Nueva", renovacion: "Renovación" };

/* ---------- Utilidades puras ---------- */
const YMD_RX = /^\d{4}-\d{2}-\d{2}$/;
const isYmd = (s) => typeof s === "string" && YMD_RX.test(s);
/** Fecha → "AAAA-MM-DD" (acepta texto AAAA-MM-DD sin pasar por UTC, Timestamp de Firestore o Date) */
export function dayKey(t) {
  if (typeof t === "string" && isYmd(t.slice(0, 10))) return t.slice(0, 10);
  const d = toDate(t);
  return d instanceof Date && !isNaN(d.getTime()) ? ymd(d) : null;
}
const lastDayOf = (y, m) => new Date(y, m, 0).getDate(); // m: 1-12
/** Mueve una fecha n meses; si era fin de mes y keepEnd, queda en fin de mes */
function shiftMonths(key, n, keepEnd = false) {
  const [y, m, d] = key.split("-").map(Number);
  const t = new Date(y, m - 1 + n, 1), Y = t.getFullYear(), M = t.getMonth() + 1, L = lastDayOf(Y, M);
  const D = keepEnd && d === lastDayOf(y, m) ? L : Math.min(d, L);
  return `${Y}-${pad(M)}-${pad(D)}`;
}
const inRange = (k, a, b) => !!k && k >= a && k <= b;
const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
const millis = (t) => { const d = toDate(t); return d instanceof Date && !isNaN(d.getTime()) ? d.getTime() : 0; };

/** Nombres de servicios configurados (config.services o, si no hay, config.plans) */
export function serviceNames(cfg = CONFIG) {
  const list = Array.isArray(cfg?.services) && cfg.services.length ? cfg.services : Array.isArray(cfg?.plans) ? cfg.plans : [];
  return [...new Set(list.map((s) => String(s?.name || "").trim()).filter(Boolean))];
}
export const memberService = (m) => String(m?.service || m?.plan || "").trim();
/** Servicio de un pago: campo service; si no, el concepto cuando es un servicio conocido; si no, el del socio */
export function paymentService(p, m, known = new Set()) {
  if (p?.service) return String(p.service).trim();
  const c = String(p?.concept || "").trim();
  if (c && known.has(c)) return c;
  return memberService(m) || (c && c !== "Otro" ? c : "Otro");
}

/** Normaliza filtros: { period, from, to, service, coach } */
export function normFilters(f) {
  f = f && typeof f === "object" ? f : {};
  return {
    period: PERIODS.some(([k]) => k === f.period) ? f.period : "mes",
    from: isYmd(f.from) ? f.from : "", to: isYmd(f.to) ? f.to : "",
    service: String(f.service || ""), coach: String(f.coach || ""),
  };
}

/** Periodo del filtro y periodo anterior equivalente. El fin nunca pasa de hoy. */
export function resolvePeriod(filters, today) {
  const f = normFilters(filters);
  const [y, m] = today.split("-").map(Number);
  const mStart = `${y}-${pad(m)}-01`;
  if (f.period === "rango" && f.from && f.to) {
    let [a, b] = f.from <= f.to ? [f.from, f.to] : [f.to, f.from];
    if (b > today) b = today;
    if (a > b) b = a; // rango en el futuro: periodo vacío
    const len = daysBetween(a, b) + 1, prevTo = addDays(a, -1);
    return { from: a, to: b, prevFrom: addDays(prevTo, -(len - 1)), prevTo, period: "rango" };
  }
  let from, to, n;
  switch (f.period) {
    case "mesAnt": from = shiftMonths(mStart, -1); to = addDays(mStart, -1); n = 1; break;
    case "3m": from = shiftMonths(mStart, -2); to = today; n = 3; break;
    case "anio": from = `${y}-01-01`; to = today; n = 12; break;
    default: from = mStart; to = today; n = 1; // "mes" (y "rango" incompleto)
  }
  return { from, to, prevFrom: shiftMonths(from, -n), prevTo: shiftMonths(to, -n, true), period: f.period === "rango" ? "mes" : f.period };
}

/**
 * Tipo de cada pago. Si trae kind ("nueva"|"renovacion") se respeta; si no, se infiere:
 * el primer pago del socio (por fecha, luego hora de registro, luego id) = "nueva", los demás = "renovacion".
 * Pagos sin memberId → null (solo cuentan en los totales). Devuelve copias con _kind.
 */
export function inferKinds(payments = []) {
  const first = new Map();
  const order = (a, b) => String(a.date || "").localeCompare(String(b.date || "")) || millis(a.createdAt || a.at) - millis(b.createdAt || b.at) || String(a.id || "").localeCompare(String(b.id || ""));
  for (const p of payments) {
    if (!p?.memberId) continue;
    const cur = first.get(p.memberId);
    if (!cur || order(p, cur) < 0) first.set(p.memberId, p);
  }
  return payments.filter(Boolean).map((p) => ({
    ...p,
    _kind: p.kind === "nueva" || p.kind === "renovacion" ? p.kind : p.memberId ? (first.get(p.memberId) === p ? "nueva" : "renovacion") : null,
  }));
}

const pctOf = (a, b) => (b > 0 ? Math.min(100, Math.max(0, (a / b) * 100)) : null);

/**
 * Calcula el reporte completo.
 * @param members  Map(id → socio) o arreglo de socios (cada uno con id)
 * @param payments arreglo de pagos (todos los de los socios visibles, para inferir el tipo)
 * @param stats    arreglo de docs stats/{AAAA-MM}
 * @param filters  { period: "mes"|"mesAnt"|"3m"|"anio"|"rango", from, to, service: ""|nombre, coach: ""|NO_COACH|uid }
 * @param today    "AAAA-MM-DD"
 * @param opts     { cfg } configuración (para classify y la lista de servicios)
 */
export function computeReport(members, payments, stats, filters, today = todayKey(), opts = {}) {
  const cfg = opts.cfg || CONFIG;
  const f = normFilters(filters);
  const P = resolvePeriod(f, today);
  const all = (members instanceof Map ? [...members.values()] : Array.isArray(members) ? members : []).filter(Boolean);
  const byId = new Map(all.map((m) => [m.id, m]));
  const known = new Set(serviceNames(cfg));

  const coachOk = (cid) => !f.coach || (f.coach === NO_COACH ? !cid : cid === f.coach);
  const svcOk = (s) => !f.service || s === f.service;
  const scoped = all.filter((m) => coachOk(m.coachId || null) && svcOk(memberService(m)));

  // ---- Pagos ----
  const pays = inferKinds(Array.isArray(payments) ? payments : []).map((p) => {
    const m = p.memberId ? byId.get(p.memberId) : null;
    return { ...p, _date: dayKey(p.date), _service: paymentService(p, m, known), _coachId: p.coachId || m?.coachId || null, _amount: num(p.amount) };
  }).filter((p) => p._date);
  // Pagos sin socio: solo entran a los totales y solo sin filtro de coach
  const payOk = (p) => svcOk(p._service) && (p.memberId ? coachOk(p._coachId) : !f.coach);
  const filtered = pays.filter(payOk);
  const cur = filtered.filter((p) => inRange(p._date, P.from, P.to)).sort((a, b) => a._date.localeCompare(b._date));
  const prev = filtered.filter((p) => inRange(p._date, P.prevFrom, P.prevTo));
  const sums = (list) => {
    const o = { total: 0, nuevas: 0, renov: 0, nNuevas: 0, nRenov: 0, count: list.length };
    for (const p of list) {
      o.total += p._amount;
      if (p._kind === "nueva") { o.nuevas += p._amount; o.nNuevas++; }
      else if (p._kind === "renovacion") { o.renov += p._amount; o.nRenov++; }
    }
    return o;
  };
  const byServiceMap = new Map();
  for (const p of cur) byServiceMap.set(p._service, (byServiceMap.get(p._service) || 0) + p._amount);
  const byService = [...byServiceMap].map(([label, v]) => ({ label, v })).sort((a, b) => b.v - a.v);

  // ---- Clientes (estado actual) ----
  const counts = (list) => {
    const c = { activo: 0, riesgo: 0, vencido: 0, inactivo: 0, total: list.length };
    for (const m of list) c[classify(m, cfg, today)]++;
    return c;
  };
  const status = counts(scoped);
  const createdKey = (m) => dayKey(m.createdAt) || dayKey(m.activatedAt);
  const nuevos = scoped.filter((m) => inRange(createdKey(m), P.from, P.to)).length;
  const nuevosPrev = scoped.filter((m) => inRange(createdKey(m), P.prevFrom, P.prevTo)).length;

  // Tasa de renovación: socios que renovaron en el periodo ÷ socios con vencimiento en el periodo.
  // Como pagar mueve paidUntil hacia adelante, quien renovó ya no tiene su vencimiento en el periodo:
  // por eso el denominador = (socios que renovaron) ∪ (socios cuyo paidUntil actual cae en el periodo).
  const scopedIds = new Set(scoped.map((m) => m.id));
  const renewed = new Set(cur.filter((p) => p._kind === "renovacion" && p.memberId).map((p) => p.memberId));
  const due = new Set(renewed);
  for (const m of scoped) if (inRange(dayKey(m.paidUntil), P.from, P.to)) due.add(m.id);
  const renewal = { num: renewed.size, den: due.size, rate: pctOf(renewed.size, due.size), dueNotRenewed: [...due].filter((id) => !renewed.has(id) && scopedIds.has(id)).length };

  // Tasa de retención (aproximada): de los socios activos al inicio del periodo, % que hoy sigue activo o en riesgo.
  // «Activo al inicio» = alta antes del inicio del periodo y paidUntil actual ≥ inicio (o sin paidUntil),
  // porque si su vencimiento actual es anterior al periodo ya estaba vencido al empezar.
  const base = scoped.filter((m) => {
    const c = createdKey(m), pu = dayKey(m.paidUntil);
    return (!c || c < P.from) && (!pu || pu >= P.from);
  });
  const kept = base.filter((m) => ["activo", "riesgo"].includes(classify(m, cfg, today))).length;
  const retentionRate = pctOf(kept, base.length);
  const retention = { base: base.length, kept, rate: retentionRate };
  const churn = { lost: base.length - kept, rate: retentionRate == null ? null : 100 - retentionRate };

  // ---- Histórico (stats mensuales + mes en curso calculado en vivo con todos los socios visibles) ----
  const curMonth = today.slice(0, 7);
  const liveC = counts(all);
  const live = {
    month: curMonth, active: liveC.activo, risk: liveC.riesgo, expired: liveC.vencido, inactive: liveC.inactivo, total: liveC.total,
    newClients: all.filter((m) => (createdKey(m) || "").startsWith(curMonth)).length, live: true,
  };
  const hist = (Array.isArray(stats) ? stats : []).filter(Boolean).map((s) => ({
    month: String(s.month || s.id || ""), active: num(s.active), risk: num(s.risk), expired: num(s.expired),
    inactive: num(s.inactive), total: num(s.total), newClients: num(s.newClients), live: false,
  })).filter((s) => /^\d{4}-\d{2}$/.test(s.month) && s.month < curMonth).sort((a, b) => a.month.localeCompare(b.month));
  const history = [...hist.slice(-11), live];

  return {
    filters: f, period: P,
    money: { cur: sums(cur), prev: sums(prev), byService },
    clients: { ...status, nuevos, nuevosPrev, renewal, retention, churn },
    history, hasStats: hist.length > 0,
    rows: cur,
  };
}

/** Filas del CSV de pagos del periodo filtrado */
export function paymentsCsvRows(rows, coachName = () => "") {
  const safe = (v) => { const s = String(v ?? ""); return /^[=+\-@\t\r]/.test(s) ? `'${s}` : s; }; // evita fórmulas en Excel
  return rows.map((p) => [p._date, safe(p.name), safe(p.concept), safe(p._service), KIND_LABEL[p._kind] || "", safe(p.method), safe(coachName(p._coachId)), p._amount]);
}
export const CSV_HEAD = ["Fecha", "Cliente", "Concepto", "Servicio", "Tipo", "Método", "Coach", "Monto"];

/* ---------- Carga de datos (tolerante a colecciones vacías y permisos) ---------- */
async function loadPayments(S) {
  const map = (snap) => snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  try { return { list: map(await getDocs(collection(db, "payments"))), ok: true }; }
  catch (e) {
    // Sin permiso para toda la colección: se intenta solo con los socios visibles (lotes de 30)
    const ids = [...(S.members?.keys?.() || [])];
    if (!ids.length) return { list: [], ok: false, err: e };
    try {
      const out = [];
      for (let i = 0; i < ids.length; i += 30) out.push(...map(await getDocs(query(collection(db, "payments"), where("memberId", "in", ids.slice(i, i + 30))))));
      return { list: out, ok: true };
    } catch (e2) { return { list: [], ok: false, err: e2 }; }
  }
}
async function loadStats() {
  try { return (await getDocs(collection(db, "stats"))).docs.map((d) => ({ id: d.id, ...d.data() })); }
  catch (e) { console.warn("stats", e.code || e); return []; }
}

/* ---------- Vista ---------- */
function ensureCss() {
  if (document.getElementById("reports-css")) return;
  const l = document.createElement("link");
  l.id = "reports-css"; l.rel = "stylesheet"; l.href = new URL("../css/reports.css", import.meta.url).href;
  document.head.appendChild(l);
}

const intFmt = (n) => Math.round(n).toLocaleString("es-MX");
const pctFmt = (n) => (n == null ? "—" : `${Math.round(n)}%`);
function delta(cur, prev, fmt = intFmt) {
  if (!prev) return `<span class="delta ${cur ? "up" : "flat"}">${cur ? "↑" : "="} <span class="muted">antes ${esc(fmt(prev))}</span></span>`;
  const d = Math.round(((cur - prev) / prev) * 100);
  return `<span class="delta ${d > 0 ? "up" : d < 0 ? "down" : "flat"}">${d > 0 ? "↑" : d < 0 ? "↓" : "="} ${Math.abs(d)}% <span class="muted">antes ${esc(fmt(prev))}</span></span>`;
}
const tile = (label, value, extra = "") => `<div class="kpi"><small>${esc(label)}</small><b>${esc(value)}</b>${extra}</div>`;
function hbars(items, fmt = intFmt) {
  if (!items.length || !items.some((i) => i.v)) return `<p class="muted">Sin datos en el periodo</p>`;
  const max = Math.max(...items.map((i) => i.v), 1);
  return `<div class="hbars">${items.map((i, k) => `<div class="hbar"><span title="${esc(i.label)}">${esc(i.label)}</span><div><i style="--w:${(i.v / max) * 100}%;--d:${k * 60}ms"></i></div><b>${esc(fmt(i.v))}</b></div>`).join("")}</div>`;
}
const monthLabel = (k) => { const [y, m] = k.split("-").map(Number); return `${MONTHS[m - 1].slice(0, 3)} ${String(y).slice(2)}`; };
const rangeLabel = (a, b) => (a === b ? fmtDate(a) : `${fmtDate(a)} – ${fmtDate(b)}`);

/** Opciones del filtro de coach: staff con rol coach + cualquier coachId que aparezca en los socios */
function coachOptions(S) {
  const staff = Array.isArray(S.staff) ? S.staff.filter((s) => s && s.uid) : [];
  const names = new Map();
  staff.filter((s) => s.role === "coach").forEach((s) => names.set(s.uid, s.name || "Coach"));
  for (const m of S.members?.values?.() || []) {
    if (!m?.coachId || names.has(m.coachId)) continue;
    names.set(m.coachId, staff.find((s) => s.uid === m.coachId)?.name || m.coachName || "Coach sin nombre");
  }
  return [...names].sort((a, b) => a[1].localeCompare(b[1], "es"));
}
function coachNameFn(S) {
  const staff = Array.isArray(S.staff) ? S.staff : [];
  const fromMembers = new Map([...(S.members?.values?.() || [])].filter((m) => m?.coachId && m.coachName).map((m) => [m.coachId, m.coachName]));
  return (uid) => (uid ? staff.find((s) => s?.uid === uid)?.name || fromMembers.get(uid) || uid : "Sin coach");
}

export async function reportsSection(el, S) {
  try {
    ensureCss();
    el.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
    S.repF = normFilters(S.repF || {});
    const [pay, stats] = await Promise.all([loadPayments(S), loadStats()]);
    let last = null;
    const draw = () => {
      try { const v = view(S, pay, stats); el.innerHTML = v.html; last = v.R; bind(); }
      catch (e) { console.error("reportes", e); el.innerHTML = `<div class="alert alert-err">No se pudo generar el reporte. Intenta de nuevo más tarde.</div>`; }
    };
    const bind = () => {
      $$("[data-per]", el).forEach((b) => (b.onclick = () => {
        S.repF.period = b.dataset.per;
        if (S.repF.period === "rango" && !(S.repF.from && S.repF.to)) { const t = todayKey(); S.repF.to = t; S.repF.from = addDays(t, -29); }
        draw();
      }));
      $$("[data-fk]", el).forEach((i) => (i.onchange = () => { S.repF[i.dataset.fk] = i.value; S.repF = normFilters(S.repF); draw(); }));
      const btn = $("[data-csv]", el);
      if (btn) btn.onclick = () => {
        const R = last; if (!R) return;
        const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
        const body = [CSV_HEAD, ...paymentsCsvRows(R.rows, coachNameFn(S))].map((r) => r.map(q).join(",")).join("\n");
        saveBlob(new Blob(["﻿" + body], { type: "text/csv;charset=utf-8" }), `pagos-${R.period.from}_${R.period.to}.csv`);
      };
    };
    draw();
  } catch (e) {
    console.error("reportes", e);
    el.innerHTML = `<div class="alert alert-err">No se pudo cargar el reporte. Revisa tu conexión e intenta de nuevo.</div>`;
  }
}

function view(S, pay, stats) {
  const f = S.repF, today = todayKey();
  const R = computeReport(S.members || new Map(), pay.list, stats, f, today, { cfg: CONFIG });
  const P = R.period, M = R.money, C = R.clients;
  const svcs = [...new Set([...serviceNames(CONFIG), ...[...(S.members?.values?.() || [])].map(memberService).filter(Boolean)])];
  if (f.service && !svcs.includes(f.service)) svcs.push(f.service);
  const coaches = coachOptions(S);
  if (f.coach && f.coach !== NO_COACH && !coaches.some(([u]) => u === f.coach)) coaches.push([f.coach, "Coach"]);
  const denied = !pay.ok;
  const filtersActive = !!(f.service || f.coach);

  const html = `<div class="rep">
    <div class="row between wrap gap"><div><h2 class="h2">Reportes</h2><p class="muted small rep-sub">${esc(rangeLabel(P.from, P.to))} · comparado con ${esc(rangeLabel(P.prevFrom, P.prevTo))}</p></div>
      ${denied ? "" : `<button class="btn btn-ghost" data-csv ${R.rows.length ? "" : "disabled"}>Pagos CSV (${R.rows.length})</button>`}</div>

    <div class="card mt rep-filters">
      <div class="seg scroll" role="group" aria-label="Periodo">${PERIODS.map(([k, l]) => `<button type="button" data-per="${k}" class="${f.period === k ? "on" : ""}" aria-pressed="${f.period === k}">${esc(l)}</button>`).join("")}</div>
      <div class="rep-f">
        ${f.period === "rango" ? `<label class="field"><span>Desde</span><input type="date" class="inp" data-fk="from" value="${esc(f.from)}" max="${esc(today)}"></label>
          <label class="field"><span>Hasta</span><input type="date" class="inp" data-fk="to" value="${esc(f.to)}" max="${esc(today)}"></label>` : ""}
        <label class="field"><span>Servicio</span><select class="inp" data-fk="service"><option value="">Todos</option>${svcs.map((s) => `<option value="${esc(s)}" ${f.service === s ? "selected" : ""}>${esc(s)}</option>`).join("")}</select></label>
        <label class="field"><span>Coach</span><select class="inp" data-fk="coach"><option value="">Todos</option><option value="${NO_COACH}" ${f.coach === NO_COACH ? "selected" : ""}>Sin coach asignado</option>${coaches.map(([uid, n]) => `<option value="${esc(uid)}" ${f.coach === uid ? "selected" : ""}>${esc(n)}</option>`).join("")}</select></label>
      </div>
    </div>

    <h3 class="rep-h">Comercial y finanzas</h3>
    ${denied ? `<div class="alert alert-warn">No tienes acceso a los pagos, así que aquí no se muestran ingresos. Los indicadores de clientes sí están disponibles.</div>` : `
    <div class="kpi-grid">
      ${tile("Ingresos totales", money(M.cur.total), delta(M.cur.total, M.prev.total, money))}
      ${tile("Ingresos por nuevas contrataciones", money(M.cur.nuevas), delta(M.cur.nuevas, M.prev.nuevas, money))}
      ${tile("Ingresos por renovaciones", money(M.cur.renov), delta(M.cur.renov, M.prev.renov, money))}
      ${tile("Nuevas contrataciones", intFmt(M.cur.nNuevas), delta(M.cur.nNuevas, M.prev.nNuevas))}
      ${tile("Renovaciones", intFmt(M.cur.nRenov), delta(M.cur.nRenov, M.prev.nRenov))}
    </div>
    <div class="card mt"><h3 class="h3">Ingresos por tipo de servicio</h3>${hbars(M.byService, money)}
      ${!pay.list.length ? `<p class="muted small mt-s">Aún no hay pagos registrados.</p>` : ""}
      ${M.cur.count && M.cur.nNuevas + M.cur.nRenov < M.cur.count ? `<p class="muted small mt-s">Incluye ${M.cur.count - M.cur.nNuevas - M.cur.nRenov} pago(s) sin cliente asignado (solo cuentan en el total).</p>` : ""}</div>`}

    <h3 class="rep-h">Clientes</h3>
    <div class="kpi-grid">
      ${tile("Clientes activos", intFmt(C.activo), `<span class="delta flat"><span class="muted">al día de hoy</span></span>`)}
      ${tile("Clientes nuevos", intFmt(C.nuevos), delta(C.nuevos, C.nuevosPrev))}
      ${tile("En riesgo", intFmt(C.riesgo))}
      ${tile("Vencidos", intFmt(C.vencido))}
      ${tile("Inactivos", intFmt(C.inactivo))}
      ${tile("Tasa de renovación", pctFmt(C.renewal.rate), `<span class="delta flat"><span class="muted">${C.renewal.den ? `${C.renewal.num} de ${C.renewal.den}` : "sin vencimientos"}</span></span>`)}
      ${tile("Tasa de retención", pctFmt(C.retention.rate), `<span class="delta flat"><span class="muted">${C.retention.base ? `${C.retention.kept} de ${C.retention.base}` : "sin base"}</span></span>`)}
      ${tile("Tasa de abandono", pctFmt(C.churn.rate), `<span class="delta flat"><span class="muted">${C.retention.base ? `${C.churn.lost} de ${C.retention.base}` : "sin base"}</span></span>`)}
    </div>
    ${denied ? `<p class="muted small mt-s">La tasa de renovación necesita los pagos; sin acceso solo cuenta vencimientos.</p>` : ""}
    <details class="rep-info mt-s"><summary>¿Cómo se calculan las tasas?</summary><ul>
      <li><b>Activos, en riesgo, vencidos e inactivos</b>: estado actual de cada cliente (no depende del periodo).</li>
      <li><b>Tasa de renovación</b>: clientes que pagaron una renovación en el periodo ÷ clientes con vencimiento en el periodo (incluye a quienes ya renovaron, porque al pagar su fecha de vencimiento se recorre).</li>
      <li><b>Tasa de retención</b> (aproximada): de los clientes que estaban activos al iniciar el periodo (alta antes del inicio y vencimiento actual no anterior al inicio), % que hoy sigue activo o en riesgo.</li>
      <li><b>Tasa de abandono</b>: 100 − retención.</li>
      <li><b>Nuevas / renovaciones</b>: el primer pago de cada cliente cuenta como nueva contratación y los siguientes como renovación.</li>
    </ul></details>

    <div class="card mt"><h3 class="h3">Histórico de clientes</h3>
      ${lineChart(R.history.map((h) => ({ label: monthLabel(h.month), v: h.active + h.risk })), { height: 150 })}
      <p class="muted small mt-s">Clientes vigentes por mes (activos + en riesgo), de todos los clientes que puedes ver${filtersActive ? "; no aplica los filtros de servicio y coach" : ""}.${R.hasStats ? "" : " Por ahora solo hay datos del mes en curso: el histórico se llena automáticamente cada mes."}</p>
      <div class="table-wrap mt-s"><table class="table rep-table"><thead><tr><th>Mes</th><th class="r">Activos</th><th class="r">Riesgo</th><th class="r">Vencidos</th><th class="r">Inactivos</th><th class="r">Nuevos</th></tr></thead>
        <tbody>${R.history.slice().reverse().map((h) => `<tr><td>${esc(monthLabel(h.month))}${h.live ? ` <span class="chip-mini">hoy</span>` : ""}</td><td class="r">${intFmt(h.active)}</td><td class="r">${intFmt(h.risk)}</td><td class="r">${intFmt(h.expired)}</td><td class="r">${intFmt(h.inactive)}</td><td class="r">${intFmt(h.newClients)}</td></tr>`).join("")}</tbody></table></div>
    </div>
  </div>`;
  return { html, R };
}
