// Datos FICTICIOS para probar la app contra los emuladores (nunca toca producción).
// Uso: con los emuladores encendidos (auth 9311, firestore 8180) → node pruebas/semilla-emulador.mjs
// Después: http://localhost:5180/?emu=1  ·  Atleta TA9001 / Atleta TA9002 (plan anterior) · Coach: usuario «aguilar»
// Las contraseñas de prueba están abajo (solo existen en el emulador).
import { initializeTestEnvironment } from "@firebase/rules-unit-testing";
import { doc, setDoc, Timestamp } from "firebase/firestore";
import fs from "fs";

const AUTH = "http://127.0.0.1:9311", PROJECT = "ssas-pos";
const PASS = { coach: "prueba-coach-123", atleta: "prueba-atleta-123" };
if (!(await fetch(`${AUTH}/`).then(() => true).catch(() => false))) { console.error("Enciende los emuladores primero."); process.exit(1); }

async function user(email, password) {
  const r = await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) });
  const j = await r.json();
  if (j.localId) return j.localId;
  // Ya existía: se inicia sesión para obtener su uid
  const s = await (await fetch(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=demo`, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password, returnSecureToken: true }) })).json();
  if (!s.localId) throw new Error(`No se pudo crear ${email}: ${JSON.stringify(j.error || s.error)}`);
  return s.localId;
}

const coachUid = await user("aguilar@teamaguilar.app", PASS.coach);
const a1 = await user("ta9001-1@teamaguilar.app", PASS.atleta);
const a2 = await user("ta9002-1@teamaguilar.app", PASS.atleta);
// Equipo ficticio para probar cada app: usuarios «coach.prueba» y «asistente.prueba» (misma contraseña que el coach)
const staff = [["coach", "coach.prueba", "Carla Coach"], ["asistente", "asistente.prueba", "Ana Asistente"]];
for (const s of staff) s.push(await user(`${s[1]}@teamaguilar.app`, PASS.coach));

const ing = (name, qty, unit, state = "") => ({ name, qty, unit, state });
const opt = (name, kcal, p, c, f, ingredients, extra = {}) => ({ name, kcal, p, c, f, ingredients, ...extra });
const diet = {
  schema: 2, version: 1, tolerance: 5, notes: "Toma 3 L de agua al día. Sal con moderación.",
  tabs: [
    { id: "t1", name: "Día de entrenamiento", type: "entreno", target: { kcal: 2400, p: 180, c: 260, f: 70, water: 3 }, notes: "Come el pre entreno 60–90 min antes de entrenar.",
      meals: [
        { id: "m0", name: "Desayuno", time: "7:30 am", options: [
          opt("Avena con fresas", 520, 35, 70, 12, [ing("Avena", 60, "g", "crudo"), ing("Proteína whey", 1, "scoop"), ing("Fresas", 100, "g"), ing("Crema de cacahuate", 1, "cda")], { prep: "Cocina la avena con agua y agrega la proteína al final.", basis: "crudo" }),
          opt("Huevos con tortilla", 540, 34, 52, 20, [ing("Huevo", 3, "pz"), ing("Tortilla de maíz", 3, "pz"), ing("Aguacate", 40, "g"), ing("Pico de gallo", 0.5, "taza")]),
          opt("Hot cakes de avena", 500, 32, 66, 11, [ing("Avena", 50, "g"), ing("Claras de huevo", 200, "ml"), ing("Plátano", 1, "pz"), ing("Miel", 1, "cdta")]) ] },
        { id: "m1", name: "Pre entreno", time: "11:00 am", options: [opt("Plátano con arroz inflado", 260, 6, 56, 2, [ing("Plátano", 1, "pz"), ing("Arroz inflado", 30, "g")])] },
        { id: "m2", name: "Comida", time: "2:30 pm", options: [
          opt("Pollo con arroz", 720, 55, 85, 16, [ing("Pechuga de pollo", 180, "g", "crudo"), ing("Arroz", 90, "g", "crudo"), ing("Brócoli", 1, "taza"), ing("Aceite de oliva", 1, "cda")], { basis: "crudo" }),
          opt("Carne con papa", 700, 50, 75, 20, [ing("Carne de res magra", 170, "g", "crudo"), ing("Papa", 300, "g"), ing("Ensalada verde", 2, "taza")]),
          opt("Salmón con quinoa", 760, 48, 70, 28, [ing("Salmón", 160, "g"), ing("Quinoa", 80, "g", "crudo"), ing("Espárragos", 120, "g")]) ] },
        { id: "m3", name: "Post entreno", time: "6:30 pm", options: [opt("Batido", 300, 40, 35, 3, [ing("Proteína whey", 1.5, "scoop"), ing("Leche de almendra", 300, "ml"), ing("Avena", 20, "g")])] },
        { id: "m4", name: "Cena", time: "9:00 pm", options: [
          opt("Tacos de pescado", 520, 40, 48, 16, [ing("Filete de tilapia", 170, "g"), ing("Tortilla de maíz", 3, "pz"), ing("Col morada", 1, "taza")]),
          opt("Omelette de claras", 420, 38, 30, 14, [ing("Claras de huevo", 250, "ml"), ing("Espinaca", 1, "taza"), ing("Queso panela", 60, "g"), ing("Pan integral", 2, "reb")]) ] } ] },
    { id: "t2", name: "Descanso activo", type: "activo", target: { kcal: 2100, p: 175, c: 190, f: 70, water: 3 }, notes: "",
      meals: [
        { id: "m0", name: "Desayuno", time: "8:00 am", options: [opt("Huevos con tortilla", 540, 34, 52, 20, [ing("Huevo", 3, "pz"), ing("Tortilla de maíz", 3, "pz"), ing("Aguacate", 40, "g")]), opt("Yogurt con granola", 450, 30, 55, 12, [ing("Yogurt griego", 200, "g"), ing("Granola", 40, "g"), ing("Moras", 80, "g")])] },
        { id: "m2", name: "Comida", time: "2:30 pm", options: [opt("Pollo con ensalada", 600, 55, 40, 22, [ing("Pechuga de pollo", 180, "g", "crudo"), ing("Camote", 150, "g"), ing("Ensalada verde", 2, "taza")]), opt("Atún con galletas", 520, 45, 45, 15, [ing("Atún en agua", 1, "lata"), ing("Galletas habaneras", 8, "pz")])] },
        { id: "m4", name: "Cena", time: "9:00 pm", options: [opt("Sándwich de pavo", 480, 36, 45, 14, [ing("Pan integral", 2, "reb"), ing("Pechuga de pavo", 100, "g"), ing("Queso panela", 40, "g")])] } ] },
    { id: "t3", name: "Descanso total", type: "descanso", target: { kcal: 1900, p: 170, c: 150, f: 72, water: 2.5 }, notes: "Prioriza verduras.",
      meals: [
        { id: "m0", name: "Desayuno", time: "9:00 am", options: [opt("Omelette", 430, 32, 20, 24, [ing("Huevo", 3, "pz"), ing("Espinaca", 1, "taza"), ing("Aguacate", 50, "g")]), opt("Licuado verde", null, null, null, null, [ing("Espinaca", 1, "taza"), ing("Proteína whey", 1, "scoop"), ing("Piña", 100, "g")])] },
        { id: "m2", name: "Comida", time: "3:00 pm", options: [opt("Pescado con verduras", 520, 45, 25, 24, [ing("Filete de pescado", 200, "g"), ing("Calabacita", 1, "taza"), ing("Aceite de oliva", 1, "cda")])] },
        { id: "m4", name: "Cena", time: "8:30 pm", options: [opt("Ensalada de pollo", 450, 40, 18, 22, [ing("Pechuga de pollo", 150, "g", "cocido"), ing("Lechuga", 2, "taza"), ing("Nueces", 15, "g")])] } ] },
  ],
  week: { lunes: "t1", martes: "t1", miercoles: "t2", jueves: "t1", viernes: "t1", sabado: "t2", domingo: "t3" },
};
const routine = { tabs: [{ id: "s1", name: "Pierna", type: "entreno", items: [{ name: "Sentadilla", sets: "4", reps: "8" }] }, { id: "s2", name: "Torso", type: "entreno", items: [{ name: "Press banca", sets: "4", reps: "8" }] }, { id: "s3", name: "Descanso", type: "descanso", items: [] }],
  week: { lunes: "s1", martes: "s2", miercoles: null, jueves: "s1", viernes: "s2", sabado: "s3", domingo: "s3" } };
// Plan en el formato anterior (texto por comida), para comprobar compatibilidad
const legacy = { calories: "2,000 kcal", macros: "P 150 g · C 200 g · G 60 g", meals: [
  { name: "Desayuno (8:00 am)", text: "Opción 1: Avena\n50 g de avena\n1 scoop de proteína\nOpción 2: Huevos\n3 huevos\n2 tortillas" },
  { name: "Comida", text: "150 g de pollo\n1 taza de arroz\nensalada libre" },
  { name: "Cena", text: "Sándwich de atún" } ], notes: "Agua 3 L" };

const env = await initializeTestEnvironment({ projectId: PROJECT, firestore: { host: "127.0.0.1", port: 8180, rules: fs.readFileSync(new URL("../firestore.rules", import.meta.url), "utf8") } });
const paid = Timestamp.fromDate(new Date(Date.now() + 60 * 864e5));
await env.withSecurityRulesDisabled(async (c) => {
  const d = c.firestore();
  await setDoc(doc(d, "config/app"), { gymName: "Team Aguilar" }, { merge: true });
  for (const [id, uid, name] of [["TA9001", a1, "Atleta Prueba"], ["TA9002", a2, "Atleta Plan Anterior"]]) {
    await setDoc(doc(d, `logins/${id}`), { v: 1, claimed: true, status: "activo" });
    await setDoc(doc(d, `members/${id}`), { name, uid, status: "activo", coachId: coachUid, coachName: "Coach Prueba", plan: "Mensual", service: "online", paidUntil: paid, createdAt: Timestamp.now() });
    await setDoc(doc(d, `members/${id}/plan/routine`), { ...routine, updatedAt: Timestamp.now() });
  }
  await setDoc(doc(d, "members/TA9001/plan/diet"), { ...diet, updatedAt: Timestamp.now() });
  await setDoc(doc(d, "members/TA9002/plan/diet"), { ...legacy, updatedAt: Timestamp.now() });
  for (const [role, u, name, uid] of staff) await setDoc(doc(d, `staff/${uid}`), { name, user: u, email: `${u}@teamaguilar.app`, role, phone: "", active: true, createdAt: Timestamp.now() });
  // Cobro equivocado a propósito (para probar «Corregir plan y costo»): se cobró 1 mes a $900 y era el de 3 meses
  const wrong = "Plan nutricional (mes)", day = new Date().toISOString().slice(0, 10);
  await setDoc(doc(d, "members/TA9001"), { plan: wrong, service: wrong }, { merge: true });
  await setDoc(doc(d, "payments/P9001"), { memberId: "TA9001", name: "Atleta Prueba", concept: wrong, service: wrong, kind: "nueva", coachId: coachUid, amount: 900, method: "Efectivo", date: day, note: "", createdAt: Timestamp.now(), createdBy: coachUid });
  // Un check enviado hace 5 días (para probar «Programar checks»)
  await setDoc(doc(d, "members/TA9001"), { lastCheckAt: Timestamp.fromDate(new Date(Date.now() - 5 * 864e5)) }, { merge: true });
  // Hoy: dos comidas del plan completadas + un alimento fuera del plan (para el contador vinculado)
  const t = new Date(), today = `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, "0")}-${String(t.getDate()).padStart(2, "0")}`;
  const dk = ["domingo", "lunes", "martes", "miercoles", "jueves", "viernes", "sabado"][t.getDay()];
  const tab = diet.tabs.find((x) => x.id === diet.week[dk]);
  const snap = (m, o) => ({ o: o.id || "", n: o.name, m: m.name, k: o.kcal ?? null, p: o.p ?? null, c: o.c ?? null, f: o.f ?? null, t: tab.id, v: 1, at: Timestamp.now() });
  const opts = tab.meals.slice(0, 2).map((m, i) => { m.options.forEach((o, j) => (o.id ||= `${m.id}o${j}`)); return [m, m.options.find((o) => o.kcal != null) || m.options[0]]; });
  await setDoc(doc(d, `members/TA9001/foodlog/${today}`), {
    date: today, proto: tab.id, pv: 1, mealsTotal: tab.meals.length,
    sel: Object.fromEntries(opts.map(([m, o]) => [m.id, o.id])), meals: Object.fromEntries(opts.map(([m, o]) => [m.id, snap(m, o)])), done: Object.fromEntries(opts.map(([m]) => [m.id, true])),
    items: [{ id: "x1", name: "Galletas de avena", meal: "extra", qty: 2, unit: "pieza", grams: 60, kcal: 300, p: 5, c: 40, f: 13, ref: "" }],
  });
});
await env.cleanup();
console.log("Listo. Coach uid:", coachUid, "· atletas:", a1, a2);
