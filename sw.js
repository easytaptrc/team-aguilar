// Service Worker: caché offline + notificaciones push (FCM)
const CACHE = "ta-v11";
const ASSETS = [
  "./", "index.html", "css/styles.css", "js/app.js", "js/ui.js", "js/firebase.js", "js/metrics.js", "js/docs.js", "js/reminders.js", "js/pdfplan.js", "js/install.js", "js/exercises.js", "js/foods.js", "js/nutrition.js", "js/nutrition-admin.js", "css/nutrition.css", "css/theme.css", "js/stars.js", "js/views/backup.js", "js/views/home.js", "js/views/team.js", "js/views/client.js", "js/views/admin.js", "assets/logo.jpg", "assets/tigre.png", "assets/icon-96.png", "assets/icon-192.png", "assets/icon-512.png", "assets/apple-touch-icon.png", "manifest.json", "js/roles.js", "js/coaching.js", "js/tasks.js", "js/staff.js", "js/templates.js", "js/plan-model.js", "js/plan-parser.js", "js/plan-core.js", "js/plan-editor.js", "js/plan-view.js", "js/text.js", "js/exercise-line.js", "js/plan-days.js", "js/routine-parser.js", "js/plan-import.js", "js/plan-review.js", "css/plans.css", "css/client-v2.css", "js/reports.js", "js/checks.js", "js/foods-admin.js", "css/coach-v2.css", "css/reports.css", "css/nutri.css", "js/nutri-model.js", "js/nutri-view.js", "js/nutri-editor.js", "js/nutri-app.js", "js/nutri-stats.js", "js/nutri-migrate.js", "js/meal-photos.js", "js/check-schedule.js", "js/payment-edit.js", "js/apps.js", "js/views/mensualidad.js",
  // Una página por app instalable (ver js/apps.js)
  "team/", "director/", "coach/", "asistente/", "manifest-director.json", "manifest-coach.json", "manifest-asistente.json",
  "assets/apps/director-192.png", "assets/apps/coach-192.png", "assets/apps/asistente-192.png",
];

// Cada archivo se guarda por separado: si alguno falta en el servidor, los demás sí quedan disponibles
self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => Promise.all(ASSETS.map((a) => c.add(new Request(a, { cache: "reload" })).catch(() => console.warn("SW: no se pudo guardar", a))))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

// Red primero para archivos propios (siempre la versión más nueva), caché como respaldo sin conexión
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((res) => {
      // Solo se guardan respuestas correctas (un 404/500 nunca reemplaza la copia buena)
      if (res.ok && res.type === "basic") { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(e.request, copy)); }
      return res;
    })
      // Sin conexión: la copia guardada; index.html solo para abrir páginas (nunca en lugar de un .js o imagen)
      .catch(() => caches.match(e.request, { ignoreSearch: e.request.mode === "navigate" })
        .then((r) => r || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});

// Push de Firebase Cloud Messaging (enviado por la Cloud Function)
// Push de Firebase Cloud Messaging (lo envían las Cloud Functions)
// data: { title, body, link, code?, confirm?: "1" } → si confirm, la notificación trae el botón "Confirmar asistencia"
const FIRESTORE = "https://firestore.googleapis.com/v1/projects/ssas-pos/databases/(default)/documents";
const API_KEY = "AIzaSyDJwDTPa9iEsEhDFtHqEkNTeSFJaYM4Aho";

self.addEventListener("push", (e) => {
  let raw = {};
  try { raw = e.data.json(); } catch { raw = { data: { title: "Team Aguilar", body: e.data?.text() } }; }
  const d = { ...(raw.notification || {}), ...(raw.data || {}) };
  const confirm = d.confirm === "1" && d.code;
  e.waitUntil(self.registration.showNotification(d.title || "Team Aguilar", {
    body: d.body || "", icon: "assets/icon-192.png", badge: "assets/icon-96.png", vibrate: [80, 40, 80],
    tag: d.code ? `res-${d.code}` : undefined, renotify: !!d.code, requireInteraction: !!confirm,
    actions: confirm ? [{ action: "confirm", title: "✓ Confirmar asistencia" }] : [],
    data: { link: d.link || "./", code: d.code || "", confirm: !!confirm },
  }));
});

// Confirma directamente en Firestore (las reglas solo permiten cambiar la confirmación)
async function confirmFromNotification(code) {
  const url = `${FIRESTORE}/reservations/${encodeURIComponent(code)}?updateMask.fieldPaths=attendanceConfirmed&updateMask.fieldPaths=confirmedAt&currentDocument.exists=true&key=${API_KEY}`;
  const res = await fetch(url, {
    method: "PATCH", headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fields: { attendanceConfirmed: { booleanValue: true }, confirmedAt: { timestampValue: new Date().toISOString() } } }),
  });
  if (!res.ok) throw new Error("HTTP " + res.status);
}

// Enfoca una ventana de la app y la lleva a la ruta; si no hay (o falla), abre una nueva
async function openOrFocus(target) {
  // Cada app (Director, Coach, Asistente, Atleta) vive en su carpeta: se usa la ventana de la app que toca, no la de otra
  const STAFF = ["director", "coach", "asistente"], folder = (u) => new URL(u).pathname.split("/")[1];
  const url = new URL(target, self.location.href), isStaff = STAFF.includes(folder(url)) || url.hash.startsWith("#/admin");
  if (!isStaff && /^#\/(app|team)/.test(url.hash)) url.pathname = "/team/";
  const cs = await self.clients.matchAll({ type: "window" }); // solo ventanas que controla este SW
  const c = cs.find((x) => folder(x.url) === folder(url)) || cs.find((x) => (isStaff ? STAFF.includes(folder(x.url)) : !STAFF.includes(folder(x.url))));
  if (c) {
    // Un aviso del equipo se abre en el panel que ya está abierto (Director, Coach o Asistente)
    if (isStaff && STAFF.includes(folder(c.url))) url.pathname = `/${folder(c.url)}/`;
    try { const nc = await c.navigate(url.href); return (nc || c).focus(); }
    catch { /* sigue abajo */ }
  }
  return self.clients.openWindow(url.href);
}

self.addEventListener("notificationclick", (e) => {
  e.notification.close();
  const { link, code, confirm } = e.notification.data || {};
  const target = confirm && code ? `./#/confirmar/${encodeURIComponent(code)}` : link || "./";
  if (e.action === "confirm" && code) {
    e.waitUntil(confirmFromNotification(code)
      .then(async () => {
        // Avisa a la app abierta para que quite la tarjeta "Confirma tu asistencia"
        (await self.clients.matchAll({ type: "window" })).forEach((c) => c.postMessage({ type: "ta-confirmed", code }));
        return self.registration.showNotification("¡Asistencia confirmada!", { body: "Te esperamos. 💪", icon: "assets/icon-192.png", badge: "assets/icon-96.png", tag: `res-${code}` });
      })
      .catch(() => openOrFocus(target)));
    return;
  }
  e.waitUntil(openOrFocus(target));
});
