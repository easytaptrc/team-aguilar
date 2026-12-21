// Panel del coach: diarios de alimentación, catálogo de alimentos propio y calculadora de macros
import { db, doc, getDoc, getDocs, setDoc, addDoc, updateDoc, deleteDoc, collection, query, where, serverTimestamp } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, ymd, parseYmd, fmtDate, timeAgo, gymNow, effectiveStatus, waLink, notify, CONFIG, DAYS, MONTHS } from "./ui.js";
import { tdee, bmr } from "./metrics.js";
import { BUILTIN, lookupBarcode, scanBarcode, clearCoachFoods, norm } from "./foods.js";
import {
  parseTargets, sumItems, adherence, adherenceClass, ringHTML, macroBarsHTML, mealsHTML, weekBarsHTML, goalFactor, macroSplit, foodlogRef, todayKey,
} from "./nutrition.js";
import { normalizeDiet, normalizeRoutine } from "./plan-model.js";
import { mealDone, fmtNum, dayIntake, logTabFor } from "./nutri-model.js";

export { parseTargets };
// Suma días con el calendario (no con milisegundos): no se salta ni repite días en cambios de horario
const addDays = (k, n) => { const d = parseYmd(k); d.setDate(d.getDate() + n); return ymd(d); };
/** Cumplimiento del plan de un día: comidas marcadas ÷ comidas del plan (null si no hay plan) */
export function planCompliance(log, mealsInPlan = 0) {
  const total = Number(log?.mealsTotal) || Number(mealsInPlan) || 0;
  if (!total) return null;
  const done = Object.values(log?.done || {}).filter((v) => v === true).length;
  return Math.min(100, Math.round((done / total) * 100));
}
const compClass = (p) => (p == null ? "" : p >= 80 ? "ok" : p >= 50 ? "warn" : "err");
const r1 = (v) => Math.round((Number(v) || 0) * 10) / 10;

export function targetsSummary(t) {
  if (!t?.kcal) return `<span class="muted small">Sin metas definidas</span>`;
  return `<span class="tchips"><span class="tchip k">${t.kcal} kcal</span>${t.p ? `<span class="tchip p">P ${t.p} g</span>` : ""}${t.c ? `<span class="tchip c">C ${t.c} g</span>` : ""}${t.f ? `<span class="tchip f">G ${t.f} g</span>` : ""}${t.water ? `<span class="tchip w">${t.water} L</span>` : ""}</span>`;
}

/* ================= Calculadora de macros (pestaña Dieta) ================= */
export function macroCalculatorHTML(m, weight) {
  const T = tdee(m, weight), B = bmr(m, weight);
  const k = goalFactor(m.goal);
  const adj = k < 1 ? -20 : k > 1 ? 10 : 0;
  return `<div class="card calc-card reveal"><div class="row between wrap gap"><h3 class="h3">${icon("flame")} Calculadora de macros</h3>
      <span class="muted small">${B ? `TMB ${B} kcal · GET ${T || "—"} kcal` : "Completa sexo, edad, estatura y nivel de actividad en la ficha"}</span></div>
    <div class="grid4 mt-s">
      <label class="field"><span>Peso (kg)</span><input class="inp" type="number" step="0.1" min="20" data-cw value="${weight || ""}" inputmode="decimal"></label>
      <label class="field"><span>Gasto diario (GET)</span><input class="inp" type="number" step="10" min="800" data-ct value="${T || ""}" inputmode="numeric" placeholder="kcal"></label>
      <label class="field"><span>Objetivo</span><select class="inp" data-ca>${[[-25, "Déficit agresivo −25 %"], [-20, "Déficit −20 %"], [-15, "Déficit −15 %"], [-10, "Déficit suave −10 %"], [0, "Mantenimiento"], [5, "Superávit limpio +5 %"], [10, "Superávit +10 %"], [15, "Superávit +15 %"]].map(([v, l]) => `<option value="${v}" ${v === adj ? "selected" : ""}>${l}</option>`).join("")}</select></label>
      <label class="field"><span>Proteína (g/kg)</span><input class="inp" type="number" step="0.1" min="0.8" max="3.5" data-cp value="${k === 1 ? 1.8 : 2.0}" inputmode="decimal"></label>
      <label class="field"><span>Grasa (% kcal)</span><input class="inp" type="number" step="1" min="15" max="45" data-cf value="25" inputmode="numeric"></label>
    </div>
    <div class="calc-out" data-cout></div>
    <button type="button" class="btn btn-metal w100 mt-s" data-cuse>${icon("check")} Usar estas metas en el plan</button></div>`;
}

export function bindMacroCalculator(c, onUse) {
  const g = (s) => Number($(s, c)?.value) || 0;
  const calc = () => {
    const w = g("[data-cw]"), T = g("[data-ct]");
    const out = $("[data-cout]", c);
    if (!w || !T) { out.innerHTML = `<p class="muted small">Escribe peso y gasto diario para calcular.</p>`; return null; }
    const kcal = Math.round((T * (1 + g("[data-ca]") / 100)) / 10) * 10;
    const r = macroSplit({ kcal, weight: w, pPerKg: g("[data-cp]"), fatPct: g("[data-cf]") });
    r.water = r1(w * 0.035);
    const pct = (x, f) => Math.round(((x * f) / kcal) * 100);
    const lowCarb = r.c < 50;
    out.innerHTML = `<div class="calc-res">
      <div><b>${r.kcal}</b><small>kcal</small></div>
      <div class="p"><b>${r.p} g</b><small>Proteína · ${pct(r.p, 4)} %</small></div>
      <div class="c"><b>${r.c} g</b><small>Carbs · ${pct(r.c, 4)} %</small></div>
      <div class="f"><b>${r.f} g</b><small>Grasa · ${pct(r.f, 9)} %</small></div>
      <div class="w"><b>${r.water} L</b><small>Agua</small></div></div>
      ${lowCarb ? `<p class="small" style="color:var(--warn)">Los carbohidratos quedan muy bajos; revisa proteína o grasa.</p>` : ""}`;
    return r;
  };
  $$("[data-cw],[data-ct],[data-ca],[data-cp],[data-cf]", c).forEach((i) => (i.oninput = calc));
  calc();
  $("[data-cuse]", c).onclick = () => { const r = calc(); if (!r) return toast("Faltan datos para calcular", "err"); onUse(r); toast("Metas colocadas. Guarda el plan para aplicarlas."); };
}

/* ================= Diario del cliente (pestaña en el detalle) ================= */
export async function coachDiarioTab(c, S, m) {
  const from = addDays(todayKey(), -29);
  const [dietSnap, logsSnap, routSnap] = await Promise.all([
    getDoc(doc(db, "members", m.id, "plan", "diet")).catch(() => null),
    getDocs(query(collection(db, "members", m.id, "foodlog"), where("date", ">=", from))).catch((e) => { console.warn(e); return null; }),
    getDoc(doc(db, "members", m.id, "plan", "routine")).catch(() => null),
  ]);
  // Cada fecha se compara con el protocolo que le toca (el asignado o el del tipo de sesión de entrenamiento, igual que ve el cliente)
  const nd = normalizeDiet(dietSnap?.data()), nr = normalizeRoutine(routSnap?.data() || null);
  const logs = new Map((logsSnap?.docs || []).map((d) => [d.id, d.data()]));
  // El protocolo con el que el cliente registró ese día (si el coach cambió el calendario después, el día no se reinterpreta)
  const on = (k) => logTabFor(nd, nr, k, logs.get(k)), tgtOn = (k) => parseTargets(on(k)), mealsN = (k) => (on(k)?.meals || []).length;
  // Consumo del día = comidas del plan completadas + lo registrado fuera del plan
  const intakeOn = (k, log) => dayIntake(log, on(k)?.meals, sumItems(log?.items));
  const tgt = tgtOn(todayKey());
  const keys = Array.from({ length: 14 }, (_, i) => addDays(todayKey(), i - 13));
  const days = keys.map((k) => ({ date: k, tgt: tgtOn(k), ...intakeOn(k, logs.get(k)), comp: planCompliance(logs.get(k), mealsN(k)), today: k === todayKey() }));
  const logged = [...logs.entries()].filter(([, v]) => v.items?.length || Object.values(v.done || {}).some(Boolean) || v.coachNote).sort((a, b) => b[0].localeCompare(a[0]));
  const compDays = days.filter((d) => d.comp != null);
  const weekComp = (arr) => (arr.length ? Math.round(arr.reduce((a, d) => a + (d.comp || 0), 0) / arr.length) : null);
  const comp7 = weekComp(compDays.slice(-7)), comp14 = weekComp(compDays);
  const last14 = days.filter((d) => d.kcal > 0);
  const avg = last14.length ? sumItems(last14.map((d) => ({ kcal: d.kcal / last14.length, p: d.p / last14.length, c: d.c / last14.length, f: d.f / last14.length }))) : null;
  const inRange = last14.filter((d) => adherenceClass(adherence(d, tgtOn(d.date))) === "ok").length;
  S.diarioSel ??= {};
  let sel = S.diarioSel[m.id] || logged[0]?.[0] || todayKey();

  c.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi reveal"><div class="kpi-ic">${icon("check")}</div><small>Plan cumplido · 7 días</small><b>${comp7 != null ? comp7 + " %" : "—"}</b><span class="delta ${(comp7 ?? 0) >= 80 ? "up" : "down"}">${comp14 != null ? `14 días: ${comp14} %` : "sin plan asignado"}</span></div>
      <div class="kpi reveal"><div class="kpi-ic">${icon("check")}</div><small>Días en meta ±10 %</small><b>${tgt ? `${inRange}/${last14.length || 0}` : "—"}</b></div>
      <div class="kpi reveal"><div class="kpi-ic">${icon("flame")}</div><small>Promedio diario</small><b>${avg ? `${avg.kcal} kcal` : "—"}</b>${avg && tgt ? `<span class="delta ${adherenceClass(adherence(avg, tgt)) === "ok" ? "up" : "down"}">${adherence(avg, tgt)} % de la meta</span>` : ""}</div>
      <div class="kpi reveal"><div class="kpi-ic">${icon("chart")}</div><small>Proteína promedio</small><b>${avg ? `${avg.p} g` : "—"}</b>${avg && tgt?.p ? `<span class="delta ${avg.p >= tgt.p * 0.9 ? "up" : "down"}">meta ${tgt.p} g</span>` : ""}</div>
    </div>
    <div class="grid-side mt">
      <div class="stack">
        <div class="card reveal"><div class="row between wrap gap"><h3 class="h3">Últimos 14 días</h3>${targetsSummary(tgt)}</div>
          ${weekBarsHTML(days, tgt)}
          ${!tgt ? `<p class="small muted mt-s">Define las metas en la pestaña <a class="link" href="#/admin/cliente/${m.id}/dieta">Dieta</a> para medir el apego.</p>` : ""}</div>
        <div class="card reveal"><h3 class="h3">Días registrados</h3>
          <div class="list scroll-y">${logged.map(([k, v]) => { const t = sumItems(v.items), all = intakeOn(k, v); const pct = adherence(all, tgtOn(k)); return `<button type="button" class="li day-li ${k === sel ? "on" : ""}" data-day="${k}">
            <div class="grow"><b>${DAYS[parseYmd(k).getDay()]} ${fmtDate(k)}</b><small>${planCompliance(v, mealsN(k)) != null ? `Plan ${planCompliance(v, mealsN(k))} %` : "Sin plan"}${all.kcal ? ` · ${all.partial ? "≥ " : ""}${all.kcal} kcal` : ""}${(v.items || []).length ? ` · ${v.items.length} extra (${t.kcal} kcal)` : ""}${v.note ? " · 📝 nota" : ""}${v.coachNote ? " · 💬" : ""}</small></div>
            ${pct != null ? `<span class="chip-mini ${adherenceClass(pct)}">${pct} %</span>` : ""}</button>`; }).join("") || `<p class="muted small">Aún no registra comidas. Pídele que use «Macros» en su app.</p>`}</div>
          ${m.phone ? `<a class="btn btn-ghost w100 mt-s" target="_blank" rel="noopener" href="${waLink(m.phone, `¡Hola ${m.name.split(" ")[0]}! 🐯 Recuerda registrar tus comidas de hoy en la app de ${CONFIG.gymName} (sección Macros). Así ajustamos tu plan con datos reales 💪`)}">${icon("whatsapp")} Recordarle por WhatsApp</a>` : ""}</div>
      </div>
      <div class="card reveal" data-dayview></div>
    </div>`;

  const view = $("[data-dayview]", c);
  const drawDay = (k) => {
    sel = k; S.diarioSel[m.id] = k;
    $$("[data-day]", c).forEach((b) => b.classList.toggle("on", b.dataset.day === k));
    const v = logs.get(k) || { items: [] };
    const extra = sumItems(v.items), tot = intakeOn(k, v), proto = on(k), planMeals = proto?.meals || [], tgt = tgtOn(k);
    view.innerHTML = `<div class="row between wrap gap"><h3 class="h3">${DAYS[parseYmd(k).getDay()]} ${fmtDate(k)}</h3><span class="muted small">${v.updatedAt ? `Actualizado ${timeAgo(v.updatedAt)}` : ""}</span></div>
      ${planMeals.length ? `<div class="plan-check mt-s"><b class="small">${esc(proto.name)} · ${planCompliance(v, planMeals.length) ?? 0} %</b>
        ${planMeals.map((x, i) => { const ok = mealDone(v, x, i), r = v.meals?.[x.id];
          return `<div class="pc-row ${ok ? "on" : ""}">${icon(ok ? "check" : "x")}<span class="grow">${esc(x.name || `Comida ${i + 1}`)}${r?.n ? ` <small class="muted">· ${esc(r.n)}</small>` : ""}</span>${r?.k != null ? `<small class="muted">${fmtNum(r.k)} kcal</small>` : ""}</div>`; }).join("")}</div>` : ""}
      <p class="small muted mt-s">Consumo del día: <b>${tot.partial ? "≥ " : ""}${tot.kcal} kcal</b> = plan ${tot.partial ? "≥ " : ""}${tot.plan.kcal} kcal (${tot.plan.n} comida${tot.plan.n === 1 ? "" : "s"}) + fuera del plan ${extra.kcal} kcal</p>
      <div class="macro-hero compact">${ringHTML(tot, tgt, { size: 140 })}<div class="macro-side">${macroBarsHTML(tot, tgt)}
        <p class="small muted">${icon("drop")} Agua: <b>${((Number(v.water) || 0) / 1000).toFixed(2).replace(/\.?0+$/, "")} L</b>${tgt?.water ? ` de ${tgt.water} L` : ""}</p></div></div>
      ${(v.items || []).length ? `<p class="small muted mt-s">Fuera del plan:</p><div class="meals">${mealsHTML(v.items)}</div>` : ""}
      ${v.note ? `<div class="alert mt-s">${icon("edit")} <span><b>Nota del cliente:</b> ${esc(v.note)}</span></div>` : ""}
      <form class="form mt" data-cn><label class="field"><span>Comentario para el cliente (lo verá en su diario de este día)</span>
        <textarea class="inp" name="t" rows="3" maxlength="800" placeholder="¡Excelente proteína hoy! Para la cena cambia la tortilla de harina por 2 de maíz…">${esc(v.coachNote || "")}</textarea></label>
        <button class="btn btn-metal w100">${icon("send")} Guardar comentario y avisar</button></form>`;
    const f = $("[data-cn]", view);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const t = f.t.value.trim();
      const btn = $("button", f); setBusy(btn, true, "Guardando…");
      try {
        await setDoc(foodlogRef(m.id, k), { date: k, coachNote: t, coachAt: serverTimestamp() }, { merge: true });
        logs.set(k, { ...(logs.get(k) || { items: [] }), coachNote: t });
        if (t) notify(m.id, "Tu coach revisó tu diario", `${fmtDate(k)}: ${t.slice(0, 140)}`, "dieta", `#/app/macros/${k}`);
        toast("Comentario guardado");
      } catch (err) { console.error(err); toast("No se pudo guardar", "err"); }
      setBusy(btn, false);
    };
  };
  $$("[data-day]", c).forEach((b) => (b.onclick = () => drawDay(b.dataset.day)));
  drawDay(sel);
}

/* ================= Secciones del menú: Diarios y Alimentos ================= */
export async function coachFoodSection(el, S, mode = "alimentos") {
  if (mode === "diarios") return diariosSection(el, S);
  return foodsCatalog(el);
}

async function diariosSection(el, S) {
  S.dDate ??= todayKey();
  const want = S.dDate; // si cambia de día antes de que termine de cargar, este resultado se descarta
  el.innerHTML = `<div class="row between wrap gap"><div><h2 class="h2">Diarios de alimentación</h2><p class="muted small">Lo que registró cada cliente en su app y qué tan cerca está de su meta.</p></div>
      <div class="row gap-s"><button class="icon-btn sm" data-dp aria-label="Día anterior">${icon("back")}</button><input type="date" class="inp" data-d aria-label="Día" value="${S.dDate}" max="${todayKey()}"><button class="icon-btn sm" data-dn aria-label="Día siguiente">${icon("chevron")}</button></div></div>
    <div data-dbody class="mt"><div class="center pad"><span class="spinner"></span></div></div>`;
  const go = (k) => { if (!k || k > todayKey()) return; S.dDate = k; diariosSection(el, S); };
  $("[data-d]", el).onchange = (e) => go(e.target.value);
  $("[data-dp]", el).onclick = () => go(addDays(S.dDate, -1));
  $("[data-dn]", el).onclick = () => go(addDays(S.dDate, 1));

  const active = [...S.members.values()].filter((m) => effectiveStatus(m) === "activo" && m.uid);
  S.tgtCache ??= new Map();
  const rows = await Promise.all(active.map(async (m) => {
    const [log, plan] = await Promise.all([
      getDoc(foodlogRef(m.id, S.dDate)).then((s) => s.data()).catch(() => null),
      S.tgtCache.has(m.id) ? S.tgtCache.get(m.id) : Promise.all([getDoc(doc(db, "members", m.id, "plan", "diet")), getDoc(doc(db, "members", m.id, "plan", "routine"))])
        .then(([d, r]) => { const v = { diet: normalizeDiet(d.data() || null), routine: normalizeRoutine(r.data() || null) }; S.tgtCache.set(m.id, v); return v; }).catch(() => null),
    ]);
    const proto = plan ? logTabFor(plan.diet, plan.routine, S.dDate, log) : null, meals = (proto?.meals || []).length;
    const extra = sumItems(log?.items), tot = dayIntake(log, proto?.meals, extra), tgt = parseTargets(proto);
    const comp = planCompliance(log, meals);
    const marked = Object.values(log?.done || {}).filter((v) => v === true).length;
    return { m, log, tgt, tot, extra, comp, marked, meals, pct: adherence(tot, tgt), n: (log?.items?.length || 0) + marked };
  }));
  const body = $("[data-dbody]", el); if (!body || S.dDate !== want || !body.isConnected) return;
  const withLog = rows.filter((r) => r.n), without = rows.filter((r) => !r.n);
  const ok = withLog.filter((r) => (r.comp ?? 0) >= 80).length;
  const avgComp = rows.filter((r) => r.meals).length ? Math.round(rows.filter((r) => r.meals).reduce((a, r) => a + (r.comp || 0), 0) / rows.filter((r) => r.meals).length) : null;
  withLog.sort((a, b) => (a.comp ?? 101) - (b.comp ?? 101));
  body.innerHTML = `
    <div class="kpi-grid">
      <div class="kpi reveal"><div class="kpi-ic">${icon("users")}</div><small>Clientes con app</small><b>${active.length}</b></div>
      <div class="kpi reveal"><div class="kpi-ic">${icon("edit")}</div><small>Registraron</small><b>${withLog.length}</b></div>
      <div class="kpi reveal"><div class="kpi-ic">${icon("check")}</div><small>Cumplimiento promedio</small><b>${avgComp != null ? avgComp + " %" : "—"}</b><span class="delta ${(avgComp ?? 0) >= 80 ? "up" : "down"}">${ok} cliente(s) ≥ 80 %</span></div>
      <div class="kpi reveal"><div class="kpi-ic">${icon("bell")}</div><small>Sin registro</small><b>${without.length}</b></div>
    </div>
    <div class="card table-wrap mt reveal"><table class="table"><thead><tr><th>Cliente</th><th>Plan cumplido</th><th>Fuera del plan</th><th>Total kcal</th><th>Apego kcal</th><th>Agua</th><th>Notas</th><th></th></tr></thead>
      <tbody>${withLog.map((r) => `<tr>
        <td><a href="#/admin/cliente/${esc(r.m.id)}/diario"><b>${esc(r.m.name)}</b></a><small class="block muted">${r.log?.updatedAt ? timeAgo(r.log.updatedAt) : ""}</small></td>
        <td>${r.comp != null ? `<span class="chip-mini ${compClass(r.comp)}">${r.comp} %</span><small class="block muted">${r.marked}/${r.meals} comidas</small>` : `<span class="muted small">sin plan</span>`}</td>
        <td>${r.extra.kcal ? `<b>${r.extra.kcal}</b> kcal` : "—"}</td>
        <td>${r.tot.kcal ? `<b>${r.tot.partial ? "≥ " : ""}${r.tot.kcal}</b> kcal<small class="block muted">P ${r.tot.p} · C ${r.tot.c} · G ${r.tot.f}</small>` : "—"}</td>
        <td>${r.pct != null ? `<span class="chip-mini ${adherenceClass(r.pct)}">${r.pct} %</span>` : `—`}</td>
        <td class="small">${((Number(r.log?.water) || 0) / 1000).toFixed(1)} L</td>
        <td class="small">${r.log?.note ? "📝" : ""}${r.log?.coachNote ? " 💬" : ""}</td>
        <td class="actions"><a class="icon-btn sm" href="#/admin/cliente/${r.m.id}/diario" title="Ver diario">${icon("chevron")}</a></td></tr>`).join("") || `<tr><td colspan="8" class="center muted pad">Nadie ha registrado comidas este día</td></tr>`}</tbody></table></div>
    ${without.length ? `<div class="card mt reveal"><h3 class="h3">Sin registro ${S.dDate === todayKey() ? "hoy" : "ese día"} (${without.length})</h3>
      <div class="list">${without.slice(0, 60).map((r) => `<div class="li"><a class="grow" href="#/admin/cliente/${r.m.id}/diario">${esc(r.m.name)}</a>
        ${r.m.phone ? `<a class="icon-btn sm" target="_blank" rel="noopener" href="${waLink(r.m.phone, `¡Hola ${r.m.name.split(" ")[0]}! 🐯 No olvides marcar tus comidas de hoy en la app de ${CONFIG.gymName} (pestaña Hoy). ¡Vamos por esa meta! 💪`)}" title="Recordar por WhatsApp">${icon("whatsapp")}</a>` : ""}</div>`).join("")}</div></div>` : ""}`;
}

async function foodsCatalog(el) {
  el.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
  const snap = await getDocs(collection(db, "foods")).catch(() => null);
  const list = (snap?.docs || []).map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => a.name.localeCompare(b.name));
  el.innerHTML = `<div class="row between wrap gap"><div><h2 class="h2">Alimentos</h2>
      <p class="muted small">Tus clientes buscan aquí al registrar lo que comen: ${BUILTIN.length} alimentos integrados + los tuyos (${list.length}). Agrega productos, recetas o porciones exactas.</p></div>
      <div class="row gap-s"><button class="btn btn-ghost" data-scan>${icon("barcode")} Desde código de barras</button><button class="btn btn-metal" data-new>${icon("plus")} Nuevo alimento</button></div></div>
    <div class="input mt" style="max-width:420px">${icon("search")}<input data-q placeholder="Buscar en tus alimentos y en la base…"></div>
    <div class="card table-wrap mt reveal"><table class="table"><thead><tr><th>Alimento</th><th>kcal</th><th>P</th><th>C</th><th>G</th><th>Porciones</th><th></th></tr></thead><tbody data-rows></tbody></table>
      <p class="tiny muted pad">Valores por 100 g. Los alimentos de la base integrada son promedios aproximados y no se editan; si necesitas un valor exacto, crea tu versión.</p></div>`;
  const rows = $("[data-rows]", el);
  const draw = (q = "") => {
    const nq = norm(q);
    const mine = list.filter((f) => !nq || norm(`${f.name} ${f.brand || ""}`).includes(nq));
    const base = nq ? BUILTIN.filter((f) => norm(`${f.name} ${f.alias}`).includes(nq)).slice(0, 40) : [];
    const row = (f, own) => `<tr><td><b>${esc(f.name)}</b><small class="block muted">${own ? `${esc(f.brand || "")}${f.barcode ? ` · ${esc(f.barcode)}` : ""}${f.cat ? ` · ${esc(f.cat)}` : ""}` : `Base integrada · ${esc(f.cat)}`}</small></td>
      <td>${Math.round(f.kcal)}</td><td>${esc(f.p)}</td><td>${esc(f.c)}</td><td>${esc(f.f)}</td><td class="small muted">${(f.portions || []).map((p) => `${esc(p.n)} ${esc(p.g)} g`).join(", ") || "—"}</td>
      <td class="actions">${own ? `<button class="icon-btn sm" data-ed="${esc(f.id)}" title="Editar">${icon("edit")}</button><button class="icon-btn sm danger" data-del="${esc(f.id)}" title="Eliminar">${icon("trash")}</button>` : `<button class="icon-btn sm" data-cp="${esc(f.id)}" title="Crear mi versión">${icon("copy")}</button>`}</td></tr>`;
    rows.innerHTML = mine.map((f) => row(f, true)).join("") + base.map((f) => row(f, false)).join("")
      || `<tr><td colspan="7" class="center muted pad">${q ? "Sin resultados" : "Aún no agregas alimentos propios. Busca para ver la base integrada."}</td></tr>`;
    $$("[data-ed]", rows).forEach((b) => (b.onclick = () => foodDialog(list.find((x) => x.id === b.dataset.ed), reload)));
    $$("[data-cp]", rows).forEach((b) => (b.onclick = () => { const f = BUILTIN.find((x) => x.id === b.dataset.cp); foodDialog({ ...f, id: null, name: f.name }, reload); }));
    $$("[data-del]", rows).forEach((b) => (b.onclick = async () => {
      const f = list.find((x) => x.id === b.dataset.del);
      if (!(await confirmDialog(`¿Eliminar «${f.name}» de tus alimentos?`, "Eliminar"))) return;
      await deleteDoc(doc(db, "foods", f.id)); clearCoachFoods(); toast("Alimento eliminado"); reload();
    }));
  };
  const reload = () => foodsCatalog(el);
  $("[data-q]", el).oninput = (e) => draw(e.target.value);
  $("[data-new]", el).onclick = () => foodDialog(null, reload);
  $("[data-scan]", el).onclick = async () => {
    const code = await scanBarcode(); if (!code) return;
    toast("Buscando producto…", "info");
    try { const f = await lookupBarcode(code); foodDialog({ ...f, id: null }, reload); }
    catch (e) { toast(e.message, "err"); foodDialog({ barcode: code }, reload); }
  };
  draw();
}

function foodDialog(f, onSaved) {
  f ||= {};
  const portions = (f.portions || []).map((p) => `${p.n}:${p.g}`).join(", ");
  const d = modal(`<h3 class="h3">${f.id ? "Editar" : "Nuevo"} alimento</h3>
    <form class="form" novalidate>
      <label class="field"><span>Nombre *</span><input class="inp" name="name" maxlength="80" value="${esc(f.name || "")}" required></label>
      <div class="grid2"><label class="field"><span>Marca</span><input class="inp" name="brand" maxlength="60" value="${esc(f.brand || "")}"></label>
        <label class="field"><span>Categoría</span><input class="inp" name="cat" maxlength="30" list="cats" value="${esc(f.cat || "")}"><datalist id="cats">${[...new Set(BUILTIN.map((x) => x.cat))].map((c) => `<option value="${esc(c)}">`).join("")}</datalist></label></div>
      <p class="small muted">Valores por <b>100 g</b> (o 100 ml).</p>
      <div class="grid4"><label class="field"><span>kcal *</span><input class="inp" type="number" step="any" min="0" name="kcal" value="${f.kcal ?? ""}" required></label>
        <label class="field"><span>Proteína g</span><input class="inp" type="number" step="any" min="0" name="p" value="${f.p ?? ""}"></label>
        <label class="field"><span>Carbs g</span><input class="inp" type="number" step="any" min="0" name="c" value="${f.c ?? ""}"></label>
        <label class="field"><span>Grasa g</span><input class="inp" type="number" step="any" min="0" name="f" value="${f.f ?? ""}"></label></div>
      <label class="field"><span>Porciones (nombre:gramos, separadas por coma)</span><input class="inp" name="por" value="${esc(portions)}" placeholder="pieza:50, taza:240"></label>
      <div class="grid2"><label class="field"><span>Sinónimos para la búsqueda</span><input class="inp" name="alias" maxlength="120" value="${esc(f.alias || "")}" placeholder="Ej. licuado proteico batido"></label>
        <label class="field"><span>Código de barras</span><input class="inp mono" name="barcode" inputmode="numeric" value="${esc(f.barcode || "")}"></label></div>
      <button class="btn btn-metal w100 lg">${icon("check")} Guardar</button></form>`);
  const form = $("form", d.el);
  form.onsubmit = async (e) => {
    e.preventDefault();
    const name = form.name.value.trim();
    if (name.length < 2 || form.kcal.value === "") return toast("Nombre y calorías son obligatorios", "err");
    const por = form.por.value.split(",").map((x) => x.trim()).filter(Boolean).map((x) => { const [n, g] = x.split(":"); return { n: (n || "").trim().slice(0, 30), g: Number(g) }; }).filter((p) => p.n && p.g > 0);
    const data = { name: name.slice(0, 80), brand: form.brand.value.trim(), cat: form.cat.value.trim() || "Del coach", kcal: Math.round(Number(form.kcal.value)), p: r1(form.p.value), c: r1(form.c.value), f: r1(form.f.value),
      portions: por, alias: form.alias.value.trim(), barcode: form.barcode.value.replace(/\D/g, ""), updatedAt: serverTimestamp() };
    const btn = $("button", form); setBusy(btn, true, "Guardando…");
    try {
      if (f.id && !String(f.id).includes(":")) await updateDoc(doc(db, "foods", f.id), data);
      else await addDoc(collection(db, "foods"), { ...data, createdAt: serverTimestamp() });
      clearCoachFoods(); toast("Alimento guardado"); d.close(); onSaved?.();
    } catch (err) { console.error(err); setBusy(btn, false); toast("No se pudo guardar", "err"); }
  };
}
