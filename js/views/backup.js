// Respaldos: descargar todo a un archivo, respaldos automáticos en la nube y restaurar
import { db, doc, getDocs, collection, writeBatch, runTransaction, Timestamp, auth, FUNCTIONS_URL } from "../firebase.js";
import { $, $$, esc, icon, toast, modal, setBusy, ymd, fmtDateTime, saveBlob, gymNow } from "../ui.js";

export const BACKUP_COLS = ["config", "members", "logins", "activations", "reservations", "slots", "payments", "chats", "notifications",
  "templates", "announcements", "counters", "foods", "admins", "private", "tokens", "staff", "tasks", "stats", "mealphotos"];
// Subcolecciones de cada socio (incluye el diario de alimentación y sus alimentos propios)
const SUBS = { members: ["plan", "planfiles", "progress", "photos", "attendance", "foodlog", "myfoods", "checks", "checkins", "prefs"], chats: ["messages"] };
const enc = (v) => v instanceof Timestamp ? { __ts: v.toMillis() } : Array.isArray(v) ? v.map(enc) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;
const dec = (v) => v && typeof v === "object" && !Array.isArray(v) && "__ts" in v && Object.keys(v).length === 1 ? Timestamp.fromMillis(v.__ts) : Array.isArray(v) ? v.map(dec) : v && typeof v === "object" ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, dec(x)])) : v;
const today = () => ymd(gymNow());

export async function buildBackup(onProgress) {
  const out = { app: "team-aguilar", version: 1, createdAt: new Date().toISOString(), collections: {} };
  for (const col of BACKUP_COLS) {
    onProgress?.(col);
    const snap = await getDocs(collection(db, col));
    out.collections[col] = {};
    for (const d of snap.docs) {
      const entry = { data: enc(d.data()) };
      for (const sub of SUBS[col] || []) {
        const ss = await getDocs(collection(db, col, d.id, sub));
        if (ss.size) entry[sub] = Object.fromEntries(ss.docs.map((x) => [x.id, enc(x.data())]));
      }
      out.collections[col][d.id] = entry;
    }
  }
  return out;
}

async function restoreBackup(data, cols, onProgress) {
  // Firestore acepta hasta ~10 MB por envío: se manda en lotes pequeños (las fotos pesan)
  let n = 0, batch = writeBatch(db), inBatch = 0, bytes = 0;
  const flush = async () => { if (inBatch) { await batch.commit(); batch = writeBatch(db); inBatch = 0; bytes = 0; onProgress?.(n); } };
  const put = async (ref, val) => {
    const size = JSON.stringify(val).length;
    if (inBatch && (bytes + size > 6e6 || inBatch >= 300)) await flush();
    batch.set(ref, dec(val)); n++; inBatch++; bytes += size;
  };
  for (const col of cols) {
    for (const [id, entry] of Object.entries(data.collections[col] || {})) {
      if (col === "counters") { await restoreCounter(id, entry.data); n++; continue; }
      await put(doc(db, col, id), entry.data);
      for (const sub of SUBS[col] || []) for (const [sid, v] of Object.entries(entry[sub] || {})) await put(doc(db, col, id, sub, sid), v);
    }
  }
  await flush();
  return n;
}

// El contador de IDs de socios nunca retrocede (evita repetir un ID ya entregado)
async function restoreCounter(id, data) {
  await runTransaction(db, async (tx) => {
    const ref = doc(db, "counters", id), cur = await tx.get(ref), now = cur.data() || {};
    if (id === "members") tx.set(ref, { next: Math.max(Number(now.next) || 0, Number(data.next) || 0) }, { merge: true });
    else if (!cur.exists()) tx.set(ref, dec(data));
  });
}

export async function backupSection(el) {
  el.innerHTML = `<div class="grid2">
    <div class="card reveal"><h3 class="h3">${icon("download")} Descargar respaldo completo</h3>
      <p class="muted small">Guarda TODO en un archivo: clientes, fichas, planes, dietas, diarios de alimentación, progreso, fotos, chats, reservas y pagos. Guárdalo en tu computadora o en Google Drive.</p>
      <button class="btn btn-metal w100 lg mt" data-dl>${icon("download")} Descargar respaldo ahora</button><p class="small muted mt-s" data-st></p></div>
    <div class="card reveal"><h3 class="h3">${icon("archive")} Respaldos automáticos en la nube</h3>
      <p class="muted small">Cada noche a las 3:00 am el servidor guarda una copia completa (se conservan 60 días). Requiere las funciones en la nube (ver LEEME).</p>
      <div class="list mt-s" data-auto><div class="center pad"><span class="spinner"></span></div></div>
      <button class="btn btn-ghost w100 mt-s" data-now>${icon("refresh")} Respaldar en la nube ahora</button></div>
    <div class="card danger-zone reveal"><h3 class="h3">${icon("refresh", "rot180")} Restaurar desde un respaldo</h3>
      <p class="muted small">Vuelve a escribir los datos de un archivo de respaldo. No borra nada que exista; reemplaza los registros con el mismo ID por la versión del respaldo.</p>
      <label class="btn btn-ghost w100 mt-s">${icon("archive")} Elegir archivo de respaldo (.json)<input type="file" accept=".json,application/json" data-file hidden></label></div></div>`;
  $("[data-dl]", el).onclick = async (e) => {
    const btn = e.currentTarget; setBusy(btn, true, "Respaldando…");
    try {
      const data = await buildBackup((c) => ($("[data-st]", el).textContent = `Leyendo ${c}…`));
      const n = Object.values(data.collections).reduce((a, c) => a + Object.keys(c).length, 0);
      await saveBlob(new Blob([JSON.stringify(data)], { type: "application/json" }), `respaldo-team-aguilar-${today()}.json`);
      $("[data-st]", el).textContent = `Listo: ${n} registros principales respaldados.`;
      try { localStorage.setItem("ta_last_backup", new Date().toISOString()); } catch {}
    } catch (err) { console.error(err); toast("No se pudo generar el respaldo", "err"); }
    setBusy(btn, false);
  };
  $("[data-file]", el).onchange = async (e) => {
    const file = e.target.files[0]; if (!file) return;
    e.target.value = "";
    let data;
    try { data = JSON.parse(await file.text()); if (data.app !== "team-aguilar" || !data.collections) throw 0; } catch { return toast("Ese archivo no es un respaldo válido", "err"); }
    const cols = Object.keys(data.collections).filter((c) => BACKUP_COLS.includes(c));
    const d = modal(`<h3 class="h3">Restaurar respaldo</h3><p class="muted small">Del ${fmtDateTime(new Date(data.createdAt))}. Elige qué restaurar:</p>
      <form class="form"><div class="restore-cols">${cols.map((c) => `<label class="check"><input type="checkbox" name="c" value="${c}" ${["private", "tokens", "admins", "slots", "reservations", "chats"].includes(c) ? "" : "checked"}><span></span>${c} <small class="muted">(${Object.keys(data.collections[c]).length})</small></label>`).join("")}</div>
      <label class="field mt"><span>Escribe RESTAURAR para confirmar</span><input class="inp" name="ok" autocomplete="off"></label>
      <button class="btn btn-metal danger w100 lg">Restaurar</button><p class="small muted mt-s" data-p></p></form>`, { wide: true });
    $("form", d.el).onsubmit = async (ev) => {
      ev.preventDefault();
      const f = ev.target, sel = $$("input[name=c]:checked", f).map((i) => i.value);
      if (f.ok.value.trim().toUpperCase() !== "RESTAURAR") return toast("Escribe RESTAURAR para confirmar", "err");
      if (!sel.length) return toast("Elige al menos una sección", "err");
      const btn = $("button", f); setBusy(btn, true, "Restaurando…");
      try { const n = await restoreBackup(data, sel, (k) => ($("[data-p]", d.el).textContent = `${k} registros escritos…`)); toast(`Restaurado: ${n} registros`); d.close(); }
      catch (err) { console.error(err); setBusy(btn, false); toast("La restauración se detuvo. Puedes volver a intentarlo: es seguro repetirla.", "err"); }
    };
  };
  // Respaldos automáticos (Cloud Function con verificación de admin)
  const api = async (q, opts = {}) => {
    const token = await auth.currentUser.getIdToken();
    const r = await fetch(`${FUNCTIONS_URL}/backups?${q}`, { ...opts, headers: { Authorization: `Bearer ${token}` } });
    if (!r.ok) throw new Error("HTTP " + r.status);
    return r;
  };
  const loadAuto = async () => {
    const box = $("[data-auto]", el);
    try {
      const { files = [] } = await (await api("list=1")).json();
      box.innerHTML = files.slice(0, 15).map((f) => `<div class="li"><div class="grow"><b>${esc(f.name.replace(/^.*\//, ""))}</b><small>${fmtDateTime(new Date(f.updated))} · ${(f.size / 1048576).toFixed(1)} MB</small></div>
        <button class="icon-btn sm" data-get="${esc(f.name)}" title="Descargar">${icon("download")}</button></div>`).join("") || `<p class="muted small">Aún no hay respaldos automáticos (el primero se hace esta noche).</p>`;
      $$("[data-get]", box).forEach((b) => (b.onclick = async () => {
        try { const r = await api(`file=${encodeURIComponent(b.dataset.get)}`); await saveBlob(await r.blob(), b.dataset.get.replace(/^.*\//, "").replace(/\.gz$/, "")); }
        catch (err) { console.error(err); toast("No se pudo descargar", "err"); }
      }));
    } catch (err) { console.warn(err); box.innerHTML = `<p class="muted small">Los respaldos en la nube se activan al publicar las funciones (ver LEEME). Mientras tanto usa «Descargar respaldo ahora».</p>`; }
  };
  $("[data-now]", el).onclick = async (e) => {
    const btn = e.currentTarget; setBusy(btn, true, "Respaldando…");
    try { await api("run=1", { method: "POST" }); toast("Respaldo en la nube creado"); loadAuto(); } catch (err) { console.error(err); toast("No se pudo respaldar en la nube (¿funciones publicadas?)", "err"); }
    setBusy(btn, false);
  };
  loadAuto();
  import("../nutri-migrate.js").then((m) => el.isConnected && m.migrationCard(el)).catch((e) => console.warn(e));
}
