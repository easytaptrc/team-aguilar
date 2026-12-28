// Las apps instalables de Team Aguilar: una por puesto, cada una en su carpeta (sin imports; lo usan la app y las pruebas).
// Cada carpeta tiene su index.html y su manifest, generados con: node herramientas/generar-apps.mjs
// Las carpetas no se enciman (/coach/, /director/…): así el celular las trata como apps distintas y se pueden instalar todas.
export const APPS = {
  team: { key: "team", path: "/team/", label: "Atleta", name: "Team Aguilar", short: "Team Aguilar", home: "#/team", staff: false, icon: "/assets/icon-192.png" },
  director: { key: "director", path: "/director/", label: "Director", name: "Team Aguilar · Director", short: "TA Director", home: "#/admin", staff: true, icon: "/assets/apps/director-192.png" },
  coach: { key: "coach", path: "/coach/", label: "Coach", name: "Team Aguilar · Coach", short: "TA Coach", home: "#/admin", staff: true, icon: "/assets/apps/coach-192.png" },
  asistente: { key: "asistente", path: "/asistente/", label: "Asistente", name: "Team Aguilar · Asistente", short: "TA Asistente", home: "#/admin", staff: true, icon: "/assets/apps/asistente-192.png" },
};

/** App según la dirección: "/coach/…" → coach. La portada y la app nativa no son de ningún puesto (null). */
export const appOfPath = (pathname) => { const k = String(pathname || "").split("/")[1]; return Object.hasOwn(APPS, k) ? APPS[k] : null; };

/** Carpeta que le toca a cada rol del equipo */
export const appOfRole = (role) => APPS[{ admin: "director", coach: "coach", asistente: "asistente" }[role]] || APPS.coach;

/**
 * ¿Esta ruta pertenece a otra app? Devuelve la dirección correcta, o null si ya está en la suya.
 * lastStaff: última app del equipo usada en este dispositivo (para enlaces viejos «/#/admin…»).
 */
export function redirectFor({ pathname, hash, search = "", lastStaff = "" }) {
  const app = appOfPath(pathname), area = String(hash || "").replace(/^#\/?/, "").split("/")[0];
  if (area === "admin" && !app?.staff) return (APPS[lastStaff]?.staff ? APPS[lastStaff] : APPS.coach).path + search + hash;
  if ((area === "team" || area === "app") && app?.key !== "team") return APPS.team.path + search + hash;
  return null;
}
