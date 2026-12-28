// Genera la página y el manifest de cada app instalable a partir de index.html y js/apps.js.
//   node herramientas/generar-apps.mjs           escribe los archivos
//   node herramientas/generar-apps.mjs --check   solo revisa que estén al día (lo usan las pruebas)
// Después de cambiar index.html o js/apps.js hay que volver a correrlo.
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url";
import { APPS } from "../js/apps.js";
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const read = (f) => { try { return fs.readFileSync(path.join(base, f), "utf8").replace(/\r\n/g, "\n"); } catch { return null; } };

const manifestFile = (a) => (a.key === "team" ? "manifest.json" : `manifest-${a.key}.json`); // la del atleta conserva su nombre de siempre
const img = (a, size) => (a.key === "team" ? `/assets/${size === 180 ? "apple-touch-icon" : `icon-${size}`}.png` : `/assets/apps/${a.key}-${size}.png`);
const SHORTCUTS = {
  team: [["Contar macros", "#/app/macros"], ["Mi día", "#/app/dieta"], ["Mi check", "#/app/check"]],
  director: [["Clientes", "#/admin/clientes"], ["Ingresos", "#/admin/ingresos"], ["Pendientes", "#/admin/pendientes"]],
  coach: [["Clientes", "#/admin/clientes"], ["Pendientes", "#/admin/pendientes"]],
  asistente: [["Clientes", "#/admin/clientes"], ["Ingresos", "#/admin/ingresos"], ["Pendientes", "#/admin/pendientes"]],
};
const DESC = {
  team: "Nutrición y entrenamiento: plan de alimentación, contador de macros, rutina, checks y progreso con tu coach.",
  director: "Panel del director: clientes, planes, ingresos, reportes y equipo.",
  coach: "Panel del coach: clientes, planes, rutinas, checks y progreso.",
  asistente: "Panel del asistente: altas, pagos, vencimientos y pendientes.",
};

const manifest = (a) => JSON.stringify({
  // El id del atleta es "/" (el de siempre): quien ya la tenía instalada conserva su app
  id: a.key === "team" ? "/" : a.path, name: a.name, short_name: a.short, description: DESC[a.key],
  start_url: a.path, scope: a.path, display: "standalone", orientation: a.staff ? "any" : "portrait",
  background_color: "#000000", theme_color: "#000000", lang: "es", categories: a.staff ? ["business", "health"] : ["health", "fitness", "food"],
  icons: [192, 512].map((s) => ({ src: img(a, s), sizes: `${s}x${s}`, type: "image/png", purpose: "any maskable" })),
  shortcuts: SHORTCUTS[a.key].map(([name, h]) => ({ name, url: a.path + h })),
}, null, 2) + "\n";

function page(a, src) {
  const rep = (rx, to) => { if (!rx.test(src)) throw new Error("index.html ya no tiene: " + rx); src = src.replace(rx, () => to); };
  rep(/<title>.*<\/title>/, `<title>${a.name}</title>`);
  rep(/<meta name="description" content="[^"]*">/, `<meta name="description" content="${DESC[a.key]}">${a.staff ? `\n  <meta name="robots" content="noindex">` : ""}`);
  rep(/<meta name="apple-mobile-web-app-title" content="[^"]*">/, `<meta name="apple-mobile-web-app-title" content="${a.short}">`);
  rep(/<link rel="manifest" href="[^"]*">/, `<link rel="manifest" href="/${manifestFile(a)}">`);
  rep(/<link rel="icon" href="[^"]*">/, `<link rel="icon" href="${a.staff ? img(a, 192) : "/assets/icon-96.png"}">`);
  rep(/<link rel="apple-touch-icon" href="[^"]*">/, `<link rel="apple-touch-icon" href="${img(a, 180)}">`);
  rep(/<!doctype html>\n/i, `<!doctype html>\n<!-- Generado por herramientas/generar-apps.mjs a partir de /index.html: no editar a mano -->\n`);
  return src;
}

const index = read("index.html"), out = {};
if (/(href|src)="(?!\/|https?:|#)/.test(index)) throw new Error("index.html tiene rutas relativas: deben empezar con «/» para servir desde /coach/, /team/…");
for (const a of Object.values(APPS)) { out[manifestFile(a)] = manifest(a); out[`${a.key}/index.html`] = page(a, index); }

const check = process.argv.includes("--check");
const stale = Object.entries(out).filter(([f, t]) => read(f) !== t).map(([f]) => f);
if (check) { console.log(stale.length ? "Desactualizados: " + stale.join(", ") : "apps al día"); process.exit(stale.length ? 1 : 0); }
for (const f of stale) { fs.mkdirSync(path.dirname(path.join(base, f)), { recursive: true }); fs.writeFileSync(path.join(base, f), out[f]); }
console.log(stale.length ? "Escritos: " + stale.join(", ") : "Sin cambios");
