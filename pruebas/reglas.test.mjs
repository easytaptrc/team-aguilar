// Pruebas de las reglas de Firestore contra el emulador (127.0.0.1:8180).
// Uso: en la carpeta del proyecto → npx firebase-tools@13 emulators:start --only firestore  ·  luego en pruebas → node reglas.test.mjs
import { initializeTestEnvironment, assertFails, assertSucceeds } from "@firebase/rules-unit-testing";
import { doc, getDoc, setDoc, updateDoc, deleteDoc, addDoc, collection, getDocs, query, where, serverTimestamp, Timestamp, increment, writeBatch } from "firebase/firestore";
import fs from "fs";

const env = await initializeTestEnvironment({
  projectId: "rules-audit",
  firestore: { rules: fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8180 },
});
await env.clearFirestore();
const results = []; let fail = 0;
async function t(name, p) { try { await p; results.push("ok   " + name); } catch (e) { fail++; results.push("FAIL " + name + " → " + (e.message || e).split("\n")[0]); } }
const seed = (fn) => env.withSecurityRulesDisabled(async (c) => fn(c.firestore()));

const admin = env.authenticatedContext("adminuid", { email: "aguilar@teamaguilar.app" }).firestore();
const ana = env.authenticatedContext("anauid", { email: "ta1001-1@teamaguilar.app" }).firestore();
const beto = env.authenticatedContext("betouid", { email: "ta1002-1@teamaguilar.app" }).firestore();
const nuevo = env.authenticatedContext("nuevouid", { email: "ta1003-1@teamaguilar.app" }).firestore();
const anon = env.unauthenticatedContext().firestore();
const R = (code, extra = {}) => ({ code, name: "Luis Pérez", phone: "5512345678", date: "2026-12-05", time: "10:00", className: "Funcional", type: "nueva", memberId: null, status: "pendiente", ...extra });

await seed(async (d) => {
  await setDoc(doc(d, "logins/TA1001"), { v: 1, claimed: true, status: "activo" });
  await setDoc(doc(d, "logins/TA1002"), { v: 1, claimed: true, status: "activo" });
  await setDoc(doc(d, "logins/TA1003"), { v: 1, claimed: false, status: "activo" });
  await setDoc(doc(d, "members/TA1001"), { name: "Ana", uid: "anauid", status: "activo" });
  await setDoc(doc(d, "members/TA1002"), { name: "Beto", uid: "betouid", status: "activo" });
  await setDoc(doc(d, "members/TA1003"), { name: "Nuevo", uid: null, status: "activo" });
  await setDoc(doc(d, "activations/TA1003"), { code: "ABCD2345" });
  await setDoc(doc(d, "members/TA1001/plan/routine"), { days: { lunes: "Sentadilla" } });
  await setDoc(doc(d, "members/TA1002/plan/routine"), { days: { lunes: "Press" } });
  await setDoc(doc(d, "reservations/TA-RRRR01"), R("TA-RRRR01", { type: "team", memberId: "TA1001", status: "confirmada" }));
  await setDoc(doc(d, "reservations/TA-RRRR02"), R("TA-RRRR02"));
  await setDoc(doc(d, "notifications/N1"), { to: "TA1001", title: "x", body: "y", read: false });
  await setDoc(doc(d, "notifications/N2"), { to: "admin", title: "x", body: "y", read: false });
  await setDoc(doc(d, "private/wallet"), { key: "secreto" });
  await setDoc(doc(d, "config/app"), { gymName: "TS" });
});

// ---- Configuración / privados ----
await t("público lee config", assertSucceeds(getDoc(doc(anon, "config/app"))));
await t("socio NO escribe config", assertFails(setDoc(doc(ana, "config/app"), { gymName: "hack" })));
await t("socio NO lee private", assertFails(getDoc(doc(ana, "private/wallet"))));
await t("socio NO se hace admin", assertFails(setDoc(doc(ana, "admins/anauid"), { x: 1 })));
await t("ATAQUE: leer códigos de activación", assertFails(getDoc(doc(nuevo, "activations/TA1003"))));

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
await t("ATAQUE XSS: avatar con HTML", assertFails(updateDoc(doc(ana, "members/TA1001"), { avatar: 'x" onerror="alert(1)' })));
await t("avatar válido", assertSucceeds(updateDoc(doc(ana, "members/TA1001"), { avatar: "data:image/jpeg;base64,/9j/4AAQSkZJRg==" })));
await t("socio lee su rutina", assertSucceeds(getDoc(doc(ana, "members/TA1001/plan/routine"))));
await t("socio NO lee rutina ajena", assertFails(getDoc(doc(ana, "members/TA1002/plan/routine"))));
await t("socio NO edita su rutina", assertFails(setDoc(doc(ana, "members/TA1001/plan/routine"), { days: {} })));

// ---- Chat ----
await t("socio escribe en su chat", assertSucceeds(addDoc(collection(ana, "chats/TA1001/messages"), { from: "member", text: "hola", at: serverTimestamp() })));
await t("socio NO se hace pasar por coach", assertFails(addDoc(collection(ana, "chats/TA1001/messages"), { from: "coach", text: "x" })));
await t("socio NO lee chat ajeno", assertFails(getDocs(collection(ana, "chats/TA1002/messages"))));
await t("ATAQUE XSS: unreadAdmin con HTML", assertFails(setDoc(doc(ana, "chats/TA1001"), { unreadAdmin: "<img>" }, { merge: true })));
await t("chat: resumen normal", assertSucceeds(setDoc(doc(ana, "chats/TA1001"), { memberId: "TA1001", name: "Ana", lastMsg: "hola", lastAt: serverTimestamp(), unreadAdmin: increment(1) }, { merge: true })));

// ---- Reservas ----
await t("público crea reserva", assertSucceeds(setDoc(doc(anon, "reservations/TA-AAAA01"), R("TA-AAAA01"))));
await t("ATAQUE: reserva ya completada", assertFails(setDoc(doc(anon, "reservations/TA-AAAA02"), R("TA-AAAA02", { status: "completada" }))));
await t("ATAQUE XSS: ID con HTML", assertFails(setDoc(doc(anon, 'reservations/"><img>'), R('"><img>'))));
await t("ATAQUE: fecha inválida", assertFails(setDoc(doc(anon, "reservations/TA-AAAA03"), R("TA-AAAA03", { date: "x" }))));
await t("ATAQUE: campos extra", assertFails(setDoc(doc(anon, "reservations/TA-AAAA04"), R("TA-AAAA04", { paid: true }))));
await t("socio reserva para sí", assertSucceeds(setDoc(doc(ana, "reservations/TA-AAAA05"), R("TA-AAAA05", { type: "team", memberId: "TA1001", status: "confirmada" }))));
await t("socio NO reserva para otro", assertFails(setDoc(doc(ana, "reservations/TA-AAAA06"), R("TA-AAAA06", { type: "team", memberId: "TA1002", status: "confirmada" }))));
await t("anónimo NO lee reservas", assertFails(getDoc(doc(anon, "reservations/TA-RRRR02"))));
await t("confirmar asistencia con código", assertSucceeds(updateDoc(doc(anon, "reservations/TA-RRRR02"), { attendanceConfirmed: true, confirmedAt: Timestamp.now() })));

// ---- Cupos ----
const SK = { date: "2026-12-05", key: "Funcional__10:00" };
{ const b = writeBatch(anon); b.set(doc(anon, "slots/SX"), { ...SK, n: 1, ref: "TA-CCCC01" }); b.set(doc(anon, "reservations/TA-CCCC01"), R("TA-CCCC01")); await t("reservar con cupo", assertSucceeds(b.commit())); }
await t("ATAQUE: sumar cupo sin reserva", assertFails(setDoc(doc(anon, "slots/SX"), { ...SK, n: 2, ref: "TA-NOEXIS" })));
await t("ATAQUE: restar cupo sin cancelar", assertFails(updateDoc(doc(anon, "slots/SX"), { n: 0, ref: "TA-CCCC01" })));

// ---- Notificaciones / tokens ----
await t("socio NO lee avisos del admin", assertFails(getDoc(doc(ana, "notifications/N2"))));
await t("socio avisa al admin", assertSucceeds(addDoc(collection(ana, "notifications"), { to: "admin", title: "x", body: "y", type: "team", link: "", read: false, at: serverTimestamp() })));
await t("ATAQUE: aviso a otro socio", assertFails(addDoc(collection(ana, "notifications"), { to: "TA1002", title: "spam", body: "x" })));
const falso = env.authenticatedContext("falso", { email: "ta1001-999@teamaguilar.app" }).firestore();
await t("ATAQUE: robar push de TA1001", assertFails(setDoc(doc(falso, "tokens/tX"), { owner: "member:TA1001", at: serverTimestamp() })));
await t("socio registra su dispositivo", assertSucceeds(setDoc(doc(ana, "tokens/tA"), { owner: "member:TA1001", at: serverTimestamp(), platform: "android" })));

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
await t("coach comenta el diario", assertSucceeds(setDoc(doc(admin, `members/TA1001/foodlog/${day}`), { coachNote: "Muy bien", coachAt: serverTimestamp() }, { merge: true })));
await t("socio sigue registrando con comentario del coach", assertSucceeds(setDoc(doc(ana, `members/TA1001/foodlog/${day}`), { ...LOG, water: 1000 }, { merge: true })));
await t("ATAQUE: socio borra el comentario del coach", assertFails(updateDoc(doc(ana, `members/TA1001/foodlog/${day}`), { coachNote: "" })));
await t("ATAQUE: socio borra su diario (solo coach)", assertFails(deleteDoc(doc(ana, `members/TA1001/foodlog/${day}`))));
await t("socio guarda alimento propio", assertSucceeds(addDoc(collection(ana, "members/TA1001/myfoods"), { name: "Barra X", brand: "", barcode: "750", kcal: 380, p: 20, c: 40, f: 12, cat: "Mis alimentos", portions: [{ n: "barra", g: 50 }], at: serverTimestamp() })));
await t("ATAQUE: alimento propio en cuenta ajena", assertFails(addDoc(collection(ana, "members/TA1002/myfoods"), { name: "x", kcal: 1 })));
await t("ATAQUE: alimento con campos extra", assertFails(addDoc(collection(ana, "members/TA1001/myfoods"), { name: "x", kcal: 1, admin: true })));
await t("socio lee catálogo del coach", assertSucceeds(getDocs(collection(ana, "foods"))));
await t("ATAQUE: anónimo lee catálogo", assertFails(getDocs(collection(anon, "foods"))));
await t("ATAQUE: socio edita catálogo del coach", assertFails(setDoc(doc(ana, "foods/F1"), { name: "x", kcal: 1 })));
await t("coach agrega al catálogo", assertSucceeds(setDoc(doc(admin, "foods/F1"), { name: "Avena Quaker", kcal: 380, p: 13, c: 67, f: 7 })));
await t("ATAQUE: socio edita su meta de calorías", assertFails(setDoc(doc(ana, "members/TA1001/plan/diet"), { target: { kcal: 5000 } }, { merge: true })));

console.log(results.join("\n"));
console.log(`\n${results.length - fail}/${results.length} correctas`);
await env.cleanup();
process.exit(fail ? 1 : 0);
