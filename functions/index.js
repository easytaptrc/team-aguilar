// Cloud Functions de Team Aguilar (requieren plan Blaze). Despliegue: firebase deploy --only functions
//
// 1) pushOnNotification: cada documento nuevo en /notifications se envía como push a sus dispositivos.
// 2) appointmentReminders: cada 5 minutos revisa las citas y aplica la política de recordatorios:
//    - Cita antes de las 2:00 pm  → un día antes a las 8:00 pm "Confirma tu asistencia".
//      Si no confirma, otro aviso a las 9:00 pm. Si a las 10:00 pm sigue sin confirmar, se libera la cita.
//    - Cita de las 2:00 pm en adelante → aviso a las 8:00 am del mismo día.
//    - Si reservó después de la hora del aviso, no se le pide confirmación.
// La misma política está en js/reminders.js (la app la usa para mostrar el botón "Confirmar").
const { onDocumentCreated, onDocumentDeleted } = require("firebase-functions/v2/firestore");
const { getAuth } = require("firebase-admin/auth");
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { initializeApp } = require("firebase-admin/app");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getMessaging } = require("firebase-admin/messaging");

initializeApp();
const db = getFirestore();

const TZ = "America/Monterrey";   // Centro de México (sin horario de verano)
const UTC_OFFSET = "-06:00";
const POLICY = { morningEnd: "14:00", confirmAt: 20, secondAt: 21, releaseAt: 22, dayOfAt: 8 };

/* ---------- utilidades de fecha (hora de México) ---------- */
const localDate = (d) => new Intl.DateTimeFormat("en-CA", { timeZone: TZ, year: "numeric", month: "2-digit", day: "2-digit" }).format(d);
const at = (dateStr, h, m = 0) => new Date(`${dateStr}T${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:00${UTC_OFFSET}`);
const addDays = (dateStr, n) => { const d = at(dateStr, 12); d.setUTCDate(d.getUTCDate() + n); return localDate(d); };
const startOf = (r) => { const [h, m] = r.time.split(":").map(Number); return at(r.date, h, m); };
const fmtTime = (t) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fmtDate = (s) => { const [y, m, d] = s.split("-").map(Number); return `${d} ${MONTHS[m - 1]}`; };

function schedule(r) {
  if (r.time < POLICY.morningEnd) {
    const eve = addDays(r.date, -1);
    return { kind: "confirm", first: at(eve, POLICY.confirmAt), second: at(eve, POLICY.secondAt), release: at(eve, POLICY.releaseAt) };
  }
  return { kind: "dayof", first: at(r.date, POLICY.dayOfAt) };
}

/* ---------- envío de push ---------- */
// Cada token guarda su plataforma: "web" (service worker) o "android"/"ios" (app nativa)
async function tokensFor({ memberId, pushToken, admin }) {
  const map = new Map();
  if (pushToken) map.set(pushToken, false);
  const owner = admin ? "admin" : memberId ? `member:${memberId}` : null;
  if (owner) (await db.collection("tokens").where("owner", "==", owner).get()).docs
    .forEach((d) => map.set(d.id, ["android", "ios"].includes(d.data().platform)));
  return [...map].map(([token, native]) => ({ token, native }));
}

async function multicast(tokens, msg) {
  if (!tokens.length) return 0;
  const res = await getMessaging().sendEachForMulticast({ tokens, ...msg });
  await Promise.all(res.responses.map((r, i) =>
    !r.success && /registration-token-not-registered|invalid-argument|invalid-registration-token/.test(r.error?.code || "")
      ? db.collection("tokens").doc(tokens[i]).delete().catch(() => {}) : null));
  return res.successCount;
}

async function sendPush(list, data) {
  if (!list.length) return 0;
  const strData = Object.fromEntries(Object.entries(data).filter(([, v]) => v != null).map(([k, v]) => [k, String(v)]));
  const web = list.filter((x) => !x.native).map((x) => x.token), app = list.filter((x) => x.native).map((x) => x.token);
  const [a, b] = await Promise.all([
    // Web: solo "data"; el service worker (sw.js) arma la notificación con el botón de confirmar
    multicast(web, { data: strData, webpush: { headers: { Urgency: "high", TTL: "21600" } } }),
    // App nativa: el sistema muestra la notificación; al tocarla la app abre data.link
    multicast(app, {
      notification: { title: strData.title || "Team Aguilar", body: strData.body || "" }, data: strData,
      android: { priority: "high", notification: { channelId: "default", sound: "default" } },
      apns: { payload: { aps: { sound: "default" } } },
    }),
  ]);
  return a + b;
}

/** Notificación para el socio en la app (campana) + push a todos sus dispositivos */
async function notifyReservation(r, title, body, { confirm = false } = {}) {
  const tokens = await tokensFor({ memberId: r.memberId, pushToken: r.pushToken });
  await sendPush(tokens, { title, body, code: r.code || r.id, confirm: confirm ? "1" : "0", link: r.memberId ? "./#/app/reservas" : "./#/pases" });
  if (r.memberId) await db.collection("notifications").add({ to: r.memberId, title, body, type: "reserva", read: false, pushed: true, at: FieldValue.serverTimestamp() });
}

/* ---------- 1) push de cada notificación nueva ---------- */
exports.pushOnNotification = onDocumentCreated("notifications/{id}", async (event) => {
  const n = event.data?.data();
  if (!n || n.pushed) return; // las de recordatorios ya se enviaron
  const tokens = await tokensFor(n.to === "admin" ? { admin: true } : { memberId: n.to });
  await sendPush(tokens, { title: n.title || "Team Aguilar", body: n.body || "", link: n.to === "admin" ? "./#/admin/inicio" : "./#/app" });
});

/* ---------- 2) recordatorios de citas ---------- */
exports.appointmentReminders = onSchedule({ schedule: "every 5 minutes", timeZone: TZ, retryCount: 0 }, async () => {
  const now = new Date();
  const today = localDate(now), tomorrow = addDays(today, 1);
  const snap = await db.collection("reservations").where("date", "in", [today, tomorrow]).get();

  for (const d of snap.docs) {
    const r = { id: d.id, ...d.data() };
    if (!["pendiente", "confirmada"].includes(r.status) || !r.time) continue;
    const s = schedule(r);
    const created = r.createdAt?.toDate?.() || new Date(0);
    const when = `${r.className} · ${fmtDate(r.date)} a las ${fmtTime(r.time)}`;

    try {
      if (s.kind === "dayof") {
        // Cita de la tarde: recordatorio a las 8 am del mismo día (si reservó antes de esa hora)
        if (!r.dayOfSent && now >= s.first && now < startOf(r) && created < s.first) {
          await d.ref.update({ dayOfSent: FieldValue.serverTimestamp() });
          await notifyReservation(r, "Hoy tienes cita 💪", `${when}. ¡Te esperamos!`);
        }
        continue;
      }

      // Cita de la mañana: confirmación un día antes
      if (r.attendanceConfirmed || r.skipConfirm || created >= s.first) continue;
      const sent = r.confirmReminders || 0;
      const lastSent = r.confirmLastAt?.toDate?.() || null;

      // Se libera si recibió al menos un aviso (normalmente los dos) y ya pasó la hora límite
      if (now >= s.release && now < startOf(r) && sent >= 1 && (!lastSent || now - lastSent >= 30 * 60 * 1000)) {
        // Sin confirmar → se libera la cita y su lugar
        const released = await db.runTransaction(async (tx) => {
          const cur = await tx.get(d.ref);
          const c = cur.data();
          if (!c || c.attendanceConfirmed || !["pendiente", "confirmada"].includes(c.status)) return false;
          const slotRef = db.collection("slots").doc(`${c.date}__${encodeURIComponent(c.className)}__${c.time.replace(":", "")}`);
          const slot = await tx.get(slotRef);
          if (slot.exists && (slot.data().n || 0) > 0) tx.update(slotRef, { n: slot.data().n - 1 });
          tx.update(d.ref, { status: "cancelada", cancelReason: "Sin confirmación", cancelledAt: FieldValue.serverTimestamp() });
          return true;
        });
        if (released) {
          await notifyReservation(r, "Tu cita se liberó", `No confirmaste tu asistencia a ${when}. Puedes volver a reservar cuando quieras.`);
          await db.collection("notifications").add({ to: "admin", title: "Cita liberada", body: `${r.name} no confirmó · ${when}`, type: "reserva", read: false, at: FieldValue.serverTimestamp() });
        }
      } else if (now >= s.second && now < s.release && sent === 1) {
        await d.ref.update({ confirmReminders: 2, confirmLastAt: FieldValue.serverTimestamp() });
        await notifyReservation(r, "Último aviso: confirma tu cita", `${when}. Si no confirmas antes de las ${POLICY.releaseAt}:00 h, tu lugar se libera.`, { confirm: true });
      } else if (now >= s.first && sent === 0 && now < s.release) {
        await d.ref.update({ confirmReminders: 1, confirmLastAt: FieldValue.serverTimestamp() });
        await notifyReservation(r, "Confirma tu asistencia", `Mañana: ${when}. Toca «Confirmar asistencia».`, { confirm: true });
      }
    } catch (e) { console.error("reminder", r.id, e); }
  }
});

/* ---------- 3) Pases de Apple Wallet / Google Wallet ---------- */
exports.wallet = require("./wallet").wallet;

/* ---------- Eliminación completa de cuenta ----------
   Cuando el coach elimina a un socio, también se borra su cuenta de acceso (Firebase Auth),
   requisito de App Store / Google Play para "Eliminar mi cuenta". */
exports.deleteMemberAuth = onDocumentDeleted("members/{id}", async (event) => {
  const uid = event.data?.data()?.uid;
  if (!uid) return;
  try {
    // Solo se borra la cuenta del propio socio (correo «ta1001-<v>@teamaguilar.app»), nunca la de un coach, admin o el dueño
    const u = await getAuth().getUser(uid);
    const rx = new RegExp(`^${String(event.params.id).toLowerCase().replace(/[^a-z0-9]/g, "")}-\\d+@teamaguilar\\.app$`);
    if (!rx.test(String(u.email || "").toLowerCase())) { console.warn("deleteMemberAuth: la cuenta no es del socio", event.params.id); return; }
    await getAuth().deleteUser(uid);
  } catch (e) { if (e.code !== "auth/user-not-found") console.error("deleteMemberAuth", e); }
});
exports.dailyBackup = require("./backup").dailyBackup;
exports.backups = require("./backup").backups;
exports.nutritionImport = require("./nutrition-ai").nutritionImport;
