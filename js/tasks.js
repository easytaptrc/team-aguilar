// Pendientes: generación automática (barrido), agenda del día, módulo Pendientes e historial.
// Ver docs/DISENO-v2.md §2 (tasks) y §4 (automatizaciones).
import {
  db, doc, getDoc, getDocs, setDoc, updateDoc, addDoc, collection, query, where, onSnapshot, serverTimestamp, writeBatch, limit,
} from "./firebase.js";
import { CONFIG, $, $$, esc, icon, toast, modal, confirmDialog, setBusy, fmtDate, toDate, ymd, waLink, timeAgo } from "./ui.js";
import { ME, can } from "./roles.js";
import {
  automationCfg, todayKey, addDays, daysBetween, nextCheckKey, paidUntilKey, riskReasons, classify, checkEvery,
} from "./coaching.js";

export const TASK_TYPES = {
  check: "Check por enviar", check_late: "Check no enviado", check_review: "Revisar check", program: "Actualizar programa",
  renewal: "Renovación próxima", expired: "Cliente vencido", risk: "Seguimiento: cliente en riesgo", manual: "Tarea", nota: "Nota de seguimiento",
};
const TYPE_ICON = { check: "calendar", check_late: "bell", check_review: "check", program: "edit", renewal: "money", expired: "money", risk: "flame", manual: "list" };
const ROLE_FOR = { check: "coach", check_late: "coach", check_review: "coach", program: "coach", risk: "coach", renewal: "asistente", expired: "asistente" };

/* ================= Escucha de pendientes ================= */
/** Pendientes abiertos que el usuario puede ver. onChange(lista) */
export function listenTasks(onChange) {
  const col = collection(db, "tasks");
  const open = where("status", "==", "pendiente");
  if (can("tasks.all")) return onSnapshot(query(col, open), (s) => onChange(s.docs.map((d) => ({ id: d.id, ...d.data() }))), (e) => console.warn("tasks", e.code));
  // Coach: las que tiene asignadas + las de sus clientes (dos consultas que se combinan)
  const parts = { a: [], b: [] };
  const emit = () => { const m = new Map([...parts.a, ...parts.b].map((t) => [t.id, t])); onChange([...m.values()]); };
  const u1 = onSnapshot(query(col, open, where("assignedTo", "==", ME.uid)), (s) => { parts.a = s.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); }, (e) => console.warn("tasks a", e.code));
  const u2 = onSnapshot(query(col, open, where("coachId", "==", ME.uid)), (s) => { parts.b = s.docs.map((d) => ({ id: d.id, ...d.data() })); emit(); }, (e) => console.warn("tasks b", e.code));
  return () => { u1(); u2(); };
}

export const isLate = (t, today = todayKey()) => t.status === "pendiente" && t.due && t.due < today;
export const isForToday = (t, today = todayKey()) => t.status === "pendiente" && (!t.due || t.due <= today);
const mine = (t) => t.assignedTo === ME.uid || (!t.assignedTo && (t.assignedRole === ME.role || (ME.role === "admin")));

/* ================= Barrido automático ================= */
const LAST_RUN = () => `ta_auto_${ME.uid}`;
/** Genera y cierra pendientes automáticos. Corre como máximo cada 6 h por navegador (force = ahora). */
export async function runAutomation(S, { force = false } = {}) {
  try { if (!force && Date.now() - Number(localStorage.getItem(LAST_RUN()) || 0) < 6 * 3600e3) return { skipped: true }; } catch {}
  const a = automationCfg(CONFIG), today = todayKey();
  const members = [...S.members.values()].filter((m) => (m.status || "activo") === "activo");
  const coachName = (uid) => S.staff?.find((x) => x.uid === uid)?.name || "";
  const want = []; // tareas que deben existir
  const base = (m, type, key, due, extra = {}) => {
    const role = ROLE_FOR[type] || "admin";
    const toCoach = role === "coach" && m.coachId;
    want.push({
      id: `auto_${type}_${m.id}_${key}`.replace(/[^\w-]/g, "_").slice(0, 140), type, title: extra.title || TASK_TYPES[type],
      memberId: m.id, memberName: m.name || m.id, coachId: m.coachId || null,
      assignedTo: toCoach ? m.coachId : null, assignedRole: toCoach ? "coach" : role === "coach" ? "admin" : role,
      assignedName: toCoach ? (m.coachName || coachName(m.coachId)) : "", due, status: "pendiente", auto: true, autoKey: key,
      note: extra.note || "",
    });
  };
  const coachScope = can("programs") || can("checks.review");
  for (const m of members) {
    // 1–2. Checks por enviar / no enviados (solo clientes con cuenta activada)
    // (a clientes vencidos no se les piden checks: primero se renueva)
    const current = classify(m, CONFIG, today) !== "vencido";
    if (coachScope && m.uid && current) {
      const next = nextCheckKey(m);
      // Una sola tarea a la vez: «por enviar» y, pasada la tolerancia, «no enviado»
      if (daysBetween(next, today) > a.checkGraceDays) base(m, "check_late", next, addDays(next, a.checkGraceDays), { note: `Debía enviarlo el ${fmtDate(next)}.` });
      else if (today >= next) base(m, "check", next, next, { note: `Le toca su check (cada ${checkEvery(m)} días).` });
    }
    // 5–6. Renovaciones y vencidos
    if (can("tasks.all")) {
      const paid = paidUntilKey(m);
      if (paid && paid >= today && daysBetween(today, paid) <= a.renewNoticeDays) base(m, "renewal", paid, today, { note: `Su ${m.plan || "plan"} vence el ${fmtDate(paid)}.` });
      if (paid && paid < today) base(m, "expired", paid, today, { note: `Venció el ${fmtDate(paid)}. Dar seguimiento para renovar.` });
    }
    // 7. En riesgo (una tarea por semana como máximo)
    const why = riskReasons(m, CONFIG, today);
    if (why.length && classify(m, CONFIG, today) === "riesgo") {
      const wk = addDays(today, -((new Date(today + "T12:00:00").getDay() + 6) % 7)); // lunes de esta semana
      base(m, "risk", wk, today, { note: why.join(" · ") });
    }
  }
  // 3–4. Checks por revisar y programas por actualizar (lecturas por cliente)
  if (coachScope) {
    await Promise.all(members.map(async (m) => {
      try {
        if (m.lastCheckAt) {
          const cs = await getDocs(query(collection(db, "members", m.id, "checks"), where("status", "==", "enviado")));
          cs.docs.forEach((d) => { const c = d.data(); const sent = c.date || today; base(m, "check_review", d.id, addDays(sent, a.reviewWithinDays), { note: `Check enviado el ${fmtDate(sent)}.` }); });
        }
        if (classify(m, CONFIG, today) === "vencido") return; // programas: solo clientes con plan vigente
        const diet = await getDoc(doc(db, "members", m.id, "plan", "diet"));
        const upd = diet.exists() ? toDate(diet.data().updatedAt) : null;
        const since = upd ? ymd(upd) : null;
        if (since && daysBetween(since, today) >= a.programUpdateDays) base(m, "program", since, today, { note: `Última actualización: ${fmtDate(since)}.` });
        if (!diet.exists() && m.uid) base(m, "program", "sin-plan", today, { title: "Asignar programa", note: "Aún no tiene plan de alimentación." });
      } catch (e) { console.warn("auto", m.id, e.code || e); }
    }));
  }
  // Crear las que falten (sin pisar las que ya existen, estén hechas o no)
  let created = 0;
  const known = new Map((S.tasks || []).map((t) => [t.id, t]));
  // Una tarea que el barrido cerró solo («Se resolvió solo») y vuelve a hacer falta se reabre (p. ej. al quitar una fecha reprogramada)
  const reopenIfAuto = async (ref, cur) => {
    if (cur?.status === "hecha" && cur.doneBy === "auto") { await updateDoc(ref, { status: "pendiente", doneAt: null, doneBy: null, doneByName: null }); created++; }
  };
  for (const t of want) {
    try {
      const ref = doc(db, "tasks", t.id);
      if (known.has(t.id)) { await reopenIfAuto(ref, known.get(t.id)); continue; }
      const snap = await getDoc(ref);
      if (snap.exists()) { await reopenIfAuto(ref, snap.data()); continue; }
      const { id, ...data } = t;
      await setDoc(ref, { ...data, createdAt: serverTimestamp(), createdBy: "auto" });
      created++;
    } catch (e) { if (e.code !== "permission-denied") console.warn("crear tarea", t.id, e.code || e); }
  }
  // Cerrar solas las automáticas que ya se resolvieron
  const wanted = new Set(want.map((t) => t.id));
  // Solo se cierran tipos que ESTE barrido revisó (un asistente no revisa checks, así que no los cierra)
  const evaluated = new Set(["risk", ...(coachScope ? ["check", "check_late", "check_review", "program"] : []), ...(can("tasks.all") ? ["renewal", "expired"] : [])]);
  let closed = 0;
  for (const t of S.tasks || []) {
    if (!t.auto || t.status !== "pendiente" || wanted.has(t.id) || !evaluated.has(t.type)) continue;
    const m = S.members.get(t.memberId);
    if (!m && !can("tasks.all")) continue; // cliente de otro coach: no se toca
    try {
      await updateDoc(doc(db, "tasks", t.id), { status: "hecha", doneAt: serverTimestamp(), doneBy: "auto", doneByName: "Automático", note: (t.note ? t.note + " · " : "") + "Se resolvió solo." });
      closed++;
    } catch (e) { if (e.code !== "permission-denied") console.warn("cerrar tarea", t.id, e.code || e); }
  }
  // Foto mensual de clientes (histórico de reportes)
  if (can("tasks.all")) {
    const counts = { active: 0, expired: 0, inactive: 0, risk: 0 };
    const month = today.slice(0, 7);
    [...S.members.values()].forEach((m) => { const c = classify(m, CONFIG, today); counts[{ activo: "active", vencido: "expired", inactivo: "inactive", riesgo: "risk" }[c]]++; });
    const newClients = [...S.members.values()].filter((m) => { const d = toDate(m.createdAt); return d && ymd(d).startsWith(month); }).length;
    await setDoc(doc(db, "stats", month), { month, ...counts, total: S.members.size, newClients, at: serverTimestamp() }).catch((e) => console.warn("stats", e.code));
  }
  try { localStorage.setItem(LAST_RUN(), String(Date.now())); } catch {}
  return { created, closed };
}

/* ================= Completar / crear ================= */
export async function completeTask(t, note = "") {
  await updateDoc(doc(db, "tasks", t.id), { status: "hecha", doneAt: serverTimestamp(), doneBy: ME.uid, doneByName: ME.name, ...(note ? { note: (t.note ? t.note + " · " : "") + note } : {}) });
}
export async function reopenTask(t) {
  await updateDoc(doc(db, "tasks", t.id), { status: "pendiente", doneAt: null, doneBy: null, doneByName: null });
}

export function taskDialog(S, preset = {}, onSaved) {
  const staff = (S.staff || []).filter((x) => x.active !== false);
  const members = [...S.members.values()].sort((a, b) => (a.name || "").localeCompare(b.name || ""));
  const d = modal(`<h3 class="h3">Nueva tarea</h3>
    <form class="form" novalidate>
      <label class="field"><span>¿Qué hay que hacer? *</span><input class="inp" name="title" maxlength="120" required value="${esc(preset.title || "")}" placeholder="Ej. Llamar para renovar plan"></label>
      <label class="field"><span>Cliente <em>(opcional)</em></span><select class="inp" name="member"><option value="">— Ninguno —</option>
        ${members.map((m) => `<option value="${esc(m.id)}" ${m.id === preset.memberId ? "selected" : ""}>${esc(m.name)} (${esc(m.id)})</option>`).join("")}</select></label>
      <div class="grid2">
        <label class="field"><span>Responsable</span><select class="inp" name="who">
          <option value="me">Yo (${esc(ME.name)})</option>
          ${staff.filter((x) => x.uid !== ME.uid).map((x) => `<option value="${esc(x.uid)}">${esc(x.name)} · ${esc(x.role)}</option>`).join("")}</select></label>
        <label class="field"><span>Fecha límite</span><input class="inp" type="date" name="due" value="${esc(preset.due || todayKey())}"></label>
      </div>
      <label class="field"><span>Nota</span><textarea class="inp" name="note" rows="2" maxlength="500">${esc(preset.note || "")}</textarea></label>
      <button class="btn btn-metal w100 lg">${icon("check")} Crear tarea</button></form>`);
  const f = $("form", d.el);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const title = f.title.value.trim(); if (title.length < 3) return toast("Escribe la tarea", "err");
    const m = S.members.get(f.member.value);
    const uid = f.who.value === "me" ? ME.uid : f.who.value;
    const who = uid === ME.uid ? { name: ME.name, role: ME.role } : staff.find((x) => x.uid === uid) || {};
    const btn = $("button", f); setBusy(btn, true);
    try {
      await addDoc(collection(db, "tasks"), {
        type: "manual", title, memberId: m?.id || null, memberName: m?.name || "", coachId: m?.coachId || null,
        assignedTo: uid, assignedRole: who.role || null, assignedName: who.name || "", due: f.due.value || todayKey(),
        status: "pendiente", auto: false, note: f.note.value.trim(), createdAt: serverTimestamp(), createdBy: ME.uid, createdByName: ME.name,
      });
      toast("Tarea creada"); d.close(); onSaved?.();
    } catch (err) { console.error(err); setBusy(btn, false); toast(err.code === "permission-denied" ? "No tienes permiso para crear esa tarea" : "No se pudo crear", "err"); }
  };
}

/* ================= Vistas ================= */
export function taskRowHTML(t, { showMember = true } = {}) {
  const late = isLate(t);
  return `<div class="task ${late ? "late" : ""} ${t.status === "hecha" ? "done" : ""}" data-task="${esc(t.id)}">
    <button type="button" class="task-check" data-done="${esc(t.id)}" aria-label="${t.status === "hecha" ? "Reabrir" : "Marcar como hecha"}">${icon("check")}</button>
    <div class="grow"><b>${icon(TYPE_ICON[t.type] || "list")} ${esc(t.title || TASK_TYPES[t.type] || "Tarea")}</b>
      <small>${showMember && t.memberId ? `<a href="#/admin/cliente/${esc(t.memberId)}/seguimiento">${esc(t.memberName || t.memberId)}</a> · ` : ""}${t.status === "hecha" ? `Hecha ${t.doneAt ? timeAgo(t.doneAt) : ""}${t.doneByName ? ` por ${esc(t.doneByName)}` : ""}` : `${late ? `Atrasada · vencía ${fmtDate(t.due)}` : t.due ? `Para ${t.due === todayKey() ? "hoy" : fmtDate(t.due)}` : ""}`}${t.assignedName ? ` · ${esc(t.assignedName)}` : t.assignedRole ? ` · ${esc(t.assignedRole)}` : ""}</small>
      ${t.note ? `<small class="task-note">${esc(t.note)}</small>` : ""}</div>
  </div>`;
}

/** Enlaza los botones de completar/reabrir dentro de `el` */
export function bindTaskRows(el, list, onChange) {
  $$("[data-done]", el).forEach((b) => (b.onclick = async () => {
    const t = list.find((x) => x.id === b.dataset.done); if (!t) return;
    const row = b.closest(".task"); row.classList.toggle("done");
    try { t.status === "hecha" ? await reopenTask(t) : await completeTask(t); onChange?.(); }
    catch (e) { row.classList.toggle("done"); toast(e.code === "permission-denied" ? "No tienes permiso sobre esa tarea" : "No se pudo actualizar", "err"); }
  }));
}

/** Agenda de hoy (dashboard): pendientes de hoy + atrasados del usuario */
export function agendaHTML(tasks) {
  const today = todayKey();
  const list = tasks.filter((t) => isForToday(t, today)).sort((a, b) => (a.due || "").localeCompare(b.due || ""));
  if (!list.length) return `<p class="muted">Sin pendientes para hoy. ✔</p>`;
  return `<div class="tasks">${list.slice(0, 40).map((t) => taskRowHTML(t)).join("")}</div>${list.length > 40 ? `<a class="link small" href="#/admin/pendientes">Ver los ${list.length}</a>` : ""}`;
}

/** Módulo «Pendientes» */
export async function pendientesSection(el, S) {
  S.tTab ??= "hoy"; S.tWho ??= can("tasks.all") ? "todos" : "mios"; S.tType ??= "";
  const today = todayKey();
  const staff = S.staff || [];
  const draw = async () => {
    const all = S.tasks || [];
    let list = all;
    if (S.tWho === "mios") list = list.filter(mine);
    else if (S.tWho !== "todos") list = list.filter((t) => t.assignedTo === S.tWho);
    if (S.tType) list = list.filter((t) => t.type === S.tType);
    const tabs = {
      hoy: list.filter((t) => isForToday(t, today)),
      atrasados: list.filter((t) => isLate(t, today)),
      proximos: list.filter((t) => t.due > today),
      todos: list,
    };
    const counts = Object.fromEntries(Object.entries(tabs).map(([k, v]) => [k, v.length]));
    el.innerHTML = `
      <div class="row between wrap gap">
        <div class="seg scroll">${[["hoy", "Hoy y atrasados"], ["atrasados", "Atrasados"], ["proximos", "Próximos"], ["todos", "Todos"], ["historial", "Historial"]].map(([k, l]) => `<button data-tt="${k}" class="${S.tTab === k ? "on" : ""}">${l}${k !== "historial" ? ` (${counts[k]})` : ""}</button>`).join("")}</div>
        <div class="row gap-s wrap">
          <select class="inp" data-who aria-label="Responsable">
            <option value="mios" ${S.tWho === "mios" ? "selected" : ""}>Mis pendientes</option>
            ${can("tasks.all") ? `<option value="todos" ${S.tWho === "todos" ? "selected" : ""}>Todo el equipo</option>${staff.map((x) => `<option value="${esc(x.uid)}" ${S.tWho === x.uid ? "selected" : ""}>${esc(x.name)}</option>`).join("")}` : ""}
          </select>
          <select class="inp" data-type aria-label="Tipo"><option value="">Todos los tipos</option>${Object.entries(TASK_TYPES).map(([k, l]) => `<option value="${k}" ${S.tType === k ? "selected" : ""}>${l}</option>`).join("")}</select>
          <button class="btn btn-ghost" data-run title="Revisar clientes y generar pendientes ahora">${icon("refresh")} Actualizar</button>
          <button class="btn btn-metal" data-new>${icon("plus")} Nueva tarea</button>
        </div>
      </div>
      <div class="card mt reveal in" data-list></div>`;
    const box = $("[data-list]", el);
    if (S.tTab === "historial") {
      box.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
      const done = await loadDoneTasks(S);
      const shown = done.filter((t) => (S.tWho === "todos" || S.tWho === "mios" ? (S.tWho === "todos" || mine(t) || t.doneBy === ME.uid) : t.assignedTo === S.tWho) && (!S.tType || t.type === S.tType));
      box.innerHTML = shown.length ? `<div class="tasks">${shown.map((t) => taskRowHTML(t)).join("")}</div>` : `<p class="muted pad center">Sin tareas completadas.</p>`;
      bindTaskRows(box, shown, () => pendientesSection(el, S));
    } else {
      const shown = tabs[S.tTab].sort((a, b) => (a.due || "").localeCompare(b.due || ""));
      box.innerHTML = shown.length ? `<div class="tasks">${shown.map((t) => taskRowHTML(t)).join("")}</div>` : `<p class="muted pad center">Nada pendiente aquí. ✔</p>`;
      bindTaskRows(box, shown);
    }
    $$("[data-tt]", el).forEach((b) => (b.onclick = () => { S.tTab = b.dataset.tt; draw(); }));
    $("[data-who]", el).onchange = (e) => { S.tWho = e.target.value; draw(); };
    $("[data-type]", el).onchange = (e) => { S.tType = e.target.value; draw(); };
    $("[data-new]", el).onclick = () => taskDialog(S);
    $("[data-run]", el).onclick = async (e) => {
      const b = e.currentTarget; setBusy(b, true, "Revisando…");
      const r = await runAutomation(S, { force: true });
      setBusy(b, false); toast(`Listo: ${r.created || 0} nuevo(s), ${r.closed || 0} resuelto(s)`);
    };
  };
  await draw();
}

/** Tareas completadas (últimas 200) que el usuario puede ver */
export async function loadDoneTasks(S, memberId = null) {
  const col = collection(db, "tasks"), done = where("status", "==", "hecha");
  const qs = [];
  if (can("tasks.all")) qs.push(memberId ? query(col, done, where("memberId", "==", memberId)) : query(col, done, limit(400)));
  else {
    qs.push(query(col, done, where("assignedTo", "==", ME.uid), ...(memberId ? [where("memberId", "==", memberId)] : []), limit(400)));
    qs.push(query(col, done, where("coachId", "==", ME.uid), ...(memberId ? [where("memberId", "==", memberId)] : []), limit(400)));
  }
  const snaps = await Promise.all(qs.map((q) => getDocs(q).catch((e) => { console.warn("historial", e.code); return { docs: [] }; })));
  const map = new Map();
  snaps.forEach((s) => s.docs.forEach((d) => map.set(d.id, { id: d.id, ...d.data() })));
  return [...map.values()].sort((a, b) => (toDate(b.doneAt)?.getTime() || 0) - (toDate(a.doneAt)?.getTime() || 0)).slice(0, 200);
}
