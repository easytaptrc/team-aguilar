// Pruebas del modelo de programas y de la lectura de textos (no necesitan emuladores): node planes.test.mjs
import * as M from "../js/plan-model.js";
import * as P from "../js/plan-parser.js";

let ok = 0, bad = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) ok++; else { bad++; console.log(`✗ ${name}\n   obtuvo  ${a}\n   esperaba ${b}`); } };
const ex = (l) => { const e = P.parseExercise(l); return [e.name, e.sets, e.reps, e.rest, e.tech, e.note]; };
const week = (p) => M.DAYS_ORDER.map((k) => p.tabs.find((t) => t.id === p.week[k])?.name ?? null);

/* ---------- Ejercicios ---------- */
eq("básico", ex("Sentadilla 4x12"), ["Sentadilla", "4", "12", "", "", ""]);
eq("con peso", ex("Sentadilla 4x12 — 60kg"), ["Sentadilla", "4", "12", "", "", "60kg"]);
eq("series de", ex("- Press banca 4 series de 8-10 reps, descanso 90 seg"), ["Press banca", "4", "8-10", "90 seg", "", ""]);
eq("técnica", ex("Extensión de cuádriceps 3 x 15 drop set (descanso: 60 s)"), ["Extensión de cuádriceps", "3", "15", "60 s", "drop set", ""]);
eq("pirámide", ex("Press inclinado 4x12,10,8,6 desc. 2 min RIR 1-2"), ["Press inclinado", "4", "12,10,8,6", "2 min", "RIR 1-2", ""]);
eq("al fallo", ex("Fondos 3 x al fallo"), ["Fondos", "3", "al fallo", "", "", ""]);
eq("tiempo", ex("Plancha 3x30 seg"), ["Plancha", "3", "30 seg", "", "", ""]);
eq("rest pause no es descanso", ex("Curl martillo 3x10 rest-pause"), ["Curl martillo", "3", "10", "", "rest-pause", ""]);
eq("solo nombre", ex("Caminata en sendero"), ["Caminata en sendero", "", "", "", "", ""]);
eq("comillas = segundos", ex('Remo 4x10 90" descanso'), ["Remo", "4", "10", "90 s", "", ""]);
eq("solo repeticiones", ex("Lagartijas 15 reps"), ["Lagartijas", "", "15", "", "", ""]);
{
  const r = P.parseProgram("*bajos en carbos* mar jue sab\ncomida 1: 4 huevos\ncomida 2: 200g pollo\ndomingo libre");
  eq("días pegados al nombre", [r.diet.tabs.map((t) => t.name), r.diet.week.jueves === r.diet.tabs[0].id], [["Bajos en carbos"], true]);
  eq("encabezado vacío no se pierde", r.loose, ["Domingo: Libre"]);
}
for (const gap of ["Lunes", "", null]) {
  const r = P.parseProgram(`Día | Ejercicio | Series | Reps | Descanso\nLunes | Press banca | 4 | 8-10 | 90 s\n${gap === null ? "" : `${gap} | `}Aperturas | 3 | 12 | 60 s\nMiércoles | Sentadilla | 5 | 5 | 2 min`);
  eq("tabla con columna de día (" + gap + ")", r.routine.tabs.map((t) => [t.name, M.itemsText(t)]), [["Lunes", "Press banca 4x8-10 · desc 90 s\nAperturas 3x12 · desc 60 s"], ["Miércoles", "Sentadilla 5x5 · desc 2 min"]]);
}
eq("solo series", ex("Plancha 3 series"), ["Plancha", "3", "", "", "", ""]);
for (const e of [{ name: "Remo", sets: "3", reps: "12", rest: "libre", tech: "1 y medio", note: "60 kg" }, { name: "Curl", sets: "", reps: "10-12", rest: "60", tech: "", note: "" }, { name: "Hack", sets: "4", reps: "", rest: "2 min", tech: "drop set + RIR 1", note: "pies juntos" }]) {
  const b = P.parseExercise(P.formatExercise(e));
  eq("campos ida y vuelta " + e.name, [b.name, b.sets, b.reps, b.rest, b.tech, b.note], [e.name, e.sets, e.reps, e.rest === "60" ? "60 s" : e.rest, e.tech, e.note]);
}
eq("subtítulo", P.parseExercise("Tríceps:").heading, true);
eq("formato ida y vuelta", P.formatExercise(P.parseExercise("Press banca 4x8-10 · desc 90 s · drop set · pausa abajo")), "Press banca 4x8-10 · desc 90 s · drop set · pausa abajo");

/* ---------- Comidas ---------- */
const meals = [{ name: "Desayuno", text: "2 huevos\n1 tortilla" }, { name: "Batido especial", text: "1 scoop" }, { name: "Comida 1 (8:00 am)", text: "Pollo" }, { name: "Cena", text: "" }];
eq("texto ida y vuelta", P.textToMeals(P.mealsToText(meals)), meals);
eq("texto libre", P.textToMeals("Come 4 veces al día\n150 g de proteína"), [{ name: "Plan del día", text: "Come 4 veces al día\n150 g de proteína" }]);
eq("viñeta no es encabezado", P.matchMeal("- Comida libre el sábado"), null);
eq("misma línea", P.matchMeal("Desayuno: 2 huevos"), { name: "Desayuno", rest: "2 huevos" });
eq("días a", P.daysIn("Lunes a miércoles y sábado"), ["lunes", "martes", "miercoles", "sabado"]);

/* ---------- Programa completo ---------- */
const FULL = `TEAM AGUILAR
Cliente: Ana López
Fecha: 10/01/2026

PLAN NUTRICIONAL

DÍAS DE ENTRENAMIENTO (lunes, martes, jueves y viernes)
2,100 kcal
Proteína 150 g · Carbohidratos 220 g · Grasas 60 g
Comida 1 (8:00 am)
- 3 huevos
- 60 g de avena
Comida pre entrenamiento
- 1 plátano
Cena
- 150 g de pollo o 180 g de pescado

DÍAS DE DESCANSO ACTIVO
1,900 kcal
Desayuno: 2 huevos con verduras
Comida
150 g de res
Cena
Ensalada con atún

DÍAS DE DESCANSO TOTAL
Desayuno
Yogur griego
Cena
Sopa de verduras

Indicaciones generales:
3 L de agua al día

1 / 2

PLAN DE ENTRENAMIENTO

Lunes - Pecho y tríceps
Press banca 4x10 descanso 90 seg
Aperturas 3x12 drop set
Cardio: 20 min caminadora inclinada

Martes: Pierna
Sentadilla 4 series de 8 reps
Prensa 4x12

Miércoles
Descanso activo
Caminata 40 min

Jueves
Espalda y bíceps
Dominadas 4x8
Tríceps
Copa 3x12

Viernes – Hombro
Press militar 4x8
Nota: calienta hombro antes

Sábado: Descanso
Domingo: Descanso

Notas generales: duerme 8 horas
2 / 2`;
const f = P.parseProgram(FULL);
eq("protocolos", f.diet.tabs.map((t) => [t.name, t.type, t.meals.map((m) => m.name)]), [
  ["Días de entrenamiento", "entreno", ["Comida 1 (8:00 am)", "Comida pre entrenamiento", "Cena"]],
  ["Días de descanso activo", "activo", ["Desayuno", "Comida", "Cena"]],
  ["Días de descanso total", "descanso", ["Desayuno", "Cena"]]]);
eq("metas", [f.diet.tabs[0].target, f.diet.tabs[1].target], [{ kcal: 2100, p: 150, c: 220, f: 60 }, { kcal: 1900 }]);
eq("texto de comida", f.diet.tabs[0].meals[0].text, "3 huevos\n60 g de avena");
eq("semana de nutrición", week(f.diet), ["Días de entrenamiento", "Días de entrenamiento", "Días de descanso activo", "Días de entrenamiento", "Días de entrenamiento", "Días de descanso total", "Días de descanso total"]);
eq("indicaciones", [f.diet.notes, f.routine.notes], ["3 L de agua al día", "Duerme 8 horas"]);
eq("sesiones", f.routine.tabs.map((t) => [t.name, t.type, t.items.length, t.cardio, t.notes]), [
  ["Pecho y tríceps", "entreno", 2, "20 min caminadora inclinada", ""], ["Pierna", "entreno", 2, "", ""], ["Descanso activo", "activo", 0, "Caminata 40 min", ""],
  ["Espalda y bíceps", "entreno", 3, "", ""], ["Hombro", "entreno", 1, "", "Calienta hombro antes"], ["Descanso total", "descanso", 0, "", ""]]);
eq("semana de entrenamiento", week(f.routine), ["Pecho y tríceps", "Pierna", "Descanso activo", "Espalda y bíceps", "Hombro", "Descanso total", "Descanso total"]);
eq("sin clasificar", f.loose, ["Cliente: Ana López", "Fecha: 10/01/2026"]);

/* ---------- Otros formatos ---------- */
const tabla = P.parseProgram("Día 1 - Push\nEjercicio | Series | Repeticiones | Descanso | RIR\nPress banca | 4 | 8-10 | 90 seg | 2\nFondos | 3 | 12 | 60 seg | 1\n\nDía 2 - Pull\nEjercicio Series Reps Descanso\nRemo con barra 4 10 90 seg\nJalón al pecho 3 12");
eq("tabla con columnas", tabla.routine.tabs.map((t) => [t.name, M.itemsText(t)]), [["Push", "Press banca 4x8-10 · desc 90 seg · Rir 2\nFondos 3x12 · desc 60 seg · Rir 1".replaceAll("Rir", "RIR")], ["Pull", "Remo con barra 4x10 · desc 90 seg\nJalón al pecho 3x12"]]);
eq("«Día 1» no inventa el lunes: queda sin asignar, con aviso", [M.unassignedDays(tabla.routine).length, tabla.warnings.map((w) => w.code)], [7, ["order"]]);
eq("repartir en orden desde el lunes", [M.assignInOrder(tabla.routine), tabla.routine.week.lunes === tabla.routine.tabs[0].id, tabla.routine.week.martes === tabla.routine.tabs[1].id], [2, true, true]);
const carbs = P.parseProgram("Protocolo alto en carbohidratos - 2400 kcal\nLunes y jueves\nDesayuno\nAvena\nCena\nArroz\nProtocolo medio en carbohidratos\nMartes, viernes\nDesayuno\nHuevo\nProtocolo bajo en carbohidratos\nDesayuno\nClaras");
eq("altos/medios/bajos", carbs.diet.tabs.map((t) => [t.name, t.type, t.target.kcal ?? null, M.daysText(M.daysOfTab(carbs.diet, t.id), true)]), [["Protocolo alto en carbohidratos", "alto", 2400, "Lun · Jue"], ["Protocolo medio en carbohidratos", "medio", null, "Mar · Vie"], ["Protocolo bajo en carbohidratos", "bajo", null, ""]]);
eq("días sin protocolo", M.unassignedDays(carbs.diet), ["miercoles", "sabado", "domingo"]);
const simple = P.parseProgram("Plan 1,900 kcal\nMacros: P 150 g · C 190 g · G 55 g\n\nDesayuno\n3 claras + 1 huevo\n\nComida\n150 g de pollo\n\nIndicaciones: 3 L de agua al día");
eq("dieta simple = toda la semana", [simple.diet.tabs.length, simple.diet.tabs[0].target, M.unassignedDays(simple.diet).length, simple.diet.tabs[0].notes], [1, { kcal: 1900, p: 150, c: 190, f: 55 }, 0, "3 L de agua al día"]);
const sinDias = P.parseProgram("Pecho y tríceps\nPress banca 4x10\nFondos 3x12\n\nEspalda\nRemo 4x10\n\nSesión C: Glúteo\nHip thrust 4x12");
eq("sesiones sin día", [sinDias.routine.tabs.map((t) => t.name), M.unassignedDays(sinDias.routine).length], [["Pecho y tríceps", "Espalda", "Glúteo"], 7]);
const porDia = P.parseProgram("Lunes\nDesayuno\nAvena\nCena\nPollo\nMartes\nDesayuno\nHuevo");
eq("menú por día", [porDia.diet.tabs.map((t) => t.name), porDia.routine.tabs.length], [["Lunes", "Martes"], 0]);
const xls = P.parseProgram("Día | Ejercicio\nLunes | Sentadilla 4x12\nLunes | Prensa 4x10\nMartes | Descanso\nMiércoles | Press banca 4x8");
eq("Excel con el día repetido", [xls.routine.tabs.map((t) => [t.name, t.items.length]), week(xls.routine).slice(0, 3)], [[["Lunes", 2], ["Descanso total", 0], ["Miércoles", 1]], ["Lunes", "Descanso total", "Miércoles"]]);
eq("texto vacío", (({ diet, routine, loose }) => [diet.tabs, routine.tabs, loose])(P.parseProgram("")), [[], [], []]);
const raro = P.parseProgram("Hola, te dejo esto para la semana.\nCualquier duda me dices.");
eq("texto que no es un plan no se pierde", [raro.diet.tabs.length + raro.routine.tabs.length, raro.loose.length], [0, 2]);

/* ---------- Planes anteriores y guardado ---------- */
const old = { calories: "1,700 kcal", target: { kcal: 1700 }, meals: [{ name: "Desayuno", text: "Huevo" }, { name: "Cena", text: "Pollo" }], notes: "Agua" };
eq("dieta anterior sirve cualquier día", M.dietForDay(old, "domingo").meals.length, 2);
const oldR = { days: { lunes: "Pecho\nPress banca 4x10", martes: "Sentadilla 4x8", jueves: "Pecho\nPress banca 4x10" } };
const nr = M.normalizeRoutine(oldR);
eq("rutina anterior", [nr.tabs.map((t) => t.name), week(nr).slice(0, 4)], [["Pecho", "Martes", "Descanso total"], ["Pecho", "Martes", "Descanso total", "Pecho"]]);
const dd = M.toDietDoc(f.diet), rd = M.toRoutineDoc(f.routine);
eq("espejo de dieta", [dd.meals.length, dd.calories], [3, "2,100 kcal"]);
eq("espejo de rutina", [rd.days.lunes, rd.days.sabado], ["Press banca 4x10 · desc 90 seg\nAperturas 3x12 · drop set\nCardio: 20 min caminadora inclinada", ""]);
eq("guardar y volver a leer", M.toDietDoc(M.normalizeDiet(dd)), dd);
eq("la semana guarda null (para poder quitar un día)", M.toDietDoc(carbs.diet).week.miercoles, null);
const mg = M.mergePlan(f.diet, f.diet, { useWeek: true });
eq("fusionar no repite ids", new Set(mg.tabs.map((t) => t.id)).size, 6);
eq("sin valores undefined (Firestore los rechaza)", JSON.stringify(Object.values(dd.tabs[0])).includes("undefined") || Object.values({ ...dd, ...dd.tabs[0], ...rd, ...rd.tabs[0] }).some((v) => v === undefined), false);
eq("día de la semana", [M.dayKeyOf("2026-12-14"), M.dayKeyOf("2026-12-20")], ["lunes", "domingo"]);

console.log(`${ok} pruebas bien, ${bad} con error`);
process.exit(bad ? 1 : 0);
