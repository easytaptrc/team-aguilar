// Programas de ejemplo para probar el importador: un mismo programa escrito de muchas formas distintas.
// [nombre, series, reps, descanso, técnica, notas]
export const SEMANA = [
  { day: "Lunes", name: "Pecho y tríceps", ex: [
    ["Press convergente en máquina", "3", "8-10", "2-3 min", "Tempo 1-1-3", "Mantener los codos estables"],
    ["Press inclinado con mancuernas", "3", "8-12", "2 min", "RIR 1-2", ""],
    ["Aperturas en polea", "3", "12-15", "90 s", "Drop set en la última serie", "Pausa de 1 s al centro"],
    ["Fondos asistidos", "3", "10-12", "90 s", "", "Torso inclinado al frente"],
    ["Extensión de tríceps en polea alta", "4", "10-12", "60-90 s", "Rest-Pause", ""],
    ["Copa con mancuerna", "3", "12", "60 s", "Superserie", "Codos cerrados"],
    ["Patada de tríceps", "3", "15 por brazo", "45 s", "", ""]] },
  { day: "Martes", name: "Espalda y bíceps", ex: [
    ["Jalón al pecho agarre neutro", "4", "8-10", "2 min", "RIR 2", "Pecho arriba"],
    ["Remo con barra", "4", "6-8", "2-3 min", "RPE 8", ""],
    ["Remo unilateral con mancuerna", "3", "10 por brazo", "90 s", "", "Sin rotar el torso"],
    ["Pullover en polea", "3", "12-15", "60 s", "Tempo 3-1-1-0", ""],
    ["Curl con barra Z", "3", "8-10", "90 s", "", ""],
    ["Curl inclinado con mancuernas", "3", "10-12", "60 s", "Biserie", "Estirar por completo abajo"],
    ["Curl martillo", "3", "12", "60 s", "Biserie", ""]] },
  { day: "Miércoles", name: "Cuádriceps y pantorrilla", ex: [
    ["Sentadilla hack", "4", "6-8", "3 min", "RIR 1", "Rodillas alineadas con los pies"],
    ["Prensa a 45 grados", "3", "10-12", "2-3 min", "", "No bloquear las rodillas"],
    ["Sentadilla búlgara", "3", "10 por pierna", "90 s", "", ""],
    ["Extensión de cuádriceps", "3", "12-15", "60 s", "Serie descendente", ""],
    ["Elevación de talones de pie", "4", "12-15", "60 s", "Tempo 2-2-1", "Pausa arriba"],
    ["Elevación de talones sentado", "4", "15-20", "45 s", "", ""]] },
  { day: "Jueves", name: "Descanso total", rest: true, ex: [] },
  { day: "Viernes", name: "Hombro y brazos", ex: [
    ["Press militar con mancuernas", "4", "8-10", "2 min", "RIR 2", ""],
    ["Elevaciones laterales", "4", "12-15", "60 s", "Drop set", "Sin balancear el cuerpo"],
    ["Elevación lateral en polea", "3", "15 por lado", "45 s", "", ""],
    ["Pájaros en máquina", "3", "12-15", "60 s", "Triserie", ""],
    ["Curl predicador", "3", "10-12", "60 s", "", "Bajar lento"],
    ["Extensión de tríceps con cuerda", "3", "12-15", "60 s", "Rest-Pause", ""],
    ["Curl en polea baja", "3", "12, 10, 8", "60 s", "", ""],
    ["Press francés", "3", "10-12", "90 s", "", "Codos apuntando al techo"]] },
  { day: "Sábado", name: "Posterior y glúteos", ex: [
    ["Peso muerto rumano", "4", "8-10", "2-3 min", "RIR 2", "Espalda neutra"],
    ["Hip thrust", "4", "8-12", "2 min", "Tempo 1-2-2", "Apretar 2 s arriba"],
    ["Curl femoral acostado", "3", "10-12", "90 s", "", ""],
    ["Curl femoral sentado", "3", "12-15", "60 s", "Myo-reps", ""],
    ["Zancadas caminando", "3", "12 por pierna", "90 s", "", ""],
    ["Abducción en máquina", "3", "15-20", "45 s", "Parciales al final", ""]] },
  { day: "Domingo", name: "Descanso total", rest: true, ex: [] },
];
/** 27 indicaciones: la prueba real donde el importador anterior creó 27 ejercicios que no existían */
export const INDICACIONES = `INDICACIONES GENERALES DEL PROGRAMA

Calentamiento
- Realiza de 5 a 10 minutos de cardio ligero antes de cada sesión.
- Haz 2 a 3 series de aproximación en el primer ejercicio de cada músculo.
- Aproximación 1: 12 repeticiones con 50% del peso.
- Aproximación 2: 6 repeticiones con 70% del peso.
- No llegues al fallo en estas series.

Progresión de cargas
1. Cuando completes el rango alto de repeticiones en todas las series, aumenta el peso.
2. Sube 2.5 kg en tren superior y 5 kg en tren inferior.
3. Si no llegas a 8 repeticiones, baja la carga 5%.
4. Registra peso y repeticiones en cada entrenamiento.
5. Cada 6 semanas realiza una descarga con 50% de las series.

Intensidad
- RIR 2: deja 2 repeticiones en reserva.
- RIR 1: deja 1 repetición en reserva.
- RPE 8 equivale a RIR 2.
- Solo la última serie puede llegar al fallo.

Descansos
- Ejercicios compuestos: 2 a 3 minutos.
- Ejercicios de aislamiento: 60 a 90 segundos.
- Respeta el descanso aunque te sientas recuperado.

Técnicas
- Tempo 1-1-3: 1 segundo al subir, 1 de pausa y 3 al bajar.
- Drop set: al llegar al fallo, baja 20% del peso y continúa 8 a 10 repeticiones más.
- Rest-Pause: descansa 15 segundos y haz 3 a 5 repeticiones más, 2 veces.
- Biserie: 2 ejercicios seguidos sin descanso.
- Triserie: 3 ejercicios seguidos sin descanso.

Recomendaciones
- Duerme de 7 a 9 horas.
- Toma 3 litros de agua al día.
- Prioriza la técnica sobre el peso.
- El jueves y el domingo son de descanso total; evita entrenar.
- Si sientes dolor articular, detén el ejercicio y avisa a tu coach.`;

const F = { series: "Series", reps: "Reps", rest: "Descanso", tech: "Técnica", note: "Notas" };
const pack = (parts, sep) => parts.filter(Boolean).join(sep);
const days = (head, body, sep = "\n\n") => SEMANA.map((d, i) => pack([head(d, i), d.rest ? "" : body(d)], "\n")).join(sep);
const lab = ([n, s, r, d, t, o], sep, nameLabel = "") => pack([nameLabel + n, `${F.series}: ${s}`, `${F.reps}: ${r}`, `${F.rest}: ${d}`, t && `${F.tech}: ${t}`, o && `${F.note}: ${o}`], sep);
const MIN = { "2-3 min": "2 a 3 minutos", "2 min": "2 minutos", "3 min": "3 minutos", "90 s": "90 segundos", "60 s": "60 segundos", "45 s": "45 segundos", "60-90 s": "60 a 90 segundos" };
export const TITULO = "Hipertrofia 5 días";
const doc = (title, body) => `${title}\n\n${body}\n\n${INDICACIONES}`;

/** nombre del formato → texto completo */
export const FORMATOS = {
  "campos en varios renglones": doc("PROGRAMA: Hipertrofia 5 días", days((d) => `${d.day.toUpperCase()} - ${d.name.toUpperCase()}`, (d) => d.ex.map((e) => lab(e, "\n")).join("\n\n"))),
  "numerado con campos en varios renglones": doc("Programa: Hipertrofia 5 días", days((d, i) => `Sesión ${i + 1} — ${d.day}: ${d.name}`, (d) => d.ex.map((e, i) => `${i + 1}. ${lab(e, "\n   ")}`).join("\n"))),
  "nombre del ejercicio: en una línea": doc("Nombre del programa: Hipertrofia 5 días", days((d) => `${d.day}: ${d.name}`, (d) => d.ex.map((e) => lab(e, ", ", "Nombre del ejercicio: ")).join("\n"))),
  "barras verticales": doc("Programa: Hipertrofia 5 días", days((d) => `${d.day} | ${d.name}`, (d) => d.ex.map(([n, s, r, x, t, o]) => pack([n, `${s} x ${r}`, `Descanso: ${x}`, t && `Técnica: ${t}`, o && `Nota: ${o}`], " | ")).join("\n"))),
  "Markdown de ChatGPT": doc("# 🏋️ Hipertrofia 5 días", days((d, i) => `## 📅 Día ${i + 1}: ${d.day} – ${d.name}\n`, (d) => d.ex.map(([n, s, r, x, t, o], i) => pack([`${i + 1}. **${n}**`, `   - **Series:** ${s}`, `   - **Repeticiones:** ${r}`, `   - **Descanso:** ${x}`, t && `   - **Técnica:** ${t}`, o && `   - **Notas:** ${o}`], "\n")).join("\n\n"), "\n\n---\n\n")),
  "tabla de Markdown": doc("# Hipertrofia 5 días", days((d) => `### **${d.day}: ${d.name}**\n`, (d) => `| # | Ejercicio | Series | Reps | Descanso | Técnica | Notas |\n|---|:---|:---:|---|---|---|---|\n${d.ex.map((e, i) => `| ${i + 1} | ${e.map((x) => x || "—").join(" | ")} |`).join("\n")}`)),
  "texto plano en una línea": doc("Programa: Hipertrofia 5 días", days((d) => `${d.day} ${d.name}`, (d) => d.ex.map(([n, s, r, x, t, o]) => pack([`${n} ${s}x${r}`, `descanso ${x}`, t, o], " - ")).join("\n"), "\n")),
  "redactado": doc("Programa: Hipertrofia 5 días", days((d) => `${d.day.toUpperCase()}\n${d.name}`, (d) => d.ex.map(([n, s, r, x, t, o]) => pack([`• ${n}: ${s} series de ${r.replace(/(\d)-(\d)/, "$1 a $2").replace(/^([\d, a]+)/, "$1 repeticiones ").replace(/\s+/g, " ").trim()}`, `${MIN[x]} de descanso`, t, o], ". ")).join("\n"))),
};
