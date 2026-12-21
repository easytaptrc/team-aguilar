// Panel del coach: adherencia nutricional de un atleta (comidas programadas vs. completadas, historial, menús más elegidos,
// promedios registrados y tendencia). Una sola consulta por periodo (≤ 180 registros); sin listeners.
import { db, doc, getDoc, getDocs, collection, query, where } from "./firebase.js";
import { $, $$, esc, icon, ymd, parseYmd, fmtDate, gymNow, DAYS, MONTHS } from "./ui.js";
import { normalizeDiet, normalizeRoutine, DIET_TYPES } from "./plan-model.js";
import { adherenceStats, fmtNum } from "./nutri-model.js";
import { sumItems } from "./nutrition.js";

const addDays = (k, n) => { const d = parseYmd(k); d.setDate(d.getDate() + n); return ymd(d); };
const MAX_DAYS = 180;
const RANGES = [["7", "7 días"], ["14", "14 días"], ["30", "30 días"], ["90", "90 días"], ["custom", "Fechas"]];
const short = (k) => { const d = parseYmd(k); return `${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
const pctTxt = (v) => (v == null ? "—" : `${v} %`);
const STATUS = { complete: "Completo", partial: "Parcial", norecord: "Sin registro", noplan: "Sin plan" };

export async function nutritionStatsTab(c, S, m) {
  S.nstats ??= {};
  const st = S.nstats[m.id] ||= { range: "14", from: "", to: "", type: "" };
  c.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
  const [dSnap, rSnap] = await Promise.all(["diet", "routine"].map((k) => getDoc(doc(db, "members", m.id, "plan", k)).catch(() => null)));
  if (!c.isConnected) return;
  const diet = normalizeDiet(dSnap?.data?.()), routine = normalizeRoutine(rSnap?.data?.());
  const types = [...new Set(diet.tabs.map((t) => t.type))].filter((t) => DIET_TYPES[t]);
  const cache = new Map(); // periodos ya leídos (no repite consultas al cambiar el filtro de tipo)

  c.innerHTML = `<div class="ns-filters" role="group" aria-label="Filtros">
      <div class="seg">${RANGES.map(([k, l]) => `<button type="button" data-r="${k}" class="${st.range === k ? "on" : ""}" aria-pressed="${st.range === k}">${l}</button>`).join("")}</div>
      <span data-custom></span>
      ${types.length > 1 ? `<label class="ns-type"><span class="sr-only">Tipo de día</span><select class="inp sm" data-type><option value="">Todos los tipos de día</option>${types.map((t) => `<option value="${t}" ${st.type === t ? "selected" : ""}>${esc(DIET_TYPES[t])}</option>`).join("")}</select></label>` : ""}
    </div><div data-ns class="mt"></div>`;
  const body = $("[data-ns]", c);
  const custom = () => {
    const box = $("[data-custom]", c), t = ymd(gymNow());
    box.innerHTML = st.range !== "custom" ? "" : `<label class="ns-date"><span>Desde</span><input type="date" class="inp sm" data-from max="${t}" value="${st.from || addDays(t, -29)}"></label><label class="ns-date"><span>Hasta</span><input type="date" class="inp sm" data-to max="${t}" value="${st.to || t}"></label>`;
    $("[data-from]", box)?.addEventListener("change", (e) => { st.from = e.target.value; draw(); });
    $("[data-to]", box)?.addEventListener("change", (e) => { st.to = e.target.value; draw(); });
  };
  $$("[data-r]", c).forEach((b) => (b.onclick = () => { st.range = b.dataset.r; $$("[data-r]", c).forEach((x) => { x.classList.toggle("on", x === b); x.setAttribute("aria-pressed", String(x === b)); }); custom(); draw(); }));
  $("[data-type]", c)?.addEventListener("change", (e) => { st.type = e.target.value; draw(); });
  custom();
  draw();

  async function draw() {
    const today = ymd(gymNow());
    let from, to = today;
    if (st.range === "custom") { from = st.from || addDays(today, -29); to = st.to || today; if (to > today) to = today; if (from > to) [from, to] = [to, from]; }
    else from = addDays(today, -(Number(st.range) - 1));
    let cut = false;
    if (addDays(from, MAX_DAYS - 1) < to) { from = addDays(to, -(MAX_DAYS - 1)); cut = true; }
    if (!diet.tabs.length) { body.innerHTML = `<div class="card center"><p class="muted">Este atleta no tiene un plan de nutrición asignado. Asigna uno en la pestaña Nutrición para medir su adherencia.</p></div>`; return; }
    body.innerHTML = `<div class="ns-skel"><i></i><i></i><i></i><i></i></div>`;
    const key = `${from}_${to}`;
    let logs = cache.get(key);
    if (!logs) {
      const snap = await getDocs(query(collection(db, "members", m.id, "foodlog"), where("date", ">=", from), where("date", "<=", to))).catch((e) => { console.warn(e); return null; });
      if (!snap) { body.innerHTML = `<div class="alert alert-err">No se pudo leer el registro. Revisa la conexión e inténtalo de nuevo.</div>`; return; }
      logs = new Map(snap.docs.map((d) => [d.id, d.data()])); cache.set(key, logs);
    }
    if (!body.isConnected) return;
    const s = adherenceStats({ diet, routine, logs, from, to, today, type: st.type, extraOf: (l) => sumItems(l?.items) });
    paint(s, { from, to, cut });
  }

  function paint(s, { from, to, cut }) {
    const plan = s.days.filter((d) => d.status !== "noplan");
    if (!s.days.length || !plan.length) {
      body.innerHTML = `<div class="card center"><p class="muted">${st.type ? `No hubo días de ${esc(DIET_TYPES[st.type]).toLowerCase()} en este periodo.` : "No hubo días con plan de nutrición asignado en este periodo."}</p></div>`;
      return;
    }
    const trend = s.trend == null ? "" : s.trend > 2 ? `<span class="delta up">▲ ${s.trend} pts vs. inicio del periodo</span>` : s.trend < -2 ? `<span class="delta down">▼ ${Math.abs(s.trend)} pts vs. inicio del periodo</span>` : `<span class="delta">Estable</span>`;
    const tgtDays = plan.filter((d) => d.target?.kcal), avgTgt = tgtDays.length ? Math.round(tgtDays.reduce((a, d) => a + d.target.kcal, 0) / tgtDays.length) : null;
    body.innerHTML = `
      ${cut ? `<p class="small muted mb-s">Se muestran los últimos ${MAX_DAYS} días del rango elegido.</p>` : ""}
      <div class="kpi-grid ns-kpis">
        <div class="kpi"><small>Comidas completadas</small><b>${pctTxt(s.pct)}</b><span class="muted small">${s.done} de ${s.scheduled} programadas</span>${trend}</div>
        <div class="kpi"><small>En días con registro</small><b>${pctTxt(s.recordedPct)}</b><span class="muted small">${s.recordedDays} de ${s.planDays} días registró algo</span></div>
        <div class="kpi"><small>Días completos</small><b>${s.completeDays}</b><span class="muted small">${s.noRecordDays ? `${s.noRecordDays} día(s) sin registro` : "Registró todos los días"}</span></div>
        <div class="kpi"><small>Kcal consumidas · promedio</small><b>${s.avg ? `${fmtNum(s.avg.kcal)}` : "—"}</b><span class="muted small">${s.avg ? `P ${s.avg.p} g · C ${s.avg.c} g · G ${s.avg.f} g${avgTgt ? ` · meta ${fmtNum(avgTgt)}` : ""}${s.avg.extra ? ` · incluye ${fmtNum(s.avg.extra)} fuera del plan` : ""}` : "Sin comidas con valores registrados"}</span></div>
      </div>
      <p class="tiny muted mt-s">${icon("info", "tiny")} «Sin registro» significa que el atleta no marcó nada ese día; no quiere decir que no comió. El promedio suma lo del plan y lo registrado fuera del plan, solo en días con calorías conocidas${s.avg?.partial ? " (algunas comidas no tienen valores)" : ""}.</p>

      <section class="card mt ns-chart" data-chart="pct"><header class="row between wrap gap-s"><h3 class="h3">Comidas completadas por día</h3><small class="muted">${esc(fmtDate(from))} – ${esc(fmtDate(to))}</small></header>
        ${pctChart(s.days)}
        <div class="ns-legend"><span><i class="sw bar"></i> % completado</span><span><i class="sw none"></i> Sin registro</span><span><i class="sw off"></i> Sin plan</span></div></section>

      <section class="card mt ns-chart" data-chart="kcal"><header class="row between wrap gap-s"><h3 class="h3">Calorías registradas vs. meta</h3><small class="muted">Comidas del plan marcadas como completadas</small></header>
        ${kcalChart(s.days)}
        <div class="ns-legend"><span><i class="sw bar"></i> Registrado</span><span><i class="sw tick"></i> Meta del día</span><span><i class="sw extra"></i> Fuera del plan</span></div></section>

      <div class="grid2 mt">
        <section class="card"><h3 class="h3">Menús más elegidos</h3>${topHTML(s.top)}</section>
        <section class="card"><h3 class="h3">${s.days.length > 45 ? "Por mes" : "Por semana"}</h3>${groupHTML(s.days.length > 45 ? s.months : s.weeks, s.days.length > 45)}</section>
      </div>

      <details class="card mt ns-table"><summary><b>Ver tabla por día</b></summary>
        <div class="scroll-x mt-s"><table class="table"><thead><tr><th>Fecha</th><th>Tipo de día</th><th>Estado</th><th>Comidas</th><th>Kcal registradas</th><th>Meta</th><th>Opciones</th></tr></thead>
        <tbody>${s.days.slice().reverse().map((d) => `<tr><td>${DAYS[parseYmd(d.date).getDay()].slice(0, 3)} ${short(d.date)}</td><td>${esc(d.tab?.name || "—")}</td><td><span class="ns-st ${d.status}">${STATUS[d.status]}</span></td>
          <td>${d.scheduled ? `${d.done}/${d.scheduled}` : "—"}</td><td>${d.logged?.n ? `${fmtNum(d.logged.kcal)}${d.logged.missing ? " *" : ""}` : "—"}${d.extra ? ` <small class="muted">+${fmtNum(d.extra.kcal)} extra</small>` : ""}</td><td>${d.target?.kcal ? fmtNum(d.target.kcal) : "—"}</td>
          <td class="small">${(d.options || []).map((o) => esc(`${o.meal}: ${o.name}`)).join("<br>") || "—"}</td></tr>`).join("")}</tbody></table></div>
        <p class="tiny muted mt-s">* Una o más comidas de ese día no tienen calorías conocidas.</p></details>`;
    bindTips(body, s.days);
  }

  /* ---------- Gráficas (SVG ligero, sin librerías) ---------- */
  const W = 640, H = 200, P = { l: 34, r: 8, t: 10, b: 24 };
  const xStep = (n) => (W - P.l - P.r) / Math.max(1, n);
  const labelsEvery = (n) => (n <= 14 ? 1 : n <= 31 ? 3 : n <= 62 ? 7 : 14);
  function axis(n, days, ticks, fmt) {
    const ih = H - P.t - P.b, every = labelsEvery(n);
    return `${ticks.map((t) => { const y = P.t + ih - t.f * ih; return `<line class="grid" x1="${P.l}" x2="${W - P.r}" y1="${y}" y2="${y}"/><text class="ax" x="${P.l - 6}" y="${y + 3}" text-anchor="end">${fmt(t.v)}</text>`; }).join("")}
      ${days.map((d, i) => (i % every === 0 ? `<text class="ax" x="${P.l + xStep(n) * (i + 0.5)}" y="${H - 6}" text-anchor="middle">${n <= 14 ? DAYS[parseYmd(d.date).getDay()].slice(0, 2) + " " : ""}${parseYmd(d.date).getDate()}</text>` : "")).join("")}`;
  }
  function pctChart(days) {
    const n = days.length, ih = H - P.t - P.b, w = Math.max(2, Math.min(28, xStep(n) - 2));
    return `<svg class="ns-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Porcentaje de comidas completadas por día">${axis(n, days, [0, 50, 100].map((v) => ({ v, f: v / 100 })), (v) => `${v}%`)}
      ${days.map((d, i) => { const x = P.l + xStep(n) * (i + 0.5) - w / 2, base = P.t + ih;
        const mark = d.status === "noplan" ? `<rect class="off" x="${x}" y="${base - 2}" width="${w}" height="2"/>` : d.status === "norecord" ? `<rect class="none" x="${x + 0.5}" y="${base - 12}" width="${w - 1}" height="11.5" rx="3"/>`
          : `<path class="bar" d="${barPath(x, base, w, Math.max(3, (d.pct / 100) * ih))}"/>`;
        return `<g class="hit" data-tip="${i}" tabindex="0">${mark}<rect class="hb" x="${P.l + xStep(n) * i}" y="${P.t}" width="${xStep(n)}" height="${ih}"/></g>`; }).join("")}</svg>`;
  }
  function kcalChart(days) {
    const n = days.length, ih = H - P.t - P.b, w = Math.max(2, Math.min(28, xStep(n) - 2));
    const max = Math.max(500, ...days.map((d) => Math.max((d.logged?.kcal || 0) + (d.extra?.kcal || 0), d.target?.kcal || 0)));
    const top = Math.ceil(max / 500) * 500, sc = (v) => (v / top) * ih;
    return `<svg class="ns-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Calorías registradas por día comparadas con la meta">${axis(n, days, [0, 0.5, 1].map((f) => ({ v: Math.round(top * f), f })), (v) => (v >= 1000 ? `${(v / 1000).toFixed(v % 1000 ? 1 : 0)}k` : v))}
      ${days.map((d, i) => { const x = P.l + xStep(n) * (i + 0.5) - w / 2, base = P.t + ih, k = d.logged?.kcal || 0, e = d.extra?.kcal || 0;
        const bar = k ? `<path class="bar" d="${barPath(x, base, w, Math.max(3, sc(k)))}"/>` : "";
        const ext = e ? `<rect class="extra" x="${x}" y="${base - sc(k) - sc(e) - (k ? 2 : 0)}" width="${w}" height="${Math.max(2, sc(e))}" rx="2"/>` : "";
        const tick = d.target?.kcal ? `<line class="tick" x1="${x - 3}" x2="${x + w + 3}" y1="${base - sc(d.target.kcal)}" y2="${base - sc(d.target.kcal)}"/>` : "";
        return `<g class="hit" data-tip="${i}" tabindex="0">${bar}${ext}${tick}<rect class="hb" x="${P.l + xStep(n) * i}" y="${P.t}" width="${xStep(n)}" height="${ih}"/></g>`; }).join("")}</svg>`;
  }
  /** Barra con la punta redondeada (4 px) y la base recta sobre el eje */
  function barPath(x, base, w, h) { const r = Math.min(4, w / 2, h); const y = base - h; return `M${x},${base}V${y + r}Q${x},${y} ${x + r},${y}H${x + w - r}Q${x + w},${y} ${x + w},${y + r}V${base}Z`; }

  function bindTips(root, days) {
    let tip = $(".ns-tip", root); if (!tip) { tip = document.createElement("div"); tip.className = "ns-tip"; tip.setAttribute("role", "status"); root.append(tip); }
    const show = (g) => {
      const d = days[Number(g.dataset.tip)], box = g.closest(".ns-chart"), r = g.getBoundingClientRect(), rb = root.getBoundingClientRect();
      tip.innerHTML = `<b>${DAYS[parseYmd(d.date).getDay()]} ${short(d.date)}</b><span>${esc(d.tab?.name || "Sin plan")}</span>
        ${d.status === "noplan" ? "" : d.status === "norecord" ? `<span>Sin registro</span>` : `<span>${d.done} de ${d.scheduled} comidas · ${d.pct} %</span>`}
        ${box.dataset.chart === "kcal" && d.status !== "noplan" ? `<span>Registrado: ${d.logged?.n ? `${fmtNum(d.logged.kcal)} kcal${d.logged.missing ? " (incompleto)" : ""}` : "—"}</span>${d.extra ? `<span>Fuera del plan: ${fmtNum(d.extra.kcal)} kcal</span>` : ""}<span>Meta: ${d.target?.kcal ? `${fmtNum(d.target.kcal)} kcal` : "sin meta"}</span>` : ""}`;
      tip.hidden = false;
      const x = Math.min(rb.width - tip.offsetWidth - 4, Math.max(4, r.left - rb.left + r.width / 2 - tip.offsetWidth / 2));
      tip.style.transform = `translate(${x}px, ${r.top - rb.top - tip.offsetHeight - 6 + root.scrollTop}px)`;
      $$(".hit.on", root).forEach((x) => x.classList.remove("on")); g.classList.add("on");
    };
    const hide = () => { tip.hidden = true; $$(".hit.on", root).forEach((x) => x.classList.remove("on")); };
    $$(".hit", root).forEach((g) => { g.onmouseenter = () => show(g); g.onfocus = () => show(g); g.onclick = () => show(g); g.onmouseleave = hide; g.onblur = hide; });
    hide();
  }
}

function topHTML(top) {
  if (!top.length) return `<p class="muted small">Aún no hay comidas completadas en este periodo.</p>`;
  const max = top[0].count;
  return `<ol class="ns-top">${top.map((t) => `<li><span class="grow"><b>${esc(t.name)}</b><small>${esc(t.meal)}</small></span><span class="ns-tbar" aria-hidden="true"><i style="--w:${Math.round((t.count / max) * 100)}%"></i></span><span class="ns-n">${t.count}</span></li>`).join("")}</ol>`;
}
function groupHTML(groups, months) {
  if (!groups.length) return `<p class="muted small">Sin datos.</p>`;
  return `<div class="scroll-x"><table class="table ns-groups"><thead><tr><th>${months ? "Mes" : "Semana del"}</th><th>Completadas</th><th>%</th><th>Días con registro</th></tr></thead><tbody>${groups.slice().reverse().map((g) => {
    const label = months ? `${MONTHS[Number(g.key.slice(5)) - 1]} ${g.key.slice(0, 4)}` : short(g.key);
    return `<tr><td>${esc(label)}</td><td>${g.done}/${g.scheduled}</td><td><span class="ns-pct"><i style="--w:${g.pct || 0}%"></i>${pctTxt(g.pct)}</span></td><td>${g.recorded}/${g.days}</td></tr>`; }).join("")}</tbody></table></div>`;
}
