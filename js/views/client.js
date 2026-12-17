// 3b. APP DEL CLIENTE (Team) — coaching online
// Pestañas: Inicio · Hoy · Dieta · Rutina · Check. Perfil por el ícono de arriba; Progreso y Ejercicios desde el inicio.
// El canal con el coach es WhatsApp (ya no hay chat ni reservas). Ver docs/DISENO-v2.md §5.
import {
  auth, db, doc, getDoc, getDocs, updateDoc, collection, onSnapshot,
  serverTimestamp, signOut, updatePassword, EmailAuthProvider, reauthenticateWithCredential, runTransaction,
  memberIdFromEmail, registerPush,
} from "../firebase.js";
import {
  CONFIG, $, $$, esc, icon, toast, setBusy, effectiveStatus, listenNotifications, notifPanel, notify, lineChart,
  fmtDate, fmtDateTime, confirmDialog, modal, toDate, cleanPhone, compressImage, enhance,
} from "../ui.js";
import {
  summaryHTML, chartBlockHTML, bindChart, comparisonHTML, historyHTML, beforeAfterHTML, profileFactsHTML, bmi, bmiCategory,
} from "../metrics.js";
import { exportPlan } from "../docs.js";
import { DAYS_ORDER, DAY_LABEL, normalizeDiet, normalizeRoutine, dayKeyOf } from "../plan-model.js";
import { sessionHTML, bindSession, notesHTML, protocolKind, weekStripHTML, bindWeekStrip, musclesHTML, guidesHTML } from "../plan-view.js";
import { mountPdfViewer } from "../pdfplan.js";
import { GROUPS, byGroup, imgOf, groupVideoHTML, bindVideos, exerciseCardHTML, bindExerciseButtons, matchExercise } from "../exercises.js";
import { maybePromptNotifications, enableNotifications } from "../reminders.js";
import { mountMacros, mountHoy, mountHoyCard, parseTargets, planMeals, todayKey } from "../nutrition.js";
import { mountClientChecks, checkStatus, checkStatusChip, coachWaHTML } from "../checks.js";

const TABS = [
  ["inicio", "home", "Inicio"], ["hoy", "check", "Hoy"], ["dieta", "apple", "Dieta"], ["rutina", "dumbbell", "Rutina"], ["check", "camera", "Check"],
];
// Secciones fuera de la barra que iluminan una pestaña
const TAB_OF = { macros: "hoy" };
// Secciones que ya no existen (enlaces o avisos viejos): llevan al inicio
const REMOVED = new Set(["reservar", "reservas", "chat"]);

export async function render(root, r) {
  const id = memberIdFromEmail(auth.currentUser.email);
  const S = { id, member: null, notifs: [], unsubs: [], section: r.section, arg: r.arg, viewUnsub: null };

  root.innerHTML = `
  <div class="client">
    <header class="client-top">
      <div class="hello"><div class="avatar" data-avatar>·</div><div><b data-name>Hola</b><small>${esc(CONFIG.gymName)} · <span class="mono">${esc(id)}</span></small></div></div>
      <div class="row gap-s"><button class="icon-btn" data-bell aria-label="Notificaciones">${icon("bell")}<i class="badge" hidden></i></button>
      <a class="icon-btn" href="#/app/perfil" aria-label="Mi perfil">${icon("user")}</a></div>
    </header>
    <div class="client-body" data-body><div class="center pad"><span class="spinner"></span></div></div>
    <nav class="tabbar">${TABS.map(([k, ic, l]) => `<a href="#/app/${k}" data-tab="${k}">${icon(ic)}<span>${l}</span></a>`).join("")}</nav>
  </div>`;

  $("[data-bell]", root).onclick = () => notifPanel(S.notifs);

  // Socio en tiempo real: si el coach lo da de baja, se cierra sesión
  S.unsubs.push(onSnapshot(doc(db, "members", id), async (snap) => {
    if (!snap.exists() || effectiveStatus(snap.data()) !== "activo" || snap.data().uid !== auth.currentUser?.uid) {
      toast("Tu acceso no está activo. Contacta a tu coach.", "err");
      await signOut(auth); location.hash = "#/team"; return;
    }
    const first = !S.member;
    S.member = { id, ...snap.data() };
    const name = String(S.member.name || "");
    $("[data-name]", root).textContent = `Hola, ${name.split(" ")[0] || ""}`.trim();
    $("[data-avatar]", root).innerHTML = S.member.avatar ? `<img src="${esc(S.member.avatar)}" alt="">` : esc(name[0] || "·");
    if (first) { updateDoc(doc(db, "members", id), { lastSeen: serverTimestamp() }).catch(() => {}); show(S.section, S.arg); }
  }, async (e) => {
    // Sin permiso = el coach eliminó al socio o restableció su acceso
    console.warn(e);
    if (e.code === "permission-denied") { toast("Tu acceso cambió. Vuelve a iniciar sesión o contacta a tu coach.", "err"); await signOut(auth); location.hash = "#/team"; }
  }));

  S.unsubs.push(listenNotifications(id, (list) => {
    S.notifs = list;
    const n = list.filter((x) => !x.read).length;
    const b = $(".badge", root); b.hidden = !n; b.textContent = n > 9 ? "9+" : n;
  }));
  if (window.Capacitor?.isNativePlatform?.() || ("Notification" in window && Notification.permission === "granted")) registerPush(`member:${id}`);
  maybePromptNotifications(`member:${id}`, { delay: 1200, key: "ta_notif_prompted_panel" });

  async function show(section, arg) {
    if (REMOVED.has(section)) { history.replaceState(null, "", "#/app"); section = "inicio"; arg = undefined; }
    S.section = section; S.arg = arg;
    S.viewUnsub?.(); S.viewUnsub = null;
    const tab = TAB_OF[section] || section;
    $$("[data-tab]", root).forEach((a) => a.classList.toggle("on", a.dataset.tab === tab));
    const body = $("[data-body]", root);
    body.classList.remove("view-in"); void body.offsetWidth; body.classList.add("view-in");
    if (!S.member) return;
    const fn = SECTIONS[section] || SECTIONS.inicio;
    await fn(body, S);
    enhance(body);
  }

  return {
    update: (nr) => show(nr.section, nr.arg),
    destroy: () => { S.unsubs.forEach((u) => u?.()); S.viewUnsub?.(); },
  };
}

const back = (title, href = "#/app") => `<div class="sub-head reveal"><a href="${esc(href)}" class="icon-btn" aria-label="Volver">${icon("back")}</a><h2>${esc(title)}</h2><span></span></div>`;
const wa = (S, opts) => coachWaHTML({ ...S.member, id: S.id }, opts);
const spinner = `<div class="center pad"><span class="spinner"></span></div>`;

/** Guarda la función para dejar de escuchar de la sección activa (si ya cambió de sección, la detiene) */
const keepUnsub = (S, section, stop) => { if (S.section !== section) stop?.(); else S.viewUnsub = stop; };

const SECTIONS = {
  async inicio(el, S) {
    const m = S.member;
    const paid = toDate(m.paidUntil);
    const due = paid && !isNaN(paid) ? Math.ceil((paid - Date.now()) / 864e5) : null;
    const ck = checkStatus(m);
    const tiles = [["dieta", "apple", "Mi dieta"], ["rutina", "dumbbell", "Mi rutina"], ["progreso", "chart", "Mi progreso"], ["ejercicios", "grid", "Ejercicios"]];
    el.innerHTML = `
      ${due !== null && due <= 5 ? `<div class="alert ${due < 0 ? "alert-err" : "alert-warn"} reveal">${icon("money")}
        <span>${due < 0 ? `Tu ${esc(m.service || m.plan || "plan")} venció el ${fmtDate(paid)}.` : `Tu ${esc(m.service || m.plan || "plan")} vence en ${due} día${due === 1 ? "" : "s"} (${fmtDate(paid)}).`}</span></div>` : ""}
      <div class="card reveal today-card" data-today>${spinner}</div>
      <a href="#/app/check" class="card link-card ck-home reveal">${icon("camera")}<span class="grow"><b>Próximo check · ${esc(fmtDate(ck.next))}</b><small>${checkStatusChip(ck)}</small></span>
        <span class="btn ${ck.kind === "ok" ? "btn-ghost" : "btn-metal"} sm">${ck.kind === "ok" ? "Ver" : "Enviar"}</span></a>
      <div class="tiles">${tiles.map(([k, ic, l]) => `<a href="#/app/${k}" class="tile reveal"><span class="tile-ic">${icon(ic)}</span><b>${l}</b></a>`).join("")}</div>
      <div class="reveal mb-s">${wa(S, { label: "WhatsApp a mi coach", cls: "btn btn-ghost w100 lg" })}</div>
      <div class="card reveal" data-prog><div class="row between"><h3 class="h3">Mi progreso</h3><a href="#/app/progreso" class="link small">Ver todo</a></div>${spinner}</div>
      <div class="banner reveal"><div><b>Come con estrategia</b><b>Entrena con garra</b></div><img src="assets/tigre.png" class="banner-tiger" alt=""></div>`;
    mountHoyCard($("[data-today]", el), S);
    const prog = await loadProgress(S.id).catch(() => []);
    const box = $("[data-prog]", el); if (!box) return;
    const ws = prog.filter((p) => p.weight);
    const last = ws.at(-1), first = ws[0];
    const imc = bmi(last?.weight, m.height), cat = bmiCategory(imc);
    box.innerHTML = `<div class="row between"><h3 class="h3">Mi progreso</h3><a href="#/app/progreso" class="link small">Ver todo</a></div>
      <div class="row gap kpis wrap"><div><small>Peso actual</small><b>${last ? esc(last.weight) + " kg" : "—"}</b></div>
      <div><small>IMC</small><b>${imc ?? "—"}</b>${imc ? `<span class="chip-mini ${cat.c}">${cat.t}</span>` : ""}</div>
      <div><small>Objetivo</small><b>${m.goalWeight ? esc(m.goalWeight) + " kg" : "—"}</b></div>
      ${last && first && last !== first ? `<div><small>Cambio</small><b>${(last.weight - first.weight > 0 ? "+" : "") + (last.weight - first.weight).toFixed(1)} kg</b></div>` : ""}</div>
      ${lineChart(ws.slice(-10).map((p) => ({ label: fmtDate(p.date).slice(0, 6), v: +p.weight })), { goal: m.goalWeight ? +m.goalWeight : null, unit: " kg" })}`;
  },

  async hoy(el, S) {
    const stop = await mountHoy(el, S, back("Hoy"), S.arg, { waHTML: wa(S, { label: "Pedir mi plan por WhatsApp", text: "¿Me ayudas con mi plan de comidas?" }) });
    keepUnsub(S, "hoy", stop);
  },

  async check(el, S) {
    await mountClientChecks(el, S, back("Mi check"));
  },

  async progreso(el, S) {
    el.innerHTML = `${back("Mi progreso")}<div data-c>${spinner}</div>`;
    const [prog, photos] = await Promise.all([loadProgress(S.id), getDocs(collection(db, "members", S.id, "photos")).catch(() => ({ docs: [] }))]);
    const ph = photos.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.date).localeCompare(String(b.date)));
    const m = S.member;
    const C = $("[data-c]", el); if (!C) return;
    C.innerHTML = `
      <div class="reveal">${summaryHTML(m, prog)}</div>
      <p class="muted small center mt-s reveal">Tu coach registra tu progreso con tus checks. Si notas algún dato incorrecto, avísale por WhatsApp.</p>
      <div class="card mt reveal"><h3 class="h3">Evolución</h3>${chartBlockHTML()}</div>
      <div class="card mt reveal"><h3 class="h3">Inicial vs actual</h3>${comparisonHTML(m, prog)}</div>
      <h3 class="h3 mt reveal">Fotos</h3>
      <div class="reveal">${beforeAfterHTML(ph)}</div>
      <div class="photos reveal">${ph.length ? ph.slice().reverse().map((p) => `<figure class="photo"><img src="${esc(p.data)}" alt="" loading="lazy"><figcaption>${fmtDate(p.date)}${p.label ? " · " + esc(p.label) : ""}</figcaption></figure>`).join("") : `<p class="muted">Tus fotos aparecerán aquí. Envíalas en tu <a class="link" href="#/app/check">check</a>.</p>`}</div>
      <h3 class="h3 mt reveal">Historial</h3>
      <div class="card reveal">${historyHTML(m, prog)}</div>`;
    bindChart(C, m, prog);
    $$(".photo img, .ba img", C).forEach((img) => (img.onclick = () => modal(`<img class="photo-full" src="${esc(img.src)}" alt="">`, { wide: true })));
  },

  async dieta(el, S) {
    el.innerHTML = `${back("Mi nutrición")}<div data-c>${spinner}</div>`;
    const d = (await getDoc(doc(db, "members", S.id, "plan", "diet")).catch(() => null))?.data();
    const C = $("[data-c]", el); if (!C) return;
    const n = normalizeDiet(d), today = dayKeyOf(todayKey());
    const pdf = d?.pdf ? `<div class="card reveal mb-s" data-pdfview></div>` : "";
    if (!n.tabs.length) C.innerHTML = pdf || `<div class="card center reveal"><p class="muted">Tu coach aún no asigna tu nutrición.</p><div class="mt-s">${wa(S, { label: "Escribir a mi coach", text: "¿Me ayudas con mi dieta?" })}</div></div>`;
    else {
      C.innerHTML = `${n.tabs.length > 1 ? `<div data-strip></div>` : ""}<div data-day-body></div>
        ${n.notes.trim() ? `<div class="card reveal mt">${notesHTML("Indicaciones generales", n.notes)}</div>` : ""}
        <div class="btn-row mt reveal"><button class="btn btn-ghost" data-pdf>${icon("download")} Descargar PDF</button><button class="btn btn-ghost" data-xlsx>${icon("download")} Excel</button></div>
        <p class="muted small center mt">Actualizado ${fmtDateTime(d.updatedAt)}</p>${pdf}`;
      const pick = (k) => {
        const strip = $("[data-strip]", C); if (strip) { strip.innerHTML = weekStripHTML(n, k, today); bindWeekStrip(strip, pick); }
        const t = n.tabs.find((x) => x.id === n.week[k]), box = $("[data-day-body]", C);
        if (!t) { box.innerHTML = `<div class="card center"><b>${DAY_LABEL[k]}</b><p class="muted mt-s">Tu coach no asignó nutrición para este día.</p></div>`; return; }
        const tg = parseTargets(t), meals = planMeals(t), kind = protocolKind(t);
        box.innerHTML = `${n.tabs.length > 1 ? `<div class="pv-title"><small>${DAY_LABEL[k]}${k === today ? " · hoy" : ""}${kind ? ` · ${esc(kind)}` : ""}</small><h3 class="h3">${esc(t.name)}</h3></div>` : ""}
          ${tg ? `<div class="targets"><div class="tg k"><b>${tg.kcal.toLocaleString("es-MX")}</b><small>kcal</small></div>${[["p", "Proteína", "g"], ["c", "Carbs", "g"], ["f", "Grasa", "g"], ["water", "Agua", "L"]].map(([x, l, u]) => (tg[x] ? `<div class="tg ${x[0]}"><b>${tg[x]} ${u}</b><small>${l}</small></div>` : "")).join("")}</div>`
            : t.calories || t.macros ? `<div class="stats3">${t.calories ? `<div class="stat"><small>Calorías</small><b>${esc(t.calories)}</b></div>` : ""}${t.macros ? `<div class="stat wide"><small>Macros</small><b>${esc(t.macros)}</b></div>` : ""}</div>` : ""}
          ${k === today && meals.length ? `<a href="#/app/hoy" class="card link-card accent">${icon("check")}<span class="grow"><b>Marca tus comidas de hoy</b><small>Lleva tu cumplimiento del día y de la semana</small></span>${icon("chevron")}</a>` : ""}
          <div class="stack">${meals.map((m) => `<div class="card meal"><div class="meal-ic">${icon("apple")}</div><div class="grow"><h4>${esc(m.name)}</h4><p class="pre">${esc(m.text)}</p></div></div>`).join("")}
          ${t.notes.trim() ? `<div class="card">${notesHTML("Indicaciones de tu coach", t.notes)}</div>` : ""}</div>`;
      };
      pick(DAYS_ORDER.includes(S.arg) ? S.arg : today);
      $("[data-pdf]", C).onclick = () => exportPlan("pdf", "diet", d, S.member);
      $("[data-xlsx]", C).onclick = () => exportPlan("xlsx", "diet", d, S.member);
    }
    if (d?.pdf) mountPdfViewer($("[data-pdfview]", C), { memberId: S.id, kind: "diet", meta: d.pdf, title: "dieta" });
  },

  async rutina(el, S) {
    el.innerHTML = `${back("Mi entrenamiento")}<div data-c>${spinner}</div>`;
    const d = (await getDoc(doc(db, "members", S.id, "plan", "routine")).catch(() => null))?.data();
    const C = $("[data-c]", el); if (!C) return;
    const n = normalizeRoutine(d), today = dayKeyOf(todayKey());
    const pdf = d?.pdf ? `<div class="card reveal mt" data-pdfview></div>` : "";
    if (!n.tabs.length) C.innerHTML = pdf || `<div class="card center reveal"><p class="muted">Tu coach aún no asigna tu entrenamiento.</p><div class="mt-s">${wa(S, { label: "Escribir a mi coach", text: "¿Me ayudas con mi rutina?" })}</div></div>`;
    else {
      C.innerHTML = `${n.name.trim() ? `<p class="pv-proto center mb-s">${esc(n.name)}</p>` : ""}<div data-strip></div><div class="card" data-day-body></div>
        ${guidesHTML(n) ? `<div class="card reveal mt"><h3 class="h3">Indicaciones del programa</h3>${guidesHTML(n)}</div>` : ""}
        <a href="#/app/ejercicios" class="card link-card reveal mt">${icon("grid")}<span class="grow"><b>Biblioteca de ejercicios</b><small>Cómo se hace cada ejercicio</small></span>${icon("chevron")}</a>
        <div class="btn-row mt reveal"><button class="btn btn-ghost" data-pdf>${icon("download")} Descargar PDF</button><button class="btn btn-ghost" data-xlsx>${icon("download")} Excel</button></div>${pdf}`;
      const pick = (k) => {
        const strip = $("[data-strip]", C); strip.innerHTML = weekStripHTML(n, k, today); bindWeekStrip(strip, pick);
        const s = n.tabs.find((x) => x.id === n.week[k]), box = $("[data-day-body]", C);
        box.innerHTML = `<div class="pv-title"><small>${DAY_LABEL[k]}${k === today ? " · hoy" : ""}</small>${s ? `<h3 class="h3">${esc(s.name)}</h3>${musclesHTML(s)}` : ""}</div>${sessionHTML(s)}`;
        bindSession(box, k === today ? S.id : "", todayKey());
      };
      pick(DAYS_ORDER.includes(S.arg) ? S.arg : today);
      $("[data-pdf]", C).onclick = () => exportPlan("pdf", "routine", d, S.member);
      $("[data-xlsx]", C).onclick = () => exportPlan("xlsx", "routine", d, S.member);
    }
    if (d?.pdf) mountPdfViewer($("[data-pdfview]", C), { memberId: S.id, kind: "routine", meta: d.pdf, title: "rutina" });
  },

  // Secundario: contador de macros («¿Comiste algo fuera del plan?»). #/app/macros/AAAA-MM-DD abre ese día.
  async macros(el, S) {
    const day = /^\d{4}-\d{2}-\d{2}$/.test(S.arg || "") ? S.arg : "";
    const stop = await mountMacros(el, S, back("Fuera del plan", `#/app/hoy${day ? "/" + day : ""}`), S.arg);
    keepUnsub(S, "macros", stop);
  },

  async ejercicios(el, S) {
    const g = GROUPS.find((x) => x.id === S.arg);
    if (!g) {
      el.innerHTML = `${back("Ejercicios")}<p class="muted small center reveal mb-s">Elige un grupo muscular para ver cómo se hace cada ejercicio.</p>
        <div class="ex-groups">${GROUPS.map((x, i) => `<a class="ex-group reveal" style="--i:${i}" href="#/app/ejercicios/${x.id}"><img src="${imgOf(byGroup(x.id)[0])}" alt="" loading="lazy"><span><b>${esc(x.name)}</b><small>${byGroup(x.id).length} ejercicios</small></span></a>`).join("")}</div>`;
      return;
    }
    el.innerHTML = `<div class="sub-head reveal"><a href="#/app/ejercicios" class="icon-btn" aria-label="Volver">${icon("back")}</a><h2>Ejercicios</h2><span></span></div>
      <div class="seg scroll reveal">${GROUPS.map((x) => `<a href="#/app/ejercicios/${x.id}" class="seg-link ${x.id === g.id ? "on" : ""}">${esc(x.name)}</a>`).join("")}</div>
      <div class="reveal">${groupVideoHTML(g.id)}</div>
      <div class="ex-grid">${byGroup(g.id).map(exerciseCardHTML).join("")}</div>`;
    bindVideos(el);
    bindExerciseButtons(el);
  },

  async perfil(el, S) {
    const m = S.member;
    const ck = checkStatus(m);
    el.innerHTML = `${back("Mi perfil")}
      <div class="card reveal profile">
        <label class="avatar-edit" title="Cambiar foto"><div class="avatar xl">${m.avatar ? `<img src="${esc(m.avatar)}" alt="">` : esc(String(m.name || "·")[0])}</div>
          <span class="avatar-cam">${icon("camera")}</span><input type="file" accept="image/*" data-av hidden></label>
        <h3>${esc(m.name)}</h3><p class="muted mono">${esc(S.id)}</p>
        <div class="kv"><span>Servicio</span><b>${esc(m.service || m.plan || "—")}</b></div>
        <div class="kv"><span>Vigencia</span><b>${m.paidUntil ? fmtDate(m.paidUntil) : "—"}</b></div>
        ${m.coachName ? `<div class="kv"><span>Mi coach</span><b>${esc(m.coachName)}</b></div>` : ""}
        <div class="kv"><span>Próximo check</span><b>${esc(fmtDate(ck.next))}</b></div>
        <div class="kv"><span>Miembro desde</span><b>${fmtDate(m.createdAt)}</b></div></div>
      <div class="reveal mt">${wa(S, { label: "WhatsApp a mi coach", cls: "btn btn-metal w100" })}</div>
      <form class="card form reveal mt" data-pf novalidate><h3 class="h3">Mis datos de contacto</h3>
        <label class="field"><span>Correo electrónico</span><div class="input">${icon("send")}<input name="email" type="email" inputmode="email" value="${esc(m.email || "")}" placeholder="tucorreo@ejemplo.com"></div></label>
        <label class="field"><span>Celular (WhatsApp) *</span><div class="input">${icon("phone")}<input name="phone" type="tel" inputmode="tel" value="${esc(m.phone || "")}"></div></label>
        <label class="field"><span>Contacto de emergencia</span><div class="input">${icon("user")}<input name="emergencyName" value="${esc(m.emergencyName || "")}" placeholder="Nombre"></div></label>
        <label class="field"><span>Teléfono de emergencia</span><div class="input">${icon("phone")}<input name="emergencyPhone" type="tel" inputmode="tel" value="${esc(m.emergencyPhone || "")}"></div></label>
        <button type="submit" class="btn btn-metal w100" data-submit>${icon("check")} Guardar cambios</button></form>
      <div class="card reveal mt"><h3 class="h3">Mi ficha</h3>${profileFactsHTML(m)}<p class="muted small mt-s">Tu ficha, medidas y progreso solo los modifica tu coach. Si algo cambió, avísale por WhatsApp.</p></div>
      <div class="card reveal stack mt">
        <button class="btn btn-ghost w100" data-notif>${icon("bell")} Activar notificaciones</button>
        <button class="btn btn-ghost w100" data-pw>${icon("lock")} Cambiar contraseña</button>
        <button class="btn btn-ghost w100 install-only" onclick="installApp()">${icon("download")} Instalar app</button>
        <button class="btn btn-ghost danger w100" data-out>${icon("logout")} Cerrar sesión</button></div>
      <p class="center small mt reveal"><a class="link" href="privacidad.html" target="_blank" rel="noopener">Aviso de privacidad</a> · <button type="button" class="btn-text danger small" data-del>Eliminar mi cuenta</button></p>`;
    // Lo único que el socio puede modificar: foto de perfil y datos de contacto
    $("[data-av]", el).onchange = async (e) => {
      const file = e.target.files[0]; if (!file) return;
      try {
        await updateDoc(doc(db, "members", S.id), { avatar: await compressImage(file, 240, 0.8), profileUpdatedAt: serverTimestamp() });
        toast("Foto actualizada");
      } catch (err) { console.error(err); toast("No se pudo subir la foto", "err"); }
    };
    const f = $("[data-pf]", el);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const email = f.email.value.trim().toLowerCase();
      const phone = cleanPhone(f.phone.value), emergencyPhone = cleanPhone(f.emergencyPhone.value);
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return toast("Correo inválido", "err");
      if (phone.length < 10 || phone.length > 15) return toast("Celular inválido (10 dígitos)", "err");
      if (emergencyPhone && emergencyPhone.length < 10) return toast("Teléfono de emergencia inválido", "err");
      const btn = $("[data-submit]", f); setBusy(btn, true, "Guardando…");
      try {
        await updateDoc(doc(db, "members", S.id), { email, phone, emergencyName: f.emergencyName.value.trim().slice(0, 79), emergencyPhone, profileUpdatedAt: serverTimestamp() });
        notify("admin", "Perfil actualizado", `${m.name} actualizó sus datos de contacto`, "team");
        toast("Datos guardados");
      } catch (err) { console.error(err); toast("No se pudo guardar", "err"); }
      setBusy(btn, false);
    };
    $("[data-out]", el).onclick = async () => { await signOut(auth); location.hash = "#/"; };
    // Requisito de App Store / Google Play: el socio puede pedir que se borre su cuenta y sus datos
    $("[data-del]", el).onclick = async () => {
      if (!(await confirmDialog("¿Eliminar tu cuenta y tus datos (rutina, dieta, progreso, checks y fotos)? Tu coach la eliminará en un máximo de 7 días y se cerrará tu sesión.", "Sí, eliminar"))) return;
      try {
        await notify("admin", "Solicitud de eliminación de cuenta", `${S.member.name} (${S.id}) pidió eliminar su cuenta y sus datos desde la app. Elimínalo en Clientes antes de 7 días.`, "team");
        toast("Solicitud enviada. Tu coach eliminará tu cuenta.");
        await signOut(auth); location.hash = "#/";
      } catch (err) { console.error(err); toast("No se pudo enviar. Escríbele a tu coach.", "err"); }
    };
    $("[data-notif]", el).onclick = async () => {
      if (!("Notification" in window)) return toast("Tu navegador no soporta notificaciones", "err");
      await Notification.requestPermission();
      await enableNotifications(`member:${S.id}`);
    };
    $("[data-pw]", el).onclick = () => changePasswordDialog();
  },
};

export async function loadProgress(id) {
  const s = await getDocs(collection(db, "members", id, "progress"));
  return s.docs.map((d) => ({ id: d.id, ...d.data() })).sort((a, b) => String(a.date).localeCompare(String(b.date)));
}

// Compatibilidad: el panel aún puede cancelar reservas viejas (los clientes ya no reservan).
// Se calcula aquí el id del cupo para no depender de views/reserva.js.
const slotIdOf = (date, cls, time) => `${date}__${encodeURIComponent(cls)}__${String(time).replace(":", "")}`;
export async function cancelReservation(r) {
  await runTransaction(db, async (tx) => {
    // Se relee la reserva: si ya estaba cancelada (por el coach u otra pestaña) no se libera el lugar dos veces
    const rRef = doc(db, "reservations", r.id || r.code);
    const cur = await tx.get(rRef);
    if (!cur.exists() || cur.data().status === "cancelada") return;
    const sRef = doc(db, "slots", slotIdOf(r.date, r.className, r.time));
    const s = await tx.get(sRef);
    const used = (s.exists() && s.data().n) || 0;
    if (used > 0) tx.update(sRef, { n: used - 1, ref: rRef.id });
    tx.update(rRef, { status: "cancelada", cancelledAt: serverTimestamp() });
  });
}

export function changePasswordDialog() {
  const m = modal(`<h3 class="h3">Cambiar contraseña</h3>
    <form class="form stack" novalidate>
      <label class="field"><span>Contraseña actual</span><div class="input">${icon("lock")}<input name="a" type="password" autocomplete="current-password"></div></label>
      <label class="field"><span>Nueva contraseña</span><div class="input">${icon("lock")}<input name="b" type="password" autocomplete="new-password"></div></label>
      <label class="field"><span>Confirmar nueva</span><div class="input">${icon("lock")}<input name="c" type="password" autocomplete="new-password"></div></label>
      <button class="btn btn-metal w100">Guardar</button></form>`);
  const f = $("form", m.el);
  f.onsubmit = async (e) => {
    e.preventDefault();
    if (f.b.value.length < 6) return toast("Mínimo 6 caracteres", "err");
    if (f.b.value !== f.c.value) return toast("Las contraseñas no coinciden", "err");
    const btn = $("button", f); setBusy(btn, true);
    try {
      await reauthenticateWithCredential(auth.currentUser, EmailAuthProvider.credential(auth.currentUser.email, f.a.value));
      await updatePassword(auth.currentUser, f.b.value);
      toast("Contraseña actualizada"); m.close();
    } catch (err) { setBusy(btn, false); toast(err.code?.includes("credential") ? "Contraseña actual incorrecta" : "No se pudo cambiar", "err"); }
  };
}
