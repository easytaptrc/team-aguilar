// Router principal de la app
import { auth, onAuthStateChanged, isAdminUser, APP } from "./firebase.js";
import { redirectFor } from "./apps.js";
import { loadConfig, enhance, IS_NATIVE } from "./ui.js";
import { mountStars } from "./stars.js";

mountStars();

const views = {
  home: () => import("./views/home.js"),
  team: () => import("./views/team.js"),
  client: () => import("./views/client.js"),
  admin: () => import("./views/admin.js"),
};

let cleanup = null;
let user = null;
let ready = false;

function parse() {
  const parts = location.hash.replace(/^#\/?/, "").split("/").filter(Boolean);
  const [a, b, c] = parts;
  // En la app nativa no hay portada: se abre directo en el Team
  // Cada app instalada abre en lo suyo: el panel del equipo o el acceso del Team
  if (!a && APP) return APP.staff ? { view: "admin", section: "inicio" } : { view: "team", mode: "login" };
  if (!a) return IS_NATIVE ? { view: "team", mode: "login" } : { view: "home" };
  // Las reservas y pases ya no existen (coaching online): esos enlaces viejos llevan a la portada
  if (["reserva", "pases", "confirmar"].includes(a)) return { view: "home" };
  if (a === "team") return { view: "team", mode: b === "crear" ? "crear" : "login" };
  if (a === "app") return { view: "client", section: b || "inicio", arg: c };
  if (a === "admin") return { view: "admin", section: b || "inicio", arg: c };
  return IS_NATIVE ? { view: "team", mode: "login" } : { view: "home" };
}

// Enlaces de otra app (o de antes, cuando todo vivía en la portada) se abren en la carpeta que les toca
const store = { get: (k) => { try { return localStorage.getItem(k) || ""; } catch { return ""; } }, set: (k, v) => { try { localStorage.setItem(k, v); } catch { /* sin almacenamiento */ } } };
if (APP?.staff) store.set("ta_app_equipo", APP.key);
function elsewhere() {
  if (IS_NATIVE) return false;
  const to = redirectFor({ pathname: location.pathname, hash: location.hash, search: location.search, lastStaff: store.get("ta_app_equipo") });
  if (to) {
    // Si el navegador aún guarda la página vieja de esa carpeta (que regresaba a la portada), se pide una copia nueva
    let again = false; try { again = Date.now() - Number(sessionStorage.getItem("ta_cambio") || 0) < 8000; sessionStorage.setItem("ta_cambio", String(Date.now())); } catch { /* sin almacenamiento */ }
    const u = new URL(to, location.origin); if (again) u.searchParams.set("n", Date.now().toString(36));
    location.replace(u.href);
  }
  return !!to;
}

// Una navegación a la vez: si llega otra mientras se dibuja la pantalla (p. ej. al iniciar sesión), se atiende al terminar
let routing = false, again = false, reset = false; // reset: cambió la sesión, la pantalla anterior se desmonta
async function route() {
  if (elsewhere() || !ready) return;
  if (routing) { again = true; return; }
  routing = true;
  do {
    again = false;
    if (reset) { reset = false; cleanup?.fn?.(); cleanup = null; }
    try { await draw(); } catch (e) { console.error(e); }
  } while (again);
  routing = false;
}

async function draw() {
  const r = parse();
  // Protección de rutas
  if (r.view === "client" && (!user || isAdminUser(user))) return go("#/team");
  if (r.view === "team" && user && !isAdminUser(user)) return go("#/app");
  if (r.view === "admin" && user && !isAdminUser(user)) r.section = "login";
  if (r.view === "admin" && !user) r.section = "login";

  const root = document.getElementById("app");
  const mod = await views[r.view]();
  const sameShell = cleanup && cleanup.view === r.view && cleanup.update && r.section !== "login";
  if (sameShell) { await cleanup.update(r); enhance(root); window.scrollTo({ top: 0, behavior: "smooth" }); return; }

  cleanup?.fn?.();
  root.classList.remove("view-in");
  void root.offsetWidth;
  const res = await mod.render(root, r, { user });
  root.classList.add("view-in");
  cleanup = { view: r.view, fn: res?.destroy, update: res?.update };
  enhance(root);
  window.scrollTo(0, 0);
}

export function go(hash) { if (location.hash === hash) route(); else location.hash = hash; }
window.go = go;

window.addEventListener("hashchange", route);

(async () => {
  if (elsewhere()) return;
  await loadConfig();
  onAuthStateChanged(auth, (u) => {
    const changed = (u?.uid || null) !== (user?.uid || null);
    user = u;
    if (window.__authBusy) return; // la vista de login termina su flujo y navega ella misma
    if (!ready) { ready = true; route().then(openPendingInstall); }
    else if (changed) { reset = true; route(); }
  });
})();

// PWA
if ("serviceWorker" in navigator && !IS_NATIVE) {
  window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch((e) => console.warn("SW", e)));
}
let deferredInstall = null;
window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); deferredInstall = e; window.__deferredInstall = e; document.body.classList.add("can-install"); });
window.addEventListener("appinstalled", () => { deferredInstall = null; window.__deferredInstall = null; document.body.classList.remove("can-install"); document.querySelectorAll("[data-install]").forEach((b) => b.remove()); });
// «Instalar» tocado en otra página (portada u otro puesto): al llegar aquí se muestran los pasos
async function openPendingInstall() {
  try { if (sessionStorage.getItem("ta_instalar") !== "1") return; sessionStorage.removeItem("ta_instalar"); } catch { return; }
  if (APP) (await import("./install.js")).startInstall();
}
window.installApp = async () => {
  if (!deferredInstall) { const m = await import("./install.js"); m.showInstallGuide(); return; }
  deferredInstall.prompt(); deferredInstall = null; window.__deferredInstall = null; document.body.classList.remove("can-install");
};

