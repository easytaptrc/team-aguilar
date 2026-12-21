// Pruebas del módulo de nutrición por opciones (no necesitan emuladores): node nutricion.test.mjs
// Ingredientes, opciones por comida, importación, compatibilidad con planes anteriores, totales, equivalencias,
// lista de supermercado, validación de lo importado y migración.
import * as N from "../js/nutri-model.js";
import * as M from "../js/plan-model.js";
import * as P from "../js/plan-parser.js";

let ok = 0, bad = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) ok++; else { bad++; console.log(`✗ ${name}\n   obtuvo  ${a}\n   esperaba ${b}`); } };
const ing = (l) => { const x = N.parseIngredient(l); return [x.name, x.qty, x.unit, x.state, x.note]; };

/* ---------- Ingredientes ---------- */
eq("gramos con estado", ing("150 g de pechuga de pollo (peso crudo)"), ["Pechuga de pollo", 150, "g", "crudo", ""]);
eq("cantidad al final", ing("Pechuga de pollo 150 g"), ["Pechuga de pollo", 150, "g", "", ""]);
eq("con dos puntos", ing("Avena: 40 g"), ["Avena", 40, "g", "", ""]);
eq("piezas sin unidad", ing("2 huevos enteros"), ["Huevos enteros", 2, "pz", "", ""]);
eq("fracción", ing("1/2 taza de avena"), ["Avena", 0.5, "taza", "", ""]);
eq("mixto con símbolo", ing("1 ½ tazas de arroz cocido"), ["Arroz", 1.5, "taza", "cocido", ""]);
eq("palabra", ing("Media taza de frijoles"), ["Frijoles", 0.5, "taza", "", ""]);
eq("una", ing("Una manzana"), ["Manzana", 1, "pz", "", ""]);
eq("scoop", ing("1 scoop de proteína whey"), ["Proteína whey", 1, "scoop", "", ""]);
eq("mililitros", ing("200 ml de leche de almendra"), ["Leche de almendra", 200, "ml", "", ""]);
eq("cantidad entre paréntesis", ing("Tortillas de maíz (2 piezas)"), ["Tortillas de maíz", 2, "pz", "", ""]);
eq("nota que no es cantidad", ing("1 cda de aceite de oliva (10 ml)"), ["Aceite de oliva", 1, "cda", "", "10 ml"]);
eq("sin cantidad", ing("Café negro"), ["Café negro", null, "", "", ""]);
eq("al gusto", ing("Sal y pimienta al gusto"), ["Sal y pimienta", null, "", "", "al gusto"]);
eq("rango no se adivina", ing("3-4 nueces"), ["3-4 nueces", null, "", "", ""]);
eq("pegado", ing("120g arroz blanco cocido"), ["Arroz blanco", 120, "g", "cocido", ""]);
eq("kilos", ing("1.5 kg de papa"), ["Papa", 1.5, "kg", "", ""]);
eq("cucharadita", ing("1 cdta de canela"), ["Canela", 1, "cdta", "", ""]);
eq("porción", ing("2 porciones de fruta"), ["Fruta", 2, "porcion", "", ""]);
eq("texto original guardado", N.parseIngredient("- 3-4 nueces").raw, "3-4 nueces");
eq("varios en un renglón", N.splitIngredientLine("3 claras + 1 huevo"), ["3 claras", "1 huevo"]);
eq("comas con cantidades", N.splitIngredientLine("150 g de pollo, 1 taza de arroz, ensalada"), ["150 g de pollo", "1 taza de arroz", "ensalada"]);
eq("comas sin cantidades no se separan", N.splitIngredientLine("Ensalada de lechuga, pepino y jitomate"), ["Ensalada de lechuga, pepino y jitomate"]);
eq("texto de ingrediente", N.ingredientText(N.parseIngredient("1/2 taza de avena")), "½ taza de avena");
eq("macros en texto", N.macrosIn("420 kcal · P 30 g · C 45 g · G 12 g"), { kcal: 420, p: 30, c: 45, f: 12 });
eq("macros con palabras", N.macrosIn("Calorías: 350, Proteína 25g, Carbohidratos 40g, Grasas 9g"), { kcal: 350, p: 25, c: 40, f: 9 });
eq("hora del nombre", N.splitTime("Desayuno (7:30 am)"), { name: "Desayuno", time: "7:30 am" });
eq("hora con guion", N.splitTime("Comida - 14:00"), { name: "Comida", time: "14:00" });
eq("sin hora", N.splitTime("Comida 2"), { name: "Comida 2", time: "" });

/* ---------- Opciones dentro de una comida ---------- */
const desayuno = `Elige una opción
Opción 1: Huevos con avena (420 kcal)
- 3 claras + 1 huevo
- 40 g de avena
P 30 g / C 45 g / G 10 g
Preparación: cocina los huevos a la plancha.
Opción 2: Yogurt griego y fruta
200 g de yogurt griego natural
1 plátano
Opción 3: Sándwich de pollo
2 rebanadas de pan integral
100 g de pechuga de pollo cocida
Nota: puedes agregar mostaza`;
const r = N.parseMealText(desayuno, "m0");
eq("tres opciones", r.options.map((o) => o.name), ["Huevos con avena", "Yogurt griego y fruta", "Sándwich de pollo"]);
eq("macros de la opción", [r.options[0].kcal, r.options[0].p, r.options[0].c, r.options[0].f], [420, 30, 45, 10]);
eq("sin macros = no especificado (null, no 0)", [r.options[1].kcal, r.options[1].p], [null, null]);
eq("ingredientes por opción", r.options.map((o) => o.ingredients.length), [3, 2, 2]);
eq("preparación y nota", [r.options[0].prep, r.options[2].coach], ["cocina los huevos a la plancha.", "puedes agregar mostaza"]);
eq("indicación antes de las opciones", r.notes, "Elige una opción");
eq("ids estables", r.options.map((o) => o.id), ["m0o0", "m0o1", "m0o2"]);
eq("una sola opción sin encabezado", N.parseMealText("Licuado de proteína\n1 scoop de proteína\n1 plátano").options.length, 1);
eq("opción con ingredientes en el encabezado", N.parseMealText("Opción 1: 3 claras + 40 g de avena\nOpción 2: 200 g de yogurt").options.map((o) => [o.name, o.ingredients.length]), [["", 2], ["", 1]]);
eq("opción A / B", N.parseMealText("Opción A - Avena con fruta\n40 g avena\nOpción B - Pan con huevo\n2 huevos").options.map((o) => o.name), ["Avena con fruta", "Pan con huevo"]);
eq("pesos en crudo", N.parseMealText("Opción 1\n150 g de pollo\n(Pesos en crudo)\nOpción 2\n120 g de res").options[0].basis, "crudo");
{
  const meal = N.normalizeMeal({ name: "Desayuno (7:30 am)", text: desayuno }, 0);
  const again = N.parseMealText(N.mealText(meal), "m0");
  eq("ida y vuelta del texto", again.options.map((o) => [o.name, o.ingredients.map(N.ingredientText), o.kcal]), meal.options.map((o) => [o.name, o.ingredients.map(N.ingredientText), o.kcal]));
  eq("hora separada", [meal.name, meal.time], ["Desayuno", "7:30 am"]);
}

/* ---------- Importar un programa completo ---------- */
const programa = `PLAN DE NUTRICIÓN

DÍAS DE ENTRENAMIENTO (lunes, martes, jueves y viernes) - 2,200 kcal
Proteína 170 g · Carbohidratos 230 g · Grasas 65 g

Desayuno (7:00 am)
Opción 1: Huevos con avena
3 claras + 1 huevo
40 g de avena
Opción 2: Yogurt griego y fruta
200 g de yogurt griego
1 taza de fresas
Opción 3: Sándwich de pollo
2 rebanadas de pan integral
100 g de pechuga de pollo

Pre-entrenamiento
1 plátano
1 scoop de proteína

Comida (2:00 pm)
Opción 1: Pollo con arroz
150 g de pechuga de pollo (peso crudo)
1 taza de arroz cocido
Opción 2: Res con papa
150 g de bistec de res
200 g de papa

Post-entrenamiento
1 scoop de proteína whey
5 g de creatina

Cena
Opción 1: Atún
1 lata de atún en agua
2 tostadas horneadas
Opción 2: Quesadillas
2 tortillas de maíz
60 g de queso panela

DESCANSO ACTIVO (miércoles y sábado) - 1,900 kcal
Desayuno
Opción 1: Omelette
3 claras + 1 huevo
Opción 2: Avena
40 g de avena
Comida
180 g de salmón
Ensalada verde libre
Cena
200 g de yogurt griego

DESCANSO TOTAL (domingo) - 1,700 kcal
Desayuno
2 huevos
Comida
150 g de pollo
Cena
1 lata de atún

Indicaciones generales
Toma 3 litros de agua al día.
Pesa los alimentos en crudo cuando se indique.`;
const pr = P.parseProgram(programa, { only: "diet" });
const dn = M.normalizeDiet(pr.diet);
eq("tipos de día", dn.tabs.map((t) => [t.type, t.target.kcal]), [["entreno", 2200], ["activo", 1900], ["descanso", 1700]]);
eq("macros del día", [dn.tabs[0].target.p, dn.tabs[0].target.c, dn.tabs[0].target.f], [170, 230, 65]);
eq("comidas del día de entrenamiento", dn.tabs[0].meals.map((m) => [m.name, m.time, m.options.length]), [["Desayuno", "7:00 am", 3], ["Pre-entrenamiento", "", 1], ["Comida", "2:00 pm", 2], ["Post-entrenamiento", "", 1], ["Cena", "", 2]]);
eq("nombres de los platillos", dn.tabs[0].meals[0].options.map((o) => o.name), ["Huevos con avena", "Yogurt griego y fruta", "Sándwich de pollo"]);
eq("ingredientes del desayuno 1", dn.tabs[0].meals[0].options[0].ingredients.map((x) => [x.name, x.qty, x.unit]), [["Claras", 3, "pz"], ["Huevo", 1, "pz"], ["Avena", 40, "g"]]);
eq("estado crudo", dn.tabs[0].meals[2].options[0].ingredients[0].state, "crudo");
eq("semana", M.DAYS_ORDER.map((k) => dn.tabs.find((t) => t.id === dn.week[k])?.type), ["entreno", "entreno", "activo", "entreno", "entreno", "activo", "descanso"]);
eq("indicaciones generales", dn.notes, "Toma 3 litros de agua al día.\nPesa los alimentos en crudo cuando se indique.");
eq("sin renglones perdidos", pr.loose, []);
eq("lo importado no inventa cifras", N.checkDietPlan(dn, programa).filter((w) => w.code === "extra"), []);
{
  const doc = M.toDietDoc(dn), back = M.normalizeDiet(doc);
  eq("guardar y volver a leer", back.tabs.map((t) => t.meals.map((m) => m.options.map((o) => [o.id, o.name, o.ingredients.length]))), dn.tabs.map((t) => t.meals.map((m) => m.options.map((o) => [o.id, o.name, o.ingredients.length]))));
  eq("formato nuevo marcado", [doc.schema, doc.tolerance], [2, 5]);
  eq("espejo de texto para versiones anteriores", doc.tabs[0].meals[0].text.split("\n")[0], "Opción 1: Huevos con avena");
  eq("espejo de comidas", doc.meals.length, 5);
}

// Menús completos repetidos → una comida con sus opciones
const menus = `Menú 1
Desayuno
2 huevos
Comida
150 g de pollo
Cena
1 lata de atún

Menú 2
Desayuno
40 g de avena
Comida
150 g de res
Cena
200 g de yogurt

Menú 3
Desayuno
2 tostadas con aguacate
Comida
150 g de pescado
Cena
2 quesadillas`;
const mr = M.normalizeDiet(P.parseProgram(menus, { only: "diet" }).diet);
eq("menús juntados en un protocolo", [mr.tabs.length, mr.tabs[0].meals.map((m) => [m.name, m.options.length])], [1, [["Desayuno", 3], ["Comida", 3], ["Cena", 3]]]);
eq("opciones en orden", mr.tabs[0].meals[1].options.map((o) => o.ingredients[0].name), ["Pollo", "Res", "Pescado"]);
const opciones = `OPCIÓN 1
Desayuno
2 huevos
Cena
Atún
OPCIÓN 2
Desayuno
Avena
Cena
Pollo`;
const orr = M.normalizeDiet(P.parseProgram(opciones, { only: "diet" }).diet);
eq("«OPCIÓN 1/2» de día completo", orr.tabs[0].meals.map((m) => m.options.length), [2, 2]);
// Las calorías de una opción no son la meta del día
const kc = M.normalizeDiet(P.parseProgram("Plan 2,000 kcal\nDesayuno\nOpción 1: Avena\n40 g de avena\n350 kcal\nOpción 2: Huevos\n2 huevos\n300 kcal\nCena\n150 g de pollo", { only: "diet" }).diet);
eq("kcal de opción ≠ meta", [kc.tabs[0].target.kcal, kc.tabs[0].meals[0].options.map((o) => o.kcal)], [2000, [350, 300]]);

/* ---------- Planes anteriores siguen funcionando ---------- */
const viejo = { calories: "1,700 kcal", target: { kcal: 1700 }, meals: [{ name: "Desayuno", text: "2 huevos\n1 tortilla" }, { name: "Cena", text: "Pollo" }], notes: "Agua" };
const vn = M.normalizeDiet(viejo);
eq("plan anterior: una opción por comida", vn.tabs[0].meals.map((m) => [m.id, m.options.length, m.options[0].ingredients.length]), [["m0", 1, 2], ["m1", 1, 1]]);
eq("plan anterior: texto original intacto", vn.tabs[0].meals[0].text, "2 huevos\n1 tortilla");
eq("plan anterior por día", M.dietForDay(viejo, "domingo").meals.length, 2);
const conOpciones = { tabs: [{ id: "t1", name: "Plan", type: "custom", meals: [{ name: "Desayuno", text: "Opción 1: Avena\n40 g de avena\nOpción 2: Huevo\n2 huevos" }] }], week: { lunes: "t1" } };
eq("plan anterior con opciones en texto", M.normalizeDiet(conOpciones).tabs[0].meals[0].options.length, 2);

/* ---------- Registro del día ---------- */
const meals = dn.tabs[0].meals;
eq("completada por registro nuevo", N.mealDone({ meals: { [meals[0].id]: { o: "x" } } }, meals[0], 0), true);
eq("completada por registro anterior (índice)", N.mealDone({ done: { 0: true } }, meals[0], 0), true);
eq("registro nuevo ignora índices viejos", N.mealDone({ meals: {}, done: { 0: true } }, meals[0], 0), false);
eq("opción única = planeada", N.plannedOption(meals[1], {}).id, meals[1].options[0].id);
eq("varias opciones sin elegir = sin planear", N.plannedOption(meals[0], {}), null);
{
  const o1 = { ...meals[0].options[0], kcal: 400, p: 30, c: 40, f: 10 }, o2 = { ...meals[0].options[1], kcal: 300, p: 25, c: 30, f: 8 };
  const ms = [{ ...meals[0], options: [o1, o2, meals[0].options[2]] }, { ...meals[1], options: [{ ...meals[1].options[0], kcal: 250, p: 20, c: 35, f: 2 }] }, meals[4]];
  const log = { sel: { [ms[0].id]: o2.id }, meals: { [ms[1].id]: N.completionRecord(ms[1], ms[1].options[0]) } };
  const s = N.daySummary(ms, log, { kcal: 2200, p: 170 });
  eq("planeado = opciones elegidas", [s.planned.kcal, s.planned.unplanned], [550, 1]);
  eq("registrado = solo lo completado", [s.logged.kcal, s.done, s.total], [250, 1, 3]);
  eq("objetivo del coach aparte", [s.target.kcal, s.target.p, s.target.c], [2200, 170, null]);
  eq("consultar o elegir no cuenta como consumido", N.daySummary(ms, { sel: { [ms[0].id]: o1.id } }).logged.kcal, 0);
  // El historial conserva lo que se comió aunque el coach cambie el menú
  const rec = N.completionRecord(ms[0], o1);
  o1.kcal = 999;
  eq("historial con copia de valores", N.recordValues(rec).kcal, 400);
  eq("dato faltante se cuenta aparte", N.sumValues([{ kcal: 100 }, { kcal: null }]).missing.kcal, 1);
}

/* ---------- Equivalencia entre opciones ---------- */
{
  const m = { options: [{ id: "a", kcal: 400 }, { id: "b", kcal: 410 }, { id: "c", kcal: 480 }].map((o) => ({ name: "", ...o })) };
  const c = N.compareOptions(m, 5);
  eq("referencia = mediana", c.ref, 410);
  eq("fuera de tolerancia", c.outside, ["c"]);
  eq("diferencia en %", c.rows.map((x) => x.diff), [-2.4, 0, 17.1]);
  eq("tolerancia del coach", N.compareOptions(m, 20).warn, false);
  eq("diferencia intencional no avisa", N.compareOptions({ ...m, same: true }, 5).warn, false);
  eq("sin calorías no se compara", N.compareOptions({ options: [{ id: "a", kcal: null }, { id: "b", kcal: 300 }] }).unknown, 1);
}

/* ---------- Lista de supermercado ---------- */
{
  const o = (lines, basis = "") => N.normalizeOption({ basis, ingredients: lines.map(N.parseIngredient) }, "o");
  const g = N.groceryList([
    { option: o(["150 g de pechuga de pollo", "1 taza de arroz", "2 huevos"]), times: 2 },
    { option: o(["0.2 kg de pechuga de pollo", "1/2 taza de arroz", "Huevo x1", "1 cda de aceite de oliva"]) },
    { option: o(["150 g de pollo cocido", "Sal al gusto", "200 ml de leche", "1 l de leche"]) },
  ]);
  const flat = Object.fromEntries(g.flatMap((x) => x.items.map((i) => [`${i.name}${i.state ? `|${i.state}` : ""}`, [x.key, i.amounts, i.unknown]])));
  eq("suma g con kg", flat["Pechuga de pollo"], ["proteinas", ["500 g"], 0]);
  eq("suma tazas", flat["Arroz"], ["cereales", ["2½ tazas"], 0]);
  eq("plural y singular juntos", flat["Huevos"], ["proteinas", ["5 piezas"], 0]);
  eq("crudo y cocido separados", flat["Pollo|cocido"], ["proteinas", ["150 g"], 0]);
  eq("ml con L", flat["Leche"], ["lacteos", ["1.2 L"], 0]);
  eq("sin cantidad se avisa", flat["Sal"], ["otros", [], 1]);
  eq("grasas", flat["Aceite de oliva"][0], "grasas");
  const mix = N.groceryList([{ option: o(["40 g de avena", "1 taza de avena"]) }]);
  eq("unidades incompatibles no se mezclan", mix[0].items[0].amounts, ["40 g", "1 taza"]);
  eq("texto para compartir", N.groceryText(mix, { title: "Súper" }).split("\n"), ["Súper", "", "CEREALES Y CARBOHIDRATOS", "• Avena: 40 g + 1 taza"]);
  eq("categorías", ["Plátano", "Espinacas", "Queso panela", "Crema de cacahuate", "Frijoles", "Leche de almendra", "Café"].map(N.categoryOf), ["frutas", "verduras", "lacteos", "grasas", "cereales", "lacteos", "otros"]);
}

{
  const o = { basis: "crudo", ingredients: [{ name: "Pollo", qty: 150, unit: "g" }, { name: "Fresas", qty: 100, unit: "g" }, { name: "Proteína whey", qty: 1, unit: "scoop" }] };
  const o2 = { basis: "", ingredients: [{ name: "Proteína whey", qty: 0.5, unit: "scoop" }] };
  const g = N.groceryList([{ option: o }, { option: o2 }]).flatMap((x) => x.items).map((x) => [x.name, x.state, x.amounts.join("+")]);
  eq("crudo solo en lo que se pesa y se cocina", g, [["Pollo", "crudo", "150 g"], ["Proteína whey", "", "1½ scoops"], ["Fresas", "", "100 g"]]);
}

{
  const d = M.normalizeDiet({ calories: "2,000 kcal", macros: "P 150 g · C 200 g · G 60 g", meals: [{ name: "Desayuno", text: "Avena" }] });
  eq("plan anterior: metas desde el texto", d.tabs[0].target, { kcal: 2000, p: 150, c: 200, f: 60 });
}

{
  const meals = P.parseProgram("Desayuno 7:00 am\n60 g de avena\nComida 2:00 pm\n180 g de pollo\nComida 3\n1 manzana", { only: "diet" }).diet;
  const ms = (meals.tabs?.[0]?.meals || meals.meals).map((m) => [m.name, m.text]);
  eq("«Comida 2:00 pm» es horario, no Comida 2", ms, [["Desayuno 7:00 am", "60 g de avena"], ["Comida 2:00 pm", "180 g de pollo"], ["Comida 3", "1 manzana"]]);
}

{
  // Contador «fuera del plan» vinculado: 1,800 del plan + 300 fuera del plan = 2,100
  const meals = [{ id: "a", name: "Desayuno", options: [{ id: "a1", kcal: 600, p: 40, c: 60, f: 20 }] }, { id: "b", name: "Comida", options: [{ id: "b1", kcal: 1200, p: 90, c: 120, f: 30 }, { id: "b2", kcal: 1150 }] }];
  const log = { meals: { a: { o: "a1", k: 600, p: 40, c: 60, f: 20 }, b: { o: "b1", k: 1200, p: 90, c: 120, f: 30 } }, items: [{ kcal: 300, p: 10, c: 30, f: 15 }] };
  const t = N.dayIntake(log, meals, N.extraTotal(log.items));
  eq("plan + fuera del plan", [t.kcal, t.plan.kcal, t.extra.kcal, t.p, t.partial], [2100, 1800, 300, 140, false]);
  eq("solo fuera del plan", N.dayIntake({ items: [{ kcal: 250, p: 5 }] }, meals, N.extraTotal([{ kcal: 250, p: 5 }])).kcal, 250);
  eq("día anterior marcado por índice usa la opción planeada", N.dayIntake({ done: { "0": true } }, meals).kcal, 600);
  const u = N.dayIntake({ done: { "1": true } }, meals);
  eq("comida sin opción elegida: total «al menos»", [u.kcal, u.partial], [0, true]);
  eq("copia guardada aunque el coach quite la comida", N.dayIntake({ meals: { zz: { k: 400 } } }, meals).kcal, 400);
  const st = N.adherenceStats({ diet: { tabs: [{ id: "t", type: "entreno", meals, target: { kcal: 2000 } }], week: { lunes: "t", martes: "t", miercoles: "t", jueves: "t", viernes: "t", sabado: "t", domingo: "t" } },
    logs: new Map([["2026-12-14", log]]), from: "2026-12-14", to: "2026-12-14", today: "2026-12-20", extraOf: (l) => N.extraTotal(l?.items) });
  eq("adherencia: promedio incluye fuera del plan", [st.avg.kcal, st.avg.extra], [2100, 300]);
  // El día se lee con el protocolo con el que se registró (log.proto), aunque el coach cambie el calendario después
  const all = (id) => Object.fromEntries(["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"].map((d) => [d, id]));
  const d2 = { tabs: [{ id: "t", meals }, { id: "t2", meals: [] }], week: all("t") };
  eq("protocolo del registro", [N.logTabFor(d2, null, "2026-12-14", { proto: "t2" })?.id, N.logTabFor(d2, null, "2026-12-14", { proto: "borrado" })?.id, N.logTabFor(d2, null, "2026-12-14", null)?.id], ["t2", "t", "t"]);
  // Opciones más elegidas: una comida anterior marcada sin copia no recorre las demás
  const st2 = N.adherenceStats({ diet: { tabs: [{ id: "t", meals }], week: all("t") }, logs: new Map([["2026-12-14", { done: { "0": true }, meals: { b: { o: "b1", n: "Pollo" } } }]]), from: "2026-12-14", to: "2026-12-14", today: "2026-12-20" });
  eq("opción acreditada a su comida", st2.days[0].options, [{ meal: "Comida", mealId: "b", id: "b1", name: "Pollo" }]);
}

/* ---------- Validación de lo importado ---------- */
{
  const d = M.normalizeDiet({ tabs: [{ id: "t", name: "P", meals: [{ name: "Desayuno", options: [{ id: "a", name: "Avena", kcal: 999, ingredients: [{ name: "Avena", qty: 40, unit: "g" }] }, { id: "b", name: "Avena", kcal: 300, ingredients: [{ name: "Avena", qty: 40, unit: "g" }] }] }] }], week: {} });
  const w = N.checkDietPlan(d, "Desayuno Avena 40 g 300 kcal");
  eq("cifra inventada", w.filter((x) => x.code === "extra").map((x) => x.option), ["a"]);
  eq("opción duplicada", w.filter((x) => x.code === "dupopt").map((x) => x.option), ["b"]);
  const v = M.normalizeDiet({ tabs: [{ id: "t", name: "P", meals: [{ name: "X", options: [{ kcal: "abc", p: -5, ingredients: [{ name: "Pan", qty: "2", unit: "rara" }] }] }] }] });
  eq("valores inválidos se limpian", [v.tabs[0].meals[0].options[0].kcal, v.tabs[0].meals[0].options[0].p, v.tabs[0].meals[0].options[0].ingredients[0].unit, v.tabs[0].meals[0].options[0].ingredients[0].qty], [null, null, "", 2]);
  const big = M.normalizeDiet({ tabs: [{ id: "t", name: "P", meals: [{ name: "X", options: Array.from({ length: 30 }, () => ({ name: "o" })) }] }] });
  eq("máximo de opciones", big.tabs[0].meals[0].options.length, N.MAX_OPTIONS);
}

/* ---------- Día según el entrenamiento ---------- */
{
  const d = M.normalizeDiet({ tabs: [{ id: "e", name: "Entreno", type: "entreno", meals: [{ name: "A", text: "1 huevo" }] }, { id: "r", name: "Descanso", type: "descanso", meals: [{ name: "A", text: "1 pan" }] }], week: { lunes: "e" } });
  const r = M.normalizeRoutine({ tabs: [{ id: "s1", name: "Pierna", type: "entreno" }, { id: "s2", name: "Libre", type: "descanso" }], week: { martes: "s1", miercoles: "s2" } });
  eq("manda lo asignado por el coach", [N.dietTabForDay(d, r, "lunes").tab.id, N.dietTabForDay(d, r, "lunes").auto], ["e", false]);
  eq("día sin asignar con entreno toma su tipo", [N.dietTabForDay(d, r, "martes").tab.id, N.dietTabForDay(d, r, "martes").auto], ["e", true]);
  eq("descanso toma descanso", N.dietTabForDay(d, r, "miercoles").tab.id, "r");
  eq("sin nada asignado no inventa", N.dietTabForDay(d, r, "jueves").tab, null);
}

/* ---------- Adherencia ---------- */
{
  const d = M.normalizeDiet({ tabs: [{ id: "t", name: "Plan", type: "entreno", target: { kcal: 2000 }, meals: [
    { id: "m0", name: "Desayuno", options: [{ id: "a", name: "Avena", kcal: 400, p: 30, c: 50, f: 10 }, { id: "b", name: "Huevos", kcal: 420, p: 32, c: 20, f: 22 }] },
    { id: "m1", name: "Cena", options: [{ id: "c", name: "Pollo", kcal: 500, p: 45, c: 40, f: 12 }] }] }],
    week: { lunes: "t", martes: "t", miercoles: "t", jueves: "t", viernes: "t", sabado: "t" } });
  const logs = new Map([
    ["2026-12-07", { meals: { m0: { o: "a", n: "Avena", k: 400, p: 30, c: 50, f: 10 }, m1: { o: "c", n: "Pollo", k: 500, p: 45, c: 40, f: 12 } }, done: { m0: true, m1: true }, mealsTotal: 2 }],
    ["2026-12-08", { meals: { m0: { o: "b", n: "Huevos", k: 420, p: 32, c: 20, f: 22 } }, done: { m0: true }, mealsTotal: 2 }],
    ["2026-12-09", { done: { 0: true }, mealsTotal: 2 }],
    ["2026-12-11", { sel: { m0: "a" } }],
  ]);
  const s = N.adherenceStats({ diet: d, logs, from: "2026-12-07", to: "2026-12-14", today: "2026-12-13" });
  eq("no cuenta días futuros", s.days.length, 7);
  eq("domingo sin plan", s.days.find((x) => x.date === "2026-12-13").status, "noplan");
  eq("comidas programadas y hechas", [s.scheduled, s.done, s.pct], [12, 4, 33]);
  eq("elegir no es comer", s.days.find((x) => x.date === "2026-12-11").status, "norecord");
  eq("sin registro ≠ no comió", [s.noRecordDays, s.recordedDays, s.recordedPct], [3, 3, 67]);
  eq("estados", s.days.slice(0, 3).map((x) => x.status), ["complete", "partial", "partial"]);
  eq("promedio solo de días con valores", [s.avg.kcal, s.avg.days, s.avg.partial], [660, 2, false]);
  eq("menús más elegidos", s.top.map((x) => [x.name, x.count]), [["Avena", 1], ["Pollo", 1], ["Huevos", 1]]);
  eq("semanas", s.weeks.map((w) => [w.key, w.done, w.scheduled]), [["2026-12-07", 4, 12]]);
  const f = N.adherenceStats({ diet: d, logs, from: "2026-12-07", to: "2026-12-13", today: "2026-12-13", type: "descanso" });
  eq("filtro por tipo de día", f.days.length, 0);
}

/* ---------- Importación inteligente (respuesta del servidor) ---------- */
{
  const out = { tabs: [
    { name: "Entrenamiento", type: "entreno", days: ["lunes", "miercoles"], target: { kcal: 2200, p: 180, c: null, f: null, water: 3 }, notes: "", meals: [
      { name: "Desayuno", time: "7:00", notes: "", options: [{ name: "Avena", desc: "", kcal: 400, p: 30, c: 50, f: 10, basis: "crudo", ingredients: [{ name: "Avena", qty: 40, unit: "g", state: "", note: "", raw: "40 g avena" }], prep: "", special: "", raw: "" },
        { name: "Huevos", desc: "", kcal: null, p: null, c: null, f: null, basis: "", ingredients: [], prep: "", special: "", raw: "" }] },
      { name: "Pre entreno", time: "", notes: "", options: [{ name: "Plátano", desc: "", kcal: null, p: null, c: null, f: null, basis: "", ingredients: [{ name: "Plátano", qty: 1, unit: "pz", state: "", note: "", raw: "1 plátano" }], prep: "", special: "", raw: "" }] }] },
    { name: "Descanso", type: "descanso", days: ["lunes", "domingo"], target: { kcal: 1800, p: null, c: null, f: null, water: null }, notes: "Menos carbohidratos", meals: [] }],
    notes: "Agua 3 L", warnings: ["La cena no dice cantidades"] };
  const r = N.aiDietToPlan(out), d = M.normalizeDiet(r.diet);
  eq("tipos de día", d.tabs.map((t) => [t.name, t.type, t.target.kcal]), [["Entrenamiento", "entreno", 2200], ["Descanso", "descanso", 1800]]);
  eq("comida con opciones y pre entreno con una", d.tabs[0].meals.map((m) => m.options.length), [2, 1]);
  eq("valores desconocidos quedan vacíos", [d.tabs[0].meals[0].options[1].kcal, d.tabs[0].target.c], [null, null]);
  eq("días sin choque", [d.week.lunes, d.week.miercoles, d.week.domingo, d.week.martes], ["ia1", "ia1", "ia2", null]);
  eq("avisos", r.notices, ["El lunes aparece en dos tipos de día; se dejó en el primero. Revísalo.", "La cena no dice cantidades"]);
  eq("un solo protocolo cubre la semana", Object.values(N.aiDietToPlan({ tabs: [{ name: "P", meals: [] }] }).diet.week).length, 7);
}

/* ---------- Migración ---------- */
{
  const old = { tabs: [{ id: "t1", name: "Entreno", type: "entreno", target: { kcal: 2000 }, meals: [{ name: "Desayuno", text: "Opción 1: Avena\n40 g de avena\nOpción 2\n2 huevos" }, { name: "Cena", text: "3-4 nueces" }] }], week: { lunes: "t1" }, notes: "Agua", pdf: { name: "plan.pdf" }, updatedBy: "coach1" };
  const m1 = N.migrateDietDoc(old, M);
  eq("migra a formato nuevo", [m1.changed, m1.doc.schema, m1.doc.tabs[0].meals[0].options.length], [true, 2, 2]);
  eq("conserva lo demás", [m1.doc.pdf.name, m1.doc.updatedBy, m1.doc.notes, m1.doc.tabs[0].target.kcal, m1.doc.week.lunes], ["plan.pdf", "coach1", "Agua", 2000, "t1"]);
  eq("conserva el texto original", m1.doc.legacyMeals[0].meals[0].text, old.tabs[0].meals[0].text);
  eq("señala lo dudoso", m1.review, ["Entreno · Cena: 1 alimento(s) con cantidad por revisar"]);
  const m2 = N.migrateDietDoc(m1.doc, M);
  eq("idempotente", [m2.changed, m2.already, JSON.stringify(m2.doc) === JSON.stringify(m1.doc)], [false, true, true]);
  eq("sin plan no se toca", N.migrateDietDoc({}, M).changed, false);
  eq("ids estables entre migraciones", N.migrateDietDoc(old, M).doc.tabs[0].meals.map((m) => m.options.map((o) => o.id)), [["m0o0", "m0o1"], ["m1o0"]]);
}

console.log(`\n${ok} pruebas bien, ${bad} con error`);
process.exit(bad ? 1 : 0);
