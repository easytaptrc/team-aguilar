// Pruebas de la importación de programas de entrenamiento (no necesitan emuladores): node entrenamiento.test.mjs
import { readdirSync, readFileSync } from "node:fs";
import * as M from "../js/plan-model.js";
import * as P from "../js/plan-parser.js";
import { FORMATOS, SEMANA, TITULO } from "./programas.mjs";

let ok = 0, bad = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) ok++; else { bad++; console.log(`✗ ${name}\n   obtuvo  ${a}\n   esperaba ${b}`); } };
const six = (e) => [e.name, e.sets, e.reps, e.rest, e.tech, e.note];
const ex = (l) => six(P.parseExercise(l));
const read = (t) => P.parseProgram(t);
const R = (t) => read(t).routine;
const day = (r, k) => r.tabs.find((t) => t.id === r.week[k]);
const week = (r) => M.DAYS_ORDER.map((k) => day(r, k)?.name ?? null);
const names = (t) => M.exercisesOf(t).map((x) => x.name);
const total = (r) => r.tabs.reduce((n, t) => n + M.exercisesOf(t).length, 0);

/* ---------- 1. Caso de validación en ocho formatos: 34 ejercicios, 5 sesiones, 2 descansos totales ---------- */
const norm = (s) => String(s).replace(/segundos/g, "s").replace(/minutos/g, "min").replace(/\s+/g, " ").trim().toLowerCase();
for (const [k, text] of Object.entries(FORMATOS)) {
  const p = read(text), r = p.routine, days = M.DAYS_ORDER.map((d) => day(r, d)?.type);
  eq(`${k}: nombre`, r.name, TITULO);
  eq(`${k}: totales`, [total(r), r.tabs.filter((t) => t.type === "entreno").length, days.filter((t) => t === "descanso").length, M.unassignedDays(r).length, p.diet.tabs.length], [34, 5, 2, 0, 0]);
  eq(`${k}: sin renglones sueltos ni avisos`, [p.loose, p.warnings, M.checkRoutine(r)], [[], [], []]);
  SEMANA.forEach((d) => {
    const s = day(r, M.strip(d.day));
    eq(`${k}: ${d.day}`, [M.strip(s.name), s.items.map((e) => six(e).map(norm)), s.cardio, s.notes], [M.strip(d.name), d.ex.map((e) => e.map(norm)), "", ""]);
  });
  eq(`${k}: indicaciones en su apartado`, M.guideList(r).map((g) => g.key), ["warmup", "progress", "intensity", "rest", "technique", "notes"]);
  const saved = M.normalizeRoutine(JSON.parse(JSON.stringify(M.toRoutineDoc(r))));
  eq(`${k}: guardar y volver a leer`, [saved.name, saved.guides, saved.notes, saved.week, saved.tabs], [r.name, r.guides, r.notes, r.week, r.tabs.map((t) => ({ ...t, items: t.items }))]);
}

/* ---------- 2. Los dos ejemplos del requerimiento ---------- */
const ejemplo = ["Press convergente en máquina", "3", "8-10", "2-3 min", "Tempo 1-1-3", "Mantener los codos estables"];
eq("campos con coma", ex("Nombre del ejercicio: Press convergente en máquina, Series: 3, Reps: 8-10, Descanso: 2-3 min, Técnica: Tempo 1-1-3, Notas: Mantener los codos estables"), ejemplo);
eq("campos con barra", ex("Press convergente en máquina | 3 x 8-10 | Descanso: 2-3 min | Técnica: Tempo 1-1-3 | Nota: Mantener los codos estables"), ejemplo);

/* ---------- 3. Rangos, unidades y técnicas ---------- */
for (const [l, w] of [
  ["Curl alterno 3x10-12 por brazo", ["Curl alterno", "3", "10-12 por brazo", "", "", ""]],
  ["Zancadas 3 x 12 por pierna, descanso 60 segundos", ["Zancadas", "3", "12 por pierna", "60 segundos", "", ""]],
  ["PRESS BANCA 4X8 DESCANSO 2 MIN", ["PRESS BANCA", "4", "8", "2 MIN", "", ""]],
  ["Remo 4 series de 8 a 10 repeticiones, descanso 1-2 min, RPE 8", null],
  ["Extensión de cuádriceps 3x12-15 dropset en la última serie", null],
]) { const g = ex(l); if (w) eq(`renglón: ${l}`, g, w); else eq(`renglón con dosis: ${l}`, [!!g[1], !!g[2]], [true, true]); }
for (const t of ["RIR 2", "RPE 8", "drop set", "rest-pause", "superserie", "biserie", "triserie", "Tempo 3-1-1"]) eq(`técnica ${t}`, ex(`Press militar 4x10 · ${t}`)[4].toLowerCase(), t.toLowerCase());
eq("técnicas combinadas", ((e) => [/rir 1/i.test(e[4]), /drop ?set/i.test(e[4]), e[1], e[2], e[3]])(ex("Press inclinado 4x8-10 descanso 2 min RIR 1 + drop set")), [true, true, "4", "8-10", "2 min"]);
eq("dato que no está, queda vacío", ex("Press militar 4 series"), ["Press militar", "4", "", "", "", ""]);

for (const [l, w] of [
  ["Press de banca plano — 4×6-8 (2 min)", ["Press de banca plano", "4", "6-8", "2 min", "", ""]],
  ["Jalón neutro / 3 / 10-12 / 60 s", ["Jalón neutro", "3", "10-12", "60 s", "", ""]],
  ["Press de banca – pirámide 12-10-8-6 – descanso 2 min", ["Press de banca", "", "12-10-8-6", "2 min", "pirámide", ""]],
  ["Press militar 4x12-10-8-6", ["Press militar", "4", "12-10-8-6", "", "", ""]],
  ["Plancha: 40 s x 3 series (descanso 30 s)", ["Plancha", "3", "40 s", "30 s", "", ""]],
  ["Sentadilla con mochila: 15 reps x 4 series", ["Sentadilla con mochila", "4", "15", "", "", ""]],
  ["Sentadilla frontal: 3 x 6 RIR 2, descanso 2 min", ["Sentadilla frontal", "3", "6", "2 min", "RIR 2", ""]],
  ["Peso muerto rumano 4x8 – 2 min", ["Peso muerto rumano", "4", "8", "2 min", "", ""]],
  ["Sentadilla 4x", ["Sentadilla", "4", "", "", "", ""]],
  ["Remo con mancuerna x 12 por lado", ["Remo con mancuerna", "", "12 por lado", "", "", ""]],
  ["A1. Press con mancuernas 3x10", ["Press con mancuernas", "3", "10", "", "", ""]],
  ["Elev. laterales 3 x 15 reps, desc 45 seg", ["Elev. laterales", "3", "15", "45 seg", "", ""]],
  ["Curl en polea, Series: 3, Reps: 12, 10, 8, Descanso: 60 s", ["Curl en polea", "3", "12, 10, 8", "60 s", "", ""]],
]) { eq(`renglón: ${l}`, ex(l), w); const e = P.parseExercise(l); eq(`ida y vuelta: ${l}`, six(P.parseExercise(P.formatExercise(e))), six(e)); }

/* ---------- 4. Días ---------- */
const orden = R("Viernes: Pierna\nSentadilla 5x5\nPrensa 4x12\n\nLunes: Pecho\nPress banca 4x8\n\nMiércoles: Espalda\nRemo con barra 4x10");
eq("días en desorden", week(orden), ["Pecho", null, "Espalda", null, "Pierna", null, null]);
const num = R("Día 1 – Miércoles: Espalda\nRemo 4x10\nDía 2 – Viernes: Pecho\nPress banca 4x10\nDía 3 – Domingo: Pierna\nPrensa 4x10");
eq("el número de sesión no es el día", week(num), [null, null, "Espalda", null, "Pecho", null, "Pierna"]);
const sin = read("Día 1: Torso\nPress banca 4x8\nDía 2: Pierna\nSentadilla 4x8\nDía 3: Descanso\nDía 4: Brazo\nCurl 3x12");
eq("sin días de la semana: no se inventan", [M.unassignedDays(sin.routine).length, sin.warnings.some((w) => w.code === "order"), sin.routine.tabs.map((t) => t.name)], [7, true, ["Torso", "Pierna", "Descanso total", "Brazo"]]);
eq("repartir desde el lunes", [M.assignInOrder(sin.routine), week(sin.routine).slice(0, 5)], [4, ["Torso", "Pierna", "Descanso total", "Brazo", null]]);
const doble = R("LUNES Y JUEVES: EMPUJE\nPress banca 4x8\nFondos 3x10\nMARTES Y VIERNES: JALÓN\nDominadas 4x8\nMIÉRCOLES, SÁBADO Y DOMINGO: DESCANSO");
eq("misma sesión en dos días", [week(doble), doble.tabs.length, total(doble)], [["Empuje", "Jalón", "Descanso total", "Empuje", "Jalón", "Descanso total", "Descanso total"], 3, 3]);
const abrev = R("Lun - Pecho\nPress banca 4x10\nMie - Pierna\nSentadilla 4x10\nVie - Espalda\nRemo 4x10");
eq("días abreviados", week(abrev), ["Pecho", null, "Pierna", null, "Espalda", null, null]);

/* ---------- 5. Resumen de la semana + detalle ---------- */
const res = read(`# Torso / pierna

| Día | Entrenamiento |
|---|---|
| Lunes | Torso |
| Martes | Pierna |
| Miércoles | Descanso total |
| Jueves | Torso |
| Viernes | Pierna |
| Sábado | Descanso activo |
| Domingo | Descanso total |

## Torso
- Press banca: 4x8, descanso 2 min
- Remo con barra: 4x10, descanso 90 s

## Pierna
- Sentadilla: 4x8, descanso 3 min
- Curl femoral: 3x12, descanso 60 s`);
eq("resumen en tabla + detalle", [week(res.routine), total(res.routine), res.routine.tabs.length], [["Torso", "Pierna", "Descanso total", "Torso", "Pierna", "Descanso activo", "Descanso total"], 4, 4]);

const excel = R("Día\tEjercicio\tSeries\tReps\tDescanso\tNotas\nLunes\tSentadilla\t4\t8\t2 min\tProfunda\nLunes\tPress de banca\t4\t\t90 s\t\n\tRemo\t3\t10\t\t\nViernes\tPrensa\t4\t12\t90 s\t\nViernes\tCardio – bicicleta 20 min\t\t\t\tZona 2");
eq("copiado de Excel con celdas vacías", [day(excel, "lunes").items.map(six), day(excel, "viernes").items.length, day(excel, "viernes").cardio], [[["Sentadilla", "4", "8", "2 min", "", "Profunda"], ["Press de banca", "4", "", "90 s", "", ""], ["Remo", "3", "10", "", "", ""]], 1, "Cardio – bicicleta 20 min · Zona 2"]);
const res2 = R("Lunes: Pierna\nMiércoles: Torso\nViernes: Pierna\n\nPierna\nSentadilla 4x8\nPrensa 4x12\n\nTorso\nPress banca 4x8");
eq("resumen en texto + detalle", [week(res2).filter(Boolean), total(res2), res2.tabs.length], [["Pierna", "Torso", "Pierna"], 3, 2]);

/* ---------- 6. Descansos y cardio ---------- */
const car = R(`Lunes – Pierna
Sentadilla 4x8
Cardio: 20 min de caminadora inclinada

Martes – Cardio
Bicicleta 40 min zona 2

Miércoles – Descanso activo
Caminata de 30 minutos
Movilidad de cadera

Jueves – Descanso total
Sin entrenamiento. Prioriza el sueño.`);
eq("tipos de día", M.DAYS_ORDER.slice(0, 4).map((k) => day(car, k).type), ["entreno", "cardio", "activo", "descanso"]);
eq("cardio aparte de los ejercicios", [day(car, "lunes").cardio, total(car), day(car, "martes").cardio, day(car, "miercoles").cardio, day(car, "miercoles").notes], ["20 min de caminadora inclinada", 1, "Bicicleta 40 min zona 2", "Caminata de 30 minutos", "Movilidad de cadera"]);
eq("nota del descanso total", day(car, "jueves").notes, "Sin entrenamiento. Prioriza el sueño.");

/* ---------- 7. Indicaciones con cifras: nunca son ejercicios ---------- */
const ind = read(`Indicaciones generales
- Calienta 10 minutos y haz 2-3 series de aproximación de 10 repeticiones.
- Deja 1-2 repeticiones en reserva en las primeras 3 series.
- Cuando completes 3 series de 12 repeticiones, aumenta 2.5 kg.

Lunes: Pecho
Indicaciones de la sesión: haz 2 series de 15 repeticiones ligeras antes del press.
Press banca 4x10
Baja la barra en 3 segundos.
Aperturas 3x12

Martes: Espalda
Remo 4x10

Progresión
Semana 1: 3 series de 10 repeticiones
Semana 2: 3 series de 12 repeticiones
Descarga: en la semana 5 reduce a 2 series`);
eq("solo los ejercicios reales", ind.routine.tabs.map(names), [["Press banca", "Aperturas"], ["Remo"]]);
eq("indicación del ejercicio y de la sesión", [day(ind.routine, "lunes").items[0].note, /2 series de 15/.test(day(ind.routine, "lunes").notes)], ["Baja la barra en 3 segundos.", true]);
eq("progresión en su apartado", [/Semana 1: 3 series de 10/.test(ind.routine.guides.progress), /Semana 2/.test(ind.routine.guides.progress), /Descarga/.test(ind.routine.guides.progress)], [true, true, true]);

/* ---------- 8. Superseries, circuitos, subtítulos ---------- */
const sup = R(`Lunes: Brazo
Bíceps
Curl con barra 4x10
Tríceps
Copa a dos manos 4x12
Superserie 1:
A1. Curl martillo 3x12
A2. Extensión en polea 3x15
Superserie: Curl predicador 3x10 + Press francés 3x12`);
const lu = day(sup, "lunes");
eq("superseries y subtítulos", [names(lu), lu.items.filter((x) => x.heading).map((x) => x.name)], [["Curl con barra", "Copa a dos manos", "Curl martillo", "Extensión en polea", "Curl predicador", "Press francés"], ["Bíceps", "Tríceps", "Superserie 1"]]);
eq("la superserie queda en la técnica", lu.items.slice(-2).map((x) => /superserie/i.test(x.tech)), [true, true]);

const a1 = day(R("Lunes: Brazo\nA1. Curl martillo 3x12\nA2. Copa 3x12\nB1) Curl predicador 3x10\nB2) Press francés 3x10\nPlancha 3x30 s"), "lunes");
eq("A1/A2 sin título quedan como superserie", a1.items.map((x) => [x.name, x.tech]), [["Curl martillo", "Superserie A"], ["Copa", "Superserie A"], ["Curl predicador", "Superserie B"], ["Press francés", "Superserie B"], ["Plancha", ""]]);
const cir = read("Lunes: Cuerpo completo\nPrensa 4x12\nCircuito final (3 rondas, 30 s de trabajo, 15 s de pausa)\n- Sentadilla con salto\n- Burpees");
eq("circuito: la dosis está en el título", [day(cir.routine, "lunes").items.map((x) => [x.name, !!x.heading]), M.checkRoutine(cir.routine).filter((w) => w.item !== undefined)], [[["Prensa", false], ["Circuito final (3 rondas, 30 s de trabajo, 15 s de pausa)", true], ["Sentadilla con salto", false], ["Burpees", false]], []]);

/* ---------- 9. Datos incompletos o dudosos: aviso concreto, sin valores inventados ---------- */
const inc = read("Lunes: Pecho\n1. Press banca 4x10\n2. Aperturas con mancuerna\n3. Fondos 3 series\n4. Cruces en polea 12 reps");
eq("faltantes vacíos", day(inc.routine, "lunes").items.map((x) => [x.name, x.sets, x.reps]), [["Press banca", "4", "10"], ["Aperturas con mancuerna", "", ""], ["Fondos", "3", ""], ["Cruces en polea", "", "12"]]);
eq("avisos con campo exacto", M.checkRoutine(inc.routine).filter((w) => w.item !== undefined).map((w) => [w.code, w.item, w.field]), [["dose", 1, "sets"], ["reps", 2, "reps"], ["sets", 3, "sets"]]);
const dup = read("Lunes: Pecho\nPress banca 4x10\nLunes: Pierna\nSentadilla 4x10");
eq("día repetido: se avisa y no se borra", [dup.routine.tabs.length, dup.warnings.map((w) => w.code), total(dup.routine)], [2, ["twice"], 2]);
eq("posible inversión", M.checkRoutine(R("Lunes: Pecho\nPress banca 12x4")).some((w) => w.code === "swap"), true);

/* ---------- 10. Entrenamiento y nutrición en el mismo texto ---------- */
const mix = read(`Plan nutricional
Desayuno
3 huevos
Comida
150 g de pollo
Cena
Atún

Entrenamiento
Lunes: Pecho
Press banca
Series: 4
Reps: 8-10

Martes: Descanso total

Indicaciones generales
Duerme 8 horas`);
eq("texto mezclado", [mix.diet.tabs.length, mix.diet.tabs[0]?.meals.length, mix.routine.tabs.map((t) => t.name), day(mix.routine, "lunes")?.items.map(six), mix.routine.notes], [1, 3, ["Pecho", "Descanso total"], [["Press banca", "4", "8-10", "", "", ""]], "Duerme 8 horas"]);
const solo = read("Lunes: Pecho\nPress banca 4x10\n\nIndicaciones generales\nComida previa: 1 hora antes de entrenar\nToma 3 L de agua");
eq("mencionar la comida no crea un plan de nutrición", [solo.diet.tabs.length, total(solo.routine)], [0, 1]);

/* ---------- 11. Programas largos y textos raros ---------- */
const largo = Array.from({ length: 6 }, (_, d) => `${M.DAY_LABEL[M.DAYS_ORDER[d]]}: Sesión completa ${d + 1}\n${Array.from({ length: 60 }, (_, i) => `${i + 1}. Press variante ${String.fromCharCode(97 + (i % 26))}${i}z con mancuerna | ${3 + (i % 3)} x 8-${10 + (i % 5)} | Descanso: 90 s | Técnica: RIR ${i % 4} | Nota: controla la bajada`).join("\n")}`).join("\n\n");
const t0 = performance.now(), L = R(largo), ms = performance.now() - t0;
eq("360 ejercicios", [total(L), L.tabs.length], [360, 6]);
eq("360 ejercicios en menos de 2 s", ms < 2000, true);
for (const [k, t] of Object.entries({ vacío: "", espacios: " \n\t\n", símbolos: "---\n***\n| | |\n", html: "<img src=x onerror=alert(1)>", "línea enorme": "a ".repeat(60000), "números": "1 2 3\n4x\nx4\n5,6,7", "barras": "|".repeat(5000), "guiones y dígitos": "1-2-3-4-5-6-7-8-9-".repeat(800) })) {
  const a = performance.now(); let r = null; try { r = read(t); } catch (e) { r = e.message; }
  eq(`texto raro (${k}) no falla ni se traba`, [typeof r, performance.now() - a < 3000], ["object", true]);
}

/* ---------- 12. Programas publicados antes de esta versión ---------- */
const v5 = { tabs: [{ id: "a", name: "Pecho", type: "entreno", text: "Press banca 4x10 · desc 90 s\nAperturas 3x12 · drop set", cardio: "20 min", notes: "Calienta" }], week: { lunes: "a" }, notes: "Agua" };
const nv = M.normalizeRoutine(v5);
eq("plan con texto → seis campos", [nv.tabs[0].items.map(six), nv.notes, nv.guides.warmup, nv.name], [[["Press banca", "4", "10", "90 s", "", ""], ["Aperturas", "3", "12", "", "drop set", ""]], "Agua", "", ""]);
eq("el texto se sigue guardando para versiones viejas de la app", M.toRoutineDoc(nv).tabs[0].text, v5.tabs[0].text);

/* ---------- 12b. Casos encontrados con el lote de control ---------- */
{
  let r = read("Día 1: Pecho\nPress banca 4x8\n\nDía 2 y 3: Descanso total\n\nDía 4: Pierna\nSentadilla 4x8\n\nDía 5: Descanso total").routine; M.assignInOrder(r);
  eq("los descansos numerados conservan su lugar al repartir", ["lunes", "martes", "miercoles", "jueves", "viernes"].map((k) => day(r, k).type), ["entreno", "descanso", "descanso", "entreno", "descanso"]);
  r = read("Lunes (mañana) — Cardio\n30 minutos de caminata inclinada\n\nLunes (tarde) — Empuje\nPress banca 4x8\nFondos 3x10\n\nMartes: Descanso").routine;
  eq("dos turnos del mismo día quedan juntos", [r.tabs.length, M.exercisesOf(day(r, "lunes")).length, /mañana/.test(day(r, "lunes").cardio) && /30 minutos/.test(day(r, "lunes").cardio)], [2, 2, true]);
  r = read("Lunes - Espalda\nRemo con barra: 4 x 8, descanso 90 s\n\nSUPERSERIE DE BRAZOS (3 rondas)\na) Curl con barra: 3 x 10\nb) Fondos en banco: 3 x 12\n\nMartes - Cuerpo completo\nCaminata del granjero: 3 x 40 m\nIntervalos: 6 repeticiones de 400 m con 90 seg de caminata").routine;
  eq("título de superserie y lista con letras", M.exercisesOf(day(r, "lunes")).map((e) => [e.name, e.tech]), [["Remo con barra", ""], ["Curl con barra", ""], ["Fondos en banco", ""]]);
  eq("la caminata del granjero es ejercicio y los intervalos son cardio", [M.exercisesOf(day(r, "martes")).map((e) => e.name), /^Intervalos/.test(day(r, "martes").cardio)], [["Caminata del granjero"], true]);
  eq("descanso activo con minutos", (({ type, cardio }) => [type, cardio])(day(read("Lunes - Pecho\nPress banca 4x8\nSábado – Descanso activo: 30 minutos de caminata").routine, "sabado")), ["activo", "30 minutos de caminata"]);
  const xls = read("Programa\tFuerza base\nSesión\tEjercicio\nLunes — Pecho\t\n\tPress banca 4x8\nIndicaciones generales\t\nCalentamiento\t5 min de bici\nProgresión\tSube 2.5 kg\nRecomendaciones\tDuerme 8 horas").routine;
  eq("Excel exportado por la app: nombre y temas", [xls.name, xls.guides.warmup, xls.guides.progress, xls.notes], ["Fuerza base", "5 min de bici", "Sube 2.5 kg", "Duerme 8 horas"]);
}

/* ---------- 13. Programas completos escritos aparte (muestras/): sesiones, días, tipos y cada dato de cada ejercicio ---------- */
const dir = new URL("./muestras/", import.meta.url), flat = (x) => M.strip(String(x)).replace(/segundos?|segs?\.?/g, "s").replace(/minutos?/g, "min").replace(/[^a-z0-9%+]+/g, " ").replace(/(\d)\s*(s|min)\b/g, "$1$2").trim();
for (const file of readdirSync(dir).filter((x) => x.endsWith(".txt")).sort()) {
  const p = read(readFileSync(new URL(file, dir), "utf8")), w = JSON.parse(readFileSync(new URL(file.replace(".txt", ".json"), dir), "utf8")), r = p.routine, id = file.slice(0, 3), none = r.tabs.filter((t) => !M.daysOfTab(r, t.id).length);
  eq(`${id}: nombre, sesiones y sin nutrición`, [flat(r.name), new Set(w.sesiones.map((s) => s.tipo === "descanso" ? "descanso" : s)).size, p.diet.tabs.length], [flat(w.nombre), new Set(r.tabs.map((t) => (t.type === "descanso" ? "descanso" : t))).size, 0]);
  w.sesiones.forEach((s) => {
    const t = s.dias.length ? day(r, M.strip(s.dias[0])) : none.shift(), at = `${id} ${s.dias.join(" y ") || "sin día"} ${s.nombre}`;
    eq(`${at}: tipo, cardio y ejercicios`, [t?.type, !!t?.cardio, t && M.exercisesOf(t).length], [s.tipo, s.cardio, s.ejercicios.length]);
    s.ejercicios.forEach((e, i) => {
      const g = t && six(M.exercisesOf(t)[i] || {}).map(flat), x = e.map(flat); if (!g) return;
      // El título del bloque (superserie, circuito) se guarda como subtítulo, no repetido en cada ejercicio
      eq(`${at}: ${e[0]}`, [...g.slice(0, 4), g[4].includes(x[4]) || /^(superserie|circuito)/.test(x[4]), g[5].includes(x[5])], [...x.slice(0, 4), true, true]);
    });
  });
}

console.log(`${ok} pruebas bien, ${bad} con error · 360 ejercicios en ${Math.round(ms)} ms`);
process.exit(bad ? 1 : 0);
