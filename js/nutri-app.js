// Nutrición del atleta: resumen del día, tarjetas de comida con opciones, registro de comidas completadas,
// favoritos, planificación semanal y lista de supermercado.
//
// Lecturas: plan/diet, plan/routine, prefs/nutrition (favoritos y lista) y el registro de los días que se ven
// (un listener solo para el día abierto; la semana se lee con una consulta de ≤ 7 documentos).
// Escrituras: solo en el registro del atleta (members/{id}/foodlog/{día}) y en sus preferencias. El plan del coach no se toca.
import { db, doc, getDoc, getDocs, setDoc, onSnapshot, collection, query, where, serverTimestamp, deleteField } from "./firebase.js";
import { $, $$, esc, icon, toast, confirmDialog, modal, ymd, parseYmd, fmtDate, gymNow, DAYS, MONTHS, toDate } from "./ui.js";
import { DAYS_ORDER, DAY_LABEL, DAY_SHORT, DIET_TYPES, normalizeDiet, normalizeRoutine, dayKeyOf } from "./plan-model.js";
import { daySummary, extraTotal, plannedOption, mealDone, completionRecord, groceryList, groceryText, dietTabForDay, fmtNum, macroText, optionById, sumValues } from "./nutri-model.js";
import { mealCardHTML, dashboardHTML, macroChipsHTML } from "./nutri-view.js";
import { hydratePhotos } from "./meal-photos.js";

const todayKey = () => ymd(gymNow());
const addDays = (k, n) => { const d = parseYmd(k); d.setDate(d.getDate() + n); return ymd(d); };
const mondayOf = (k) => { const d = parseYmd(k); d.setDate(d.getDate() - ((d.getDay() + 6) % 7)); return ymd(d); };
const logRef = (id, date) => doc(db, "members", id, "foodlog", date);
const prefsRef = (id) => doc(db, "members", id, "prefs", "nutrition");
const favKey = (tab, meal, opt) => `${tab}|${meal}|${opt}`;
const MAX_FUTURE = 28; // días hacia adelante que se pueden planear
const dayLabel = (k) => { const t = todayKey(); if (k === t) return "Hoy"; if (k === addDays(t, -1)) return "Ayer"; if (k === addDays(t, 1)) return "Mañana"; const d = parseYmd(k); return `${DAYS[d.getDay()]} ${d.getDate()} ${MONTHS[d.getMonth()].slice(0, 3)}`; };
const timeOf = (ts) => { const d = toDate(ts); return d && !isNaN(d) ? d.toLocaleTimeString("es-MX", { hour: "numeric", minute: "2-digit" }) : ""; };

/* ================= Escrituras del registro (compartidas con «Hoy» y el inicio) ================= */
/** Comidas marcadas en la versión anterior (por posición): se pasan al formato nuevo en la primera escritura del día */
function legacyPatch(log, meals) {
  if (!log?.done || log.meals) return {};
  const idx = Object.keys(log.done).filter((k) => /^\d+$/.test(k) && log.done[k] === true);
  if (!idx.length) return {};
  const recs = {}, done = {};
  idx.forEach((k) => { const m = meals[Number(k)]; if (!m) return; const o = plannedOption(m, log.sel); recs[m.id] = { ...completionRecord(m, o), legacy: true }; done[m.id] = true; done[k] = deleteField(); });
  return { meals: recs, done };
}
const merge = (a, b) => { const o = { ...a }; Object.entries(b).forEach(([k, v]) => { o[k] = v && typeof v === "object" && !Array.isArray(v) && o[k] && typeof o[k] === "object" ? { ...o[k], ...v } : v; }); return o; };
/** Escribe sin esperar al servidor (funciona sin conexión: se sube al reconectar). Devuelve la promesa para avisar si falla. */
const write = (id, date, patch) => setDoc(logRef(id, date), { date, ...patch, updatedAt: serverTimestamp() }, { merge: true });

/** Marca una comida como completada con la opción consumida (copia sus valores). Idempotente: repetirlo no duplica nada. */
export function completeMeal(id, date, { tab, meals, meal, option, version, log }) {
  const lp = legacyPatch(log, meals);
  return write(id, date, merge(lp, {
    sel: { [meal.id]: option?.id || "" }, meals: { [meal.id]: { ...completionRecord(meal, option, { t: tab.id, v: Number(version) || 0 }), at: serverTimestamp() } },
    done: { [meal.id]: true }, mealsTotal: meals.length, proto: tab.id, pv: Number(version) || 0,
  }));
}
/** Quita el registro de una comida (por si se marcó por error) */
export function undoMeal(id, date, { meals, meal, log, index }) {
  const lp = legacyPatch(log, meals);
  const patch = merge(lp, { meals: { [meal.id]: deleteField() }, done: { [meal.id]: deleteField() }, mealsTotal: meals.length });
  if (lp.done && index !== undefined) patch.done[String(index)] = deleteField();
  return write(id, date, patch);
}
/** Elige la opción de una comida para un día (planificación: no cuenta como consumida) */
export const pickOption = (id, date, meal, optionId) => write(id, date, { sel: { [meal.id]: optionId } });

/* ================= Pantalla «Dieta» del atleta ================= */
/**
 * el: contenedor · S: estado del panel del cliente (S.id, S.member) · back: encabezado · arg: "semana" | "super" | "favoritos" | día de la semana | AAAA-MM-DD
 * Devuelve una función para dejar de escuchar.
 */
export async function mountNutrition(el, S, back, arg, { exportBtns = "", pdfBox = "" } = {}) {
  const t0 = todayKey();
  const st = {
    view: ["semana", "super", "favoritos"].includes(arg) ? arg : "dia",
    date: /^\d{4}-\d{2}-\d{2}$/.test(arg || "") ? arg : DAYS_ORDER.includes(arg) ? nextDateOf(arg) : t0,
    browse: null, open: new Set(), shown: {}, busy: new Set(), log: null, ready: false, unsub: null, favs: new Set(), grocery: {}, prefsLoaded: false,
    weekStart: mondayOf(t0), range: { kind: "semana" }, forceList: false,
  };
  el.innerHTML = `${back}<div class="nu-app" data-nu><div class="nu-skel"><i></i><i></i><i></i></div></div>`;
  const root = $("[data-nu]", el);
  const [dSnap, rSnap, pSnap] = await Promise.all(["diet", "routine"].map((k) => getDoc(doc(db, "members", S.id, "plan", k)).catch(() => null)).concat(getDoc(prefsRef(S.id)).catch(() => null)));
  if (!root.isConnected) return () => {};
  const raw = dSnap?.data?.() || null, diet = normalizeDiet(raw), routine = normalizeRoutine(rSnap?.data?.());
  const prefs = pSnap?.data?.() || {};
  st.favs = new Set(Array.isArray(prefs.favs) ? prefs.favs : []);
  st.grocery = prefs.grocery && typeof prefs.grocery === "object" ? prefs.grocery : {};
  const version = Number(raw?.version) || 0;

  if (!diet.tabs.length) {
    root.innerHTML = `${pdfBox ? "" : `<div class="card center"><p class="muted">Tu coach aún no asigna tu nutrición.</p></div>`}${pdfBox}`;
    return () => {};
  }
  function nextDateOf(day) { for (let i = 0; i < 7; i++) { const k = addDays(t0, i); if (dayKeyOf(k) === day) return k; } return t0; }
  const tabFor = (date) => dietTabForDay(diet, routine, dayKeyOf(date));

  root.innerHTML = `<nav class="nu-tabs" role="tablist" aria-label="Nutrición">${[["dia", "Mi día"], ["semana", "Semana"], ["super", "Súper"], ["favoritos", "Favoritos"]].map(([k, l]) => `<button type="button" role="tab" data-sec="${k}" aria-selected="${st.view === k}" class="${st.view === k ? "on" : ""}">${l}</button>`).join("")}</nav>
    <div data-sec-body></div>
    ${diet.notes.trim() ? `<details class="card nu-general mt"><summary><b>Indicaciones generales</b></summary><p class="pre small mt-s">${esc(diet.notes)}</p></details>` : ""}
    ${exportBtns}${pdfBox}`;
  const body = $("[data-sec-body]", root);
  $$("[data-sec]", root).forEach((b) => (b.onclick = () => go(b.dataset.sec)));
  function go(sec) {
    st.view = sec; $$("[data-sec]", root).forEach((b) => { b.classList.toggle("on", b.dataset.sec === sec); b.setAttribute("aria-selected", String(b.dataset.sec === sec)); });
    history.replaceState(null, "", `#/app/dieta${sec === "dia" ? (st.date === todayKey() ? "" : "/" + st.date) : "/" + sec}`);
    if (sec !== "dia") { st.unsub?.(); st.unsub = null; }
    ({ dia: openDay, semana: drawWeek, super: drawGrocery, favoritos: drawFavs })[sec]();
  }

  /* ---------- Preferencias (favoritos y lista) ---------- */
  let prefTimer;
  const savePrefs = (now = false) => {
    clearTimeout(prefTimer);
    const run = () => setDoc(prefsRef(S.id), { favs: [...st.favs].slice(0, 200), grocery: st.grocery, updatedAt: serverTimestamp() }).catch((e) => { console.warn(e); toast(e.code === "permission-denied" ? "No se pudo guardar" : "Sin conexión: se guardará al reconectar", "err"); });
    if (now) run(); else prefTimer = setTimeout(run, 700);
  };

  /* ---------- Mi día ---------- */
  function openDay() {
    st.unsub?.(); st.ready = false; st.log = null; st.open.clear(); st.shown = {}; st.browse = null; st._opened = false;
    body.innerHTML = `<div class="nu-datebar"><button type="button" class="icon-btn sm" data-prev aria-label="Día anterior">${icon("back")}</button>
        <label class="nu-date"><b>${esc(dayLabel(st.date))}</b><small>${esc(fmtDate(st.date))}</small><input type="date" data-pick value="${st.date}" max="${addDays(todayKey(), MAX_FUTURE)}" aria-label="Elegir fecha"></label>
        <button type="button" class="icon-btn sm" data-next aria-label="Día siguiente" ${st.date >= addDays(todayKey(), MAX_FUTURE) ? "disabled" : ""}>${icon("chevron")}</button></div>
      <div data-types></div><div data-day><div class="nu-skel"><i></i><i></i></div></div>`;
    $("[data-prev]", body).onclick = () => { st.date = addDays(st.date, -1); go("dia"); };
    $("[data-next]", body).onclick = () => { st.date = addDays(st.date, 1); go("dia"); };
    $("[data-pick]", body).onchange = (e) => { if (e.target.value) { st.date = e.target.value; go("dia"); } };
    st.unsub = onSnapshot(logRef(S.id, st.date), (s) => { st.log = s.exists() ? s.data() : null; st.ready = true; drawDay(); }, (e) => { console.warn(e); st.ready = true; drawDay(); });
  }
  function drawDay() {
    const box = $("[data-day]", body); if (!box || !st.ready) return;
    const { tab: real, auto } = tabFor(st.date), tab = st.browse ? diet.tabs.find((t) => t.id === st.browse) : real;
    const browse = !!st.browse && st.browse !== real?.id, future = st.date > todayKey();
    const types = $("[data-types]", body);
    types.innerHTML = diet.tabs.length > 1 ? `<div class="nu-types" role="group" aria-label="Tipos de día">${diet.tabs.map((t) => `<button type="button" data-type="${esc(t.id)}" class="${t.id === (tab?.id) ? "on" : ""} ${t.id === real?.id ? "mine" : ""}" aria-pressed="${t.id === tab?.id}">${esc(t.name)}${t.id === real?.id ? `<small>${st.date === todayKey() ? "hoy" : "este día"}</small>` : ""}</button>`).join("")}</div>` : "";
    $$("[data-type]", types).forEach((b) => (b.onclick = () => { st.browse = b.dataset.type === real?.id ? null : b.dataset.type; st.open.clear(); st.shown = {}; drawDay(); }));
    if (!tab) { box.innerHTML = `<div class="card center"><b>${esc(DAY_LABEL[dayKeyOf(st.date)])}</b><p class="muted mt-s">Tu coach no asignó nutrición para este día.</p></div>`; return; }
    const log = browse ? null : st.log, meals = tab.meals;
    if (!st.open.size && !st._opened) { const next = meals.find((m, i) => !mealDone(log, m, i)); if (next) st.open.add(next.id); }
    const s = daySummary(meals, log, tab.target);
    // Lo registrado fuera del plan se suma a lo registrado del día (impacto real sobre las metas)
    const extra = browse ? null : extraTotal(log?.items);
    if (extra?.kcal || extra?.p || extra?.c || extra?.f) { s.extra = extra; s.logged = { ...s.logged, ...Object.fromEntries(["kcal", "p", "c", "f"].map((k) => [k, Math.round(((s.logged[k] || 0) + extra[k]) * 10) / 10])) }; }
    const typeLabel = tab.type !== "custom" && DIET_TYPES[tab.type] !== tab.name ? DIET_TYPES[tab.type] : "";
    box.innerHTML = `${browse ? `<div class="nu-browse">${icon("eye")}<span class="grow">Estás consultando <b>${esc(tab.name)}</b>. No cambia tu registro de ${esc(dayLabel(st.date).toLowerCase())}.</span><button type="button" class="btn btn-ghost sm" data-mine>Volver a mi día</button></div>` : ""}
      ${auto && !browse ? `<p class="nu-auto">${icon("dumbbell")} Según tu entrenamiento de este día.</p>` : ""}
      ${dashboardHTML(s, { dateLabel: browse ? "Consulta" : dayLabel(st.date), typeLabel, protoName: tab.name, browse })}
      ${future && !browse ? `<p class="nu-auto">${icon("calendar")} Día futuro: elige tus opciones con anticipación. Podrás marcarlas como completadas ese día.</p>` : ""}
      <div class="nu-list" data-list>${meals.map((m, i) => cardFor(tab, m, i, log, browse ? "browse" : future ? "plan" : "day")).join("")}</div>
      ${tab.notes.trim() ? `<div class="nu-block card"><b>Indicaciones de tu coach</b><p class="pre">${esc(tab.notes)}</p></div>` : ""}
      ${!browse && st.date <= todayKey() ? `<a href="#/app/macros/${st.date}" class="card link-card accent">${icon("flame")}<span class="grow"><b>¿Comiste algo fuera del plan?</b><small>${s.extra?.kcal ? `Llevas ${s.extra.kcal.toLocaleString("es-MX")} kcal fuera del plan · ya se suman a tu total` : "Regístralo en el contador: se suma a tu total del día"}</small></span>${icon("chevron")}</a>` : ""}`;
    $("[data-mine]", box)?.addEventListener("click", () => { st.browse = null; st.open.clear(); st.shown = {}; drawDay(); });
    bindCards($("[data-list]", box), tab, log, browse);
    hydratePhotos(box);
  }
  function cardFor(tab, m, i, log, mode) {
    const rec = log?.meals?.[m.id] || (mealDone(log, m, i) ? { o: plannedOption(m, log?.sel)?.id || "", n: plannedOption(m, log?.sel)?.name || "", k: plannedOption(m, log?.sel)?.kcal ?? null } : null);
    const favs = new Set(m.options.filter((o) => st.favs.has(favKey(tab.id, m.id, o.id))).map((o) => o.id));
    return mealCardHTML(m, { view: st.shown[m.id], sel: log?.sel?.[m.id], rec: rec && { ...rec, at: timeOf(rec.at) }, open: st.open.has(m.id), favs, mode: mode === "browse" ? "browse" : "day", future: mode === "plan", busy: st.busy.has(m.id) });
  }
  function bindCards(list, tab, log, browse) {
    list.onclick = async (e) => {
      const card = e.target.closest("[data-meal]"); if (!card) return;
      const i = tab.meals.findIndex((m) => m.id === card.dataset.meal), meal = tab.meals[i];
      const repaint = () => { st._opened = true; const html = cardFor(tab, meal, i, browse ? null : st.log, browse ? "browse" : st.date > todayKey() ? "plan" : "day"); card.outerHTML = html; hydratePhotos(list); };
      if (e.target.closest("[data-toggle]")) { st.open.has(meal.id) ? st.open.delete(meal.id) : st.open.add(meal.id); return repaint(); }
      const v = e.target.closest("[data-view]");
      if (v) { st.shown[meal.id] = v.dataset.view; repaint(); return $(`[data-meal="${CSS.escape(meal.id)}"] [data-view="${CSS.escape(v.dataset.view)}"]`, list)?.focus(); }
      const fav = e.target.closest("[data-fav]");
      if (fav) { const k = favKey(tab.id, meal.id, fav.dataset.fav); st.favs.has(k) ? st.favs.delete(k) : st.favs.add(k); savePrefs(); toast(st.favs.has(k) ? "Guardada en favoritos" : "Quitada de favoritos"); return repaint(); }
      if (browse || st.busy.has(meal.id)) return;
      const lock = () => { st.busy.add(meal.id); setTimeout(() => { st.busy.delete(meal.id); }, 900); };
      const fail = (err) => { console.error(err); toast(err.code === "permission-denied" ? "No se pudo guardar (permiso denegado)" : "No se pudo guardar. Revisa tu conexión.", "err"); };
      const pick = e.target.closest("[data-pick]");
      if (pick) { lock(); pickOption(S.id, st.date, meal, pick.dataset.pick).catch(fail); st.log = merge(st.log || {}, { sel: { [meal.id]: pick.dataset.pick } }); toast("Opción elegida para este día"); return repaint(); }
      const done = e.target.closest("[data-done],[data-fix]");
      if (done) {
        const opt = optionById(meal, done.dataset.done || done.dataset.fix);
        if (done.dataset.fix && !(await confirmDialog(`Ya registraste ${esc(st.log?.meals?.[meal.id]?.n || "otra opción")}. ¿Corregir el registro a ${opt?.name || `la opción ${meal.options.indexOf(opt) + 1}`}?`, "Corregir"))) return;
        lock();
        completeMeal(S.id, st.date, { tab, meals: tab.meals, meal, option: opt, version, log: st.log }).catch(fail);
        st.log = merge(st.log || {}, { sel: { [meal.id]: opt.id }, meals: { [meal.id]: completionRecord(meal, opt) }, done: { [meal.id]: true } });
        st.open.delete(meal.id); const next = tab.meals.find((m, j) => j > i && !mealDone(st.log, m, j)); if (next) st.open.add(next.id);
        toast(done.dataset.fix ? "Registro corregido" : "Comida registrada"); return drawDay();
      }
      if (e.target.closest("[data-undo]")) {
        if (!(await confirmDialog(`¿Desmarcar ${meal.name}? Se quitará de lo registrado hoy.`, "Desmarcar"))) return;
        lock();
        undoMeal(S.id, st.date, { meals: tab.meals, meal, log: st.log, index: i }).catch(fail);
        const l = structuredClone(st.log || {}); delete l.meals?.[meal.id]; delete l.done?.[meal.id]; if (!l.meals) { delete l.done?.[String(i)]; l.meals = {}; }
        st.log = l; toast("Comida desmarcada"); return drawDay();
      }
    };
  }

  /* ---------- Semana ---------- */
  async function drawWeek() {
    const keys = Array.from({ length: 7 }, (_, i) => addDays(st.weekStart, i)), t = todayKey();
    body.innerHTML = `<div class="nu-datebar"><button type="button" class="icon-btn sm" data-wprev aria-label="Semana anterior">${icon("back")}</button>
        <div class="nu-date"><b>Semana del ${parseYmd(keys[0]).getDate()} ${MONTHS[parseYmd(keys[0]).getMonth()].slice(0, 3)}</b><small>al ${fmtDate(keys[6])}</small></div>
        <button type="button" class="icon-btn sm" data-wnext aria-label="Semana siguiente" ${keys[6] >= addDays(t, MAX_FUTURE) ? "disabled" : ""}>${icon("chevron")}</button></div>
      <div data-wk><div class="nu-skel"><i></i><i></i><i></i></div></div>`;
    $("[data-wprev]", body).onclick = () => { st.weekStart = addDays(st.weekStart, -7); drawWeek(); };
    $("[data-wnext]", body).onclick = () => { st.weekStart = addDays(st.weekStart, 7); drawWeek(); };
    const logs = await readRange(keys[0], keys[6]);
    const box = $("[data-wk]", body); if (!box) return;
    const paint = () => {
      // Solo se ofrece si un favorito puede llenar una comida con varias opciones que aún no se eligió
      const anyFree = keys.some((k) => { const tab = tabFor(k).tab, log = logs.get(k); return k >= t && (tab?.meals || []).some((m, i) => m.options.length > 1 && !log?.sel?.[m.id] && !mealDone(log, m, i) && m.options.some((o) => st.favs.has(favKey(tab.id, m.id, o.id)))); });
      box.innerHTML = `<p class="nu-auto">${icon("calendar")} Elige con anticipación qué opción quieres en cada comida. Los días pasados y las comidas ya registradas no se modifican aquí.</p>
        ${st.favs.size && anyFree ? `<button type="button" class="btn btn-ghost sm mb-s" data-usefavs>${icon("star")} Usar mis favoritos donde no he elegido</button>` : ""}
        <div class="nu-week">${keys.map((k) => {
          const { tab } = tabFor(k), log = logs.get(k), past = k < t;
          if (!tab) return `<section class="nu-wday ${past ? "past" : ""}"><header><b>${esc(DAY_SHORT[dayKeyOf(k)])} ${parseYmd(k).getDate()}</b><small>Sin nutrición asignada</small></header></section>`;
          const s = daySummary(tab.meals, log, tab.target);
          return `<section class="nu-wday ${past ? "past" : ""} ${k === t ? "today" : ""}" data-date="${k}"><header><b>${esc(DAY_SHORT[dayKeyOf(k)])} ${parseYmd(k).getDate()}${k === t ? " · hoy" : ""}</b><small>${esc(tab.name)}</small>
              <span class="nu-wk-k">${s.planned.n ? `${s.planned.missing.kcal ? "≥ " : ""}${fmtNum(s.planned.kcal)} kcal` : ""}${s.planned.unplanned && !past ? ` · ${s.planned.unplanned} sin elegir` : ""}</span></header>
            <ul>${tab.meals.map((m, i) => { const dn = mealDone(log, m, i), sel = plannedOption(m, log?.sel);
              return `<li><span class="nu-wm">${dn ? icon("check") : ""}${esc(m.name)}</span>${m.options.length < 2 ? `<span class="muted small">${esc(m.options[0].name || "Única opción")}</span>`
                : `<span class="nu-wopts" role="group" aria-label="Opción de ${esc(m.name)}">${m.options.map((o, j) => `<button type="button" data-wpick="${esc(m.id)}" data-opt="${esc(o.id)}" class="${sel?.id === o.id ? "on" : ""}" aria-pressed="${sel?.id === o.id}" title="${esc(o.name || `Opción ${j + 1}`)}${o.kcal != null ? ` · ${fmtNum(o.kcal)} kcal` : ""}" ${past || dn ? "disabled" : ""}>${j + 1}${st.favs.has(favKey(tab.id, m.id, o.id)) ? "★" : ""}</button>`).join("")}</span>`}</li>`; }).join("")}</ul>
            <button type="button" class="btn-text small" data-openday="${k}">Ver el día ${icon("chevron")}</button></section>`; }).join("")}</div>`;
      $$("[data-wpick]", box).forEach((b) => (b.onclick = () => {
        const k = b.closest("[data-date]").dataset.date, meal = tabFor(k).tab.meals.find((m) => m.id === b.dataset.wpick);
        const log = logs.get(k) || { date: k }; logs.set(k, merge(log, { sel: { [meal.id]: b.dataset.opt } }));
        pickOption(S.id, k, meal, b.dataset.opt).catch((e) => { console.error(e); toast("No se pudo guardar", "err"); });
        paint();
      }));
      $$("[data-openday]", box).forEach((b) => (b.onclick = () => { st.date = b.dataset.openday; go("dia"); }));
      $("[data-usefavs]", box)?.addEventListener("click", () => {
        let n = 0;
        keys.filter((k) => k >= t).forEach((k) => { const { tab } = tabFor(k); if (!tab) return; const log = logs.get(k);
          tab.meals.forEach((m, i) => { if (m.options.length < 2 || log?.sel?.[m.id] || mealDone(log, m, i)) return;
            const f = m.options.find((o) => st.favs.has(favKey(tab.id, m.id, o.id))); if (!f) return;
            logs.set(k, merge(logs.get(k) || { date: k }, { sel: { [m.id]: f.id } })); pickOption(S.id, k, m, f.id).catch(() => {}); n++; }); });
        toast(n ? `${n} comida(s) planeadas con tus favoritos` : "No había comidas sin elegir con un favorito disponible", n ? "ok" : "info"); paint();
      });
    };
    paint();
  }
  /** Registros de un intervalo con una sola consulta (≤ 31 documentos) */
  async function readRange(a, b) {
    const snap = await getDocs(query(collection(db, "members", S.id, "foodlog"), where("date", ">=", a), where("date", "<=", b))).catch((e) => { console.warn(e); return null; });
    return new Map((snap?.docs || []).map((d) => [d.id, d.data()]));
  }

  /* ---------- Lista de supermercado ---------- */
  function rangeKeys() {
    const t = todayKey(), r = st.range;
    if (r.kind === "hoy") return [t];
    if (r.kind === "manana") return [addDays(t, 1)];
    if (r.kind === "3") return [0, 1, 2].map((i) => addDays(t, i));
    if (r.kind === "semana") { const m = mondayOf(t); return Array.from({ length: 7 }, (_, i) => addDays(m, i)).filter((k) => k >= t); }
    if (r.kind === "sig") { const m = addDays(mondayOf(t), 7); return Array.from({ length: 7 }, (_, i) => addDays(m, i)); }
    const a = r.from || t, b = r.to || a, out = [];
    for (let k = a; k <= b && out.length < 31; k = addDays(k, 1)) out.push(k);
    return out;
  }
  async function drawGrocery() {
    const r = st.range, t = todayKey();
    body.innerHTML = `<div class="nu-range" role="group" aria-label="Periodo">${[["hoy", "Hoy"], ["manana", "Mañana"], ["3", "3 días"], ["semana", "Resto de la semana"], ["sig", "Próxima semana"], ["custom", "Fechas"]].map(([k, l]) => `<button type="button" data-rk="${k}" class="${r.kind === k ? "on" : ""}" aria-pressed="${r.kind === k}">${l}</button>`).join("")}</div>
      ${r.kind === "custom" ? `<div class="row gap-s wrap mt-s nu-custom"><label class="field"><span>Desde</span><input type="date" class="inp" data-rfrom value="${r.from || t}"></label><label class="field"><span>Hasta</span><input type="date" class="inp" data-rto value="${r.to || addDays(t, 6)}"></label></div>` : ""}
      <div data-gl class="mt-s"><div class="nu-skel"><i></i><i></i></div></div>`;
    $$("[data-rk]", body).forEach((b) => (b.onclick = () => { st.range = { kind: b.dataset.rk, from: st.range.from, to: st.range.to }; st.forceList = false; drawGrocery(); }));
    $("[data-rfrom]", body)?.addEventListener("change", (e) => { st.range.from = e.target.value; if (st.range.to < st.range.from) st.range.to = st.range.from; st.forceList = false; drawGrocery(); });
    $("[data-rto]", body)?.addEventListener("change", (e) => { st.range.to = e.target.value < (st.range.from || t) ? st.range.from : e.target.value; st.forceList = false; drawGrocery(); });
    const keys = rangeKeys(), box = $("[data-gl]", body);
    if (!keys.length) { box.innerHTML = `<p class="muted small">Elige un periodo.</p>`; return; }
    const logs = await readRange(keys[0], keys.at(-1));
    if (!box.isConnected) return;
    const items = [], missing = [];
    keys.forEach((k) => { const { tab } = tabFor(k); if (!tab) return; const log = logs.get(k);
      tab.meals.forEach((m) => { const o = plannedOption(m, log?.sel); if (o) items.push({ option: o, times: 1 }); else missing.push({ k, m }); }); });
    const days = new Set(missing.map((x) => x.k));
    if (missing.length && !st.forceList) {
      box.innerHTML = `<div class="card nu-warn">${icon("bell")}<div class="grow"><b>Faltan comidas por elegir</b><p class="small">${missing.length} comida(s) en ${days.size} día(s) todavía no tienen opción elegida (${[...days].slice(0, 4).map((k) => esc(dayLabel(k))).join(", ")}${days.size > 4 ? "…" : ""}). La lista saldría incompleta.</p>
        <div class="row gap-s wrap mt-s"><button type="button" class="btn btn-metal sm" data-plan>Planificar mi semana</button><button type="button" class="btn btn-ghost sm" data-anyway>Generar así (incompleta)</button></div></div></div>`;
      $("[data-plan]", box).onclick = () => { st.weekStart = mondayOf(keys[0]); go("semana"); };
      $("[data-anyway]", box).onclick = () => { st.forceList = true; drawGrocery(); };
      return;
    }
    const groups = groceryList(items), id = `${keys[0]}_${keys.at(-1)}`;
    if (st.grocery.range !== id) st.grocery = { range: id, checked: {} };
    const checked = st.grocery.checked || {};
    const count = groups.reduce((a, g) => a + g.items.length, 0), got = groups.reduce((a, g) => a + g.items.filter((x) => checked[x.key]).length, 0);
    box.innerHTML = !count ? `<div class="card center"><p class="muted">No hay ingredientes en las comidas elegidas de este periodo.</p></div>` : `
      ${missing.length ? `<p class="small txt-warn mb-s">Lista incompleta: ${missing.length} comida(s) sin elegir.</p>` : ""}
      <div class="row between wrap gap-s"><small class="muted">${keys.length === 1 ? esc(dayLabel(keys[0])) : `${esc(fmtDate(keys[0]))} – ${esc(fmtDate(keys.at(-1)))}`} · ${items.length} comida(s) · ${got}/${count} comprados</small>
        <div class="row gap-s"><button type="button" class="btn btn-ghost sm" data-copy>${icon("copy")} Copiar</button>${navigator.share ? `<button type="button" class="btn btn-ghost sm" data-share>${icon("share")} Compartir</button>` : ""}${got ? `<button type="button" class="btn-text small" data-clear>Desmarcar todo</button>` : ""}</div></div>
      <div class="nu-gl">${groups.map((g) => `<section><h4>${esc(g.label)}</h4><ul>${g.items.map((x) => `<li><label class="${checked[x.key] ? "on" : ""}"><input type="checkbox" data-gk="${esc(x.key)}" ${checked[x.key] ? "checked" : ""}>
          <span class="grow"><b>${esc(x.name)}</b>${x.state ? ` <em>${esc(x.state)}</em>` : ""}</span><span class="nu-gq">${esc(x.amounts.join(" + "))}${x.unknown ? `<small>${x.amounts.length ? "+ " : ""}${x.unknown > 1 ? `${x.unknown} veces` : "1 vez"} sin cantidad</small>` : ""}</span></label></li>`).join("")}</ul></section>`).join("")}</div>
      <p class="tiny muted mt-s">Se suman solo las cantidades con unidades compatibles (g y kg, ml y L, o la misma unidad). Lo crudo y lo cocido van por separado.</p>`;
    $$("[data-gk]", box).forEach((c) => (c.onchange = () => { (st.grocery.checked ||= {})[c.dataset.gk] = c.checked || undefined; if (!c.checked) delete st.grocery.checked[c.dataset.gk]; c.closest("label").classList.toggle("on", c.checked); savePrefs(); }));
    const text = () => groceryText(groups, { title: `Lista de supermercado · ${keys.length === 1 ? dayLabel(keys[0]) : `${fmtDate(keys[0])} – ${fmtDate(keys.at(-1))}`}`, checked: st.grocery.checked || {} });
    $("[data-copy]", box)?.addEventListener("click", async () => { try { await navigator.clipboard.writeText(text()); toast("Lista copiada"); } catch { toast("No se pudo copiar", "err"); } });
    $("[data-share]", box)?.addEventListener("click", () => navigator.share({ title: "Lista de supermercado", text: text() }).catch(() => {}));
    $("[data-clear]", box)?.addEventListener("click", () => { st.grocery.checked = {}; savePrefs(); drawGrocery(); });
  }

  /* ---------- Favoritos ---------- */
  function drawFavs() {
    const list = [...st.favs].map((k) => { const [tid, mid, oid] = k.split("|"); const tab = diet.tabs.find((t) => t.id === tid), meal = tab?.meals.find((m) => m.id === mid), opt = meal?.options.find((o) => o.id === oid); return { k, tab, meal, opt }; });
    const ok = list.filter((x) => x.opt), gone = list.filter((x) => !x.opt);
    const today = tabFor(todayKey()).tab;
    body.innerHTML = `${!list.length ? `<div class="card center"><p class="muted">Aún no tienes favoritos. Toca la ${icon("star", "tiny")} en una opción de tu menú para guardarla aquí.</p></div>` : ""}
      <div class="nu-favs">${ok.map((x) => `<article class="nu-fav-card" data-fk="${esc(x.k)}"><div class="grow"><small>${esc(x.tab.name)} · ${esc(x.meal.name)}</small><b>${esc(x.opt.name || `Opción ${x.meal.options.indexOf(x.opt) + 1}`)}</b>${macroChipsHTML(x.opt, { compact: true })}</div>
        <div class="nu-fav-acts">${today?.id === x.tab.id && todayKey() ? `<button type="button" class="btn btn-ghost sm" data-fpick>Elegir para hoy</button>` : `<small class="muted">Disponible en días de ${esc(x.tab.name)}</small>`}<button type="button" class="nu-fav on" data-funfav aria-label="Quitar de favoritos">${icon("star")}</button></div></article>`).join("")}</div>
      ${gone.length ? `<div class="card mt-s"><p class="small muted">${gone.length} favorito(s) ya no están en tu plan actual (tu coach lo actualizó).</p><button type="button" class="btn btn-ghost sm mt-s" data-fclean>Quitarlos</button></div>` : ""}`;
    $$("[data-fk]", body).forEach((c) => {
      const x = ok.find((y) => y.k === c.dataset.fk);
      $("[data-funfav]", c).onclick = () => { st.favs.delete(x.k); savePrefs(); drawFavs(); };
      $("[data-fpick]", c)?.addEventListener("click", async () => {
        const t = todayKey(), log = (await getDoc(logRef(S.id, t)).catch(() => null))?.data();
        if (mealDone(log, x.meal, x.tab.meals.indexOf(x.meal))) return toast(`${x.meal.name} de hoy ya está registrada`, "info");
        pickOption(S.id, t, x.meal, x.opt.id).catch(() => toast("No se pudo guardar", "err"));
        toast(`Elegida para ${x.meal.name.toLowerCase()} de hoy`);
      });
    });
    $("[data-fclean]", body)?.addEventListener("click", () => { gone.forEach((x) => st.favs.delete(x.k)); savePrefs(true); drawFavs(); });
  }

  go(st.view);
  return () => { st.unsub?.(); clearTimeout(prefTimer); };
}

/** Resumen corto del día para otras pantallas: { tab, meals, log } → { done, total, next } */
export function dayProgress(meals, log) {
  const doneN = meals.filter((m, i) => mealDone(log, m, i)).length;
  return { done: doneN, total: meals.length, next: meals.find((m, i) => !mealDone(log, m, i)) || null, logged: sumValues(meals.filter((m, i) => mealDone(log, m, i)).map((m) => (log?.meals?.[m.id] ? { kcal: log.meals[m.id].k, p: log.meals[m.id].p, c: log.meals[m.id].c, f: log.meals[m.id].f } : null)).filter(Boolean)) };
}
export { macroText };

/** «¿Qué opción comiste?» para marcar desde listas rápidas. → opción elegida o null */
export function chooseOption(meal) {
  return new Promise((res) => {
    let out = null;
    {
      const d = modal(`<h3 class="h3">¿Qué opción de ${esc(meal.name.toLowerCase())} comiste?</h3>
        <div class="stack mt-s">${meal.options.map((o, j) => `<button type="button" class="pc-choice" data-o="${esc(o.id)}"><b>Opción ${j + 1}${o.name ? ` · ${esc(o.name)}` : ""}</b><small>${esc(macroText(o) || `${o.ingredients.length} alimento(s)`)}</small></button>`).join("")}</div>`, { onClose: () => res(out) });
      $$("[data-o]", d.el).forEach((b) => (b.onclick = () => { out = optionById(meal, b.dataset.o); d.close(); }));
    }
  });
}
