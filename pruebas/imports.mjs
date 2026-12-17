// Verifica que cada nombre importado entre módulos locales exista como export.  Uso: node pruebas/imports.mjs
import fs from "fs"; import path from "path"; import { fileURLToPath } from "url"; import { spawnSync } from "child_process";
const base = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const files = [...fs.readdirSync(base + "/js").filter((x) => x.endsWith(".js")).map((x) => "js/" + x), ...fs.readdirSync(base + "/js/views").map((x) => "js/views/" + x)];
const exportsOf = (t) => {
  const set = new Set();
  for (const m of t.matchAll(/export\s+(?:async\s+)?(?:function\*?|const|let|var|class)\s+([\w$]+)/g)) set.add(m[1]);
  for (const m of t.matchAll(/export\s*\{([^}]+)\}/g)) m[1].split(",").forEach((x) => set.add(x.trim().split(/\s+as\s+/).pop()));
  return set;
};
let bad = 0;
for (const f of files) {
  const s = fs.readFileSync(path.join(base, f), "utf8");
  // Sintaxis como módulo (detecta, por ejemplo, un nombre importado dos veces)
  const syn = spawnSync(process.execPath, ["--input-type=module", "--check"], { input: s, encoding: "utf8" });
  if (syn.status) { console.log("SINTAXIS", f, "→", (syn.stderr.match(/SyntaxError.*/) || [""])[0]); bad++; }
  const check = (names, from, tag = "") => {
    const ex = exportsOf(fs.readFileSync(path.join(base, path.dirname(f), from), "utf8"));
    for (const n of names) if (!ex.has(n)) { console.log("FALTA" + tag, f, "→", from, n); bad++; }
  };
  for (const m of s.matchAll(/import\s*\{([^}]+)\}\s*from\s*"(\.[^"]+)"/g)) check(m[1].split(",").map((x) => x.trim().split(/\s+as\s+/)[0]).filter(Boolean), m[2]);
  for (const m of s.matchAll(/const\s*\{([^}]+)\}\s*=\s*await import\("(\.[^"]+)"\)/g)) check(m[1].split(",").map((x) => x.trim().split(/\s*:\s*/)[0]).filter(Boolean), m[2], " (dinámico)");
}
console.log("imports faltantes:", bad);
process.exit(bad ? 1 : 0);
