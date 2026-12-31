// 4. PANEL DEL EQUIPO (director / coach / asistente) — coaching online. Ver docs/DISENO-v2.md
import {
  auth, db, doc, getDoc, getDocs, setDoc, updateDoc, addDoc, deleteDoc, collection, query, where, orderBy, limit,
  onSnapshot, serverTimestamp, Timestamp, runTransaction, writeBatch, increment, signInWithEmailAndPassword, signOut, deleteField,
  AUTH_DOMAIN, isAdminUser, registerPush,
} from "../firebase.js";
import {
  CONFIG, setConfig, $, $$, esc, icon, toast, modal, confirmDialog, setBusy, ymd, parseYmd, pad, fmtDate, fmtTime,
  fmtDateTime, timeAgo, toDate, money, daysSince, effectiveStatus, statusChip, waLink, cleanPhone, notify,
  listenNotifications, notifPanel, lineChart, barChart, compressImage, enhance, MONTHS, DAYS,
} from "../ui.js";
import { loadProgress, changePasswordDialog } from "./client.js";
import {
  SEXES, GOALS, ACTIVITY, EXPERIENCE, ageOf, bmi, bmiCategory, bmr, tdee, METRIC_FIELDS, METRIC_GROUPS, summaryHTML, chartBlockHTML, bindChart,
  comparisonHTML, historyHTML, beforeAfterHTML, profileFactsHTML, progressFormHTML, readProgressForm,
} from "../metrics.js";
import { backupSection } from "./backup.js";
import { APP } from "../firebase.js";
import { appOfRole, APPS } from "../apps.js";
import { installButton, bindInstall } from "../install.js";
import { isStandalone } from "../reminders.js";
import { coachFoodSection, coachDiarioTab } from "../nutrition-admin.js";
import { ME, can, loadRole, roleLabel, ROLES } from "../roles.js";
import { classify, CLIENT_STATUS, statusBadge, riskReasons, nextCheckKey, nextCheckInfo, lastCheckMs, paidUntilKey, todayKey, addDays, daysBetween, checkEvery, automationCfg, AUTOMATION_DEFAULTS } from "../coaching.js";
import { readSchedule } from "../check-schedule.js";
import { paymentPatch, planPayment, shiftUntil, readPlan, readAmount } from "../payment-edit.js";
import { listenTasks, runAutomation, agendaHTML, bindTaskRows, isForToday, isLate, pendientesSection, taskDialog, taskRowHTML, loadDoneTasks, TASK_TYPES } from "../tasks.js";
import { listenStaff, equipoSection } from "../staff.js";
import { plantillasSection } from "../templates.js";
import { mountPlanTab } from "../plan-editor.js";

// [clave, ícono, nombre, permiso (vacío = todo el equipo)]
const NAV = [
  ["inicio", "home", "Inicio", ""], ["pendientes", "list", "Pendientes", ""], ["clientes", "users", "Clientes", ""],
  ["progreso", "chart", "Progreso", "progress"], ["rutinas", "dumbbell", "Planes / Rutinas", "programs"], ["dietas", "apple", "Dietas", "programs"],
  ["plantillas", "copy", "Plantillas", "programs"], ["diarios", "flame", "Diarios de comida", "programs"], ["alimentos", "box", "Alimentos", "programs"],
  ["reportes", "chart", "Reportes", "reports"], ["ingresos", "money", "Ingresos", "finance"], ["avisos", "megaphone", "Avisos", "announce"],
  ["equipo", "users", "Equipo", "team"], ["respaldos", "archive", "Respaldos", "backups"], ["mensualidad", "receipt", "Mensualidad", "billing"], ["config", "cog", "Configuración", "config"],
];
const allowed = (k) => { const n = NAV.find((x) => x[0] === k); return !n || !n[3] || can(n[3]); };
// Enlace que reciben los clientes: siempre la app del atleta, sin importar desde qué panel se envía
const appUrl = () => location.origin + APPS.team.path;

export async function render(root, r) {
  if (r.section === "login" || !isAdminUser(auth.currentUser)) return renderLogin(root);
  root.innerHTML = `<div class="center pad" style="min-height:60vh;display:grid;place-items:center"><span class="spinner"></span></div>`;
  const role = await loadRole();
  if (!role) {
    root.innerHTML = `<section class="page narrow auth-page"><h1 class="title">Sin acceso</h1><p class="subtitle">Tu cuenta del equipo está desactivada o aún no tiene rol. Pide acceso al director.</p>
      <button class="btn btn-ghost w100" data-out>${icon("logout")} Cerrar sesión</button></section>`;
    $("[data-out]", root).onclick = async () => { await signOut(auth); location.hash = "#/"; };
    return;
  }

  const S = { members: new Map(), staff: [], tasks: [], notifs: [], unsubs: [], section: r.section, arg: r.arg, sub: null };
  // Al revisar un check, su pendiente «Revisar check» se completa al instante
  S.onCheckReviewed = (m, check) => {
    const t = (S.tasks || []).find((x) => x.type === "check_review" && x.memberId === m.id && x.autoKey === check.id && x.status === "pendiente");
    if (t) updateDoc(doc(db, "tasks", t.id), { status: "hecha", doneAt: serverTimestamp(), doneBy: ME.uid, doneByName: ME.name }).catch((e) => console.warn("cerrar check", e.code));
  };
  window.__adm = S;
  const nav = NAV.filter(([k, , , p]) => !p || can(p));

  root.innerHTML = `
  <div class="admin">
    <aside class="side">
      <div class="side-logo"><img data-logo src="${esc(CONFIG.logo)}" alt=""></div>
      <nav>${nav.map(([k, ic, l]) => `<a href="#/admin/${k}" data-nav="${k}">${icon(ic)}<span>${l}</span><i class="nav-badge" data-nb="${k}" hidden></i></a>`).join("")}</nav>
      ${isStandalone() ? "" : `<button class="side-out" data-install>${icon("download")}<span>Instalar app ${esc((ME.role === "admin" && APP ? APP : appOfRole(ME.role)).label)}</span></button>`}
      <button class="side-out" data-pw>${icon("lock")}<span>Cambiar contraseña</span></button>
      <button class="side-out" data-out>${icon("logout")}<span>Cerrar sesión</span></button>
    </aside>
    <div class="side-scrim" data-scrim></div>
    <section class="admin-main">
      <header class="admin-top">
        <button class="icon-btn only-m" data-menu aria-label="Menú">${icon("menu")}</button>
        <h1 data-title>Inicio</h1>
        <div class="row gap-s">
          <button class="icon-btn" data-bell aria-label="Notificaciones">${icon("bell")}<i class="badge" hidden></i></button>
          <div class="admin-user" title="${esc(roleLabel())}">${icon("user")}<span>${esc(ME.name)}<small>${esc(roleLabel())}</small></span></div>
        </div>
      </header>
      <div class="admin-body" data-body><div class="center pad"><span class="spinner"></span></div></div>
    </section>
  </div>`;

  const closeMenu = () => root.querySelector(".admin").classList.remove("menu-open");
  $("[data-menu]", root).onclick = () => root.querySelector(".admin").classList.add("menu-open");
  $("[data-scrim]", root).onclick = closeMenu;
  $$("[data-nav]", root).forEach((a) => a.addEventListener("click", closeMenu));
  $("[data-out]", root).onclick = async () => { await signOut(auth); location.hash = "#/"; };
  // Cada quien instala la de su puesto; el director puede instalar cualquiera desde su enlace
  bindInstall(root, ME.role === "admin" && APP ? APP : appOfRole(ME.role));
  $("[data-pw]", root).onclick = () => changePasswordDialog();
  $("[data-bell]", root).onclick = () => notifPanel(S.notifs);

  const loaded = { m: false, s: false };
  const rerender = debounce(() => { if (loaded.m) show(S.section, S.arg, true); }, 250);

  // Clientes visibles: el director y el asistente ven todos; el coach solo los suyos
  const memQ = can("tasks.all") ? collection(db, "members") : query(collection(db, "members"), where("coachId", "==", ME.uid));
  S.unsubs.push(onSnapshot(memQ, { includeMetadataChanges: true }, (snap) => {
    S.members = new Map(snap.docs.map((d) => [d.id, { id: d.id, ...d.data() }]));
    loaded.m = true;
    // Barrido automático (pendientes) solo con datos del servidor, nunca con la caché local
    if (!S.autoRan && !snap.metadata.fromCache && loaded.s) { S.autoRan = true; setTimeout(() => runAutomation(S).then((x) => { if (x?.created) toast(`${x.created} pendiente(s) nuevo(s)`, "info"); if (can("tasks.all")) remindPayments(S); }), 800); }
    rerender();
  }, (e) => permError(e)));
  S.unsubs.push(listenStaff((list) => {
    S.staff = list; loaded.s = true;
    if (!S.autoRan && loaded.m) { S.autoRan = true; setTimeout(() => runAutomation(S), 800); }
  }));
  S.unsubs.push(listenTasks((list) => {
    S.tasks = list;
    const today = todayKey();
    badge(root, "pendientes", list.filter((t) => isForToday(t, today) && (can("tasks.all") ? true : t.assignedTo === ME.uid || t.coachId === ME.uid)).length);
    if (["inicio", "pendientes"].includes(S.section)) rerender();
  }));
  S.unsubs.push(listenNotifications("admin", (list) => {
    S.notifs = list;
    const n = list.filter((x) => !x.read).length;
    const b = $(".badge", root); b.hidden = !n; b.textContent = n > 9 ? "9+" : n;
  }));
  if (can("billing")) {
    S.onMensualidad = (d) => { badge(root, "mensualidad", d.estado === "activa" ? 0 : 1); S.pausa = d.bloqueado === true; };
  }
  // Mensualidad del sistema: aviso al entrar y, con el pago vencido, paneles en pausa (la app de los atletas no cambia)
  const revisarPago = async (entrada) => {
    S.pagoVisto = Date.now();
    const m = await import("./mensualidad.js");
    if (!can("billing")) { if (await m.panelEnPausa() && !S.cerrado) enPausa(); return; }
    const d = await m.mensualidadEstado();
    if (!d || S.cerrado) return;
    S.onMensualidad(d);
    if (S.pausa) return S.section !== "mensualidad" && show(S.section); // show() lleva a «Mensualidad»
    // Si ya hay una ventana abierta, espera a que se cierre
    const avisar = () => { if (S.cerrado || S.section === "mensualidad") return; if (document.querySelector(".modal-backdrop")) return setTimeout(avisar, 1500); S.aviso = m.avisoMensualidad(d); };
    if (entrada && m.falta(d) && d.ultimoDia) avisar();
  };
  const enPausa = () => {
    S.cerrar(); S.pausa = true;
    root.innerHTML = `<section class="page narrow auth-page"><h1 class="title">Panel en pausa</h1><p class="subtitle">El acceso del equipo está detenido por el momento. Avisa al director para reactivarlo.</p>
      <button class="btn btn-metal w100" data-again>Volver a intentar</button><button class="btn btn-ghost w100 mt" data-out>${icon("logout")} Cerrar sesión</button></section>`;
    $("[data-again]", root).onclick = () => location.reload();
    $("[data-out]", root).onclick = async () => { await signOut(auth); location.hash = "#/"; };
  };
  const alVolver = () => { if (!document.hidden && Date.now() - S.pagoVisto > 6 * 36e5) revisarPago(false).catch(() => {}); };
  document.addEventListener("visibilitychange", alVolver);
  S.cerrar = () => { S.cerrado = true; document.removeEventListener("visibilitychange", alVolver); S.unsubs.forEach((u) => u?.()); S.unsubs = []; S.sub?.(); S.sub = null; S.aviso?.close(); };
  if (r.section === "mensualidad" && can("billing")) S.pagoVisto = Date.now(); // la sección consulta por su cuenta
  else revisarPago(true).catch(() => {});
  if ("Notification" in window) {
    if (Notification.permission === "default") Notification.requestPermission().then((p) => p === "granted" && registerPush("admin"));
    else if (Notification.permission === "granted") registerPush("admin");
  }

  async function show(section, arg, soft = false) {
    if (S.cerrado) return;
    if (S.pausa && section !== "mensualidad") { section = "mensualidad"; arg = undefined; history.replaceState(null, "", "#/admin/mensualidad"); }
    if (!allowed(section)) { section = "inicio"; history.replaceState(null, "", "#/admin/inicio"); }
    // Estas secciones cargan sus propios datos: tras dibujarse una vez no se redibujan solas
    if (soft && ["mensualidad", "respaldos", "alimentos", "diarios", "reportes", "plantillas", "equipo", "config", "ingresos"].includes(section) && S.drawn === section) return;
    if (soft && (S.editing || document.querySelector(".modal-backdrop") || (document.activeElement && root.contains(document.activeElement) && document.activeElement.matches("input,textarea,select")))) return;
    S.section = section; S.arg = arg;
    if (!soft) { S.sub?.(); S.sub = null; S.editing = false; }
    $$("[data-nav]", root).forEach((a) => a.classList.toggle("on", a.dataset.nav === (section === "cliente" ? "clientes" : section)));
    $("[data-title]", root).textContent = (NAV.find((n) => n[0] === section) || [, , section === "cliente" ? "Cliente" : "Inicio"])[2];
    const body = $("[data-body]", root);
    if (!soft) { body.classList.remove("view-in"); void body.offsetWidth; body.classList.add("view-in"); }
    if (!loaded.m) return;
    const fn = SECTIONS[section] || SECTIONS.inicio;
    const y = window.scrollY;
    await fn(body, S, arg, soft);
    S.drawn = section;
    enhance(body);
    if (soft) window.scrollTo(0, y);
  }
  show(r.section, r.arg);

  return {
    update: (nr) => show(nr.section, nr.arg),
    destroy: () => S.cerrar(),
  };
}

function badge(root, key, n) { const b = root.querySelector(`[data-nb="${key}"]`); if (b) { b.hidden = !n; b.textContent = n > 99 ? "99+" : n; } }
function debounce(fn, ms) { let t; return (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; }
function permError(e) { console.error(e); toast(e.code === "permission-denied" ? "Sin permisos para ver esta información" : "Error de conexión", "err"); }

/* ---------- Login del admin ---------- */
function renderLogin(root) {
  root.innerHTML = `
  <section class="page narrow auth-page">
    <header class="page-head reveal">${isStandalone() ? "<span></span>" : `<a href="/" class="icon-btn" aria-label="Volver">${icon("back")}</a>`}<span></span><span></span></header>
    <div class="auth-logo reveal" data-tilt="14"><img data-logo src="${esc(CONFIG.logo)}" alt=""></div>
    <h1 class="title reveal">${APP ? `Acceso ${esc(APP.label)}` : "Acceso del equipo"}</h1>
    <p class="subtitle reveal">Usa el usuario y la contraseña de tu puesto</p>
    <form class="card card-3d form reveal" novalidate>
      <label class="field"><span>Usuario</span><div class="input">${icon("user")}<input name="u" autocomplete="username" autocapitalize="none" placeholder="Usuario" required></div></label>
      <label class="field"><span>Contraseña</span><div class="input">${icon("lock")}<input name="p" type="password" autocomplete="current-password" placeholder="Contraseña" required></div></label>
      <button class="btn btn-metal w100 lg">Entrar ${icon("chevron")}</button>
    </form>
    ${installButton()}
  </section>`;
  bindInstall(root);
  const f = $("form", root);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const btn = $("button", f); setBusy(btn, true, "Entrando…");
    const u = f.u.value.trim().toLowerCase();
    try {
      await signInWithEmailAndPassword(auth, u.includes("@") ? u : `${u}@${AUTH_DOMAIN}`, f.p.value);
      if (!isAdminUser(auth.currentUser)) { await signOut(auth); throw { code: "not-admin" }; }
      location.hash = "#/admin/inicio";
    } catch (err) {
      setBusy(btn, false);
      toast(err.code === "not-admin" ? "Esta es una cuenta de cliente: entra en la app Team Aguilar (/team)" : err.code === "auth/operation-not-allowed" ? "Activa Email/Password en Firebase Authentication" : "Usuario o contraseña incorrectos", "err");
    }
  };
}

/* ---------- Recordatorio de vencimiento al cliente (una vez por fecha de vencimiento) ---------- */
async function remindPayments(S) {
  let reminded = 0;
  for (const m of S.members.values()) {
    try {
      const paid = toDate(m.paidUntil);
      if ((m.status || "activo") === "activo" && paid && m.remindedFor !== ymd(paid)) {
        const d = Math.ceil((paid - Date.now()) / 864e5);
        if (d <= 3) {
          await notify(m.id, d < 0 ? "Tu plan venció" : "Tu plan está por vencer", d < 0 ? `Tu ${m.plan || "plan"} venció el ${fmtDate(paid)}. Escríbenos para renovarlo.` : `Tu ${m.plan || "plan"} vence el ${fmtDate(paid)}.`, "pago");
          await updateDoc(doc(db, "members", m.id), { remindedFor: ymd(paid) }); reminded++;
        }
      }
    } catch (e) { console.warn("recordatorio", e.code || e); }
  }
  if (reminded) toast(`${reminded} recordatorio(s) de vencimiento enviados`, "info");
}

/* ---------- Acciones sobre socios ---------- */
async function setStatus(m, status, reason = "") {
  const data = { status, statusReason: reason, statusAt: serverTimestamp() };
  await updateDoc(doc(db, "members", m.id), data);
  await setDoc(doc(db, "logins", m.id), { status }, { merge: true });
  if (status === "activo") notify(m.id, "Cuenta reactivada", "¡Bienvenido de vuelta al Team!", "team");
}


// Código de activación de un solo uso (privado, solo lo ve el coach): sin él nadie puede reclamar el ID
const ACT_ABC = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const newActCode = () => Array.from(crypto.getRandomValues(new Uint8Array(8)), (b) => ACT_ABC[b % 32]).join("");
const fmtAct = (c) => `${c.slice(0, 4)}-${c.slice(4)}`;
async function activationCode(id, fresh = false) {
  if (!fresh) { const a = await getDoc(doc(db, "activations", id)).catch(() => null); if (a?.exists()) return a.data().code; }
  const code = newActCode();
  await setDoc(doc(db, "activations", id), { code, at: serverTimestamp() });
  return code;
}
function welcomeMsg(m, code) {
  return `¡Hola ${m.name.split(" ")[0]}! 💪 Bienvenido a ${CONFIG.gymName}.\n\nTu ID de usuario es: *${m.id}*\nTu código de activación: *${fmtAct(code)}*\n\nEntra aquí y toca «Crear contraseña» (puedes instalarla como app en tu celular):\n${appUrl()}#/team/crear\n\nDespués entra con tu ID para ver tu plan de alimentación, marcar tus comidas, tu rutina con ejercicios en 3D, enviar tus checks y ver tu progreso. 🐯`;
}
// Abre WhatsApp con el ID y el código (lo crea si el socio aún no tiene)
async function sendWelcome(m, fresh = false) {
  const w = window.open("", "_blank"); // se abre antes de esperar para que el navegador no la bloquee
  try {
    const code = await activationCode(m.id, fresh);
    const url = waLink(m.phone, welcomeMsg(m, code));
    if (w) w.location.href = url; else location.href = url;
  } catch (e) { w?.close(); console.error(e); toast("No se pudo generar el código", "err"); }
}

async function createMember(input) {
  const { initial, ...rest } = input;
  const data = rest;
  const phone = cleanPhone(data.phone);
  const actCode = newActCode();
  const id = await runTransaction(db, async (tx) => {
    const cRef = doc(db, "counters", "members");
    const c = await tx.get(cRef);
    let next = (c.exists() ? c.data().next : 1001);
    // Si el ID ya está ocupado por un socio (ej. el contador se reinició), se salta al siguiente libre
    let id = `TA${next}`;
    for (let k = 0; k < 50 && (await tx.get(doc(db, "members", id))).exists(); k++) id = `TA${++next}`;
    // Si ese ID se usó antes, se da una versión nueva de acceso para no chocar con la cuenta anterior
    const prevLogin = await tx.get(doc(db, "logins", id));
    const v = prevLogin.exists() ? (prevLogin.data().v || 1) + 1 : 1;
    tx.set(cRef, { next: next + 1 });
    tx.set(doc(db, "members", id), {
      ...data, name: data.name.trim(), phone, status: "activo", uid: null,
      createdAt: serverTimestamp(), paidUntil: null, createdBy: ME.uid,
    });
    tx.set(doc(db, "logins", id), { v, claimed: false, status: "activo" });
    tx.set(doc(db, "activations", id), { code: actCode, at: serverTimestamp() });
    return id;
  });
  const m = { id, name: data.name.trim(), phone, actCode };
  // Las medidas iniciales se guardan como primer registro del historial
  if (initial && Object.keys(initial).length && can("progress")) {
    await addDoc(collection(db, "members", id, "progress"), {
      date: ymd(), ...initial, height: data.height || null, note: "Valoración inicial", by: "coach", at: serverTimestamp(),
    });
  }
  return m;
}

async function deleteMember(m) {
  for (const sub of ["progress", "photos", "attendance", "plan", "planfiles", "foodlog", "myfoods", "checks", "checkins"]) {
    const s = await getDocs(collection(db, "members", m.id, sub));
    await Promise.all(s.docs.map((d) => deleteDoc(d.ref)));
  }
  const msgs = await getDocs(collection(db, "chats", m.id, "messages"));
  await Promise.all(msgs.docs.map((d) => deleteDoc(d.ref)));
  await deleteDoc(doc(db, "chats", m.id)).catch(() => {});
  // Eliminación completa (requisito de App Store / Google Play): reservas, avisos y dispositivos del socio
  for (const [col, field, val] of [["reservations", "memberId", m.id], ["notifications", "to", m.id], ["tokens", "owner", `member:${m.id}`]]) {
    const s = await getDocs(query(collection(db, col), where(field, "==", val))).catch(() => null);
    if (s) await Promise.all(s.docs.map((d) => deleteDoc(d.ref).catch(() => {})));
  }
  await deleteDoc(doc(db, "activations", m.id)).catch(() => {});
  await deleteDoc(doc(db, "logins", m.id));
  await deleteDoc(doc(db, "members", m.id));
}

async function resetAccess(m) {
  const L = (await getDoc(doc(db, "logins", m.id))).data() || { v: 1 };
  await setDoc(doc(db, "logins", m.id), { v: (L.v || 1) + 1, claimed: false, status: m.status }, { merge: true });
  await updateDoc(doc(db, "members", m.id), { uid: null });
}

/* ---------- Ficha completa del cliente (alta y edición) ---------- */
const TEXT_FIELDS = ["name", "email", "birth", "sex", "goal", "goalDetail", "activity", "experience", "service", "plan", "preferredTime", "occupation",
  "emergencyName", "emergencyPhone", "injuries", "conditions", "medications", "allergies", "surgeries", "alcohol", "smoking", "foodPrefs", "supplements",
  "referredBy", "notes", "waterIntake"];
const NUM_FIELDS = ["age", "height", "initWeight", "initMuscle", "initWaist", "initHip", "initFat", "goalWeight", "trainingDays", "sleepHours", "mealsPerDay", "checkEvery"];
const SERVICES = () => (CONFIG.services?.length ? CONFIG.services : CONFIG.plans || []);

function memberForm(m = {}, { isNew = false } = {}) {
  const v = (k) => esc(m[k] ?? "");
  const inp = (k, label, attrs = "") => `<label class="field"><span>${label}</span><input class="inp" name="${k}" value="${v(k)}" ${attrs}></label>`;
  const num = (k, label, step = "0.1") => inp(k, label, `type="number" step="${step}" inputmode="decimal"`);
  const sel = (k, label, opts, empty = "—") => {
    const list = opts.map((o) => (Array.isArray(o) ? o : [o, o]));
    if (m[k] && !list.some(([val]) => val === m[k])) list.push([m[k], m[k]]);
    return `<label class="field"><span>${label}</span><select class="inp" name="${k}"><option value="">${empty}</option>${list.map(([val, l]) => `<option value="${esc(val)}" ${m[k] === val ? "selected" : ""}>${esc(l)}</option>`).join("")}</select></label>`;
  };
  const area = (k, label, ph = "") => `<label class="field"><span>${label}</span><textarea class="inp" name="${k}" rows="2" placeholder="${esc(ph)}">${v(k)}</textarea></label>`;
  const group = (title, body, open = true) => `<details class="fgroup" ${open ? "open" : ""}><summary>${title}</summary>${body}</details>`;
  return `
    ${group("Datos generales", `<div class="grid3">
      <label class="field span2"><span>Nombre completo *</span><input class="inp" name="name" value="${v("name")}" required autocomplete="off"></label>
      ${sel("sex", "Sexo", SEXES)}
      <label class="field"><span>Fecha de nacimiento</span><input class="inp" name="birth" type="date" value="${v("birth")}"></label>
      ${num("age", "Edad", "1")}
      <label class="field"><span>Celular (WhatsApp) *</span><input class="inp" name="phone" type="tel" value="${v("phone")}" required></label>
      ${inp("email", "Correo", 'type="email"')}
      ${inp("occupation", "Ocupación")}
      ${inp("referredBy", "Recomendado por")}
      ${inp("emergencyName", "Contacto de emergencia")}
      ${inp("emergencyPhone", "Tel. de emergencia", 'type="tel"')}
    </div>`)}
    ${isNew
      // Alta: valoración inicial completa (composición, perímetros y salud) → primer registro del historial
      ? group("Valoración inicial", `<div class="grid3">
          ${num("height", "Estatura (cm)", "0.5")}
          <label class="field"><span>Peso (kg)</span><input class="inp" name="p_weight" type="number" step="any" inputmode="decimal"></label>
          <div class="field"><span>IMC</span><div class="calc" data-imc>—</div></div>
        </div>
        ${METRIC_GROUPS.filter((g) => g.title !== "Seguimiento semanal").map((g) => `<h4 class="sub-h">${g.title}</h4><div class="grid3">
          ${g.fields.filter(([k]) => k !== "weight").map(([k, l, u]) => `<label class="field"><span>${l}${u ? ` <em>(${u})</em>` : ""}</span><input class="inp" name="p_${k}" type="number" step="any" inputmode="decimal"></label>`).join("")}
        </div>`).join("")}
        <p class="muted small">Se guarda como el primer registro del historial de progreso. Deja vacío lo que no se haya medido.</p>`)
      : group("Medidas iniciales", `<div class="grid3">
          ${num("height", "Estatura (cm)", "0.5")}
          ${num("initWeight", "Peso inicial (kg)")}
          <div class="field"><span>IMC</span><div class="calc" data-imc>—</div></div>
          ${num("initMuscle", "Masa muscular inicial (kg)")}
          ${num("initFat", "% Grasa inicial")}
          ${num("initWaist", "Cintura inicial (cm)")}
          ${num("initHip", "Cadera inicial (cm)")}
        </div><p class="muted small">Las nuevas mediciones se capturan en la pestaña Progreso.</p>`)}
    ${group("Objetivo y entrenamiento", `<div class="grid3">
      ${sel("goal", "Objetivo", GOALS)}
      ${num("goalWeight", "Peso objetivo (kg)")}
      ${sel("activity", "Nivel de actividad física", ACTIVITY.map(([k, l]) => [k, l]))}
      ${sel("experience", "Experiencia entrenando", EXPERIENCE)}
      ${sel("service", "Servicio contratado", SERVICES().map((p) => p.name))}
      <label class="field"><span>Checks cada (días)</span><input class="inp" name="checkEvery" type="number" min="1" max="90" step="1" value="${v("checkEvery")}" placeholder="${automationCfg().checkEveryDays} (general)"></label>
      ${num("trainingDays", "Días por semana para entrenar", "1")}
      ${inp("preferredTime", "Horario preferido", 'placeholder="Ej. 7:00 AM"')}
      <div class="field"><span>Requerimiento estimado</span><div class="calc" data-tdee>—</div></div>
    </div>${area("goalDetail", "Detalle del objetivo", "Ej. bajar 8 kg para diciembre, prepararse para un 10K…")}`)}
    ${group("Salud", `<div class="grid2">
      ${area("injuries", "Lesiones o dolores", "Rodilla, espalda baja…")}
      ${area("conditions", "Enfermedades / condiciones", "Diabetes, hipertensión, tiroides…")}
      ${area("medications", "Medicamentos")}
      ${area("allergies", "Alergias / intolerancias alimentarias", "Lactosa, gluten, mariscos…")}
      ${area("surgeries", "Cirugías recientes")}
      ${area("supplements", "Suplementos que consume")}
    </div>`, isNew)}
    ${group("Hábitos y alimentación", `<div class="grid3">
      ${num("sleepHours", "Horas de sueño", "0.5")}
      ${inp("waterIntake", "Agua al día", 'placeholder="Ej. 2 L"')}
      ${num("mealsPerDay", "Comidas al día", "1")}
      ${sel("alcohol", "Alcohol", ["No", "Ocasional", "Fines de semana", "Frecuente"])}
      ${sel("smoking", "Tabaco", ["No", "Sí", "Ocasional"])}
    </div>${area("foodPrefs", "Preferencias alimentarias", "Alimentos que no le gustan, vegetariano, horarios de comida…")}`, isNew)}
    ${group("Notas", `${area("notes", "Notas del coach", "Observaciones generales")}`)}`;
}
function bindMemberForm(f) {
  // Cálculos en vivo: edad, IMC y requerimiento calórico
  const calc = () => {
    if (f.birth.value) { const a = ageOf({ birth: f.birth.value }); if (a != null) f.age.value = a; }
    const wIn = f.p_weight || f.initWeight;
    const w = Number(wIn.value) || null, h = Number(f.height.value) || null;
    const b = bmi(w, h), c = bmiCategory(b);
    $("[data-imc]", f).innerHTML = b ? `<b>${b}</b> <span class="chip-mini ${c.c}">${c.t}</span>` : "—";
    const m = { sex: f.sex.value, height: h, birth: f.birth.value, age: f.age.value, activity: f.activity.value };
    const B = bmr(m, w), T = tdee(m, w);
    $("[data-tdee]", f).innerHTML = B ? `TMB <b>${B}</b> kcal${T ? ` · GET <b>${T}</b> kcal` : ""}` : `<span class="muted small">Sexo, edad, estatura y peso</span>`;
  };
  ["birth", "age", "initWeight", "p_weight", "height", "sex", "activity"].forEach((k) => f[k]?.addEventListener("input", calc));
  calc();
}
function readMemberForm(f) {
  const d = {};
  TEXT_FIELDS.forEach((k) => { if (f[k]) d[k] = f[k].value.trim(); });
  NUM_FIELDS.forEach((k) => { if (f[k]) d[k] = f[k].value === "" ? null : Number(f[k].value); });
  d.phone = cleanPhone(f.phone.value);
  d.emergencyPhone = cleanPhone(d.emergencyPhone);
  if (d.birth) d.age = ageOf({ birth: d.birth });
  if (d.checkEvery != null) d.checkEvery = Math.max(1, Math.min(90, Math.round(d.checkEvery)));
  // Valoración inicial del alta (campos p_*): va al historial y los datos clave a la ficha
  if (f.p_weight) {
    d.initial = {};
    METRIC_FIELDS.forEach(([k]) => { const el = f[`p_${k}`]; if (el && el.value !== "") d.initial[k] = Number(el.value); });
    d.initWeight = d.initial.weight ?? null; d.initMuscle = d.initial.muscle ?? null; d.initFat = d.initial.fat ?? null;
    d.initWaist = d.initial.waist ?? null; d.initHip = d.initial.hip ?? null;
  }
  return d;
}

export function newMemberDialog(S, prefill = {}, onCreated) {
  const coaches = (S.staff || []).filter((x) => x.role === "coach" && x.active !== false);
  const d = modal(`<h3 class="h3">Nuevo cliente</h3>
    <p class="muted small">Se genera un ID y un código de activación para que el cliente cree su contraseña.</p>
    <form class="form" novalidate>
      ${can("assign") && coaches.length ? `<label class="field"><span>Coach asignado</span><select class="inp" name="coach"><option value="">— Sin asignar —</option>${coaches.map((x) => `<option value="${esc(x.uid)}">${esc(x.name)}</option>`).join("")}</select></label>` : ""}
      ${memberForm(prefill, { isNew: true })}
      <button type="submit" class="btn btn-metal w100 lg mt" data-submit>${icon("plus")} Crear cliente y generar ID</button></form>`, { wide: true });
  const f = $("form", d.el); bindMemberForm(f);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const data = readMemberForm(f);
    const coach = f.coach?.value ? coaches.find((x) => x.uid === f.coach.value) : null;
    if (coach) Object.assign(data, { coachId: coach.uid, coachName: coach.name, coachPhone: coach.phone || "" });
    if (data.name.length < 3) return toast("Escribe el nombre completo", "err");
    if (data.phone.length < 10) return toast("Celular inválido", "err");
    const dup = [...S.members.values()].find((m) => cleanPhone(m.phone) === data.phone || m.name.toLowerCase() === data.name.toLowerCase());
    if (dup && !(await confirmDialog(`Ya existe ${dup.name} (${dup.id}) con ese nombre o teléfono. ¿Crear de todos modos?`, "Crear"))) return;
    const btn = $("[data-submit]", f); setBusy(btn, true, "Creando…");
    try {
      const m = await createMember(data);
      d.close();
      shareIdDialog({ ...m, ...data });
      onCreated?.(m);
    } catch (err) { console.error(err); setBusy(btn, false); toast("No se pudo crear", "err"); }
  };
}

function shareIdDialog(m) {
  const d = modal(`<div class="center">
    <div class="check-burst">${icon("check")}</div>
    <h3 class="h3">Cliente registrado</h3><p class="muted">${esc(m.name)}</p>
    <div class="id-card" data-tilt="10"><small>ID de usuario</small><b class="mono">${esc(m.id)}</b>
      <small class="mt-s">Código de activación</small><b class="mono">${esc(fmtAct(m.actCode))}</b></div>
    <a class="btn btn-metal w100 lg mt" target="_blank" rel="noopener" href="${waLink(m.phone, welcomeMsg(m, m.actCode))}">${icon("whatsapp")} Enviar ID por WhatsApp</a>
    <button class="btn btn-ghost w100 mt-s" data-copy>Copiar mensaje</button></div>`);
  enhance(d.el);
  $("[data-copy]", d.el).onclick = () => { navigator.clipboard.writeText(welcomeMsg(m, m.actCode)); toast("Copiado"); };
}

/* ================= SECCIONES ================= */
// Clientes que le tocan a este usuario en la agenda (el director ve todo; los demás, lo suyo o lo de su rol)
const myTask = (t) => ME.role === "admin" || t.assignedTo === ME.uid || t.coachId === ME.uid || (!t.assignedTo && t.assignedRole === ME.role);
const firstName = (m) => String(m?.name || "").split(" ")[0];
const waBtn = (m, text, label = "WhatsApp") => (m?.phone ? `<a class="icon-btn sm" target="_blank" rel="noopener" href="${waLink(m.phone, text)}" aria-label="${esc(label)}" title="${esc(label)}">${icon("whatsapp")}</a>` : "");

const SECTIONS = {
  respaldos: (el, S) => backupSection(el, S),
  mensualidad: async (el, S) => (await import("./mensualidad.js")).mensualidadSection(el, S),
  alimentos: async (el) => (await import("../foods-admin.js")).foodsCatalogSection(el),
  diarios: (el, S) => coachFoodSection(el, S, "diarios"),
  pendientes: (el, S) => pendientesSection(el, S),
  equipo: (el, S) => equipoSection(el, S),
  plantillas: (el, S) => plantillasSection(el, S),
  reportes: async (el, S) => (await import("../reports.js")).reportsSection(el, S),

  async inicio(el, S) {
    const today = todayKey();
    const members = [...S.members.values()];
    const cls = new Map(members.map((m) => [m.id, classify(m)]));
    const by = (k) => members.filter((m) => cls.get(m.id) === k);
    const tasks = (S.tasks || []).filter(myTask);
    const todayTasks = tasks.filter((t) => isForToday(t, today));
    const late = todayTasks.filter((t) => isLate(t, today)).length;
    const risk = by("riesgo"), expired = by("vencido");
    const bdays = members.filter((m) => cls.get(m.id) !== "inactivo" && m.birth && m.birth.slice(5) === today.slice(5));
    el.innerHTML = `
      <div class="kpi-grid">
        <a class="kpi reveal" href="#/admin/pendientes"><div class="kpi-ic">${icon("list")}</div><small>Pendientes de hoy</small><b>${todayTasks.length}</b>${late ? `<span class="delta down">${late} atrasado(s)</span>` : `<span class="delta up">al día</span>`}</a>
        ${kpi("Clientes activos", by("activo").length + risk.length, "users", "#/admin/clientes")}
        ${kpi("Clientes vencidos", expired.length, "money", expired.length ? "#/admin/clientes" : "")}
        ${kpi("En riesgo", risk.length, "flame", risk.length ? "#/admin/clientes" : "")}
      </div>
      <div class="grid2 mt">
        <div class="card reveal"><div class="row between"><h3 class="h3">Agenda de hoy</h3><a class="link small" href="#/admin/pendientes">Todos los pendientes</a></div>
          <div data-agenda>${agendaHTML(tasks)}</div></div>
        <div class="card reveal"><h3 class="h3">Acciones rápidas</h3>
          <div class="quick">
            ${can("members.create") ? `<button class="btn btn-metal" data-new>${icon("plus")} Nuevo cliente</button>` : ""}
            <button class="btn btn-ghost" data-task>${icon("list")} Nueva tarea</button>
            ${can("finance") ? `<a class="btn btn-ghost" href="#/admin/ingresos">${icon("money")} Registrar pago</a>` : ""}
            ${can("announce") ? `<a class="btn btn-ghost" href="#/admin/avisos">${icon("megaphone")} Enviar aviso</a>` : ""}
            ${can("programs") ? `<a class="btn btn-ghost" href="#/admin/plantillas">${icon("copy")} Plantillas</a>` : ""}
            ${can("programs") ? `<a class="btn btn-ghost" href="#/admin/diarios">${icon("flame")} Diarios de comida</a>` : ""}
          </div>
          ${bdays.length ? `<div class="alert alert-ok mt">🎂 Cumpleaños hoy: ${bdays.map((m) => `<a target="_blank" rel="noopener" href="${waLink(m.phone, `¡Feliz cumpleaños ${firstName(m)}! 🎉 De parte de todo ${CONFIG.gymName}.`)}">${esc(m.name)}</a>`).join(", ")}</div>` : ""}
        </div>
      </div>
      <div class="grid2 mt">
        <div class="card reveal"><h3 class="h3">Clientes en riesgo (${risk.length})</h3>
          ${risk.length ? `<div class="list">${risk.slice(0, 10).map((m) => `<div class="li"><div class="grow"><a href="#/admin/cliente/${esc(m.id)}/seguimiento"><b>${esc(m.name)}</b></a><small>${esc(riskReasons(m).join(" · "))}</small></div>
            ${waBtn(m, `¡Hola ${firstName(m)}! ¿Cómo vas con tu plan? 💪 Recuerda enviar tu check en la app de ${CONFIG.gymName}.`)}</div>`).join("")}</div>` : `<p class="muted">Todos tus clientes van al corriente 🔥</p>`}</div>
        <div class="card reveal"><h3 class="h3">Clientes vencidos (${expired.length})</h3>
          ${expired.length ? `<div class="list">${expired.slice(0, 10).map((m) => `<div class="li"><div class="grow"><a href="#/admin/cliente/${esc(m.id)}/seguimiento"><b>${esc(m.name)}</b></a><small>${esc(m.plan || m.service || "Plan")} · venció ${fmtDate(m.paidUntil)}</small></div>
            ${waBtn(m, `Hola ${firstName(m)}, tu ${m.plan || "plan"} en ${CONFIG.gymName} venció el ${fmtDate(m.paidUntil)}. ¿Te ayudo a renovarlo?`)}</div>`).join("")}</div>` : `<p class="muted">Sin clientes vencidos</p>`}</div>
      </div>`;
    bindTaskRows($("[data-agenda]", el), tasks);
    $("[data-new]", el)?.addEventListener("click", () => newMemberDialog(S));
    $("[data-task]", el).onclick = () => taskDialog(S);
  },

  async clientes(el, S) {
    S.cq ??= ""; S.cf ??= "todos"; S.cc ??= "";
    const all = [...S.members.values()].sort((a, b) => a.id.localeCompare(b.id, undefined, { numeric: true }));
    const cls = new Map(all.map((m) => [m.id, classify(m)]));
    const coaches = (S.staff || []).filter((x) => x.role === "coach" || x.role === "admin");
    const today = todayKey();
    const draw = () => {
      const q = S.cq.toLowerCase();
      const list = all.filter((m) => (S.cf === "todos" || cls.get(m.id) === S.cf)
        && (!S.cc || (S.cc === "none" ? !m.coachId : m.coachId === S.cc))
        && (!q || `${m.id} ${m.name} ${m.phone} ${m.coachName || ""}`.toLowerCase().includes(q)));
      $("[data-rows]", el).innerHTML = list.map((m) => {
        const st = cls.get(m.id), paid = paidUntilKey(m), next = nextCheckKey(m);
        return `<tr>
          <td class="mono">${esc(m.id)}</td>
          <td><a href="#/admin/cliente/${esc(m.id)}/seguimiento"><b>${esc(m.name)}</b></a><small class="block muted">${esc(m.phone || "")}${m.uid ? "" : " · sin activar"}</small></td>
          <td>${statusBadge(st)}</td>
          <td class="small">${esc(m.coachName || "—")}</td>
          <td class="small">${esc(m.plan || m.service || "—")}${paid ? `<small class="block ${paid < today ? "txt-err" : daysBetween(today, paid) <= automationCfg().renewNoticeDays ? "txt-warn" : "muted"}">vence ${fmtDate(paid)}</small>` : ""}</td>
          <td class="small">${m.uid ? `<span class="${next < today ? "txt-err" : next === today ? "txt-warn" : ""}">${fmtDate(next)}</span><small class="block muted">cada ${checkEvery(m)} días${nextCheckInfo(m).manual ? " · reprogramado" : ""}</small>` : "—"}</td>
          <td class="actions">${waBtn(m, `Hola ${firstName(m)} 👋`)}
            <a class="icon-btn sm" href="#/admin/cliente/${esc(m.id)}/seguimiento" aria-label="Seguimiento" title="Seguimiento">${icon("list")}</a>
            <a class="icon-btn sm" href="#/admin/cliente/${esc(m.id)}/datos" aria-label="Ficha" title="Ficha">${icon("edit")}</a></td></tr>`;
      }).join("") || `<tr><td colspan="7" class="center muted pad">Sin clientes</td></tr>`;
      $$("[data-f]", el).forEach((x) => x.classList.toggle("on", x.dataset.f === S.cf));
    };
    const count = (k) => (k === "todos" ? all.length : all.filter((m) => cls.get(m.id) === k).length);
    el.innerHTML = `
      <div class="row between wrap gap">
        <div class="input grow" style="max-width:340px">${icon("search")}<input data-q placeholder="Buscar por nombre, ID o teléfono…" value="${esc(S.cq)}" aria-label="Buscar cliente"></div>
        <div class="row gap-s wrap">
          ${can("tasks.all") ? `<select class="inp" data-coach aria-label="Coach"><option value="">Todos los coaches</option><option value="none" ${S.cc === "none" ? "selected" : ""}>Sin coach asignado</option>${coaches.map((x) => `<option value="${esc(x.uid)}" ${S.cc === x.uid ? "selected" : ""}>${esc(x.name)}</option>`).join("")}</select>` : ""}
          <button class="btn btn-ghost" data-csv>${icon("download")} CSV</button>
          ${can("members.create") ? `<button class="btn btn-metal" data-new>${icon("plus")} Nuevo cliente</button>` : ""}</div>
      </div>
      <div class="seg scroll mt">${[["todos", "Todos"], ["activo", "Activos"], ["riesgo", "En riesgo"], ["vencido", "Vencidos"], ["inactivo", "Inactivos"]].map(([k, l]) => `<button data-f="${k}">${l} (${count(k)})</button>`).join("")}</div>
      <div class="card table-wrap mt reveal"><table class="table"><thead><tr><th>ID</th><th>Nombre</th><th>Estado</th><th>Coach</th><th>Plan / vencimiento</th><th>Próximo check</th><th>Acciones</th></tr></thead><tbody data-rows></tbody></table></div>`;
    $("[data-q]", el).oninput = (e) => { S.cq = e.target.value; draw(); };
    $$("[data-f]", el).forEach((b) => (b.onclick = () => { S.cf = b.dataset.f; draw(); }));
    $("[data-coach]", el)?.addEventListener("change", (e) => { S.cc = e.target.value; draw(); });
    $("[data-new]", el)?.addEventListener("click", () => newMemberDialog(S));
    $("[data-csv]", el).onclick = () => csv("clientes", ["ID", "Nombre", "Celular", "Estado", "Coach", "Plan", "Vence", "Próximo check", "Alta"],
      all.map((m) => [m.id, m.name, m.phone, CLIENT_STATUS[cls.get(m.id)], m.coachName || "", m.plan || m.service || "", paidUntilKey(m) || "", m.uid ? nextCheckKey(m) : "", fmtDate(m.createdAt)]));
    draw();
  },

  async cliente(el, S, arg, soft = false) {
    const id = String(arg || "").split("/")[0];
    const tabFromHash = location.hash.split("/")[4];
    const m = S.members.get(id);
    if (!m) { el.innerHTML = `<div class="card center muted">Cliente no encontrado o no asignado a ti. <a href="#/admin/clientes" class="link">Volver</a></div>`; return; }
    const st = classify(m);
    const age = ageOf(m);
    const hero = `
        <a href="#/admin/clientes" class="icon-btn sm" aria-label="Volver a clientes">${icon("back")}</a>
        <div class="avatar lg">${m.avatar ? `<img src="${esc(m.avatar)}" alt="">` : esc((m.name || "?")[0])}</div>
        <div class="grow"><h2>${esc(m.name)}</h2><p class="muted"><span class="mono">${esc(m.id)}</span> · ${esc(m.phone || "")}${age != null ? ` · ${age} años` : ""}${m.goal ? ` · ${esc(m.goal)}` : ""}</p>
          <p class="muted small">${m.coachName ? `Coach: ${esc(m.coachName)}` : "Sin coach asignado"} · ${esc(m.plan || m.service || "Sin plan")}${m.paidUntil ? ` hasta ${fmtDate(m.paidUntil)}` : ""} · ${m.uid ? "Cuenta activa" : "Sin activar"}</p></div>
        <div class="row gap-s">${statusBadge(st)}${m.phone ? `<a class="btn btn-metal sm" target="_blank" rel="noopener" href="${waLink(m.phone, `Hola ${firstName(m)} 👋`)}">${icon("whatsapp")} WhatsApp</a>` : ""}</div>`;
    // En actualizaciones automáticas solo se refresca el encabezado para no borrar lo que se está capturando
    if (soft && S.ctabFor === id && $("[data-ctab]", el)) { $(".client-hero", el).innerHTML = hero; return; }
    const tabs = [["seguimiento", "Seguimiento"], ["datos", "Ficha"],
      ...(can("checks.review") ? [["checks", "Checks"]] : []), ...(can("progress") ? [["progreso", "Progreso"]] : []),
      ...(can("programs") ? [["dieta", "Nutrición"], ["adherencia", "Adherencia"], ["rutina", "Entrenamiento"], ["diario", "Diario de comidas"]] : []),
      ...(can("finance") ? [["pagos", "Pagos"]] : [])];
    const keys = tabs.map((t) => t[0]);
    if (S.ctabFor !== id) { S.ctab = null; S.ctabFor = id; }
    S.ctab = keys.includes(tabFromHash) ? tabFromHash : keys.includes(S.ctab) ? S.ctab : "seguimiento";
    el.innerHTML = `
      <div class="client-hero card reveal">${hero}</div>
      <div class="seg scroll mt">${tabs.map(([k, l]) => `<button data-ct="${k}" class="${S.ctab === k ? "on" : ""}">${l}</button>`).join("")}</div>
      <div data-ctab class="mt"></div>`;
    $$("[data-ct]", el).forEach((b) => (b.onclick = () => { S.ctab = b.dataset.ct; history.replaceState(null, "", `#/admin/cliente/${id}/${S.ctab}`); $$("[data-ct]", el).forEach((x) => x.classList.toggle("on", x === b)); drawTab(); }));
    // Cada dibujo lleva una ficha: si cambias de pestaña antes de que cargue, la vieja no pisa a la nueva
    const drawTab = async () => {
      const token = (S.tabToken = (S.tabToken || 0) + 1);
      const tmp = document.createElement("div");
      tmp.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
      const c = $("[data-ctab]", el); c.innerHTML = ""; c.appendChild(tmp);
      $("[data-ct].on", el)?.scrollIntoView({ block: "nearest", inline: "center" });
      try { await CTABS[S.ctab](tmp, S, S.members.get(id) || m); }
      catch (e) { console.error(e); tmp.innerHTML = `<div class="card center muted pad">No se pudo cargar. Revisa tu conexión e inténtalo de nuevo.</div>`; }
      if (token !== S.tabToken) { tmp.remove(); return; }
      enhance(tmp);
    };
    drawTab();
  },

  async progreso(el, S) { pickClient(el, S, "progreso", "Selecciona un cliente para ver o subir su progreso"); },
  async rutinas(el, S) { pickClient(el, S, "rutina", "Selecciona un cliente para asignar su rutina", "routine"); },
  async dietas(el, S) { pickClient(el, S, "dieta", "Selecciona un cliente para asignar su dieta (o usa Plantillas)", "diet"); },

  async ingresos(el, S) {
    S.iMonth ??= ymd().slice(0, 7);
    el.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
    const snap = await getDocs(query(collection(db, "payments"), where("date", ">=", S.iMonth + "-01"), where("date", "<=", S.iMonth + "-31")));
    const pays = snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.date.localeCompare(a.date));
    const total = pays.reduce((a, p) => a + Number(p.amount || 0), 0);
    const overdue = [...S.members.values()].filter((m) => effectiveStatus(m) === "activo" && m.paidUntil && toDate(m.paidUntil) < new Date());
    el.innerHTML = `
      <div class="row between wrap gap"><div class="row gap-s"><input type="month" class="inp" data-m value="${S.iMonth}" aria-label="Mes de ingresos"><div class="pill-total">Total: <b>${money(total)}</b></div></div>
        <button class="btn btn-metal" data-add>${icon("plus")} Registrar pago</button></div>
      ${overdue.length ? `<div class="alert alert-warn mt">${icon("money")} ${overdue.length} cliente(s) con pago vencido: ${overdue.slice(0, 6).map((m) => `<a href="#/admin/cliente/${m.id}/pagos">${esc(m.name)}</a>`).join(", ")}${overdue.length > 6 ? "…" : ""}</div>` : ""}
      <div class="card table-wrap mt reveal"><table class="table"><thead><tr><th>Fecha</th><th>Cliente</th><th>Concepto</th><th>Método</th><th class="r">Monto</th><th></th></tr></thead>
      <tbody>${pays.map((p) => `<tr><td>${fmtDate(p.date)}</td><td>${p.memberId ? `<a href="#/admin/cliente/${p.memberId}">${esc(p.name)}</a>` : esc(p.name)}</td><td>${esc(p.concept)}${editedNote(p)}</td><td>${esc(p.method)}</td><td class="r"><b>${money(p.amount)}</b></td>${payActions(p)}</tr>`).join("") || `<tr><td colspan="6" class="center muted pad">Sin pagos este mes</td></tr>`}</tbody></table></div>`;
    $("[data-m]", el).onchange = (e) => { S.iMonth = e.target.value || ymd().slice(0, 7); SECTIONS.ingresos(el, S).then(() => enhance(el)); };
    $("[data-add]", el).onclick = () => paymentDialog(S, null, () => SECTIONS.ingresos(el, S).then(() => enhance(el)));
    bindPayActions(el, pays, () => SECTIONS.ingresos(el, S).then(() => enhance(el)));
  },

  async avisos(el, S) {
    const active = [...S.members.values()].filter((m) => effectiveStatus(m) === "activo");
    el.innerHTML = `<div class="grid2">
      <form class="card form reveal" data-f><h3 class="h3">Enviar aviso al Team</h3>
        <p class="muted small">Llega como notificación a la app de cada socio.</p>
        <label class="field"><span>Título</span><input class="inp" name="t" maxlength="60" placeholder="Ej. Horario especial" required></label>
        <label class="field"><span>Mensaje</span><textarea class="inp" name="b" rows="4" maxlength="400" placeholder="Este lunes abrimos de 7 a 12…" required></textarea></label>
        <label class="field"><span>Destinatarios</span><select class="inp" name="to"><option value="all">Todos los activos (${active.length})</option>${SERVICES().map((p) => `<option value="plan:${esc(p.name)}">Servicio: ${esc(p.name)}</option>`).join("")}</select></label>
        <button class="btn btn-metal w100">${icon("send")} Enviar aviso</button></form>
      <div class="card reveal"><h3 class="h3">Mensajes rápidos por WhatsApp</h3><p class="muted small">Abre WhatsApp con el mensaje listo para cada cliente.</p>
        <div class="list" data-wa>${active.slice(0, 50).map((m) => `<div class="li"><span class="grow">${esc(m.name)}</span><a class="icon-btn sm" aria-label="Enviar por WhatsApp" target="_blank" rel="noopener" data-wa-to="${m.id}" href="#">${icon("whatsapp")}</a></div>`).join("")}</div></div></div>`;
    const f = $("[data-f]", el);
    $$("[data-wa-to]", el).forEach((a) => a.addEventListener("click", () => {
      const m = S.members.get(a.dataset.waTo);
      a.href = waLink(m.phone, `${f.t.value ? `*${f.t.value}*\n` : ""}${f.b.value || `Hola ${m.name.split(" ")[0]} 👋`}`);
    }));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const t = f.t.value.trim(), b = f.b.value.trim(); if (!t || !b) return toast("Completa título y mensaje", "err");
      const to = f.to.value;
      const targets = active.filter((m) => to === "all" || m.plan === to.slice(5) || m.service === to.slice(5));
      if (!(await confirmDialog(`¿Enviar aviso a ${targets.length} socio(s)?`, "Enviar"))) return;
      const btn = $("button", f); setBusy(btn, true);
      for (let i = 0; i < targets.length; i += 400) {
        const batch = writeBatch(db);
        targets.slice(i, i + 400).forEach((m) => batch.set(doc(collection(db, "notifications")), { to: m.id, title: t, body: b, type: "aviso", read: false, at: serverTimestamp() }));
        await batch.commit();
      }
      await addDoc(collection(db, "announcements"), { title: t, body: b, to, count: targets.length, at: serverTimestamp() });
      setBusy(btn, false); f.reset(); toast(`Aviso enviado a ${targets.length} socio(s)`);
    };
  },

  async config(el, S) {
    S.editing = true;
    const C = structuredClone(CONFIG);
    C.services = structuredClone(C.services?.length ? C.services : C.plans || []);
    const A = automationCfg(C);
    const PRESETS = [["Espacio", "#000000", "#0c0d0f", "#e8e8e8", "#f4f4f4"], ["Tigre", "#060504", "#14110d", "#f0b44c", "#f6f1e8"], ["Plata", "#050505", "#121212", "#e9e9e9", "#f2f2f2"], ["Azul", "#04060a", "#0e131b", "#5aa2ff", "#eef3fb"], ["Verde", "#040705", "#0e1510", "#46d17d", "#eef7f1"]];
    const AUTO = [
      ["checkEveryDays", "Días entre checks (por defecto)", "Cada cliente puede tener su propia frecuencia en su ficha."],
      ["checkGraceDays", "Días de tolerancia para enviar el check", "Después se marca «Check no enviado»."],
      ["reviewWithinDays", "Días para revisar un check recibido", ""],
      ["programUpdateDays", "Actualizar programa cada (días)", "Si la dieta no se actualiza en ese tiempo, se crea un pendiente."],
      ["renewNoticeDays", "Avisar renovación con (días de anticipación)", ""],
      ["riskNoCheckDays", "En riesgo si no envía check en (días)", ""],
      ["riskInactiveDays", "En riesgo si no abre la app en (días)", ""],
    ];
    el.innerHTML = `
    <form class="config" data-f>
      <div class="grid2">
        <div class="card reveal"><h3 class="h3">Identidad</h3>
          <div class="row gap"><img class="cfg-logo" data-logo-prev src="${esc(C.logo)}" alt=""><div class="stack grow">
            <label class="btn btn-ghost">${icon("camera")} Cambiar logo<input type="file" accept="image/*" data-logo-file hidden></label>
            <button type="button" class="btn btn-text sm" data-logo-reset>Restaurar logo original</button></div></div>
          <label class="field"><span>Nombre</span><input class="inp" name="gymName" value="${esc(C.gymName)}"></label>
          <label class="field"><span>Eslogan</span><input class="inp" name="slogan" value="${esc(C.slogan)}"></label>
          <label class="field"><span>Frase</span><input class="inp" name="quote" value="${esc(C.quote)}"></label>
          <div class="field"><span>Foto de portada (opcional)</span>
            <div class="row gap"><img class="cfg-cover" data-cover-prev src="${esc(C.cover || "/assets/tigre.png")}" alt=""><div class="stack grow">
              <label class="btn btn-ghost">${icon("camera")} Cambiar portada<input type="file" accept="image/*" data-cover-file hidden></label>
              <button type="button" class="btn btn-text sm" data-cover-reset>Quitar foto (usar fondo de estrellas)</button></div></div></div>
        </div>
        <div class="card reveal"><h3 class="h3">Contacto y redes</h3>
          <label class="field"><span>WhatsApp principal (con lada, ej. 5218711234567)</span><input class="inp" name="whatsapp" value="${esc(C.whatsapp)}"></label>
          <p class="muted small">Es el botón «Quiero unirme» de la portada y el contacto de los clientes sin coach asignado.</p>
          <label class="field"><span>Teléfono visible</span><input class="inp" name="phone" value="${esc(C.phone)}"></label>
          <label class="field"><span>Ubicación (se ve en el inicio)</span><input class="inp" name="location" value="${esc(C.location || "")}" placeholder="Ciudad, Estado"></label>
          ${["instagram", "tiktok", "youtube", "facebook"].map((k) => `<label class="field"><span>${k[0].toUpperCase() + k.slice(1)}</span><div class="input">${icon(k)}<input name="l_${k}" value="${esc(C.links?.[k] || "")}" placeholder="https://… (vacío = oculto)"></div></label>`).join("")}
        </div>
        <div class="card reveal"><h3 class="h3">Servicios y precios</h3><div data-services></div>
          <button type="button" class="btn btn-ghost sm" data-add-svc>${icon("plus")} Agregar servicio</button>
          <p class="muted small mt-s">Nombre · precio · días de vigencia. Se usan al registrar pagos, en la ficha y en los reportes.</p></div>
        <div class="card reveal"><h3 class="h3">Automatizaciones</h3>
          <p class="muted small">Con estos criterios se crean solos los pendientes del equipo (checks, revisiones, programas, renovaciones y clientes en riesgo).</p>
          <div class="grid2">${AUTO.map(([k, l, help]) => `<label class="field"><span>${l}</span><input class="inp" type="number" min="1" max="365" name="a_${k}" value="${A[k]}">${help ? `<small class="muted">${help}</small>` : ""}</label>`).join("")}</div></div>
        <div class="card reveal"><h3 class="h3">Colores</h3>
          <div class="presets">${PRESETS.map((p) => `<button type="button" class="preset" data-preset='${JSON.stringify(p.slice(1))}' style="--a:${p[3]};--b:${p[1]}"><i></i>${p[0]}</button>`).join("")}</div>
          <div class="grid2 mt-s">${[["bg", "Fondo"], ["surface", "Tarjetas"], ["accent", "Acento / botones"], ["text", "Texto"]].map(([k, l]) => `<label class="field color"><span>${l}</span><input type="color" name="c_${k}" value="${esc(C.colors[k])}"></label>`).join("")}</div>
        </div>
      </div>
      <div class="save-bar"><button type="button" class="btn btn-ghost" data-pw>${icon("lock")} Cambiar mi contraseña</button><button class="btn btn-metal lg">${icon("check")} Guardar cambios</button></div>
    </form>`;
    const f = $("[data-f]", el);
    const rows = () => { $("[data-services]", el).innerHTML = C.services.map((p, i) => `<div class="row gap-s mb-s"><input class="inp grow" data-pn="${i}" value="${esc(p.name)}" placeholder="Servicio" aria-label="Nombre del servicio"><input class="inp" style="width:96px" type="number" min="0" data-pp="${i}" value="${p.price}" aria-label="Precio"><input class="inp" style="width:80px" type="number" min="0" data-pd="${i}" value="${p.days ?? 30}" aria-label="Días de vigencia"><button type="button" class="icon-btn sm danger" data-pdel="${i}" aria-label="Quitar servicio">${icon("trash")}</button></div>`).join("");
      $$("[data-pdel]", el).forEach((b) => (b.onclick = () => { sync(); C.services.splice(+b.dataset.pdel, 1); rows(); })); };
    const sync = () => { C.services = C.services.map((p, i) => ({ name: $(`[data-pn="${i}"]`, el)?.value.trim() || p.name, price: Number($(`[data-pp="${i}"]`, el)?.value) || 0, days: Number($(`[data-pd="${i}"]`, el)?.value) || 0 })); };
    rows();
    $("[data-add-svc]", el).onclick = () => { sync(); C.services.push({ name: "Nuevo servicio", price: 0, days: 30 }); rows(); };
    $$("[data-preset]", el).forEach((b) => (b.onclick = () => { const [bg, s, a, t] = JSON.parse(b.dataset.preset); f.c_bg.value = bg; f.c_surface.value = s; f.c_accent.value = a; f.c_text.value = t; preview(); }));
    const preview = () => { const r = document.documentElement.style; r.setProperty("--bg", f.c_bg.value); r.setProperty("--surface", f.c_surface.value); r.setProperty("--accent", f.c_accent.value); r.setProperty("--text", f.c_text.value); };
    $$("input[type=color]", f).forEach((i) => (i.oninput = preview));
    $("[data-logo-file]", el).onchange = async (e) => { const file = e.target.files[0]; if (!file) return; C.logo = await compressImage(file, 700, 0.9); $("[data-logo-prev]", el).src = C.logo; };
    $("[data-logo-reset]", el).onclick = () => { C.logo = "/assets/logo.jpg"; $("[data-logo-prev]", el).src = C.logo; };
    $("[data-cover-file]", el).onchange = async (e) => { const file = e.target.files[0]; if (!file) return; C.cover = await compressImage(file, 1600, 0.8); $("[data-cover-prev]", el).src = C.cover; };
    $("[data-cover-reset]", el).onclick = () => { C.cover = ""; $("[data-cover-prev]", el).src = "/assets/tigre.png"; };
    $("[data-pw]", el).onclick = () => changePasswordDialog();
    f.onsubmit = async (e) => {
      e.preventDefault(); sync();
      const services = C.services.filter((p) => p.name);
      if (!services.length) return toast("Agrega al menos un servicio", "err");
      const automation = Object.fromEntries(AUTO.map(([k]) => [k, Math.max(1, Math.min(365, Number(f[`a_${k}`].value) || AUTOMATION_DEFAULTS[k]))]));
      const data = {
        gymName: f.gymName.value.trim() || "Team Aguilar", slogan: f.slogan.value.trim(), quote: f.quote.value.trim(), logo: C.logo,
        whatsapp: cleanPhone(f.whatsapp.value), phone: f.phone.value.trim(), location: f.location.value.trim(), cover: C.cover || "",
        links: Object.fromEntries(["instagram", "tiktok", "youtube", "facebook"].map((k) => [k, f[`l_${k}`].value.trim()])),
        colors: { bg: f.c_bg.value, surface: f.c_surface.value, accent: f.c_accent.value, text: f.c_text.value },
        services, plans: services, automation, version: 3, updatedAt: serverTimestamp(),
      };
      const btn = $(".save-bar .btn-metal", f); setBusy(btn, true, "Guardando…");
      try { await setDoc(doc(db, "config", "app"), data); setConfig(data); toast("Configuración guardada"); }
      catch (err) { console.error(err); toast(err.code === "invalid-argument" ? "El logo o la portada pesan demasiado, usa una imagen más pequeña" : err.code === "permission-denied" ? "Solo el director cambia la configuración" : "No se pudo guardar", "err"); }
      setBusy(btn, false);
    };
  },
};

/* ---------- Pestañas del detalle de cliente ---------- */

/** Programar checks de un cliente: fecha del próximo check (solo ese) y frecuencia habitual. Ver js/check-schedule.js */
function checkScheduleDialog(S, m, onSaved) {
  const today = todayKey(), cur = nextCheckInfo(m), general = automationCfg().checkEveryDays;
  const d = modal(`<h3 class="h3">Programar checks</h3><p class="muted small">${esc(m.name)} · próximo check: <b>${fmtDate(cur.date)}</b>${cur.manual ? " (reprogramado)" : ""} · cada ${checkEvery(m)} días.</p>
    <form class="form" novalidate>
      <label class="field"><span>Fecha del próximo check</span><input class="inp" type="date" name="date" min="${today}" value="${cur.date < today ? today : cur.date}"></label>
      <label class="field"><span>Frecuencia: checks cada (días)</span><input class="inp" type="number" name="every" min="1" max="90" step="1" inputmode="numeric" value="${m.checkEvery || ""}" placeholder="${general} (general)"></label>
      <div class="row gap-s wrap" role="group" aria-label="Frecuencias comunes">${[7, 14, 21, 28, 30].map((n) => `<button type="button" class="btn btn-ghost sm" data-every="${n}">${n} días</button>`).join("")}</div>
      <p class="small muted" data-prev aria-live="polite"></p>
      <button class="btn btn-metal w100">${icon("check")} Guardar</button>
      ${cur.manual ? `<button type="button" class="btn btn-ghost w100" data-auto>Quitar la fecha manual (volver al cálculo automático)</button>` : ""}
    </form>`);
  const f = $("form", d.el), pv = $("[data-prev]", d.el);
  // Fecha automática con la frecuencia escrita (sin fecha manual)
  const autoDate = () => nextCheckInfo({ ...m, checkEvery: f.every.value || null, nextCheckOn: null }).date;
  const shown = (k) => (k < today ? today : k);
  // La fecha es manual solo si el coach la eligió (o ya estaba reprogramada); si solo cambia la frecuencia, la fecha se recalcula
  let touched = cur.manual;
  const isManual = () => touched && !!f.date.value && f.date.value !== autoDate();
  const preview = () => {
    const n = Number(f.every.value) || general, date = f.date.value, a = autoDate();
    pv.innerHTML = !date ? "" : !isManual()
      ? `Próximo check: <b>${fmtDate(a)}</b>${a < today ? " (ya va atrasado: elige una fecha para reprogramarlo)" : " (cálculo automático)"}. Después, cada ${n} días a partir del día en que lo envíe.`
      : `Solo se mueve el próximo check al <b>${fmtDate(date)}</b>. Cuando lo envíe, se vuelve a contar cada ${n} días desde ese día.`;
  };
  const everyChanged = () => { if (!touched) f.date.value = shown(autoDate()); preview(); };
  f.date.addEventListener("input", () => { touched = true; preview(); });
  f.every.addEventListener("input", everyChanged);
  preview();
  $$("[data-every]", d.el).forEach((b) => (b.onclick = () => { f.every.value = b.dataset.every; everyChanged(); }));
  const save = async (patch, msg) => {
    try {
      await updateDoc(doc(db, "members", m.id), patch);
      const snap = await getDoc(doc(db, "members", m.id)).catch(() => null);
      const fresh = snap?.exists() ? { ...m, ...snap.data(), id: m.id } : m;
      if (!snap?.data()?.nextCheckOn) delete fresh.nextCheckOn;
      if (!snap?.data()?.checkEvery) delete fresh.checkEvery;
      S.members.set(m.id, fresh);
      toast(msg); d.close(); onSaved?.(fresh);
      runAutomation(S, { force: true }).catch(() => {}); // actualiza «Check por enviar / no enviado» con la fecha nueva
    } catch (err) { console.error(err); toast(err.code === "permission-denied" ? "No tienes permiso para cambiar este cliente" : "No se pudo guardar", "err"); }
  };
  $("[data-auto]", d.el)?.addEventListener("click", () => save({ nextCheckOn: deleteField(), nextCheckBase: deleteField() }, "Fecha automática restaurada"));
  f.onsubmit = (e) => {
    e.preventDefault();
    const every = f.every.value.trim(), date = f.date.value, manual = isManual();
    // lastCheckAt al momento de guardar (si el cliente envió un check con el diálogo abierto, la fecha manual aplica al siguiente)
    const r = readSchedule({ date, every, today, lastMs: lastCheckMs(S.members.get(m.id) || m), keepManual: manual });
    if (r.error) return toast(r.error, "err");
    const patch = { ...r.data };
    if (!every) patch.checkEvery = deleteField();
    if (!manual) { patch.nextCheckOn = deleteField(); patch.nextCheckBase = deleteField(); }
    save(patch, manual ? `Próximo check: ${fmtDate(date)}` : "Checks programados");
  };
}

const CTABS = {
  async datos(c, S, m) {
    const st = effectiveStatus(m);
    c.innerHTML = `<div class="grid-side">
      <form class="card form reveal" data-f><h3 class="h3">Ficha del cliente</h3>${memberForm(m)}
        <button type="submit" class="btn btn-metal w100 lg" data-submit>${icon("check")} Guardar ficha</button></form>
      <div class="stack">
        <div class="card reveal"><h3 class="h3">Estado de la cuenta</h3>
          <p class="muted small">${m.statusReason ? esc(m.statusReason) + " · " : ""}${m.lastVisit ? `Última visita ${timeAgo(m.lastVisit)}` : ""}</p>
          ${can("tasks.all") ? `<div class="seg mt-s">${[["activo", "Activo"], ["inactivo", "Baja / inactivo"], ["bloqueado", "Bloqueado"]].map(([s, l]) => `<button type="button" data-st="${s}" class="${st === s ? "on" : ""}">${l}</button>`).join("")}</div>
          <p class="muted small mt-s">Inactivo o bloqueado: el cliente no puede entrar a la app.</p>` : `<p>${statusChip(st)}</p>`}</div>
        ${can("tasks.all") ? `<div class="card reveal"><h3 class="h3">Acceso a la app</h3>
          <p class="muted small">${m.uid ? "El cliente ya creó su contraseña." : "Aún no crea su contraseña."}</p>
          ${m.uid ? "" : `<button type="button" class="btn btn-ghost w100" data-resend>${icon("whatsapp")} Reenviar ID y código por WhatsApp</button>`}
          <button class="btn btn-ghost w100 mt-s" data-reset>${icon("refresh")} Restablecer contraseña</button></div>` : ""}
        <div class="card reveal"><h3 class="h3">Foto de perfil</h3><div class="row gap"><div class="avatar lg">${m.avatar ? `<img src="${esc(m.avatar)}" alt="">` : esc(m.name[0])}</div>
          <label class="btn btn-ghost">${icon("camera")} Subir<input type="file" accept="image/*" data-av hidden></label></div></div>
        ${can("members.delete") ? `<div class="card danger-zone reveal"><h3 class="h3">Zona de riesgo</h3><button class="btn btn-ghost danger w100" data-del>${icon("trash")} Eliminar cliente definitivamente</button></div>` : ""}
      </div></div>`;
    const f = $("[data-f]", c); bindMemberForm(f);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const all = readMemberForm(f);
      if (all.name.length < 3 || all.phone.length < 10) return toast("Nombre y celular son obligatorios", "err");
      const same = (a, b) => (a ?? "") === (b ?? "") || (a == null && b === "") || (a === "" && b == null);
      const d = Object.fromEntries(Object.entries(all).filter(([k, v]) => !same(v, m[k])));
      if (!can("tasks.all")) ["plan", "coachId", "coachName", "coachPhone", "paidUntil", "status", "uid"].forEach((k) => delete d[k]);
      if (!Object.keys(d).length) return toast("Sin cambios");
      const btn = $("[data-submit]", f); setBusy(btn, true, "Guardando…");
      try { await updateDoc(doc(db, "members", m.id), d); toast("Ficha guardada"); }
      catch (err) { console.error(err); toast(err.code === "permission-denied" ? "Tu rol no puede cambiar algunos de estos datos" : "No se pudo guardar", "err"); }
      setBusy(btn, false);
    };
    // El estado se lee al momento (la ficha no se redibuja en actualizaciones automáticas)
    const liveStatus = () => effectiveStatus(S.members.get(m.id) || m);
    const markSeg = (s) => $$("[data-st]", c).forEach((x) => x.classList.toggle("on", x.dataset.st === s));
    $$("[data-st]", c).forEach((b) => (b.onclick = async () => {
      const s = b.dataset.st;
      if (s === liveStatus()) return;
      if (!(await confirmDialog(s === "activo" ? `¿Reactivar a ${m.name}?` : `¿Marcar a ${m.name} como ${s}? No podrá entrar a la app.`, "Confirmar"))) return;
      await setStatus(m, s, s === "activo" ? "" : "Manual por el coach"); markSeg(s); toast("Estado actualizado");
    }));
    $("[data-reset]", c)?.addEventListener("click", async () => {
      if (!(await confirmDialog(`¿Restablecer el acceso de ${m.name}? Deberá crear una nueva contraseña con su mismo ID.`, "Restablecer"))) return;
      const w = window.open("", "_blank");
      try {
        await resetAccess(m);
        const code = await activationCode(m.id, true);
        toast("Acceso restablecido");
        const url = waLink(m.phone, `Hola ${m.name.split(" ")[0]}, restablecí tu acceso a la app de ${CONFIG.gymName}.\nTu ID sigue siendo *${m.id}*.\nTu nuevo código de activación: *${fmtAct(code)}*\nCrea tu nueva contraseña aquí: ${appUrl()}#/team/crear`);
        if (w) w.location.href = url; else location.href = url;
      } catch (err) { w?.close(); console.error(err); toast("No se pudo restablecer", "err"); }
    });
    $("[data-resend]", c)?.addEventListener("click", () => sendWelcome(m));
    $("[data-av]", c).onchange = async (e) => { const file = e.target.files[0]; if (!file) return; await updateDoc(doc(db, "members", m.id), { avatar: await compressImage(file, 240, 0.8) }); toast("Foto actualizada"); };
    if ($("[data-del]", c)) $("[data-del]", c).onclick = async () => {
      if (!(await confirmDialog(`¿Eliminar a ${m.name} (${m.id}) y todo su historial? Esta acción no se puede deshacer.`, "Eliminar"))) return;
      try { await deleteMember(m); toast("Cliente eliminado"); location.hash = "#/admin/clientes"; } catch (err) { console.error(err); toast("No se pudo eliminar", "err"); }
    };
  },

  async progreso(c, S, m) {
    const [prog, photosSnap] = await Promise.all([loadProgress(m.id), getDocs(collection(db, "members", m.id, "photos"))]);
    const photos = photosSnap.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.date.localeCompare(a.date));
    c.innerHTML = `
    ${summaryHTML(m, prog)}
    <div class="grid-side mt">
      <form class="card form reveal" data-f novalidate>
        <div class="row between"><h3 class="h3" data-ftitle>Nuevo registro</h3><button type="button" class="btn btn-text sm" data-cancel hidden>Cancelar edición</button></div>
        <label class="field"><span>Fecha</span><input class="inp" type="date" name="date" value="${ymd()}"></label>
        ${progressFormHTML()}
        <label class="field"><span>Notas / observaciones</span><textarea class="inp" name="note" rows="2" placeholder="Cambios en la dieta, molestias, logros…"></textarea></label>
        <input type="hidden" name="editId"><button type="submit" class="btn btn-metal w100 lg" data-submit>${icon("plus")} Guardar registro</button></form>
      <div class="stack">
        <div class="card reveal"><h3 class="h3">Evolución</h3>${chartBlockHTML()}</div>
        <div class="card reveal"><h3 class="h3">Inicial vs actual</h3>${comparisonHTML(m, prog)}</div>
        <div class="card reveal"><h3 class="h3">Ficha rápida</h3>${profileFactsHTML(m)}<a class="link small" href="#/admin/cliente/${m.id}/datos">Editar ficha</a></div>
      </div>
    </div>
    <div class="card mt reveal"><h3 class="h3">Historial completo</h3>${historyHTML(m, prog, { actions: true })}</div>
    <div class="card mt reveal"><div class="row between wrap gap"><h3 class="h3">Fotos de progreso</h3>
      <div class="row gap-s"><select class="inp" data-pl><option>Frente</option><option>Lateral</option><option>Espalda</option><option>Otra</option></select>
      <label class="btn btn-metal">${icon("camera")} Subir fotos<input type="file" accept="image/*" multiple data-up hidden></label></div></div>
      ${beforeAfterHTML(photos)}
      <div class="photos mt">${photos.map((p) => `<figure class="photo"><img src="${esc(p.data)}" alt="" loading="lazy"><figcaption>${fmtDate(p.date)} · ${esc(p.label || "")}</figcaption><button class="icon-btn sm danger ph-del" data-dph="${p.id}" aria-label="Eliminar foto">${icon("trash")}</button></figure>`).join("") || `<p class="muted">Sin fotos</p>`}</div></div>`;
    bindChart(c, m, prog);
    const f = $("[data-f]", c);
    const reload = () => CTABS.progreso(c, S, S.members.get(m.id) || m).then(() => enhance(c));
    f.onsubmit = async (e) => {
      e.preventDefault();
      const data = { date: f.date.value || ymd(), note: f.note.value.trim(), ...readProgressForm(f) };
      if (!METRIC_FIELDS.some(([k]) => data[k] != null) && !data.note) return toast("Captura al menos un dato", "err");
      if (m.height) data.height = m.height;
      const btn = $("[data-submit]", f); setBusy(btn, true, "Guardando…");
      try {
        if (f.editId.value) await updateDoc(doc(db, "members", m.id, "progress", f.editId.value), data);
        else {
          await addDoc(collection(db, "members", m.id, "progress"), { ...data, by: "coach", at: serverTimestamp() });
          const imc = bmi(data.weight, m.height);
          notify(m.id, "Nuevo registro de progreso", `Tu coach actualizó tu progreso${data.weight ? ` · ${data.weight} kg` : ""}${imc ? ` · IMC ${imc}` : ""}`, "progreso");
        }
        toast("Progreso guardado"); reload();
      } catch (err) { console.error(err); setBusy(btn, false); toast("No se pudo guardar", "err"); }
    };
    $("[data-cancel]", c).onclick = () => reload();
    $$("[data-ed]", c).forEach((b) => (b.onclick = () => {
      const p = prog.find((x) => x.id === b.dataset.ed);
      f.date.value = p.date; f.note.value = p.note || ""; f.editId.value = p.id;
      METRIC_FIELDS.forEach(([k]) => f[k] && (f[k].value = p[k] ?? ""));
      $$("details.fgroup", f).forEach((d) => (d.open = true));
      $("[data-ftitle]", c).textContent = `Editando ${fmtDate(p.date)}`; $("[data-cancel]", c).hidden = false;
      f.scrollIntoView({ behavior: "smooth" });
    }));
    $$("[data-dp]", c).forEach((b) => (b.onclick = async () => { if (await confirmDialog("¿Eliminar este registro?", "Eliminar")) { await deleteDoc(doc(db, "members", m.id, "progress", b.dataset.dp)); reload(); } }));
    $$("[data-dph]", c).forEach((b) => (b.onclick = async () => { if (await confirmDialog("¿Eliminar esta foto?", "Eliminar")) { await deleteDoc(doc(db, "members", m.id, "photos", b.dataset.dph)); reload(); } }));
    $$(".photo img, .ba img", c).forEach((img) => (img.onclick = () => modal(`<img class="photo-full" src="${esc(img.src)}" alt="">`, { wide: true })));
    $("[data-up]", c).onchange = async (e) => {
      const files = [...e.target.files]; if (!files.length) return;
      toast(`Subiendo ${files.length} foto(s)…`, "info");
      try {
        for (const file of files) await addDoc(collection(db, "members", m.id, "photos"), { data: await compressImage(file, 900, 0.75), date: ymd(), label: $("[data-pl]", c).value, at: serverTimestamp() });
        notify(m.id, "Nuevas fotos de progreso", "Tu coach subió fotos de tu avance 📸", "progreso");
      } catch (err) { console.error(err); toast("No se pudo subir una foto", "err"); }
      reload();
    };
  },

  rutina: (c, S, m) => mountPlanTab(c, S, m, "routine"),
  async dieta(c, S, m) {
    const weight = (await loadProgress(m.id)).filter((p) => p.weight).at(-1)?.weight || m.initWeight;
    await mountPlanTab(c, S, m, "diet", { weight });
  },

  diario: (c, S, m) => coachDiarioTab(c, S, m),
  adherencia: async (c, S, m) => (await import("../nutri-stats.js")).nutritionStatsTab(c, S, m),

  async pagos(c, S, m) {
    const pays = (await getDocs(query(collection(db, "payments"), where("memberId", "==", m.id)))).docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => b.date.localeCompare(a.date));
    const paid = toDate(m.paidUntil);
    c.innerHTML = `<div class="row between wrap gap"><div class="pill-total">${m.plan ? esc(m.plan) : "Sin plan"} · ${paid ? `vigente hasta <b class="${paid < new Date() ? "txt-err" : ""}">${fmtDate(paid)}</b>` : "sin vigencia"}</div>
      <div class="row gap-s wrap"><button class="btn btn-ghost" data-fix>${icon("edit")} Corregir plan y costo</button><button class="btn btn-metal" data-add>${icon("plus")} Registrar pago</button></div></div>
      <div class="card table-wrap mt reveal"><table class="table"><thead><tr><th>Fecha</th><th>Concepto</th><th>Método</th><th class="r">Monto</th><th></th></tr></thead>
      <tbody>${pays.map((p) => `<tr><td>${fmtDate(p.date)}</td><td>${esc(p.concept)}${editedNote(p)}</td><td>${esc(p.method)}</td><td class="r"><b>${money(p.amount)}</b></td>${payActions(p)}</tr>`).join("") || `<tr><td colspan="5" class="center muted pad">Sin pagos</td></tr>`}</tbody></table></div>`;
    const reload = () => CTABS.pagos(c, S, S.members.get(m.id) || m).then(() => enhance(c));
    $("[data-add]", c).onclick = () => paymentDialog(S, m, reload);
    $("[data-fix]", c).onclick = () => planFixDialog(S, S.members.get(m.id) || m, reload);
    bindPayActions(c, pays, reload);
  },

  checks: async (c, S, m) => (await import("../checks.js")).mountCoachChecks(c, S, m),

  async seguimiento(c, S, m) {
    const today = todayKey(), a = automationCfg();
    const st = classify(m), why = riskReasons(m), paid = paidUntilKey(m), nci = nextCheckInfo(m), next = nci.date;
    const open = (S.tasks || []).filter((t) => t.memberId === m.id).sort((x, y) => (x.due || "").localeCompare(y.due || ""));
    const coaches = (S.staff || []).filter((x) => (x.role === "coach" || x.role === "admin") && x.active !== false);
    c.innerHTML = `<div class="grid-side">
      <div class="stack">
        <div class="card reveal"><div class="row between wrap gap"><h3 class="h3">Estado</h3>${statusBadge(st)}</div>
          ${why.length ? `<p class="small txt-warn">${esc(why.join(" · "))}</p>` : ""}
          <div class="kv"><span>Próximo check</span><b class="${next < today ? "txt-err" : ""}">${m.uid ? fmtDate(next) : "Cuando active su cuenta"}${m.uid && nci.manual ? ` <small class="muted">(reprogramado)</small>` : ""}</b></div>
          <div class="kv"><span>Frecuencia</span><b>cada ${checkEvery(m)} días${m.checkEvery ? "" : ` <small class="muted">(general)</small>`}</b></div>
          ${can("checks.review") ? `<button type="button" class="btn btn-ghost w100 mt-s" data-sched>${icon("calendar")} Programar checks</button>` : ""}
          <div class="kv"><span>Último check</span><b>${m.lastCheckAt ? fmtDate(m.lastCheckAt) : "—"}</b></div>
          <div class="kv"><span>Vencimiento</span><b class="${paid && paid < today ? "txt-err" : paid && daysBetween(today, paid) <= a.renewNoticeDays ? "txt-warn" : ""}">${paid ? fmtDate(paid) : "—"}</b></div>
          <div class="kv"><span>Plan</span><b>${esc(m.plan || m.service || "—")}</b></div>
          ${can("finance") ? `<button type="button" class="btn btn-ghost w100 mt-s" data-fix>${icon("edit")} Corregir plan y costo</button>` : ""}
          <div class="kv"><span>Última vez en la app</span><b>${m.lastSeen ? timeAgo(m.lastSeen) : "—"}</b></div>
          ${m.phone ? `<a class="btn btn-metal w100 mt" target="_blank" rel="noopener" href="${waLink(m.phone, `Hola ${firstName(m)} 👋`)}">${icon("whatsapp")} Escribir por WhatsApp</a>` : ""}</div>
        ${can("assign") ? `<div class="card reveal"><h3 class="h3">Coach asignado</h3>
          <select class="inp" data-coach aria-label="Coach asignado"><option value="">— Sin asignar —</option>${coaches.map((x) => `<option value="${esc(x.uid)}" ${m.coachId === x.uid ? "selected" : ""}>${esc(x.name)} · ${esc(ROLES[x.role] || x.role)}</option>`).join("")}</select>
          <p class="muted small mt-s">El coach verá a este cliente, sus checks y sus pendientes.</p></div>` : ""}
        <div class="card reveal"><div class="row between"><h3 class="h3">Pendientes (${open.length})</h3><button class="btn btn-ghost sm" data-ntask>${icon("plus")} Tarea</button></div>
          <div data-open>${open.length ? `<div class="tasks">${open.map((t) => taskRowHTML(t, { showMember: false })).join("")}</div>` : `<p class="muted small">Sin pendientes.</p>`}</div></div>
      </div>
      <div class="card reveal"><div class="row between wrap gap"><h3 class="h3">Historial de seguimiento</h3><button class="btn btn-ghost sm" data-note>${icon("edit")} Agregar nota</button></div>
        <div data-hist><div class="center pad"><span class="spinner"></span></div></div></div>
    </div>`;
    bindTaskRows($("[data-open]", c), open);
    $("[data-ntask]", c).onclick = () => taskDialog(S, { memberId: m.id });
    $("[data-fix]", c)?.addEventListener("click", () => planFixDialog(S, S.members.get(m.id) || m, () => CTABS.seguimiento(c, S, S.members.get(m.id) || m).then(() => enhance(c))));
    $("[data-sched]", c)?.addEventListener("click", () => checkScheduleDialog(S, m, (fresh) => CTABS.seguimiento(c, S, fresh).then(() => enhance(c))));
    $("[data-coach]", c)?.addEventListener("change", async (e) => {
      const x = coaches.find((y) => y.uid === e.target.value);
      try {
        await updateDoc(doc(db, "members", m.id), { coachId: x?.uid || null, coachName: x?.name || "", coachPhone: x?.phone || "" });
        // Los pendientes abiertos del cliente pasan al nuevo coach
        const b = writeBatch(db); let n = 0;
        (S.tasks || []).filter((t) => t.memberId === m.id && t.status === "pendiente").forEach((t) => {
          const toCoach = t.assignedRole === "coach" || (t.auto && ["check", "check_late", "check_review", "program", "risk"].includes(t.type));
          b.update(doc(db, "tasks", t.id), { coachId: x?.uid || null, ...(toCoach ? { assignedTo: x?.uid || null, assignedName: x?.name || "", assignedRole: x ? "coach" : "admin" } : {}) }); n++;
        });
        if (n) await b.commit();
        toast(x ? `Asignado a ${x.name}` : "Sin coach asignado");
      } catch (err) { console.error(err); toast("No se pudo asignar", "err"); }
    });
    $("[data-note]", c).onclick = () => {
      const d = modal(`<h3 class="h3">Nota de seguimiento</h3><form class="form"><textarea class="inp" name="t" rows="4" maxlength="800" placeholder="Ej. Hablé con ella, retoma el plan el lunes." required></textarea><button class="btn btn-metal w100 mt">${icon("check")} Guardar nota</button></form>`);
      $("form", d.el).onsubmit = async (e) => {
        e.preventDefault(); const t = e.target.t.value.trim(); if (!t) return;
        try {
          // Se guarda como tarea ya hecha: así aparece en el historial del cliente y del equipo
          const ref = await addDoc(collection(db, "tasks"), { type: "nota", title: "Nota de seguimiento", memberId: m.id, memberName: m.name, coachId: m.coachId || null,
            assignedTo: ME.uid, assignedRole: ME.role, assignedName: ME.name, due: today, status: "pendiente", auto: false, note: t, createdAt: serverTimestamp(), createdBy: ME.uid, createdByName: ME.name });
          await updateDoc(ref, { status: "hecha", doneAt: serverTimestamp(), doneBy: ME.uid, doneByName: ME.name });
          toast("Nota guardada"); d.close(); CTABS.seguimiento(c, S, S.members.get(m.id) || m).then(() => enhance(c));
        } catch (err) { console.error(err); toast("No se pudo guardar", "err"); }
      };
    };
    // Historial: tareas hechas + checks, en una sola línea de tiempo
    const [done, checks] = await Promise.all([
      loadDoneTasks(S, m.id),
      getDocs(collection(db, "members", m.id, "checks")).then((x) => x.docs.map((d) => ({ id: d.id, ...d.data() }))).catch(() => []),
    ]);
    const items = [
      ...done.map((t) => ({ at: toDate(t.doneAt) || toDate(t.createdAt), html: `<b>${t.type === "nota" ? icon("edit") + " Nota" : icon("check") + " " + esc(t.title || TASK_TYPES[t.type] || "Tarea")}</b><small>${t.note ? esc(t.note) + " · " : ""}${esc(t.doneByName || "")}</small>` })),
      ...checks.map((k) => ({ at: toDate(k.createdAt) || (k.date ? parseYmd(k.date) : null), html: `<b>${icon("calendar")} Check enviado${k.status === "revisado" ? " · revisado" : " · por revisar"}</b><small>${k.weight ? k.weight + " kg · " : ""}${k.coachNote ? "Coach: " + esc(k.coachNote) : esc(k.comment || "")}</small>` })),
    ].filter((x) => x.at).sort((x, y) => y.at - x.at);
    const box = $("[data-hist]", c); if (!box) return;
    box.innerHTML = items.length ? `<div class="timeline">${items.slice(0, 80).map((x) => `<div class="tl"><span class="tl-date">${fmtDate(x.at)}</span><div>${x.html}</div></div>`).join("")}</div>` : `<p class="muted small">Aún no hay historial. Aquí aparecerán los checks, las tareas completadas y las notas.</p>`;
  },
};

/* ---------- Escribir el plan completo + PDF del plan ---------- */
function pickClient(el, S, tab, text) {
  const all = [...S.members.values()].filter((m) => effectiveStatus(m) === "activo").sort((a, b) => a.name.localeCompare(b.name));
  el.innerHTML = `<p class="muted">${text}</p>
    <div class="input mt-s" style="max-width:420px">${icon("search")}<input data-q placeholder="Buscar cliente…"></div>
    <div class="pick-grid mt" data-g></div>`;
  const draw = (q = "") => {
    $("[data-g]", el).innerHTML = all.filter((m) => !q || `${m.name} ${m.id}`.toLowerCase().includes(q.toLowerCase())).map((m) =>
      `<a class="pick card reveal in" data-tilt="8" href="#/admin/cliente/${m.id}/${tab}"><div class="avatar">${m.avatar ? `<img src="${esc(m.avatar)}" alt="">` : esc(m.name[0])}</div><div><b>${esc(m.name)}</b><small class="mono muted">${m.id}</small></div></a>`).join("") || `<p class="muted">Sin clientes activos</p>`;
    enhance(el);
  };
  $("[data-q]", el).oninput = (e) => draw(e.target.value);
  draw();
}

function paymentDialog(S, member, onSaved) {
  const members = [...S.members.values()].sort((a, b) => a.name.localeCompare(b.name));
  const d = modal(`<h3 class="h3">Registrar pago</h3>
    <form class="form" novalidate>
      <label class="field"><span>Cliente</span>${member ? `<input class="inp" value="${esc(member.name)} (${member.id})" readonly>` : `<input class="inp" list="ml" name="who" placeholder="Nombre o ID (vacío = pago general)"><datalist id="ml">${members.map((m) => `<option value="${esc(m.id)} — ${esc(m.name)}">`).join("")}</datalist>`}</label>
      <label class="field"><span>Concepto</span><select class="inp" name="concept">${SERVICES().map((p) => `<option data-price="${p.price}" data-days="${p.days || 0}" ${member && (member.service === p.name || member.plan === p.name) ? "selected" : ""}>${esc(p.name)}</option>`).join("")}<option data-price="" data-days="0">Otro</option></select></label>
      <div class="grid2"><label class="field"><span>Monto</span><input class="inp" type="number" min="0" step="0.01" name="amount" value="${(SERVICES().find((p) => member && (member.service === p.name || member.plan === p.name)) || SERVICES()[0])?.price || ""}"></label>
      <label class="field"><span>Método</span><select class="inp" name="method"><option>Efectivo</option><option>Transferencia</option><option>Tarjeta</option></select></label></div>
      <div class="grid2"><label class="field"><span>Fecha</span><input class="inp" type="date" name="date" value="${ymd()}"></label>
      <label class="field"><span>Nota</span><input class="inp" name="note"></label></div>
      <label class="check"><input type="checkbox" name="extend" checked><span></span>Extender vigencia del cliente según el plan</label>
      <button class="btn btn-metal w100 lg mt">${icon("check")} Guardar pago</button></form>`);
  const f = $("form", d.el);
  f.concept.onchange = () => { const o = f.concept.selectedOptions[0]; if (o.dataset.price) f.amount.value = o.dataset.price; };
  f.onsubmit = async (e) => {
    e.preventDefault();
    let m = member;
    if (!m && f.who.value.trim()) { const id = f.who.value.split("—")[0].trim().toUpperCase(); m = S.members.get(id) || members.find((x) => x.name.toLowerCase() === f.who.value.trim().toLowerCase()); }
    const amount = Number(f.amount.value);
    if (!(amount > 0)) return toast("Monto inválido", "err");
    const opt = f.concept.selectedOptions[0];
    const btn = $("button", f); setBusy(btn, true);
    try {
      // Primera vez que paga = nueva contratación; las siguientes = renovación (para los reportes)
      let kind = null;
      if (m) { const prev = await getDocs(query(collection(db, "payments"), where("memberId", "==", m.id), limit(1))).catch(() => null); kind = prev && !prev.empty ? "renovacion" : "nueva"; }
      await addDoc(collection(db, "payments"), { memberId: m?.id || null, name: m?.name || (f.who?.value.trim() || "Pago general"), concept: f.concept.value, service: f.concept.value, kind, coachId: m?.coachId || null, amount, method: f.method.value, date: f.date.value || ymd(), note: f.note.value.trim(), createdAt: serverTimestamp(), createdBy: ME.uid });
      const days = Number(opt.dataset.days || 0);
      if (m && f.extend.checked && days > 0) {
        const cur = toDate(m.paidUntil);
        const base = cur && cur > new Date() ? cur : new Date();
        const until = new Date(base.getTime() + days * 864e5);
        await updateDoc(doc(db, "members", m.id), { paidUntil: Timestamp.fromDate(until), plan: f.concept.value, service: m.service || f.concept.value });
        notify(m.id, "Pago registrado", `Gracias por tu pago de ${money(amount)}. Tu ${f.concept.value} está vigente hasta ${fmtDate(until)}.`, "pago");
      }
      toast("Pago registrado"); d.close(); onSaved?.();
    } catch (err) { console.error(err); setBusy(btn, false); toast("No se pudo guardar", "err"); }
  };
}

/* ---------- Corregir cobros (director y asistente). Lógica en js/payment-edit.js ---------- */
const editedNote = (p) => (p.editedAt ? `<small class="block muted">Corregido por ${esc(p.editedByName || "el equipo")}${p.prev && Number(p.prev.amount) !== Number(p.amount) ? ` · antes ${money(p.prev.amount)}` : ""}${p.prev?.concept && p.prev.concept !== p.concept ? ` · antes «${esc(p.prev.concept)}»` : ""}</small>` : "");
const payActions = (p) => `<td class="actions"><button class="icon-btn sm" data-pedit="${esc(p.id)}" aria-label="Corregir pago" title="Corregir pago">${icon("edit")}</button><button class="icon-btn sm danger" data-pdelete="${esc(p.id)}" aria-label="Eliminar pago" title="Eliminar pago">${icon("trash")}</button></td>`;
function bindPayActions(el, pays, reload) {
  $$("[data-pedit]", el).forEach((b) => (b.onclick = () => paymentEditDialog(pays.find((p) => p.id === b.dataset.pedit), reload)));
  $$("[data-pdelete]", el).forEach((b) => (b.onclick = async () => {
    const p = pays.find((x) => x.id === b.dataset.pdelete);
    if (!(await confirmDialog(`¿Eliminar el pago de ${money(p.amount)} (${p.concept})?${p.memberId ? " La vigencia del cliente no cambia; si hace falta, corrígela con «Corregir plan y costo»." : ""}`, "Eliminar"))) return;
    try { await deleteDoc(doc(db, "payments", p.id)); toast("Pago eliminado"); reload(); }
    catch (err) { console.error(err); toast("No se pudo eliminar", "err"); }
  }));
}
const editStamp = () => ({ editedAt: serverTimestamp(), editedBy: ME.uid, editedByName: ME.name });
/** Opciones de plan/servicio; conserva el valor actual aunque ya no exista en Configuración */
const serviceOptions = (cur, extra = []) => {
  const names = [...new Set([...SERVICES().map((p) => p.name), ...extra, ...(cur ? [cur] : [])])];
  return names.map((n) => `<option ${n === cur ? "selected" : ""}>${esc(n)}</option>`).join("");
};
const saveErr = (err) => { console.error(err); toast(err.code === "permission-denied" ? "Tu rol no puede corregir cobros" : "No se pudo guardar", "err"); };

/** Corrige un pago ya registrado (no toca el plan ni la vigencia del cliente) */
function paymentEditDialog(p, onSaved) {
  const methods = [...new Set(["Efectivo", "Transferencia", "Tarjeta", ...(p.method ? [p.method] : [])])];
  const d = modal(`<h3 class="h3">Corregir pago</h3><p class="muted small">${esc(p.name || "Pago general")} · registrado el ${fmtDate(p.date)} por ${money(p.amount)}</p>
    <form class="form" novalidate>
      <label class="field"><span>Concepto</span><select class="inp" name="concept">${serviceOptions(p.concept, ["Otro"])}</select></label>
      <div class="grid2"><label class="field"><span>Monto</span><input class="inp" type="number" min="0" step="0.01" inputmode="decimal" name="amount" value="${esc(p.amount)}"></label>
      <label class="field"><span>Método</span><select class="inp" name="method">${methods.map((x) => `<option ${x === p.method ? "selected" : ""}>${esc(x)}</option>`).join("")}</select></label></div>
      <div class="grid2"><label class="field"><span>Fecha</span><input class="inp" type="date" name="date" value="${esc(p.date)}"></label>
      <label class="field"><span>Nota</span><input class="inp" name="note" maxlength="200" value="${esc(p.note || "")}"></label></div>
      ${p.memberId ? `<p class="small muted">Solo cambia este pago. Para cambiar también el plan o la vigencia, usa «Corregir plan y costo» en la ficha del cliente.</p>` : ""}
      <button class="btn btn-metal w100 lg mt">${icon("check")} Guardar cambios</button></form>`);
  const f = $("form", d.el);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const r = paymentPatch(p, { concept: f.concept.value, amount: f.amount.value, method: f.method.value, date: f.date.value, note: f.note.value });
    if (r.error) return toast(r.error, "err");
    if (!Object.keys(r.data).length) return toast("Sin cambios", "info");
    const btn = $("button.btn-metal", f); setBusy(btn, true, "Guardando…");
    try { await updateDoc(doc(db, "payments", p.id), { ...r.data, ...editStamp() }); toast("Pago corregido"); d.close(); onSaved?.(); }
    catch (err) { setBusy(btn, false); saveErr(err); }
  };
}

/** Corrige juntos el plan, la vigencia y el costo del último pago de ese plan */
async function planFixDialog(S, m, onSaved) {
  let pays;
  try { pays = (await getDocs(query(collection(db, "payments"), where("memberId", "==", m.id)))).docs.map((x) => ({ id: x.id, ...x.data() })); }
  catch (err) { return saveErr(err); }
  const cur = m.plan || m.service || "", pay = planPayment(pays, cur), until0 = paidUntilKey(m) || "";
  const svc = (n) => SERVICES().find((x) => x.name === n), days = (n) => Number(svc(n)?.days) || 0;
  const d = modal(`<h3 class="h3">Corregir plan y costo</h3><p class="muted small">${esc(m.name)} · ${esc(m.id)}</p>
    <form class="form" novalidate>
      <label class="field"><span>Plan</span><select class="inp" name="plan"><option value="">Sin plan</option>${serviceOptions(cur)}</select></label>
      <label class="field"><span>Vigente hasta</span><input class="inp" type="date" name="until" value="${until0}"></label>
      ${pay ? `<label class="field"><span>Costo (pago del ${fmtDate(pay.date)})</span><input class="inp" type="number" min="0" step="0.01" inputmode="decimal" name="amount" value="${esc(pay.amount)}"></label>`
        : `<p class="small muted">Este cliente no tiene un pago registrado de su plan actual, así que no hay costo que corregir. Regístralo con «Registrar pago».</p>`}
      <p class="small muted" data-hint aria-live="polite"></p>
      ${m.uid ? `<label class="check"><input type="checkbox" name="tell"><span></span>Avisar al cliente del cambio</label>` : ""}
      <button class="btn btn-metal w100 lg mt">${icon("check")} Guardar cambios</button></form>`);
  const f = $("form", d.el), hint = $("[data-hint]", d.el);
  let untilTouched = false, amountTouched = false;
  f.until.addEventListener("input", () => { untilTouched = true; });
  f.amount?.addEventListener("input", () => { amountTouched = true; });
  // Al elegir otro plan se proponen su precio y su vigencia; lo que la persona ya escribió no se toca
  f.plan.onchange = () => {
    const n = f.plan.value, same = n === cur, notes = [];
    if (!untilTouched) { f.until.value = same ? until0 : shiftUntil(until0, days(cur), days(n)); if (f.until.value !== until0) notes.push(`vigencia: ${fmtDate(until0)} → ${fmtDate(f.until.value)}`); }
    if (f.amount && !amountTouched) { f.amount.value = same ? pay.amount : svc(n)?.price || pay.amount; if (Number(f.amount.value) !== Number(pay.amount)) notes.push(`costo: ${money(pay.amount)} → ${money(f.amount.value)}`); }
    hint.textContent = notes.length ? `Se ajustó según el plan (${notes.join(" · ")}). Puedes cambiarlo antes de guardar.` : "";
  };
  f.onsubmit = async (e) => {
    e.preventDefault();
    const r = readPlan({ plan: f.plan.value, until: f.until.value });
    if (r.error) return toast(r.error, "err");
    const mp = {}, planChanged = r.plan !== cur;
    if (planChanged) { mp.plan = r.plan; mp.service = r.plan; }
    if ((r.until || "") !== until0) mp.paidUntil = r.until ? Timestamp.fromDate(new Date(parseYmd(r.until).setHours(23, 59, 0, 0))) : null;
    let pp = {};
    if (pay) {
      if (readAmount(f.amount.value) === null) return toast("Escribe un costo válido", "err");
      const x = paymentPatch(pay, { ...pay, amount: f.amount.value, concept: r.plan || pay.concept });
      if (x.error) return toast(x.error, "err");
      pp = x.data;
    }
    if (!Object.keys(mp).length && !Object.keys(pp).length) return toast("Sin cambios", "info");
    const btn = $("button.btn-metal", f); setBusy(btn, true, "Guardando…");
    try {
      // Plan y pago se guardan juntos: o cambian los dos o ninguno
      const b = writeBatch(db);
      if (Object.keys(mp).length) b.update(doc(db, "members", m.id), mp);
      if (Object.keys(pp).length) b.update(doc(db, "payments", pay.id), { ...pp, ...editStamp() });
      await b.commit();
      S.members.set(m.id, { ...(S.members.get(m.id) || m), ...mp });
      if (f.tell?.checked && Object.keys(mp).length) notify(m.id, "Tu plan se actualizó", `${r.plan ? `Tu plan es ${r.plan}` : "Tu plan cambió"}${r.until ? `, vigente hasta ${fmtDate(r.until)}` : ""}.`, "pago");
      toast("Plan y costo corregidos"); d.close(); onSaved?.();
      runAutomation(S, { force: true }).catch(() => {}); // renovaciones y vencidos según la fecha corregida
    } catch (err) { setBusy(btn, false); saveErr(err); }
  };
}

/* ---------- helpers de UI admin ---------- */
function kpi(label, value, ic, href = "", delta = null) {
  const tag = href ? "a" : "div";
  return `<${tag} class="kpi reveal" data-tilt="8" ${href ? `href="${href}"` : ""}><div class="kpi-ic">${icon(ic)}</div><small>${esc(label)}</small><b>${esc(value)}</b>
    ${delta !== null ? `<span class="delta ${delta >= 0 ? "up" : "down"}">${delta >= 0 ? "↑" : "↓"} ${Math.abs(delta)}% vs mes anterior</span>` : ""}</${tag}>`;
}
function hbars(items) {
  if (!items.length || !items.some((i) => i.v)) return `<p class="muted">Sin datos</p>`;
  const max = Math.max(...items.map((i) => i.v), 1);
  return `<div class="hbars">${items.map((i, k) => `<div class="hbar"><span>${esc(i.label)}</span><div><i style="--w:${(i.v / max) * 100}%;--d:${k * 60}ms"></i></div><b>${esc(i.fmt ?? i.v)}</b></div>`).join("")}</div>`;
}
function csv(name, head, rows) {
  const q = (v) => `"${String(v ?? "").replace(/"/g, '""')}"`;
  const blob = new Blob(["﻿" + [head, ...rows].map((r) => r.map(q).join(",")).join("\n")], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a"); a.href = URL.createObjectURL(blob); a.download = `${name}.csv`; a.click();
}
