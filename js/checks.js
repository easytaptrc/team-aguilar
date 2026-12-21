// Checks (evaluaciones periódicas): el cliente los envía desde su app y el coach los revisa.
// Datos: members/{id}/checks/{checkId} — ver docs/DISENO-v2.md §2.
import { auth, db, doc, getDocs, addDoc, updateDoc, collection, query, where, serverTimestamp } from "./firebase.js";
import { CONFIG, $, $$, esc, icon, toast, modal, setBusy, notify, compressImage, fmtDate, fmtDateTime, toDate, ymd, parseYmd, waLink } from "./ui.js";
import { nextCheckKey, todayKey, daysBetween, automationCfg, coachWhatsApp } from "./coaching.js";

export const CHECK_PHOTO_LABELS = ["Frente", "Perfil", "Espalda"];
export const CHECK_PHOTO_MAX = 180000; // caracteres del dataURL (≈ 180 KB)
export const CHECK_COMMENT_MAX = 600;
export const COACH_NOTE_MAX = 1000;

// Medidas numéricas: [campo, etiqueta, unidad, mín, máx]
const NUM_FIELDS = [["weight", "Peso", "kg", 20, 400], ["waist", "Cintura", "cm", 30, 250], ["hip", "Cadera", "cm", 30, 250], ["sleep", "Sueño", "h", 0, 24]];
// Escalas 0–10: [campo, etiqueta, ayuda]
const SCALES = [
  ["adhDiet", "Apego a la dieta", "0 = nada · 10 = al 100 %"],
  ["adhTrain", "Apego al entrenamiento", "0 = nada · 10 = al 100 %"],
  ["energy", "Energía", "0 = muy baja · 10 = excelente"],
  ["hunger", "Hambre", "0 = nada · 10 = mucha"],
];
const LABEL = Object.fromEntries([...NUM_FIELDS.map(([k, l, u]) => [k, [l, u]]), ...SCALES.map(([k, l]) => [k, [l, "/10"]])]);

const r1 = (v) => Math.round(v * 10) / 10;
const keyOf = (t) => { const d = toDate(t); return d && !isNaN(d) ? ymd(d) : null; };
const safeImg = (s) => (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(String(s || "")) ? s : "");
const checkTime = (c) => toDate(c.createdAt)?.getTime?.() || Date.parse(c.date || "") || 0;
const sortChecks = (list) => list.sort((a, b) => String(b.date || "").localeCompare(String(a.date || "")) || checkTime(b) - checkTime(a));

/* ================= Lógica pura ================= */

/** Estado del próximo check del cliente: { next, kind: "ok"|"hoy"|"late", label, days } (days = next − hoy) */
export function checkStatus(m, today = todayKey(), cfg = CONFIG, lastCheckKey = null) {
  // Si el último check enviado es más reciente que lastCheckAt (p. ej. no se pudo actualizar la ficha) manda el check
  const mm = lastCheckKey && (!keyOf(m?.lastCheckAt) || lastCheckKey > keyOf(m.lastCheckAt)) ? { ...m, lastCheckAt: parseYmd(lastCheckKey) } : m;
  const next = nextCheckKey(mm, cfg);
  const days = daysBetween(today, next);
  const grace = automationCfg(cfg).checkGraceDays;
  if (days > 0) return { next, days, kind: "ok", label: `Al día · faltan ${days} día${days === 1 ? "" : "s"}` };
  if (days === 0) return { next, days, kind: "hoy", label: "Te toca hoy" };
  if (-days <= grace) return { next, days, kind: "hoy", label: `Te toca (desde el ${fmtDate(next)})` };
  return { next, days, kind: "late", label: `Atrasado ${-days} día${days === -1 ? "" : "s"}` };
}
const STATUS_CHIP = { ok: "chip-activo", hoy: "chip-pendiente", late: "chip-vencido" };
export const checkStatusChip = (st) => `<span class="chip ${STATUS_CHIP[st.kind]}">${esc(st.label)}</span>`;

/** Lee y valida el formulario del check. Devuelve { data } o { error } (sin fotos, sin campos de servidor). */
export function readCheckForm(values, today = todayKey()) {
  const data = { date: today };
  for (const [k, l, u, min, max] of NUM_FIELDS) {
    const raw = String(values[k] ?? "").trim().replace(",", ".");
    if (raw === "") continue;
    const n = Number(raw);
    if (!Number.isFinite(n) || n < min || n > max) return { error: `${l}: escribe un valor entre ${min} y ${max} ${u}` };
    data[k] = r1(n);
  }
  for (const [k, l] of SCALES) {
    const n = Math.round(Number(values[k]));
    if (!Number.isFinite(n) || n < 0 || n > 10) return { error: `${l}: elige un valor de 0 a 10` };
    data[k] = n;
  }
  const comment = String(values.comment ?? "").trim().slice(0, CHECK_COMMENT_MAX);
  if (comment) data.comment = comment;
  if (data.weight == null && data.waist == null && data.hip == null && !comment) return { error: "Escribe al menos tu peso o una medida" };
  return { data };
}

/** Diferencia contra el check anterior (null si falta alguno) */
export const checkDelta = (cur, prev, k) => (cur?.[k] != null && prev?.[k] != null ? r1(Number(cur[k]) - Number(prev[k])) : null);

/** Botón de WhatsApp al coach con el nombre e ID del cliente (vacío si no hay número) */
export function coachWaHTML(m, { label = "WhatsApp a mi coach", cls = "btn btn-ghost w100", text = "" } = {}) {
  const n = coachWhatsApp(m);
  if (!n) return `<p class="muted small center">Pide a tu coach su número de WhatsApp.</p>`;
  const msg = `Hola${m?.coachName ? ` ${String(m.coachName).split(" ")[0]}` : ""}, soy ${m?.name || ""} (${m?.id || ""}).${text ? " " + text : ""}`;
  return `<a class="${esc(cls)}" href="${esc(waLink(n, msg))}" target="_blank" rel="noopener">${icon("whatsapp")} ${esc(label)}</a>`;
}

/* ================= Datos ================= */
export async function loadChecks(memberId) {
  const s = await getDocs(collection(db, "members", memberId, "checks"));
  return sortChecks(s.docs.map((d) => ({ id: d.id, ...d.data() })));
}
/** Checks enviados y sin revisar (más nuevos primero) */
export async function pendingChecks(memberId) {
  const s = await getDocs(query(collection(db, "members", memberId, "checks"), where("status", "==", "enviado")));
  return sortChecks(s.docs.map((d) => ({ id: d.id, ...d.data() })));
}

/** Comprime la foto; si pasa de 180 KB reintenta una vez con menos calidad. Lanza error si aún no cabe. */
export async function checkPhotoData(file) {
  if (!file || !/^image\//.test(file.type || "image/")) throw new Error("El archivo no es una imagen");
  let data = await compressImage(file, 720, 0.7);
  if (data.length > CHECK_PHOTO_MAX) data = await compressImage(file, 640, 0.5);
  if (data.length > CHECK_PHOTO_MAX) throw new Error("La foto es demasiado pesada. Intenta con otra.");
  return data;
}

/* ================= Tarjeta de un check ================= */
const fmtNum = (k, v) => `${v}${LABEL[k][1] === "/10" ? "/10" : " " + LABEL[k][1]}`;
const deltaHTML = (k, d) => {
  if (d == null || d === 0) return d === 0 ? `<em class="ck-d">=</em>` : "";
  return `<em class="ck-d ${d > 0 ? "up" : "down"}">${d > 0 ? "+" : ""}${d}</em>`;
};

/** HTML de un check. prev = check anterior (para comparar). coach = muestra acciones del coach. */
export function checkCardHTML(check, prev = null, { coach = false, inProgress = false } = {}) {
  const c = check || {};
  const reviewed = c.status === "revisado";
  const metrics = [...NUM_FIELDS.map(([k]) => k), ...SCALES.map(([k]) => k)].filter((k) => c[k] != null && c[k] !== "");
  const photos = (Array.isArray(c.photos) ? c.photos : []).map((p) => ({ label: p?.label, src: safeImg(p?.data) })).filter((p) => p.src);
  return `<article class="card ck-card reveal" data-check="${esc(c.id || "")}">
    <div class="row between wrap gap-s"><b class="ck-date">Check del ${esc(fmtDate(c.date || c.createdAt))}</b>
      <span class="chip ${reviewed ? "chip-activo" : "chip-pendiente"}">${reviewed ? "Revisado" : coach ? "Por revisar" : "Enviado · en revisión"}</span></div>
    ${metrics.length ? `<div class="ck-grid">${metrics.map((k) => `<div class="ck-m"><small>${esc(LABEL[k][0])}</small><b>${esc(fmtNum(k, c[k]))}</b>${prev ? deltaHTML(k, checkDelta(c, prev, k)) : ""}</div>`).join("")}</div>` : ""}
    ${prev ? `<p class="tiny muted">Cambios contra el check del ${esc(fmtDate(prev.date || prev.createdAt))}</p>` : ""}
    ${c.comment ? `<p class="pre ck-comment">${esc(c.comment)}</p>` : ""}
    ${photos.length ? `<div class="ck-photos">${photos.map((p) => `<figure class="photo"><img src="${esc(p.src)}" alt="${esc(p.label || "Foto")}" loading="lazy" data-zoom><figcaption>${esc(p.label || "")}</figcaption></figure>`).join("")}</div>` : ""}
    ${reviewed && c.coachNote ? `<div class="coach-note">${icon("chat")}<div><b>${coach ? "Tu nota" : "Comentario de tu coach"}</b><p class="pre">${esc(c.coachNote)}</p>${c.reviewedAt ? `<small class="tiny muted">${esc(fmtDateTime(c.reviewedAt))}</small>` : ""}</div></div>` : ""}
    ${coach ? `<div class="btn-row mt-s">
      ${reviewed ? `<button type="button" class="btn btn-ghost" data-review="${esc(c.id)}">${icon("edit")} Editar nota</button>` : `<button type="button" class="btn btn-metal" data-review="${esc(c.id)}">${icon("check")} Marcar revisado</button>`}
      ${c.weight != null || c.waist != null || c.hip != null ? `<button type="button" class="btn btn-ghost" data-toprog="${esc(c.id)}" ${inProgress ? "disabled" : ""}>${icon("chart")} ${inProgress ? "Ya está en el progreso" : "Pasar al progreso"}</button>` : ""}
    </div>` : ""}
  </article>`;
}

const bindZoom = (root) => $$("[data-zoom]", root).forEach((img) => (img.onclick = () => modal(`<img class="photo-full" src="${esc(img.src)}" alt="">`, { wide: true })));

/* ================= App del cliente ================= */
export async function mountClientChecks(el, S, back = "") {
  el.innerHTML = `${back}<div data-ck><div class="center pad"><span class="spinner"></span></div></div>`;
  const box = $("[data-ck]", el);
  let list = [];
  try { list = await loadChecks(S.id); } catch (e) { console.warn(e); }
  if (!box.isConnected) return;
  const m = S.member;
  const today = todayKey();
  const latestKey = list[0]?.date || null;
  const st = checkStatus(m, today, CONFIG, latestKey);
  const sentToday = list.some((c) => c.date === today);
  const photos = {}; // etiqueta → dataURL

  box.innerHTML = `
    <div class="card reveal ck-status">
      <div class="row between wrap gap-s"><div><small class="muted">Próximo check</small><b class="ck-next">${esc(fmtDate(st.next))}</b></div>${checkStatusChip(st)}</div>
      <p class="small muted mt-s">Cada check le muestra a tu coach cómo vas: medidas, fotos y cómo te sientes. Así ajusta tu plan.</p>
    </div>
    ${sentToday ? `<div class="alert alert-ok reveal">${icon("check")} Ya enviaste tu check de hoy. Tu coach lo revisará pronto.</div>` : `
    ${st.kind === "ok" ? `<button type="button" class="btn btn-ghost w100 reveal mb-s" data-open>${icon("plus")} Enviar check antes de tiempo</button>` : ""}
    <form class="card form reveal ck-form" data-form novalidate ${st.kind === "ok" ? "hidden" : ""}>
      <h3 class="h3">Enviar mi check</h3>
      <div class="ck-inputs">${NUM_FIELDS.map(([k, l, u, min, max]) => `<label class="field"><span>${esc(l)} <em class="muted">(${u})</em></span>
        <input class="inp" name="${k}" type="number" step="0.1" min="${min}" max="${max}" inputmode="decimal"${k === "weight" ? " required" : ""}></label>`).join("")}</div>
      ${SCALES.map(([k, l, help]) => `<label class="field ck-scale"><span class="row between"><span>${esc(l)}</span><b data-out="${k}">5</b></span>
        <input type="range" name="${k}" min="0" max="10" step="1" value="5"><small class="tiny muted">${esc(help)}</small></label>`).join("")}
      <label class="field"><span>Comentario para tu coach</span><textarea class="inp" name="comment" rows="3" maxlength="${CHECK_COMMENT_MAX}" placeholder="¿Cómo te fue esta semana? Dudas, antojos, molestias…"></textarea>
        <small class="tiny muted" data-count>0 / ${CHECK_COMMENT_MAX}</small></label>
      <div class="field"><span>Fotos (opcional)</span>
        <div class="ck-slots">${CHECK_PHOTO_LABELS.map((l) => `<div class="ck-slot" data-slot="${l}"><label class="ck-pick"><input type="file" accept="image/*" hidden data-file="${l}"><span data-prev>${icon("camera")}</span><small>${l}</small></label>
          <button type="button" class="icon-btn sm" data-rm="${l}" aria-label="Quitar foto ${l}" hidden>${icon("x")}</button></div>`).join("")}</div>
        <small class="tiny muted">Misma luz y postura en cada check. Solo las ve tu coach.</small></div>
      <button class="btn btn-metal w100 lg" data-submit>${icon("send")} Enviar check</button>
    </form>`}
    <h3 class="h3 mt reveal">Mis checks</h3>
    <div class="stack" data-hist>${list.length ? list.map((c) => checkCardHTML(c)).join("") : `<div class="card center muted reveal">Aún no envías ningún check.</div>`}</div>
    <div class="mt reveal">${coachWaHTML({ ...m, id: S.id }, { label: "¿Dudas? Escríbele a tu coach" })}</div>`;
  bindZoom(box);

  $("[data-open]", box)?.addEventListener("click", (e) => { e.currentTarget.remove(); $("[data-form]", box).hidden = false; });
  const f = $("[data-form]", box);
  if (!f) return;
  $$("input[type=range]", f).forEach((r) => (r.oninput = () => ($(`[data-out="${r.name}"]`, f).textContent = r.value)));
  f.comment.oninput = () => ($("[data-count]", f).textContent = `${f.comment.value.length} / ${CHECK_COMMENT_MAX}`);
  const showSlot = (l) => {
    const slot = $(`[data-slot="${l}"]`, f);
    $("[data-prev]", slot).innerHTML = photos[l] ? `<img src="${esc(photos[l])}" alt="">` : icon("camera");
    $("[data-rm]", slot).hidden = !photos[l];
    slot.classList.toggle("on", !!photos[l]);
  };
  $$("[data-file]", f).forEach((inp) => (inp.onchange = async () => {
    const file = inp.files[0]; inp.value = ""; if (!file) return;
    const l = inp.dataset.file;
    $("[data-prev]", $(`[data-slot="${l}"]`, f)).innerHTML = `<span class="spinner"></span>`;
    try { photos[l] = await checkPhotoData(file); }
    catch (e) { console.warn(e); delete photos[l]; toast(e.message || "No se pudo leer la foto", "err"); }
    showSlot(l);
  }));
  $$("[data-rm]", f).forEach((b) => (b.onclick = () => { delete photos[b.dataset.rm]; showSlot(b.dataset.rm); }));

  f.onsubmit = async (e) => {
    e.preventDefault();
    const values = Object.fromEntries(new FormData(f).entries());
    const { data, error } = readCheckForm(values, todayKey());
    if (error) return toast(error, "err");
    data.photos = CHECK_PHOTO_LABELS.filter((l) => photos[l]).map((l) => ({ label: l, data: photos[l] }));
    data.status = "enviado";
    data.createdAt = serverTimestamp();
    const btn = $("[data-submit]", f); setBusy(btn, true, "Enviando…");
    try {
      await addDoc(collection(db, "members", S.id, "checks"), data);
    } catch (err) {
      console.error(err); setBusy(btn, false);
      return toast(err.code === "permission-denied" ? "No se pudo enviar (permiso denegado). Avísale a tu coach." : "No se pudo enviar. Revisa tu conexión.", "err");
    }
    // La ficha guarda la fecha del último check (si falla, el estado se calcula con el historial)
    await updateDoc(doc(db, "members", S.id), { lastCheckAt: serverTimestamp() }).catch((err) => console.warn("lastCheckAt", err));
    notify("admin", "Nuevo check", `${m.name} (${S.id}) envió su check${data.weight != null ? ` · ${data.weight} kg` : ""}`, "check", `#/admin/cliente/${S.id}/checks`);
    toast("Check enviado. ¡Bien hecho!");
    if (el.isConnected) mountClientChecks(el, S, back);
  };
}

/* ================= Panel del coach (pestaña «Checks» del cliente) ================= */
/** c = contenedor; S = estado del panel (opcional); m = socio ({ id, name, height… }) */
export async function mountCoachChecks(c, S, m) {
  c.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
  let list = [], prog = [];
  try {
    [list, prog] = await Promise.all([
      loadChecks(m.id),
      getDocs(collection(db, "members", m.id, "progress")).then((s) => s.docs.map((d) => d.data())).catch(() => []),
    ]);
  } catch (e) {
    console.warn(e);
    c.innerHTML = `<div class="card center muted">No se pudieron cargar los checks${e.code === "permission-denied" ? " (sin permiso)" : ""}.</div>`;
    return;
  }
  if (!c.isConnected) return;
  const inProg = (ck) => prog.some((p) => p.by === "check" && p.date === ck.date);
  const pend = list.filter((x) => x.status !== "revisado").length;
  const st = checkStatus(m, todayKey(), CONFIG, list[0]?.date || null);
  c.innerHTML = `<div class="card reveal ck-status"><div class="row between wrap gap-s">
      <div><small class="muted">Próximo check</small><b class="ck-next">${esc(fmtDate(st.next))}</b></div>${checkStatusChip(st)}</div>
      <p class="small muted mt-s">${list.length} check${list.length === 1 ? "" : "s"} · ${pend ? `<b>${pend} por revisar</b>` : "todo revisado"}</p></div>
    <div class="stack">${list.length ? list.map((ck, i) => checkCardHTML(ck, list[i + 1] || null, { coach: true, inProgress: inProg(ck) })).join("")
      : `<div class="card center muted reveal">Este cliente aún no envía checks.</div>`}</div>`;
  bindZoom(c);
  const redraw = () => mountCoachChecks(c, S, m);

  $$("[data-review]", c).forEach((b) => (b.onclick = () => {
    const ck = list.find((x) => x.id === b.dataset.review); if (!ck) return;
    const d = modal(`<h3 class="h3">Revisar check del ${esc(fmtDate(ck.date))}</h3>
      <form class="form stack" novalidate>
        <label class="field"><span>Nota para ${esc(String(m.name || "el cliente").split(" ")[0])} (opcional)</span>
          <textarea class="inp" name="note" rows="5" maxlength="${COACH_NOTE_MAX}" placeholder="Buen avance, esta semana ajustamos…">${esc(ck.coachNote || "")}</textarea></label>
        <button class="btn btn-metal w100">${icon("check")} ${ck.status === "revisado" ? "Guardar nota" : "Marcar revisado"}</button></form>`);
    const f = $("form", d.el);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const note = f.note.value.trim().slice(0, COACH_NOTE_MAX);
      const btn = $("button", f); setBusy(btn, true, "Guardando…");
      try {
        const review = { status: "revisado", reviewedAt: serverTimestamp(), coachNote: note };
        if (auth.currentUser?.uid) review.reviewedBy = auth.currentUser.uid;
        await updateDoc(doc(db, "members", m.id, "checks", ck.id), review);
      } catch (err) { console.error(err); setBusy(btn, false); return toast(err.code === "permission-denied" ? "Sin permiso para revisar este check" : "No se pudo guardar", "err"); }
      updateDoc(doc(db, "members", m.id), { lastCheckReviewedAt: serverTimestamp() }).catch((err) => console.warn("lastCheckReviewedAt", err));
      notify(m.id, "Tu coach revisó tu check", note ? note.slice(0, 140) : `Check del ${fmtDate(ck.date)} revisado. Entra a «Check» para verlo.`, "check", "#/app/check");
      toast("Check revisado"); d.close();
      S?.onCheckReviewed?.(m, ck);
      redraw();
    };
  }));

  $$("[data-toprog]", c).forEach((b) => (b.onclick = async () => {
    const ck = list.find((x) => x.id === b.dataset.toprog); if (!ck || inProg(ck)) return;
    const data = { date: ck.date || todayKey(), note: `Check del ${fmtDate(ck.date)}`, by: "check", at: serverTimestamp() };
    ["weight", "waist", "hip"].forEach((k) => { if (ck[k] != null) data[k] = Number(ck[k]); });
    if (m.height) data.height = m.height;
    setBusy(b, true);
    try {
      await addDoc(collection(db, "members", m.id, "progress"), data);
      prog.push(data); toast("Agregado al progreso");
      b.innerHTML = `${icon("chart")} Ya está en el progreso`; b.disabled = true;
    } catch (err) { console.error(err); setBusy(b, false); toast(err.code === "permission-denied" ? "Sin permiso para editar el progreso" : "No se pudo guardar", "err"); }
  }));
}
