// Corregir plan, vigencia y costo (no necesita emuladores): node cobros.test.mjs
import * as P from "../js/payment-edit.js";
let ok = 0, bad = 0;
const eq = (name, got, want) => { const a = JSON.stringify(got), b = JSON.stringify(want); if (a === b) ok++; else { bad++; console.log(`✗ ${name}\n   obtuvo  ${a}\n   esperaba ${b}`); } };

const old = { concept: "Plan nutricional (mes)", service: "Plan nutricional (mes)", amount: 900, method: "Efectivo", date: "2026-12-10", note: "" };
eq("sin cambios", P.paymentPatch(old, { ...old, amount: "900" }), { data: {} });
eq("solo el monto; guarda cómo estaba", P.paymentPatch(old, { ...old, amount: "950.505" }), { data: { amount: 950.51, prev: { concept: old.concept, amount: 900, method: "Efectivo", date: "2026-12-10" } } });
eq("cambiar concepto cambia el servicio del reporte", (({ concept, service }) => [concept, service])(P.paymentPatch(old, { ...old, concept: "Otro" }).data), ["Otro", "Otro"]);
for (const v of ["", "0", "-5", "abc", "1e9", null, "Infinity"]) eq(`monto inválido ${v}`, !!P.paymentPatch(old, { ...old, amount: v }).error, true);
for (const v of ["", "2026-02-30", "10/12/2026", null]) eq(`fecha inválida ${v}`, !!P.paymentPatch(old, { ...old, date: v }).error, true);
eq("sin concepto", !!P.paymentPatch(old, { ...old, concept: " " }).error, true);
eq("pago antiguo sin nota ni método: no inventa cambios", P.paymentPatch({ concept: "A", amount: "500", date: "2026-01-01" }, { concept: "A", amount: "500", date: "2026-01-01", note: "" }), { data: {} });

const at = (n) => ({ toMillis: () => n });
const pays = [{ id: 1, concept: "A", date: "2026-11-01" }, { id: 2, concept: "A", date: "2026-12-01", createdAt: at(1) }, { id: 3, concept: "A", date: "2026-12-01", createdAt: at(2) }, { id: 4, concept: "Suplemento", date: "2026-12-20" }];
eq("pago del plan: el más reciente de ESE plan, no otro cobro", P.planPayment(pays, "A").id, 3);
eq("sin pago de ese plan", [P.planPayment(pays, "B"), P.planPayment(pays, "")], [null, null]);

eq("de 1 mes a 3 meses", P.shiftUntil("2027-01-09", 30, 90), "2027-03-10");
eq("de 3 meses a 1 mes", P.shiftUntil("2027-03-10", 90, 30), "2027-01-09");
eq("sin días conocidos no se mueve", [P.shiftUntil("2027-01-09", 0, 30), P.shiftUntil("2027-01-09", 30, 0), P.shiftUntil("", 30, 90)], ["2027-01-09", "2027-01-09", ""]);
eq("plan: vigencia vacía se permite", P.readPlan({ plan: " A ", until: "" }), { plan: "A", until: null });
eq("plan: vigencia inválida", !!P.readPlan({ plan: "A", until: "2027-13-01" }).error, true);

console.log(`\n${ok} pruebas bien, ${bad} con error`);
process.exit(bad ? 1 : 0);
