// Pruebas de las reglas de Firestore contra el emulador (127.0.0.1:8180).
// Uso: en la carpeta del proyecto → npx firebase-tools@13 emulators:start --only auth,firestore --project ssas-pos  ·  luego en pruebas → node reglas.test.mjs
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, query, where, serverTimestamp, Timestamp, increment, writeBatch, deleteField } from "firebase/firestore";
import fs from "fs";

const env = await initializeTestEnvironment({
  projectId: "rules-audit",
  firestore: { rules: fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8180 },
});
await env.clearFirestore();
const results = []; let fail = 0;
async function t(name, p) { try { await p; results.push("ok   " + name); } catch (e) { fail++; results.push("FAIL " + name + " → " + (e.message || e).split("\n")[0]); } }
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore()));
const ctx = (uid, email) => env.authenticatedContext(uid, { email }).firestore();

// ---- Usuarios ----
const admin = ctx("owneruid", "aguilar@teamaguilar.app");          // dueño (siempre admin, sin documento en staff)
const adminS = ctx("adminuid", "director2@teamaguilar.app");      // admin por staff
const coachA = ctx("coachAuid", "coacha@teamaguilar.app");
const coachB = ctx("coachBuid", "coachb@teamaguilar.app");
const asis = ctx("asisuid", "asistente@teamaguilar.app");
const inact = ctx("inactuid", "exadmin@teamaguilar.app");         // staff admin desactivado
const extra = ctx("extrauid", "cualquiera@teamaguilar.app");      // cuenta con sesión sin staff
const ana = ctx("anauid", "ta1001-1@teamaguilar.app");            // socia de coachA
const beto = ctx("betouid", "ta1002-1@teamaguilar.app");          // socio de coachB
const nuevo = ctx("nuevouid", "ta1003-1@teamaguilar.app");
const anon = env.unauthenticatedContext().firestore();
const R = (code, extra = {}) => ({ code, name: "Luis Pérez", phone: "5512345678", date: "2026-12-05", time: "10:00", className: "Funcional", type: "nueva", memberId: null, status: "pendiente", ...extra });
const IMG = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
const CHECK = (extra = {}) => ({ date: "2026-12-10", weight: 70.5, waist: 80, hip: 95, adhDiet: 8, adhTrain: 9, energy: 7, sleep: 7.5, hunger: 4, comment: "Bien la semana", photos: [{ label: "Frente", data: IMG }], status: "enviado", createdAt: serverTimestamp(), ...extra });
const TASK = (extra = {}) => ({ type: "manual", title: "Llamar", memberId: "TA1001", memberName: "Ana", coachId: "coachAuid", assignedTo: "coachAuid", assignedRole: "coach", due: "2026-12-15", status: "pendiente", auto: false, createdAt: serverTimestamp(), ...extra });

await seed(async (d) => {
  const S = (role, active = true) => ({ name: role, role, active, createdAt: Timestamp.now() });
  await setDoc(doc(d, "staff/adminuid"), S("admin"));
  await setDoc(doc(d, "staff/coachAuid"), S("coach"));
  await setDoc(doc(d, "staff/coachBuid"), S("coach"));
  await setDoc(doc(d, "staff/asisuid"), S("asistente"));
  await setDoc(doc(d, "staff/inactuid"), S("admin", false));
  await setDoc(doc(d, "logins/TA1001"), { v: 1, claimed: true, status: "activo" });
  await setDoc(doc(d, "logins/TA1002"), { v: 1, claimed: true, status: "activo" });
  await setDoc(doc(d, "logins/TA1003"), { v: 1, claimed: false, status: "activo" });
  await setDoc(doc(d, "members/TA1001"), { name: "Ana", uid: "anauid", status: "activo", coachId: "coachAuid", coachName: "Coach A", plan: "Mensual", paidUntil: Timestamp.now() });
  await setDoc(doc(d, "members/TA1002"), { name: "Beto", uid: "betouid", status: "activo", coachId: "coachBuid", coachName: "Coach B", plan: "Mensual" });
  await setDoc(doc(d, "members/TA1003"), { name: "Nuevo", uid: null, status: "activo" });
  await setDoc(doc(d, "activations/TA1003"), { code: "ABCD2345" });
  await setDoc(doc(d, "members/TA1001/plan/routine"), { days: { lunes: "Sentadilla" } });
  await setDoc(doc(d, "members/TA1002/plan/routine"), { days: { lunes: "Press" } });
  await setDoc(doc(d, "members/TA1001/checkins/X"), { at: 1 });
  await setDoc(doc(d, "members/TA1002/checks/CB"), { date: "2026-12-09", status: "enviado" });
  await setDoc(doc(d, "reservations/TA-RRRR01"), R("TA-RRRR01", { type: "team", memberId: "TA1001", status: "confirmada" }));
  await setDoc(doc(d, "reservations/TA-RRRR02"), R("TA-RRRR02"));
  await setDoc(doc(d, "slots/S1"), { date: "2026-12-05", key: "Funcional__10:00", n: 1, ref: "TA-RRRR02" });
  await setDoc(doc(d, "chats/TA1001"), { memberId: "TA1001", name: "Ana", lastMsg: "hola" });
  await setDoc(doc(d, "chats/TA1001/messages/M1"), { from: "member", text: "hola" });
  await setDoc(doc(d, "notifications/N1"), { to: "TA1001", title: "x", body: "y", read: false });
  await setDoc(doc(d, "notifications/N2"), { to: "admin", title: "x", body: "y", read: false });
  await setDoc(doc(d, "private/wallet"), { key: "secreto" });
  await setDoc(doc(d, "config/app"), { gymName: "TS" });
  await setDoc(doc(d, "payments/P1"), { memberId: "TA1001", amount: 500 });
  await setDoc(doc(d, "stats/2026-11"), { month: "2026-11", active: 1 });
  await setDoc(doc(d, "templates/T1"), { kind: "diet", name: "Base", data: {} });
  await setDoc(doc(d, "tasks/T1"), TASK({ createdAt: Timestamp.now() }));                                                            // de coachA (asignada a él)
  await setDoc(doc(d, "tasks/T2"), TASK({ memberId: "TA1002", memberName: "Beto", coachId: "coachBuid", assignedTo: "coachBuid", createdAt: Timestamp.now() }));
  await setDoc(doc(d, "tasks/T3"), TASK({ type: "renewal", memberId: "TA1002", coachId: "coachBuid", assignedTo: "asisuid", assignedRole: "asistente", createdAt: Timestamp.now() }));
  await setDoc(doc(d, "tasks/T4"), TASK({ type: "renewal", assignedTo: "asisuid", assignedRole: "asistente", createdAt: Timestamp.now() })); // cliente de coachA, asignada a asistente
  await setDoc(doc(d, "tasks/T5"), TASK({ memberId: null, coachId: null, assignedTo: "inactuid", assignedRole: "admin", createdAt: Timestamp.now() }));
});

// ---- Configuración / privados ----
await t("público lee config", assertSucceeds(getDoc(doc(anon, "config/app"))));
await t("socio NO escribe config", assertFails(setDoc(doc(ana, "config/app"), { gymName: "hack" })));
await t("admin (staff) escribe config", assertSucceeds(setDoc(doc(adminS, "config/app"), { gymName: "TA" })));
await t("coach NO escribe config", assertFails(setDoc(doc(coachA, "config/app"), { gymName: "x" })));
await t("asistente NO escribe config", assertFails(setDoc(doc(asis, "config/app"), { gymName: "x" })));
await t("socio NO lee private", assertFails(getDoc(doc(ana, "private/wallet"))));
await t("asistente NO lee private", assertFails(getDoc(doc(asis, "private/wallet"))));
await t("admin (staff) lee private", assertSucceeds(getDoc(doc(adminS, "private/wallet"))));
await t("socio NO se hace admin (admins)", assertFails(setDoc(doc(ana, "admins/anauid"), { x: 1 })));
await t("ATAQUE: leer códigos de activación", assertFails(getDoc(doc(nuevo, "activations/TA1003"))));
await t("coach NO lee códigos de activación", assertFails(getDoc(doc(coachA, "activations/TA1003"))));
await t("asistente lee códigos de activación", assertSucceeds(getDoc(doc(asis, "activations/TA1003"))));

// ---- Equipo (staff) ----
await t("coach lista el equipo", assertSucceeds(getDocs(collection(coachA, "staff"))));
await t("socio NO lee el equipo", assertFails(getDocs(collection(ana, "staff"))));
await t("cuenta sin staff NO lee el equipo", assertFails(getDocs(collection(extra, "staff"))));
await t("staff inactivo NO lista el equipo", assertFails(getDocs(collection(inact, "staff"))));
await t("staff inactivo lee su propio documento", assertSucceeds(getDoc(doc(inact, "staff/inactuid"))));
await t("ATAQUE: socio se da de alta como staff", assertFails(setDoc(doc(ana, "staff/anauid"), { role: "admin", active: true })));
await t("ATAQUE: cuenta sin staff se da de alta", assertFails(setDoc(doc(extra, "staff/extrauid"), { role: "admin", active: true })));
await t("ATAQUE: coach se sube a admin", assertFails(updateDoc(doc(coachA, "staff/coachAuid"), { role: "admin" })));
await t("ATAQUE: staff inactivo se reactiva", assertFails(updateDoc(doc(inact, "staff/inactuid"), { active: true })));
await t("asistente NO da de alta equipo", assertFails(setDoc(doc(asis, "staff/nuevo1"), { role: "coach", active: true })));
await t("admin (staff) da de alta un coach", assertSucceeds(setDoc(doc(adminS, "staff/coachCuid"), { name: "C", role: "coach", active: true })));
await t("dueño desactiva un coach", assertSucceeds(updateDoc(doc(admin, "staff/coachCuid"), { active: false })));

// ---- Estadísticas / pagos / oficina ----
await t("asistente lee stats", assertSucceeds(getDoc(doc(asis, "stats/2026-11"))));
await t("coach NO lee stats", assertFails(getDoc(doc(coachA, "stats/2026-11"))));
await t("coach escribe stats (barrido)", assertSucceeds(setDoc(doc(coachA, "stats/2026-12"), { month: "2026-12", active: 2 })));
await t("socio NO escribe stats", assertFails(setDoc(doc(ana, "stats/2026-12"), { month: "2026-12" })));
await t("staff inactivo NO escribe stats", assertFails(setDoc(doc(inact, "stats/2026-12"), { month: "2026-12" })));
await t("asistente registra pago", assertSucceeds(addDoc(collection(asis, "payments"), { memberId: "TA1001", amount: 500, kind: "renovacion", createdAt: serverTimestamp() })));
await t("asistente lee pagos", assertSucceeds(getDocs(collection(asis, "payments"))));
await t("coach NO registra pago", assertFails(addDoc(collection(coachA, "payments"), { memberId: "TA1001", amount: 1 })));
await t("asistente corrige un pago", assertSucceeds(updateDoc(doc(asis, "payments/P1"), { amount: 450, prev: { amount: 500 } })));
await t("coach NO corrige pagos", assertFails(updateDoc(doc(coachA, "payments/P1"), { amount: 1 })));
await t("coach NO elimina pagos", assertFails(deleteDoc(doc(coachA, "payments/P1"))));
await t("director NO lee ni cambia los datos del cobro del sistema", assertFails(getDoc(doc(admin, "cobro/real"))));
await t("director NO escribe los datos del cobro del sistema", assertFails(setDoc(doc(admin, "cobro/real"), { customerId: "x" })));
await t("coach NO lee pagos", assertFails(getDocs(collection(coachA, "payments"))));
await t("staff inactivo NO lee pagos", assertFails(getDocs(collection(inact, "payments"))));
await t("asistente usa contador de IDs", assertSucceeds(setDoc(doc(asis, "counters/members"), { next: 1005 })));
await t("coach NO usa contador de IDs", assertFails(setDoc(doc(coachA, "counters/members"), { next: 1 })));
await t("asistente publica aviso", assertSucceeds(addDoc(collection(asis, "announcements"), { title: "x", body: "y", at: serverTimestamp() })));
await t("coach NO publica aviso", assertFails(addDoc(collection(coachA, "announcements"), { title: "x" })));
await t("asistente escribe login", assertSucceeds(setDoc(doc(asis, "logins/TA1002"), { status: "activo" }, { merge: true })));
await t("coach NO escribe login", assertFails(setDoc(doc(coachA, "logins/TA1002"), { status: "bloqueado" }, { merge: true })));

// ---- Plantillas / catálogo ----
await t("coach crea plantilla", assertSucceeds(addDoc(collection(coachA, "templates"), { kind: "diet", name: "Volumen", data: {}, at: serverTimestamp() })));
await t("asistente lee plantillas", assertSucceeds(getDocs(collection(asis, "templates"))));
await t("asistente NO crea plantilla", assertFails(addDoc(collection(asis, "templates"), { kind: "diet", name: "x" })));
await t("socio NO lee plantillas", assertFails(getDocs(collection(ana, "templates"))));
await t("staff inactivo NO lee plantillas", assertFails(getDocs(collection(inact, "templates"))));
await t("coach agrega al catálogo", assertSucceeds(setDoc(doc(coachA, "foods/F2"), { name: "Arroz", kcal: 130 })));
await t("asistente NO edita el catálogo", assertFails(setDoc(doc(asis, "foods/F3"), { name: "x", kcal: 1 })));

// ---- Activación ----
await t("ATAQUE: reclamar ID sin código", assertFails(updateDoc(doc(nuevo, "members/TA1003"), { uid: "nuevouid", activatedAt: serverTimestamp() })));
await t("ATAQUE: reclamar ID con código falso", assertFails(updateDoc(doc(nuevo, "members/TA1003"), { uid: "nuevouid", activatedAt: serverTimestamp(), act: "ZZZZ9999" })));
await t("ATAQUE: marcar login sin ficha ligada", assertFails(updateDoc(doc(nuevo, "logins/TA1003"), { claimed: true })));
await t("socio activa con su código", assertSucceeds(updateDoc(doc(nuevo, "members/TA1003"), { uid: "nuevouid", activatedAt: serverTimestamp(), act: "ABCD2345" })));
await t("socio marca su login después de ligar", assertSucceeds(updateDoc(doc(nuevo, "logins/TA1003"), { claimed: true })));

// ---- Socios ----
await t("socio lee su ficha", assertSucceeds(getDoc(doc(ana, "members/TA1001"))));
await t("socio NO lee ficha ajena", assertFails(getDoc(doc(ana, "members/TA1002"))));
await t("socio NO lista socios", assertFails(getDocs(collection(ana, "members"))));
await t("socio actualiza su contacto", assertSucceeds(updateDoc(doc(ana, "members/TA1001"), { phone: "5598765432" })));
await t("socio NO extiende su vigencia", assertFails(updateDoc(doc(ana, "members/TA1001"), { paidUntil: Timestamp.now() })));
await t("socio NO cambia de coach", assertFails(updateDoc(doc(ana, "members/TA1001"), { coachId: "coachBuid" })));
await t("socio marca su último check", assertSucceeds(updateDoc(doc(ana, "members/TA1001"), { lastCheckAt: serverTimestamp() })));
await t("ATAQUE: lastCheckAt que no es fecha", assertFails(updateDoc(doc(ana, "members/TA1001"), { lastCheckAt: "mañana" })));
await t("ATAQUE: socio pone su último check en el futuro (se salta los checks)", assertFails(updateDoc(doc(ana, "members/TA1001"), { lastCheckAt: Timestamp.fromDate(new Date("2099-01-01")) })));
await t("ATAQUE: socio pone su último check en el pasado", assertFails(updateDoc(doc(ana, "members/TA1001"), { lastCheckAt: Timestamp.fromDate(new Date("2020-01-01")) })));
await t("ATAQUE XSS: avatar con HTML", assertFails(updateDoc(doc(ana, "members/TA1001"), { avatar: 'x" onerror="alert(1)' })));
await t("avatar válido", assertSucceeds(updateDoc(doc(ana, "members/TA1001"), { avatar: IMG })));
await t("coach lee ficha de su cliente", assertSucceeds(getDoc(doc(coachA, "members/TA1001"))));
await t("coach NO lee ficha de cliente ajeno", assertFails(getDoc(doc(coachA, "members/TA1002"))));
await t("coach lista sus clientes (where coachId)", (async () => { const s = await assertSucceeds(getDocs(query(collection(coachA, "members"), where("coachId", "==", "coachAuid")))); if (s.size !== 1) throw new Error("esperaba 1, hubo " + s.size); })());
await t("coach NO lista todos los socios", assertFails(getDocs(collection(coachA, "members"))));
await t("coach NO lista clientes de otro coach", assertFails(getDocs(query(collection(coachB, "members"), where("coachId", "==", "coachAuid")))));
await t("asistente lista todos los socios", assertSucceeds(getDocs(collection(asis, "members"))));
await t("staff inactivo NO lee socios", assertFails(getDoc(doc(inact, "members/TA1001"))));
await t("staff inactivo NO lista socios", assertFails(getDocs(collection(inact, "members"))));
await t("cuenta sin staff NO lee socios", assertFails(getDoc(doc(extra, "members/TA1001"))));
await t("coach edita ficha clínica de su cliente", assertSucceeds(updateDoc(doc(coachA, "members/TA1001"), { injuries: "Rodilla", lastCheckReviewedAt: serverTimestamp() })));
await t("ATAQUE: coach se reasigna cliente ajeno", assertFails(updateDoc(doc(coachA, "members/TA1002"), { coachId: "coachAuid" })));
await t("ATAQUE: coach cambia coachId de su cliente", assertFails(updateDoc(doc(coachA, "members/TA1001"), { coachId: "coachBuid" })));
await t("ATAQUE: coach extiende vigencia", assertFails(updateDoc(doc(coachA, "members/TA1001"), { paidUntil: Timestamp.now() })));
await t("ATAQUE: coach cambia plan/estado", assertFails(updateDoc(doc(coachA, "members/TA1001"), { plan: "Anual", status: "inactivo" })));
await t("ATAQUE: coach cambia la cuenta (uid)", assertFails(updateDoc(doc(coachA, "members/TA1001"), { uid: null })));
// Calendario de checks por cliente (fecha del próximo check y frecuencia)
await t("coach reprograma el próximo check de su cliente", assertSucceeds(updateDoc(doc(coachA, "members/TA1001"), { nextCheckOn: "2026-12-28", nextCheckBase: 0, checkEvery: 14 })));
await t("coach vuelve a la fecha automática", assertSucceeds(updateDoc(doc(coachA, "members/TA1001"), { nextCheckOn: deleteField(), nextCheckBase: deleteField() })));
await t("coach deja la frecuencia general", assertSucceeds(updateDoc(doc(coachA, "members/TA1001"), { checkEvery: null })));
await t("ATAQUE: coach programa checks de cliente ajeno", assertFails(updateDoc(doc(coachA, "members/TA1002"), { nextCheckOn: "2026-12-28", nextCheckBase: 0 })));
await t("ATAQUE: fecha de check con formato inválido", assertFails(updateDoc(doc(coachA, "members/TA1001"), { nextCheckOn: "28/12/2026", nextCheckBase: 0 })));
await t("ATAQUE: frecuencia de 0 días", assertFails(updateDoc(doc(coachA, "members/TA1001"), { checkEvery: 0 })));
await t("ATAQUE: frecuencia de 500 días", assertFails(updateDoc(doc(adminS, "members/TA1001"), { checkEvery: 500 })));
await t("ATAQUE: base de reprogramación negativa", assertFails(updateDoc(doc(coachA, "members/TA1001"), { nextCheckOn: "2026-12-28", nextCheckBase: -5 })));
await t("ATAQUE: asistente liga la ficha a la cuenta de otra persona (para borrarla)", assertFails(updateDoc(doc(asis, "members/TA1001"), { uid: "owneruid" })));
await t("ATAQUE: asistente crea ficha ligada a una cuenta", assertFails(setDoc(doc(asis, "members/TA7777"), { name: "X", uid: "owneruid", status: "activo" })));
await t("asistente crea ficha sin cuenta", assertSucceeds(setDoc(doc(asis, "members/TA7778"), { name: "X", uid: null, status: "activo" })));
await t("asistente quita el acceso (uid = null)", assertSucceeds(updateDoc(doc(asis, "members/TA7778"), { uid: null })));
await t("admin restaura la cuenta ligada (respaldo)", assertSucceeds(updateDoc(doc(adminS, "members/TA7778"), { uid: "algunuid" })));
await t("ATAQUE: admin del equipo se da acceso antiguo (admins)", assertFails(setDoc(doc(adminS, "admins/adminuid"), { at: 1 })));
await t("asistente reprograma un check", assertSucceeds(updateDoc(doc(asis, "members/TA1001"), { nextCheckOn: "2026-12-30", nextCheckBase: 0 })));
await t("ATAQUE: socio se mueve su propio check", assertFails(updateDoc(doc(ana, "members/TA1001"), { nextCheckOn: "2027-03-01", nextCheckBase: 0 })));
await t("ATAQUE: socio cambia su frecuencia de checks", assertFails(updateDoc(doc(ana, "members/TA1001"), { checkEvery: 60 })));
await t("coach NO crea socios", assertFails(setDoc(doc(coachA, "members/TA1600"), { name: "X", status: "activo", uid: null })));
await t("asistente crea socio", assertSucceeds(setDoc(doc(asis, "members/TA1500"), { name: "Nueva", status: "activo", uid: null, coachId: null })));
await t("asistente renueva vigencia", assertSucceeds(updateDoc(doc(asis, "members/TA1500"), { paidUntil: Timestamp.now(), plan: "Mensual" })));
await t("asistente asigna coach", assertSucceeds(updateDoc(doc(asis, "members/TA1500"), { coachId: "coachAuid", coachName: "Coach A" })));
await t("coach NO borra socios", assertFails(deleteDoc(doc(coachA, "members/TA1500"))));
await t("asistente borra socio", assertSucceeds(deleteDoc(doc(asis, "members/TA1500"))));
await t("admin (staff) edita cualquier socio", assertSucceeds(updateDoc(doc(adminS, "members/TA1002"), { notes: "ok" })));

// ---- Programas y progreso ----
await t("socio lee su rutina", assertSucceeds(getDoc(doc(ana, "members/TA1001/plan/routine"))));
await t("socio NO lee rutina ajena", assertFails(getDoc(doc(ana, "members/TA1002/plan/routine"))));
await t("socio NO edita su rutina", assertFails(setDoc(doc(ana, "members/TA1001/plan/routine"), { days: {} })));
await t("ATAQUE: socio edita su meta de calorías", assertFails(setDoc(doc(ana, "members/TA1001/plan/diet"), { target: { kcal: 5000 } }, { merge: true })));
await t("coach lee rutina de su cliente", assertSucceeds(getDoc(doc(coachA, "members/TA1001/plan/routine"))));
await t("coach NO lee rutina de cliente ajeno", assertFails(getDoc(doc(coachA, "members/TA1002/plan/routine"))));
await t("coach escribe dieta de su cliente", assertSucceeds(setDoc(doc(coachA, "members/TA1001/plan/diet"), { target: { kcal: 1800 }, updatedAt: serverTimestamp() }, { merge: true })));
await t("coach sube PDF del plan (planfiles)", assertSucceeds(setDoc(doc(coachA, "members/TA1001/planfiles/diet_v1_0"), { data: "abc", i: 0 })));
await t("coach NO escribe rutina de cliente ajeno", assertFails(setDoc(doc(coachA, "members/TA1002/plan/routine"), { days: {} })));
await t("coach registra progreso de su cliente", assertSucceeds(addDoc(collection(coachA, "members/TA1001/progress"), { date: "2026-12-10", weight: 70, by: "coach", at: serverTimestamp() })));
await t("coach NO registra progreso de cliente ajeno", assertFails(addDoc(collection(coachA, "members/TA1002/progress"), { weight: 1 })));
await t("asistente lee rutina", assertSucceeds(getDoc(doc(asis, "members/TA1002/plan/routine"))));
await t("asistente NO escribe programas", assertFails(setDoc(doc(asis, "members/TA1001/plan/diet"), { target: { kcal: 1 } }, { merge: true })));
await t("asistente NO registra progreso", assertFails(addDoc(collection(asis, "members/TA1001/progress"), { weight: 1 })));
await t("admin (staff) escribe rutina de cualquiera", assertSucceeds(setDoc(doc(adminS, "members/TA1002/plan/routine"), { days: { lunes: "Peso muerto" } })));
await t("staff inactivo NO lee programas", assertFails(getDoc(doc(inact, "members/TA1001/plan/routine"))));
await t("staff inactivo NO escribe programas", assertFails(setDoc(doc(inact, "members/TA1001/plan/routine"), { days: {} })));
await t("coach NO lee subcolección antigua (checkins)", assertFails(getDoc(doc(coachA, "members/TA1001/checkins/X"))));
await t("dueño lee subcolección antigua (checkins)", assertSucceeds(getDoc(doc(admin, "members/TA1001/checkins/X"))));

// ---- Checks ----
await t("socio envía check válido", assertSucceeds(setDoc(doc(ana, "members/TA1001/checks/C1"), CHECK())));
await t("socio envía check sin fotos", assertSucceeds(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ photos: [], weight: null }))));
await t("ATAQUE: check ya «revisado»", assertFails(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ status: "revisado" }))));
await t("ATAQUE: check con 4 fotos", assertFails(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ photos: [1, 2, 3, 4].map(() => ({ label: "Frente", data: IMG })) }))));
await t("ATAQUE: check con campos de revisión", assertFails(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ coachNote: "me apruebo", reviewedBy: "anauid" }))));
await t("ATAQUE: comentario de más de 600", assertFails(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ comment: "x".repeat(601) }))));
await t("ATAQUE XSS: foto que no es imagen", assertFails(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ photos: [{ label: "Frente", data: "javascript:alert(1)" }] }))));
await t("ATAQUE: energía fuera de rango", assertFails(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ energy: 50 }))));
await t("ATAQUE: check con campos extra", assertFails(addDoc(collection(ana, "members/TA1001/checks"), CHECK({ paidUntil: 1 }))));
await t("ATAQUE: socio envía check en ficha ajena", assertFails(addDoc(collection(beto, "members/TA1001/checks"), CHECK())));
await t("ATAQUE: socio edita su check enviado", assertFails(updateDoc(doc(ana, "members/TA1001/checks/C1"), { weight: 60 })));
await t("ATAQUE: socio se revisa su check", assertFails(updateDoc(doc(ana, "members/TA1001/checks/C1"), { status: "revisado" })));
await t("socio lee sus checks", assertSucceeds(getDocs(collection(ana, "members/TA1001/checks"))));
await t("socio NO lee checks ajenos", assertFails(getDocs(collection(beto, "members/TA1001/checks"))));
await t("coach lee checks de su cliente", assertSucceeds(getDocs(collection(coachA, "members/TA1001/checks"))));
await t("coach NO lee checks de cliente ajeno", assertFails(getDocs(collection(coachB, "members/TA1001/checks"))));
await t("asistente lee checks", assertSucceeds(getDoc(doc(asis, "members/TA1001/checks/C1"))));
await t("coach ajeno NO revisa", assertFails(updateDoc(doc(coachB, "members/TA1001/checks/C1"), { status: "revisado", reviewedAt: serverTimestamp(), reviewedBy: "coachBuid", coachNote: "x" })));
await t("asistente NO revisa checks", assertFails(updateDoc(doc(asis, "members/TA1001/checks/C1"), { status: "revisado", reviewedAt: serverTimestamp(), reviewedBy: "asisuid" })));
await t("ATAQUE: coach cambia el peso del check", assertFails(updateDoc(doc(coachA, "members/TA1001/checks/C1"), { status: "revisado", weight: 60 })));
await t("ATAQUE: coach deja el check como «enviado»", assertFails(updateDoc(doc(coachA, "members/TA1001/checks/C1"), { reviewedAt: serverTimestamp(), coachNote: "x" })));
await t("coach revisa check de su cliente", assertSucceeds(updateDoc(doc(coachA, "members/TA1001/checks/C1"), { status: "revisado", reviewedAt: serverTimestamp(), reviewedBy: "coachAuid", coachNote: "¡Excelente!" })));
await t("coach corrige su comentario", assertSucceeds(updateDoc(doc(coachA, "members/TA1001/checks/C1"), { coachNote: "¡Excelente semana!" })));
await t("admin (staff) revisa check de cualquiera", assertSucceeds(updateDoc(doc(adminS, "members/TA1002/checks/CB"), { status: "revisado", reviewedAt: serverTimestamp(), reviewedBy: "adminuid" })));
await t("coach NO borra checks", assertFails(deleteDoc(doc(coachA, "members/TA1001/checks/C1"))));
await t("socio NO borra checks", assertFails(deleteDoc(doc(ana, "members/TA1001/checks/C1"))));
await t("admin (staff) borra check", assertSucceeds(deleteDoc(doc(adminS, "members/TA1002/checks/CB"))));

// ---- Pendientes (tasks) ----
const count = (q, n) => (async () => { const s = await assertSucceeds(getDocs(q)); if (s.size !== n) throw new Error(`esperaba ${n}, hubo ${s.size}`); })();
await t("coach lee su pendiente", assertSucceeds(getDoc(doc(coachA, "tasks/T1"))));
await t("coach lee pendiente (de asistente) de su cliente", assertSucceeds(getDoc(doc(coachA, "tasks/T4"))));
await t("coach NO lee pendiente de otro coach", assertFails(getDoc(doc(coachA, "tasks/T2"))));
await t("coach NO lee pendiente de asistente de cliente ajeno", assertFails(getDoc(doc(coachA, "tasks/T3"))));
await t("coach lista sus asignadas (where assignedTo)", count(query(collection(coachA, "tasks"), where("assignedTo", "==", "coachAuid")), 1));
await t("coach lista las de sus clientes (where coachId)", count(query(collection(coachA, "tasks"), where("coachId", "==", "coachAuid")), 2));
await t("coach NO lista todos los pendientes", assertFails(getDocs(collection(coachA, "tasks"))));
await t("coach NO lista asignadas de otro", assertFails(getDocs(query(collection(coachB, "tasks"), where("assignedTo", "==", "coachAuid")))));
await t("asistente lista todos los pendientes", count(collection(asis, "tasks"), 5));
await t("socio NO lee pendientes", assertFails(getDoc(doc(ana, "tasks/T1"))));
await t("staff inactivo NO lee su pendiente", assertFails(getDocs(query(collection(inact, "tasks"), where("assignedTo", "==", "inactuid")))));
await t("coach comprueba si existe una tarea automática", assertSucceeds(getDoc(doc(coachA, "tasks/auto_check_TA1001_2026-12-14"))));
await t("socio NO comprueba tareas inexistentes", assertFails(getDoc(doc(ana, "tasks/auto_check_TA1001_2026-12-14"))));
await t("staff inactivo NO comprueba tareas", assertFails(getDoc(doc(inact, "tasks/auto_check_TA1001_2026-12-14"))));
await t("coach crea pendiente de su cliente", assertSucceeds(setDoc(doc(coachA, "tasks/auto_check_TA1001_2026-12-14"), TASK({ type: "check", auto: true, autoKey: "2026-12-14", createdBy: "coachAuid" }))));
await t("coach crea pendiente sin cliente", assertSucceeds(addDoc(collection(coachA, "tasks"), TASK({ memberId: null, memberName: "", createdBy: "coachAuid" }))));
await t("ATAQUE: coach crea pendiente ya «hecha»", assertFails(addDoc(collection(coachA, "tasks"), TASK({ status: "hecha" }))));
await t("ATAQUE: coach crea pendiente de cliente ajeno", assertFails(addDoc(collection(coachA, "tasks"), TASK({ memberId: "TA1002", coachId: "coachAuid" }))));
await t("ATAQUE: coach crea pendiente a nombre de otro coach", assertFails(addDoc(collection(coachA, "tasks"), TASK({ coachId: "coachBuid", assignedTo: "coachBuid" }))));
await t("socio NO crea pendientes", assertFails(addDoc(collection(ana, "tasks"), TASK())));
await t("staff inactivo NO crea pendientes", assertFails(addDoc(collection(inact, "tasks"), TASK({ memberId: null, coachId: null }))));
await t("asistente crea pendiente de cualquier cliente", assertSucceeds(addDoc(collection(asis, "tasks"), TASK({ type: "renewal", memberId: "TA1002", coachId: "coachBuid", assignedTo: "asisuid", assignedRole: "asistente" }))));
await t("coach completa su pendiente", assertSucceeds(updateDoc(doc(coachA, "tasks/T1"), { status: "hecha", doneAt: serverTimestamp(), doneBy: "coachAuid", doneByName: "Coach A" })));
await t("coach completa pendiente de su cliente (asignada a otro)", assertSucceeds(updateDoc(doc(coachA, "tasks/T4"), { note: "ya pagó" })));
await t("ATAQUE: coach pasa pendiente a cliente ajeno", assertFails(updateDoc(doc(coachA, "tasks/T1"), { memberId: "TA1002" })));
await t("ATAQUE: coach reasigna el coach", assertFails(updateDoc(doc(coachA, "tasks/T1"), { coachId: "coachBuid" })));
await t("ATAQUE: coach cambia responsable", assertFails(updateDoc(doc(coachA, "tasks/T4"), { assignedTo: "coachAuid" })));
await t("ATAQUE: estado inválido", assertFails(updateDoc(doc(coachA, "tasks/T1"), { status: "borrada" })));
await t("coach NO edita pendiente de otro coach", assertFails(updateDoc(doc(coachA, "tasks/T2"), { status: "hecha" })));
await t("asistente edita cualquier pendiente", assertSucceeds(updateDoc(doc(asis, "tasks/T2"), { status: "hecha", assignedTo: "asisuid" })));
await t("coach NO borra pendientes", assertFails(deleteDoc(doc(coachA, "tasks/T1"))));
await t("asistente NO borra pendientes", assertFails(deleteDoc(doc(asis, "tasks/T1"))));
await t("admin (staff) borra pendiente", assertSucceeds(deleteDoc(doc(adminS, "tasks/T5"))));

// ---- Reservas, cupos y chat (eliminados): bloqueados ----
await t("público NO crea reserva", assertFails(setDoc(doc(anon, "reservations/TA-AAAA01"), R("TA-AAAA01"))));
await t("socio NO crea reserva", assertFails(setDoc(doc(ana, "reservations/TA-AAAA05"), R("TA-AAAA05", { type: "team", memberId: "TA1001", status: "confirmada" }))));
await t("público NO confirma asistencia", assertFails(updateDoc(doc(anon, "reservations/TA-RRRR02"), { attendanceConfirmed: true, confirmedAt: Timestamp.now() })));
await t("socio NO lee su reserva antigua", assertFails(getDoc(doc(ana, "reservations/TA-RRRR01"))));
await t("coach NO lee reservas", assertFails(getDocs(collection(coachA, "reservations"))));
await t("admin (staff) lee reservas antiguas", assertSucceeds(getDocs(collection(adminS, "reservations"))));
await t("dueño NO crea reservas nuevas", assertFails(setDoc(doc(admin, "reservations/TA-AAAA09"), R("TA-AAAA09"))));
await t("dueño borra reserva antigua", assertSucceeds(deleteDoc(doc(admin, "reservations/TA-RRRR02"))));
await t("público NO lee cupos", assertFails(getDoc(doc(anon, "slots/S1"))));
{ const b = writeBatch(anon); b.set(doc(anon, "slots/SX"), { date: "2026-12-05", key: "Funcional__10:00", n: 1, ref: "TA-CCCC01" }); b.set(doc(anon, "reservations/TA-CCCC01"), R("TA-CCCC01")); await t("público NO reserva con cupo", assertFails(b.commit())); }
await t("dueño borra cupo antiguo", assertSucceeds(deleteDoc(doc(admin, "slots/S1"))));
await t("socio NO escribe en su chat", assertFails(addDoc(collection(ana, "chats/TA1001/messages"), { from: "member", text: "hola", at: serverTimestamp() })));
await t("socio NO lee su chat", assertFails(getDocs(collection(ana, "chats/TA1001/messages"))));
await t("socio NO actualiza resumen de chat", assertFails(setDoc(doc(ana, "chats/TA1001"), { unreadAdmin: increment(1) }, { merge: true })));
await t("coach NO lee chats", assertFails(getDocs(collection(coachA, "chats"))));
await t("dueño lee chat antiguo", assertSucceeds(getDocs(collection(admin, "chats/TA1001/messages"))));
await t("dueño NO escribe en chat", assertFails(addDoc(collection(admin, "chats/TA1001/messages"), { from: "admin", text: "x" })));
await t("dueño borra chat antiguo", assertSucceeds(deleteDoc(doc(admin, "chats/TA1001/messages/M1"))));

// ---- Notificaciones / tokens ----
await t("socio NO lee avisos del equipo", assertFails(getDoc(doc(ana, "notifications/N2"))));
await t("socio lee su aviso", assertSucceeds(getDoc(doc(ana, "notifications/N1"))));
await t("socio lista sus avisos", assertSucceeds(getDocs(query(collection(ana, "notifications"), where("to", "==", "TA1001")))));
await t("socio marca su aviso como leído", assertSucceeds(updateDoc(doc(ana, "notifications/N1"), { read: true })));
await t("ATAQUE: sin sesión manda push a todo el equipo", assertFails(addDoc(collection(anon, "notifications"), { to: "admin", title: "x", body: "y" })));
await t("socio avisa al equipo", assertSucceeds(addDoc(collection(ana, "notifications"), { to: "admin", title: "x", body: "y", type: "team", link: "", read: false, at: serverTimestamp() })));
await t("ATAQUE: aviso a otro socio", assertFails(addDoc(collection(ana, "notifications"), { to: "TA1002", title: "spam", body: "x" })));
await t("coach lee bandeja del equipo", assertSucceeds(getDocs(query(collection(coachA, "notifications"), where("to", "==", "admin")))));
await t("asistente marca aviso del equipo como leído", assertSucceeds(updateDoc(doc(asis, "notifications/N2"), { read: true })));
await t("ATAQUE: coach reescribe aviso del equipo", assertFails(updateDoc(doc(coachA, "notifications/N2"), { title: "otro" })));
await t("coach NO lee avisos de un socio", assertFails(getDoc(doc(coachA, "notifications/N1"))));
await t("coach avisa a su cliente", assertSucceeds(addDoc(collection(coachA, "notifications"), { to: "TA1001", title: "Check revisado", body: "x", type: "check", read: false, at: serverTimestamp() })));
await t("asistente avisa a un socio", assertSucceeds(addDoc(collection(asis, "notifications"), { to: "TA1002", title: "Pago", body: "x", type: "pago", read: false, at: serverTimestamp() })));
await t("staff inactivo NO lee bandeja del equipo", assertFails(getDoc(doc(inact, "notifications/N2"))));
await t("ATAQUE: staff inactivo avisa a un socio", assertFails(addDoc(collection(inact, "notifications"), { to: "TA1001", title: "x", body: "y" })));
const falso = ctx("falso", "ta1001-999@teamaguilar.app");
await t("ATAQUE: robar push de TA1001", assertFails(setDoc(doc(falso, "tokens/tX"), { owner: "member:TA1001", at: serverTimestamp() })));
await t("socio registra su dispositivo", assertSucceeds(setDoc(doc(ana, "tokens/tA"), { owner: "member:TA1001", at: serverTimestamp(), platform: "android" })));
await t("coach registra su dispositivo", assertSucceeds(setDoc(doc(coachA, "tokens/tC"), { owner: "admin", at: serverTimestamp() })));
await t("ATAQUE: coach recibe los push de un socio", assertFails(setDoc(doc(coachA, "tokens/tC2"), { owner: "member:TA1002", at: serverTimestamp() })));
await t("coach NO lee dispositivos", assertFails(getDoc(doc(coachA, "tokens/tA"))));

// ---- DIARIO DE ALIMENTACIÓN / MACROS ----
const day = "2026-12-01";
const LOG = { date: day, items: [{ id: "a", name: "Huevo", meal: "desayuno", qty: 2, unit: "pieza", grams: 100, kcal: 143, p: 12.6, c: 0.7, f: 9.5 }], water: 500, note: "bien", updatedAt: serverTimestamp() };
await t("socio registra lo que comió", assertSucceeds(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), LOG, { merge: true })));
await t("socio lee su diario", assertSucceeds(getDoc(doc(ana, `members/TA1001/foodlog/${day}`))));
await t("ATAQUE: socio escribe en diario ajeno", assertFails(setDoc(doc(ana, `members/TA1002/foodlog/${day}`), LOG)));
await t("ATAQUE: socio lee diario ajeno", assertFails(getDoc(doc(beto, `members/TA1001/foodlog/${day}`))));
await t("ATAQUE: anónimo escribe diario", assertFails(setDoc(doc(anon, `members/TA1001/foodlog/${day}`), LOG)));
await t("ATAQUE: socio se escribe comentario de coach", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { coachNote: "excelente" }, { merge: true })));
await t("ATAQUE: diario con fecha que no coincide", assertFails(setDoc(doc(ana, "members/TA1001/foodlog/2026-12-02"), LOG)));
await t("ATAQUE: diario con campos extra", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { ...LOG, paidUntil: 1 })));
await t("socio marca comidas hechas", assertSucceeds(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { date: day, done: { 0: true, 2: true }, mealsTotal: 5, updatedAt: serverTimestamp() }, { merge: true })));
await t("socio marca comidas sin registrar alimentos", assertSucceeds(setDoc(doc(ana, "members/TA1001/foodlog/2026-12-03"), { date: "2026-12-03", done: { 1: true }, mealsTotal: 4, updatedAt: serverTimestamp() })));
await t("ATAQUE: mealsTotal fuera de rango", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { mealsTotal: 25 }, { merge: true })));
await t("ATAQUE: mealsTotal no entero", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { mealsTotal: 2.5 }, { merge: true })));
await t("ATAQUE: done que no es mapa", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { done: "todo" }, { merge: true })));
await t("dueño comenta el diario", assertSucceeds(setDoc(doc(admin, `members/TA1001/foodlog/${day}`), { coachNote: "Muy bien", coachAt: serverTimestamp() }, { merge: true })));
await t("coach lee diario de su cliente", assertSucceeds(getDoc(doc(coachA, `members/TA1001/foodlog/${day}`))));
await t("coach NO lee diario de cliente ajeno", assertFails(getDoc(doc(coachB, `members/TA1001/foodlog/${day}`))));
await t("coach comenta diario de su cliente", assertSucceeds(setDoc(doc(coachA, `members/TA1001/foodlog/${day}`), { date: day, coachNote: "Bien la proteína", coachAt: serverTimestamp() }, { merge: true })));
await t("coach comenta un día sin registro", assertSucceeds(setDoc(doc(coachA, "members/TA1001/foodlog/2026-12-04"), { date: "2026-12-04", coachNote: "¿Qué pasó?", coachAt: serverTimestamp() }, { merge: true })));
await t("ATAQUE: coach cambia lo que comió el socio", assertFails(setDoc(doc(coachA, `members/TA1001/foodlog/${day}`), { items: [] }, { merge: true })));
await t("coach ajeno NO comenta", assertFails(setDoc(doc(coachB, `members/TA1001/foodlog/${day}`), { coachNote: "x", coachAt: serverTimestamp() }, { merge: true })));
await t("asistente NO comenta diarios", assertFails(setDoc(doc(asis, `members/TA1001/foodlog/${day}`), { coachNote: "x", coachAt: serverTimestamp() }, { merge: true })));
await t("socio sigue registrando con comentario del coach", assertSucceeds(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { ...LOG, water: 1000 }, { merge: true })));
await t("ATAQUE: socio borra el comentario del coach", assertFails(updateDoc(doc(ana, `members/TA1001/foodlog/${day}`), { coachNote: "" })));
await t("ATAQUE: socio borra su diario (solo admin)", assertFails(deleteDoc(doc(ana, `members/TA1001/foodlog/${day}`))));
await t("socio guarda alimento propio", assertSucceeds(addDoc(collection(ana, "members/TA1001/myfoods"), { name: "Barra X", brand: "", barcode: "750", kcal: 380, p: 20, c: 40, f: 12, cat: "Mis alimentos", portions: [{ n: "barra", g: 50 }], at: serverTimestamp() })));
await t("socio lee sus alimentos propios", assertSucceeds(getDocs(collection(ana, "members/TA1001/myfoods"))));
await t("ATAQUE: alimento propio en cuenta ajena", assertFails(addDoc(collection(ana, "members/TA1002/myfoods"), { name: "x", kcal: 1 })));
await t("ATAQUE: alimento con campos extra", assertFails(addDoc(collection(ana, "members/TA1001/myfoods"), { name: "x", kcal: 1, admin: true })));
await t("coach NO escribe alimentos propios del socio", assertFails(addDoc(collection(coachA, "members/TA1001/myfoods"), { name: "x", kcal: 1 })));
await t("socio lee catálogo del coach", assertSucceeds(getDocs(collection(ana, "foods"))));
await t("ATAQUE: anónimo lee catálogo", assertFails(getDocs(collection(anon, "foods"))));
await t("ATAQUE: socio edita catálogo del coach", assertFails(setDoc(doc(ana, "foods/F1"), { name: "x", kcal: 1 })));
await t("dueño agrega al catálogo", assertSucceeds(setDoc(doc(admin, "foods/F1"), { name: "Avena Quaker", kcal: 380, p: 13, c: 67, f: 7 })));

// ---- Nutrición v2: menú elegido, comidas completadas, favoritos, fotos de platillos ----
const REC = { o: "m0o1", n: "Huevos", m: "Desayuno", k: 420, p: 32, c: 20, f: 22, t: "t1", v: 3 };
await t("socio elige opción de una comida", assertSucceeds(setDoc(doc(ana, "members/TA1001/foodlog/2026-12-20"), { date: "2026-12-20", sel: { m0: "m0o1" }, updatedAt: serverTimestamp() }, { merge: true })));
await t("socio completa comida con copia de valores", assertSucceeds(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { date: day, sel: { m0: "m0o1" }, meals: { m0: { ...REC, at: serverTimestamp() } }, done: { m0: true }, mealsTotal: 5, proto: "t1", pv: 3, updatedAt: serverTimestamp() }, { merge: true })));
await t("socio desmarca una comida", assertSucceeds(updateDoc(doc(ana, `members/TA1001/foodlog/${day}`), { "meals.m0": deleteField(), "done.m0": deleteField(), updatedAt: serverTimestamp() })));
await t("ATAQUE: sel que no es mapa", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { sel: "m0o1" }, { merge: true })));
await t("ATAQUE: más de 20 comidas completadas", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { meals: Object.fromEntries(Array.from({ length: 21 }, (_, i) => ["m" + i, REC])) }, { merge: true })));
await t("ATAQUE: versión de plan no entera", assertFails(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { pv: "3" }, { merge: true })));
await t("ATAQUE: socio completa comidas de otro", assertFails(setDoc(doc(beto, `members/TA1001/foodlog/${day}`), { date: day, meals: { m0: REC } }, { merge: true })));
await t("ATAQUE: coach marca comidas por el socio", assertFails(setDoc(doc(coachA, `members/TA1001/foodlog/${day}`), { meals: { m0: REC } }, { merge: true })));
await t("ATAQUE: socio cambia su plan (metas, macros)", assertFails(setDoc(doc(ana, "members/TA1001/plan/diet"), { tabs: [], target: { kcal: 5000 } }, { merge: true })));
await t("socio guarda favoritos y lista", assertSucceeds(setDoc(doc(ana, "members/TA1001/prefs/nutrition"), { favs: ["t1|m0|m0o1"], grocery: { range: "2026-12-14_2026-12-20", checked: { avena: true } }, updatedAt: serverTimestamp() })));
await t("socio lee sus favoritos", assertSucceeds(getDoc(doc(ana, "members/TA1001/prefs/nutrition"))));
await t("coach lee favoritos de su cliente", assertSucceeds(getDoc(doc(coachA, "members/TA1001/prefs/nutrition"))));
await t("ATAQUE: coach ajeno lee favoritos", assertFails(getDoc(doc(coachB, "members/TA1001/prefs/nutrition"))));
await t("ATAQUE: socio escribe favoritos de otro", assertFails(setDoc(doc(beto, "members/TA1001/prefs/nutrition"), { favs: [] })));
await t("ATAQUE: socio lee favoritos de otro", assertFails(getDoc(doc(beto, "members/TA1001/prefs/nutrition"))));
await t("ATAQUE: preferencias con campos extra", assertFails(setDoc(doc(ana, "members/TA1001/prefs/nutrition"), { favs: [], admin: true })));
await t("ATAQUE: preferencias con otro nombre", assertFails(setDoc(doc(ana, "members/TA1001/prefs/otra"), { favs: [] })));
await t("ATAQUE: coach escribe favoritos del socio", assertFails(setDoc(doc(coachA, "members/TA1001/prefs/nutrition"), { favs: [] })));
await t("coach sube foto de platillo", assertSucceeds(setDoc(doc(coachA, "mealphotos/ph_abc123"), { data: IMG, by: "coachAuid", at: serverTimestamp() })));
await t("socio ve foto de platillo", assertSucceeds(getDoc(doc(ana, "mealphotos/ph_abc123"))));
await t("ATAQUE: anónimo ve foto de platillo", assertFails(getDoc(doc(anon, "mealphotos/ph_abc123"))));
await t("ATAQUE: socio sube foto de platillo", assertFails(setDoc(doc(ana, "mealphotos/ph_x1"), { data: IMG, by: "anauid", at: serverTimestamp() })));
await t("ATAQUE: coach reemplaza foto de otro coach", assertFails(setDoc(doc(coachB, "mealphotos/ph_abc123"), { data: IMG, by: "coachBuid", at: serverTimestamp() })));
await t("ATAQUE: foto que no es imagen", assertFails(setDoc(doc(coachA, "mealphotos/ph_bad1"), { data: "javascript:alert(1)", by: "coachAuid", at: serverTimestamp() })));
await t("ATAQUE: foto demasiado grande", assertFails(setDoc(doc(coachA, "mealphotos/ph_big1"), { data: "data:image/jpeg;base64," + "A".repeat(300001), by: "coachAuid", at: serverTimestamp() })));
await t("ATAQUE: asistente sube foto", assertFails(setDoc(doc(asis, "mealphotos/ph_as1"), { data: IMG, by: "asisuid", at: serverTimestamp() })));
await t("ATAQUE: nadie lee el uso de IA", assertFails(getDoc(doc(admin, "aiusage/coachAuid"))));
await t("ATAQUE: coach se reinicia el límite de IA", assertFails(setDoc(doc(coachA, "aiusage/coachAuid"), { day: "2026-12-17", n: 0 })));
await t("coach guarda versión anterior del plan de su cliente", assertSucceeds(setDoc(doc(coachA, "members/TA1001/plan/diet_prev"), { tabs: [], version: 2 })));
await t("ATAQUE: coach ajeno guarda versión del plan", assertFails(setDoc(doc(coachB, "members/TA1001/plan/diet_prev"), { tabs: [] })));

console.log(results.join("\n"));
console.log(`\n${results.length - fail}/${results.length} correctas`);
await env.cleanup();
process.exit(fail ? 1 : 0);
