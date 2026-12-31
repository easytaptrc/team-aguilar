// Roles del equipo (admin / coach / asistente) y permisos. Ver docs/DISENO-v2.md §1.
// La seguridad real está en firestore.rules; esto solo decide qué se muestra.
import { auth, db, doc, getDoc, ADMIN_USER, AUTH_DOMAIN } from "./firebase.js";

export const ROLES = { admin: "Director / Admin", coach: "Coach", asistente: "Asistente administrativo" };
const PERMS = {
  admin: ["team", "config", "finance", "reports", "assign", "members.create", "members.delete", "programs", "progress", "checks.review", "tasks.all", "announce", "backups", "billing"],
  coach: ["programs", "progress", "checks.review"],
  asistente: ["finance", "members.create", "tasks.all", "announce"],
};

// Correo interno de socio: ta1001-1@teamaguilar.app
const MEMBER_RX = new RegExp(`^ta\\d+-\\d+@${AUTH_DOMAIN.replace(/\./g, "\\.")}$`, "i");
export const isMemberEmail = (email) => MEMBER_RX.test(email || "");
export const isOwnerEmail = (email) => (email || "").toLowerCase() === `${ADMIN_USER}@${AUTH_DOMAIN}`;
/** Usuario válido para el equipo: letras, números o punto; 3–20; no puede parecer ID de socio */
export const validStaffUser = (u) => /^[a-z0-9.]{3,20}$/.test(u) && !/^ta\d/.test(u);

export const ME = { uid: null, email: "", name: "", role: null, staff: null };

/** Carga el rol del usuario con sesión. null = no es del equipo (o está desactivado). */
export async function loadRole(user = auth.currentUser) {
  Object.assign(ME, { uid: user?.uid || null, email: user?.email || "", name: "", role: null, staff: null });
  if (!user || isMemberEmail(user.email)) return null;
  if (isOwnerEmail(user.email)) { Object.assign(ME, { role: "admin", name: "Director" }); }
  try {
    const s = await getDoc(doc(db, "staff", user.uid));
    if (s.exists()) {
      const d = s.data();
      ME.staff = d; ME.name = d.name || ME.name;
      if (!isOwnerEmail(user.email)) ME.role = d.active === false ? null : (PERMS[d.role] ? d.role : null);
    }
  } catch (e) { console.warn("rol", e.code || e); }
  if (!ME.name) ME.name = (user.email || "").split("@")[0];
  return ME.role;
}

export const can = (perm) => !!ME.role && PERMS[ME.role].includes(perm);
export const roleLabel = (r = ME.role) => ROLES[r] || "";
