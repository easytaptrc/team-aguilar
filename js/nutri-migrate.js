// Migración de planes de nutrición al formato con opciones por comida (schema 2). Solo admin, desde Respaldos.
//
// Seguridad de los datos:
//  1. «Revisar» es una simulación: solo lee y muestra qué cambiaría (nada se escribe).
//  2. Antes de aplicar se descarga obligatoriamente un archivo con los planes originales.
//  3. Al aplicar, cada plan original se copia a plan/diet_prev (para restaurarlo desde el editor) y el texto original de
//     cada comida queda dentro del plan (legacyMeals). Los demás campos (PDF, autor, fechas) se conservan.
//  4. Es idempotente: los planes que ya están en schema 2 no se tocan; repetirla no cambia nada.
// La app funciona igual sin migrar: los planes anteriores se convierten al leerlos. Migrar solo deja los datos uniformes.
import { db, doc, getDoc, getDocs, collection, writeBatch, serverTimestamp, Timestamp } from "./firebase.js";
import { $, esc, icon, toast, modal, setBusy, ymd, gymNow, saveBlob } from "./ui.js";
import { normalizeDiet, toDietDoc } from "./plan-model.js";
import { migrateDietDoc } from "./nutri-model.js";

const enc = (v) => v instanceof Timestamp ? { __ts: v.toMillis() } : Array.isArray(v) ? v.map(enc) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;

/** Lee los planes de todos los socios y simula la migración (sin escribir) */
async function simulate(onProgress) {
  const members = (await getDocs(collection(db, "members"))).docs;
  const rows = [];
  for (let i = 0; i < members.length; i += 20) {
    onProgress?.(i, members.length);
    const part = await Promise.all(members.slice(i, i + 20).map(async (m) => {
      const snap = await getDoc(doc(db, "members", m.id, "plan", "diet")).catch((e) => ({ error: e }));
      if (snap.error) return { id: m.id, name: m.data().name || "", status: "error" };
      if (!snap.exists()) return null;
      const orig = snap.data(), r = migrateDietDoc(orig, { normalizeDiet, toDietDoc });
      return { id: m.id, name: m.data().name || "", orig, next: r.doc, status: r.already ? "ya" : r.empty ? "vacio" : r.changed ? "migrar" : "ya", review: r.review, stats: r.stats };
    }));
    rows.push(...part.filter(Boolean));
  }
  return rows;
}

export function migrationCard(el) {
  const box = document.createElement("div");
  box.className = "card reveal mt";
  box.innerHTML = `<h3 class="h3">${icon("refresh")} Planes de nutrición: formato con opciones</h3>
    <p class="muted small">Convierte los planes anteriores (comidas en texto) al formato nuevo con opciones, ingredientes y cantidades. La app ya funciona con los dos formatos; esto solo deja los datos uniformes. Primero se hace una simulación y se descarga un respaldo de los planes.</p>
    <button class="btn btn-ghost w100 mt-s" data-sim>${icon("eye")} Revisar (simulación, no cambia nada)</button><div data-rep class="mt-s"></div>`;
  el.append(box);
  const rep = $("[data-rep]", box);
  let rows = null, saved = false;
  $("[data-sim]", box).onclick = async (e) => {
    const btn = e.currentTarget; setBusy(btn, true, "Revisando…"); saved = false;
    try { rows = await simulate((i, n) => (rep.innerHTML = `<p class="small muted">Leyendo planes ${i} de ${n}…</p>`)); paint(); }
    catch (err) { console.error(err); rep.innerHTML = `<p class="small txt-err">No se pudieron leer los planes. Revisa la conexión.</p>`; }
    setBusy(btn, false);
  };
  function paint() {
    const todo = rows.filter((r) => r.status === "migrar"), done = rows.filter((r) => r.status === "ya"), err = rows.filter((r) => r.status === "error"), review = todo.filter((r) => r.review.length);
    rep.innerHTML = `<div class="kpi-grid sm"><div class="kpi"><small>Por migrar</small><b>${todo.length}</b></div><div class="kpi"><small>Ya en formato nuevo</small><b>${done.length}</b></div><div class="kpi"><small>Para revisar a mano</small><b>${review.length}</b></div>${err.length ? `<div class="kpi"><small>No se pudieron leer</small><b>${err.length}</b></div>` : ""}</div>
      ${todo.length ? `<details class="mt-s"><summary class="small">Ver detalle</summary><ul class="small mt-s">${todo.map((r) => `<li><b>${esc(r.name)}</b> <span class="mono">${esc(r.id)}</span>: ${r.stats.tabs} tipo(s) de día, ${r.stats.meals} comidas, ${r.stats.options} opciones, ${r.stats.ingredients} alimentos${r.review.length ? `<br><span class="txt-warn">${r.review.map(esc).join("<br>")}</span>` : ""}</li>`).join("")}</ul></details>
        <p class="small muted mt-s">Los marcados «para revisar» se migran igual (su texto original se conserva); conviene abrirlos en el editor después.</p>
        <button class="btn btn-ghost w100 mt-s" data-dlp>${icon("download")} 1. Descargar respaldo de los planes</button>
        <button class="btn btn-metal danger w100 mt-s" data-apply ${saved ? "" : "disabled"}>2. Migrar ${todo.length} plan(es)</button>` : `<p class="small mt-s">${icon("check")} No hay planes por migrar.</p>`}`;
    $("[data-dlp]", rep)?.addEventListener("click", async () => {
      const data = { app: "team-aguilar", kind: "diet-plans", createdAt: new Date().toISOString(), plans: Object.fromEntries(rows.map((r) => [r.id, enc(r.orig)])) };
      await saveBlob(new Blob([JSON.stringify(data)], { type: "application/json" }), `planes-nutricion-antes-de-migrar-${ymd(gymNow())}.json`);
      saved = true; $("[data-apply]", rep).disabled = false; toast("Respaldo descargado");
    });
    $("[data-apply]", rep)?.addEventListener("click", () => confirmApply(todo));
  }
  function confirmApply(todo) {
    const d = modal(`<h3 class="h3">Migrar planes de nutrición</h3><p class="muted small">Se convertirán ${todo.length} plan(es). Cada original se guarda como «versión anterior» del socio y su texto queda dentro del plan. Los clientes no pierden registros.</p>
      <form class="form"><label class="field"><span>Escribe MIGRAR para confirmar</span><input class="inp" name="ok" autocomplete="off"></label><button class="btn btn-metal danger w100 lg">Migrar</button><p class="small muted mt-s" data-p></p></form>`);
    $("form", d.el).onsubmit = async (ev) => {
      ev.preventDefault();
      if (ev.target.ok.value.trim().toUpperCase() !== "MIGRAR") return toast("Escribe MIGRAR para confirmar", "err");
      const btn = $("button", ev.target); setBusy(btn, true, "Migrando…");
      let n = 0;
      try {
        for (let i = 0; i < todo.length; i += 200) {
          const lot = writeBatch(db);
          todo.slice(i, i + 200).forEach((r) => {
            lot.set(doc(db, "members", r.id, "plan", "diet_prev"), { ...r.orig, archivedAt: serverTimestamp(), archivedBy: "migracion-v2" });
            lot.set(doc(db, "members", r.id, "plan", "diet"), { ...r.next, migratedAt: serverTimestamp() });
          });
          await lot.commit(); n += Math.min(200, todo.length - i);
          $("[data-p]", d.el).textContent = `${n} de ${todo.length}…`;
        }
        toast(`Listo: ${n} plan(es) migrados`); d.close(); rows = null; rep.innerHTML = `<p class="small">${icon("check")} ${n} plan(es) migrados. Vuelve a revisar para confirmarlo.</p>`;
      } catch (err) { console.error(err); setBusy(btn, false); toast(`Se detuvo después de ${n}. Es seguro repetirla: los ya migrados no se tocan.`, "err"); }
    };
  }
}
