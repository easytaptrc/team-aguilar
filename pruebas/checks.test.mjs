// Calendario de checks por cliente (js/check-schedule.js). Uso: node pruebas/checks.test.mjs
import * as C from "../js/check-schedule.js";

let ok = 0, bad = 0;
const eq = (name, got, want) => {
  const g = JSON.stringify(got), w = JSON.stringify(want);
  if (g === w) ok++; else { bad++; console.log(`✗ ${name}\n   obtuvo: ${g}\n   espera: ${w}`); }
};

// Frecuencia
eq("frecuencia propia", C.everyOf(14, 7), 14);
eq("sin frecuencia propia usa la general", C.everyOf(null, 7), 7);
eq("frecuencia fuera de rango usa la general", [C.everyOf(0, 7), C.everyOf(120, 10)], [7, 10]);

// Próximo check automático: último check + frecuencia
eq("automático", C.nextCheck({ from: "2026-12-10", lastMs: 111, every: 7 }), { date: "2026-12-17", manual: false });
eq("cada 14 días", C.nextCheck({ from: "2026-12-10", lastMs: 111, every: 14 }).date, "2026-12-24");
eq("cruza de mes y año", C.nextCheck({ from: "2026-12-28", lastMs: 1, every: 7 }).date, "2027-01-04");

// Reprogramar SOLO el próximo check (la frecuencia no cambia)
const moved = { from: "2026-12-10", lastMs: 111, every: 7, manual: "2026-12-20", manualBase: 111 };
eq("fecha manual vigente", C.nextCheck(moved), { date: "2026-12-20", manual: true });
eq("al llegar un check nuevo se vuelve al cálculo normal", C.nextCheck({ ...moved, from: "2026-12-19", lastMs: 222 }), { date: "2026-12-26", manual: false });
eq("cliente sin checks: fecha manual vale", C.nextCheck({ from: "2026-12-01", lastMs: 0, every: 7, manual: "2026-12-05", manualBase: 0 }).date, "2026-12-05");
eq("fecha manual con formato inválido se ignora", C.nextCheck({ from: "2026-12-10", lastMs: 0, every: 7, manual: "20/12/2026", manualBase: 0 }).date, "2026-12-17");

// Riesgo: respeta el calendario de cada cliente
eq("cliente mensual al día no está en riesgo a los 20 días", C.checkOverdueForRisk({ since: "2026-12-01", next: "2026-12-31", today: "2026-12-21", riskDays: 14, graceDays: 2 }), false);
eq("cliente semanal atrasado sí", C.checkOverdueForRisk({ since: "2026-12-01", next: "2026-12-08", today: "2026-12-21", riskDays: 14, graceDays: 2 }), true);
eq("check reprogramado a futuro no cuenta como riesgo", C.checkOverdueForRisk({ since: "2026-12-01", next: "2026-12-23", today: "2026-12-20", riskDays: 14, graceDays: 2 }), false);

// Validación de lo que captura el coach
eq("guardar fecha y frecuencia", C.readSchedule({ date: "2026-12-28", every: "14", today: "2026-12-20", lastMs: 555 }), { data: { checkEvery: 14, nextCheckOn: "2026-12-28", nextCheckBase: 555 } });
eq("solo frecuencia", C.readSchedule({ date: "2026-12-28", every: "21", today: "2026-12-20", keepManual: false }), { data: { checkEvery: 21 } });
eq("fecha pasada", C.readSchedule({ date: "2026-12-19", every: "", today: "2026-12-20" }).error, "La fecha del próximo check no puede ser anterior a hoy");
eq("frecuencia inválida", C.readSchedule({ date: "", every: "0", today: "2026-12-20" }).error, "La frecuencia debe ser de 1 a 90 días");
eq("frecuencia con decimales", !!C.readSchedule({ date: "", every: "7.5", today: "2026-12-20" }).error, true);
eq("fecha a más de un año", !!C.readSchedule({ date: "2028-01-01", every: "", today: "2026-12-20" }).error, true);

console.log(`\n${ok} pruebas bien, ${bad} con error`);
process.exit(bad ? 1 : 0);
