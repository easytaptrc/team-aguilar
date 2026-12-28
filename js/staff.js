// Equipo de trabajo (solo admin): alta de coaches, asistentes y admins; rol; activar/desactivar.
// La cuenta se crea en una instancia aparte de Firebase para no cerrar la sesión del director.
import { appOfRole } from "./apps.js";
import { initializeApp, deleteApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import { getAuth, createUserWithEmailAndPassword, signOut as signOutOf } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import { firebaseConfig, db, doc, setDoc, updateDoc, collection, onSnapshot, serverTimestamp, AUTH_DOMAIN, ADMIN_USER, EMULATOR } from "./firebase.js";
import { $, $$, esc, icon, toast, modal, confirmDialog, setBusy, timeAgo, cleanPhone, waLink, CONFIG } from "./ui.js";
import { ME, ROLES, validStaffUser, roleLabel } from "./roles.js";

/** Escucha la lista del equipo (la puede leer cualquier miembro del equipo) */
export function listenStaff(onChange) {
  return onSnapshot(collection(db, "staff"), (s) => onChange(s.docs.map((d) => ({ uid: d.id, ...d.data() })).sort((a, b) => (a.name || "").localeCompare(b.name || ""))),
    (e) => { console.warn("staff", e.code); onChange([]); });
}

export async function equipoSection(el, S) {
  const list = S.staff || [];
  const count = (uid) => [...S.members.values()].filter((m) => m.coachId === uid).length;
  el.innerHTML = `
    <div class="row between wrap gap"><div><h2 class="h2">Equipo</h2><p class="muted small">Cada persona entra en «Acceso coach» con su usuario. Ve solo lo que su rol le permite.</p></div>
      <button class="btn btn-metal" data-new>${icon("plus")} Agregar persona</button></div>
    <div class="grid2 mt">
      <div class="card reveal in"><h3 class="h3">Personas (${list.length + 1})</h3>
        <div class="list">
          <div class="li"><div class="avatar sm">D</div><div class="grow"><b>Director (cuenta principal)</b><small>${esc(roleLabel("admin"))} · usuario «${esc(ADMIN_USER)}»</small></div></div>
          ${list.map((x) => `<div class="li ${x.active === false ? "off" : ""}"><div class="avatar sm">${esc((x.name || "?")[0])}</div>
            <div class="grow"><b>${esc(x.name)}</b><small>${esc(ROLES[x.role] || x.role)} · usuario «${esc(x.user)}»${x.role === "coach" ? ` · ${count(x.uid)} cliente(s)` : ""}${x.active === false ? " · <b>desactivado</b>" : ""}</small></div>
            ${x.phone ? `<a class="icon-btn sm" target="_blank" rel="noopener" href="${waLink(x.phone, `Hola ${(x.name || "").split(" ")[0]}`)}" aria-label="WhatsApp">${icon("whatsapp")}</a>` : ""}
            <button class="icon-btn sm" data-edit="${esc(x.uid)}" aria-label="Editar">${icon("edit")}</button></div>`).join("")}
        </div></div>
      <div class="card reveal in"><h3 class="h3">Qué puede hacer cada rol</h3>
        <ul class="tips">
          <li><b>Director / Admin:</b> todo — equipo, configuración, finanzas, reportes, asignar clientes.</li>
          <li><b>Coach:</b> solo sus clientes asignados: programas de nutrición y entrenamiento, progreso, revisar checks y sus pendientes.</li>
          <li><b>Asistente administrativo:</b> altas de clientes, pagos, vencimientos, renovaciones, clientes en riesgo y pendientes administrativos. No modifica programas.</li>
        </ul>
        <p class="muted small">Las contraseñas las elige cada persona: tú le das una temporal y la cambia en «Cambiar contraseña».</p></div>
    </div>`;
  $("[data-new]", el).onclick = () => staffDialog(null);
  $$("[data-edit]", el).forEach((b) => (b.onclick = () => staffDialog(list.find((x) => x.uid === b.dataset.edit))));
}

function staffDialog(x) {
  const isNew = !x;
  const d = modal(`<h3 class="h3">${isNew ? "Agregar persona al equipo" : "Editar " + esc(x.name)}</h3>
    <form class="form" novalidate>
      <label class="field"><span>Nombre *</span><input class="inp" name="name" maxlength="60" required value="${esc(x?.name || "")}"></label>
      <div class="grid2">
        <label class="field"><span>Rol</span><select class="inp" name="role">${Object.entries(ROLES).map(([k, l]) => `<option value="${k}" ${x?.role === k ? "selected" : ""}>${l}</option>`).join("")}</select></label>
        <label class="field"><span>WhatsApp</span><input class="inp" name="phone" type="tel" value="${esc(x?.phone || "")}" placeholder="10 dígitos"></label>
      </div>
      ${isNew ? `<div class="grid2">
        <label class="field"><span>Usuario para entrar *</span><input class="inp" name="user" autocapitalize="none" placeholder="ej. luis.coach" required></label>
        <label class="field"><span>Contraseña temporal *</span><input class="inp" name="pw" type="text" autocomplete="off" placeholder="mín. 8 caracteres" required></label></div>
        <p class="muted small">Usuario: letras, números o punto (3–20). Entra en «Acceso coach» con ese usuario.</p>`
      : `<label class="check"><input type="checkbox" name="active" ${x.active !== false ? "checked" : ""}><span></span>Cuenta activa (desmarca para quitarle el acceso)</label>`}
      <button class="btn btn-metal w100 lg mt">${icon("check")} ${isNew ? "Crear cuenta" : "Guardar"}</button></form>`);
  const f = $("form", d.el);
  f.onsubmit = async (e) => {
    e.preventDefault();
    const name = f.name.value.trim(), role = f.role.value, phone = cleanPhone(f.phone.value);
    if (name.length < 3) return toast("Escribe el nombre", "err");
    if (phone && phone.length < 10) return toast("WhatsApp inválido (10 dígitos)", "err");
    const btn = $("button.btn-metal", f); setBusy(btn, true, "Guardando…");
    try {
      if (isNew) {
        const user = f.user.value.trim().toLowerCase(), pw = f.pw.value;
        if (!validStaffUser(user)) throw Object.assign(new Error(), { msg: "Usuario inválido: letras, números o punto, 3 a 20, y que no empiece con «ta» y un número" });
        if (pw.length < 8) throw Object.assign(new Error(), { msg: "La contraseña temporal debe tener al menos 8 caracteres" });
        const uid = await createAccount(`${user}@${AUTH_DOMAIN}`, pw);
        await setDoc(doc(db, "staff", uid), { name, user, email: `${user}@${AUTH_DOMAIN}`, role, phone, active: true, createdAt: serverTimestamp(), createdBy: ME.uid });
        d.close();
        shareStaffDialog({ name, user, pw, phone, role });
      } else {
        await updateDoc(doc(db, "staff", x.uid), { name, role, phone, active: f.active.checked, updatedAt: serverTimestamp() });
        toast("Guardado"); d.close();
      }
    } catch (err) {
      console.error(err); setBusy(btn, false);
      toast(err.msg || (err.code === "auth/email-already-in-use" ? "Ese usuario ya existe" : err.code === "permission-denied" ? "Solo el director puede administrar el equipo" : "No se pudo guardar"), "err");
    }
  };
}

/** Crea la cuenta de acceso sin tocar la sesión actual */
async function createAccount(email, pw) {
  const app2 = initializeApp(firebaseConfig, "alta-equipo-" + Date.now());
  try {
    const a2 = getAuth(app2);
    // En pruebas locales con emulador, la instancia aparte también usa el emulador
    if (EMULATOR) { const { connectAuthEmulator } = await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"); connectAuthEmulator(a2, "http://127.0.0.1:9311", { disableWarnings: true }); }
    const cred = await createUserWithEmailAndPassword(a2, email, pw);
    await signOutOf(a2).catch(() => {});
    return cred.user.uid;
  } finally { await deleteApp(app2).catch(() => {}); }
}

function shareStaffDialog({ name, user, pw, phone, role }) {
  const url = location.origin + appOfRole(role).path;
  const msg = `Hola ${name.split(" ")[0]}, ya tienes acceso al panel de ${CONFIG.gymName} como ${ROLES[role]}.\n\nEntra aquí (puedes instalarla como app en tu celular): ${url}\nUsuario: *${user}*\nContraseña temporal: *${pw}*\n\nCámbiala al entrar (Configuración → Cambiar contraseña).`;
  const d = modal(`<div class="center"><div class="check-burst">${icon("check")}</div><h3 class="h3">Cuenta creada</h3>
    <p class="muted">${esc(name)} · ${esc(ROLES[role])}</p>
    <div class="id-card"><small>Usuario</small><b class="mono">${esc(user)}</b><small class="mt-s">Contraseña temporal</small><b class="mono">${esc(pw)}</b></div>
    ${phone ? `<a class="btn btn-metal w100 lg mt" target="_blank" rel="noopener" href="${waLink(phone, msg)}">${icon("whatsapp")} Enviar acceso por WhatsApp</a>` : ""}
    <button class="btn btn-ghost w100 mt-s" data-copy>Copiar mensaje</button></div>`);
  $("[data-copy]", d.el).onclick = () => { navigator.clipboard.writeText(msg); toast("Copiado"); };
}
