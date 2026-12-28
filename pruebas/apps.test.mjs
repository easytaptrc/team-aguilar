// Apps instalables por puesto: carpetas, redirecciones, manifests y páginas generadas.
//   node pruebas/apps.test.mjs
import assert from "assert/strict"; import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { spawnSync } from "child_process";
import { APPS, appOfPath, appOfRole, redirectFor } from "../js/apps.js";
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
let ok = 0, bad = 0;
const t = (name, f) => { try { f(); ok++; } catch (e) { bad++; console.log("FALLA", name, "→", e.message); } };
const go = (pathname, hash, extra = {}) => redirectFor({ pathname, hash, ...extra });
const file = (u) => path.join(base, u.replace(/^\//, ""));

t("cada carpeta es su app", () => { for (const a of Object.values(APPS)) { assert.equal(appOfPath(a.path), a); assert.equal(appOfPath(a.path + "index.html"), a); } });
t("portada, app nativa y nombres raros no son de nadie", () => { for (const p of ["/", "/index.html", "", undefined, "/constructor/", "/privacidad.html"]) assert.equal(appOfPath(p), null); });
t("cada rol tiene su app", () => { assert.equal(appOfRole("admin").key, "director"); assert.equal(appOfRole("coach").key, "coach"); assert.equal(appOfRole("asistente").key, "asistente"); assert.equal(appOfRole("x").key, "coach"); });
t("los enlaces viejos llegan a su app", () => {
  assert.equal(go("/", "#/admin/clientes"), "/coach/#/admin/clientes");
  assert.equal(go("/", "#/admin", { lastStaff: "director" }), "/director/#/admin");
  assert.equal(go("/", "#/team/crear"), "/team/#/team/crear");
  assert.equal(go("/director/", "#/app/dieta"), "/team/#/app/dieta");
  assert.equal(go("/team/", "#/admin", { lastStaff: "asistente" }), "/asistente/#/admin");
});
t("una última app dañada no manda a otro lado", () => { for (const l of ["team", "__proto__", "//malo.com", ""]) assert.equal(go("/", "#/admin", { lastStaff: l }), "/coach/#/admin"); });
t("conserva los parámetros", () => assert.equal(go("/", "#/team", { search: "?emu=1" }), "/team/?emu=1#/team"));
t("en su propia app no redirige (sin ciclos)", () => {
  for (const a of Object.values(APPS)) { assert.equal(go(a.path, a.home), null); assert.equal(go(a.path, ""), null); }
  for (const [p, h] of [["/", "#/admin"], ["/", "#/app"], ["/team/", "#/admin"], ["/coach/", "#/team"]]) { const u = new URL(go(p, h), "https://x.mx"); assert.equal(go(u.pathname, u.hash), null); }
});
t("páginas y manifests al día con index.html", () => { const r = spawnSync(process.execPath, [path.join(base, "herramientas/generar-apps.mjs"), "--check"], { encoding: "utf8" }); assert.equal(r.status, 0, r.stdout + r.stderr); });

const man = Object.fromEntries(Object.values(APPS).map((a) => [a.key, JSON.parse(fs.readFileSync(file(a.key === "team" ? "manifest.json" : `manifest-${a.key}.json`), "utf8"))]));
t("identidad, nombre y carpeta distintos", () => { for (const k of ["id", "name", "short_name", "scope", "start_url"]) assert.equal(new Set(Object.values(man).map((m) => m[k])).size, 4, k); });
t("la app del atleta conserva su identidad", () => assert.equal(man.team.id, "/"));
t("las carpetas no se enciman", () => { const s = Object.values(man).map((m) => m.scope); for (const a of s) for (const b of s) if (a !== b) assert.ok(!a.startsWith(b), a + " dentro de " + b); });
t("inicio y accesos directos dentro de su carpeta", () => { for (const m of Object.values(man)) for (const u of [m.start_url, ...m.shortcuts.map((s) => s.url)]) assert.ok(u.startsWith(m.scope), u); });
t("el coach no tiene acceso directo a ingresos", () => assert.ok(!JSON.stringify(man.coach).includes("ingresos")));
t("los iconos existen", () => { for (const m of Object.values(man)) for (const i of m.icons) assert.ok(fs.existsSync(file(i.src)), i.src); });
t("lo que guarda el service worker existe", () => {
  const sw = fs.readFileSync(file("sw.js"), "utf8"), list = sw.match(/ASSETS = \[([\s\S]*?)\];/)[1].replace(/\/\/.*$/gm, "");
  const all = [...list.matchAll(/"([^"]+)"/g)].map((m) => m[1]).filter((u) => !u.startsWith("http"));
  assert.ok(all.length > 20); for (const u of all) assert.ok(fs.existsSync(file(u.endsWith("/") ? u + "index.html" : u)), u);
});
console.log(`${ok} ok, ${bad} errores`); process.exit(bad ? 1 : 0);
