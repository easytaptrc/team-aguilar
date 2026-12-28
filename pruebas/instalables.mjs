// Pregunta a Edge (perfil temporal, sin ventana) si cada app se puede instalar y con qué identidad.
//   node pruebas/instalables.mjs [http://localhost:5180]      (el sitio debe estar encendido)
import { spawn, spawnSync } from "child_process"; import fs from "fs"; import os from "os"; import path from "path";
import { APPS } from "../js/apps.js";
const site = process.argv[2] || "http://localhost:5180", PORT = 9377;
const exe = [process.env.EDGE, "C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe", "C:/Program Files/Google/Chrome/Application/chrome.exe"].find((x) => x && fs.existsSync(x));
if (!exe) { console.log("No se encontró Edge ni Chrome"); process.exit(1); }
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "ta-pwa-"));
const br = spawn(exe, ["--headless=new", `--remote-debugging-port=${PORT}`, `--user-data-dir=${dir}`, "--no-first-run", "about:blank"], { stdio: "ignore" });
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let bad = 0;
try {
  let up; for (let i = 0; i < 50 && !up; i++) { await wait(200); up = await fetch(`http://127.0.0.1:${PORT}/json/version`).then((r) => r.json()).catch(() => null); }
  // Las cuatro a la vez, cada una en su pestaña; se consulta en cuanto la app terminó de dibujarse
  const results = await Promise.all(Object.values(APPS).map(async (a) => {
    const tab = await fetch(`http://127.0.0.1:${PORT}/json/new?${encodeURIComponent(site + a.path)}`, { method: "PUT" }).then((r) => r.json());
    const ws = new WebSocket(tab.webSocketDebuggerUrl); await new Promise((r) => (ws.onopen = r));
    let id = 0; const pend = new Map(); ws.onmessage = (e) => { const m = JSON.parse(e.data); if (m.id) { pend.get(m.id)(m.result || m.error); pend.delete(m.id); } };
    const cmd = (method, params = {}) => new Promise((r) => { pend.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
    const js = async (expression) => (await cmd("Runtime.evaluate", { expression })).result?.value;
    await cmd("Page.enable");
    for (let i = 0; i < 100 && !(await js("!!document.querySelector('.auth-page')")); i++) await wait(200);
    const [man, app, err, here] = await Promise.all([cmd("Page.getAppManifest"), cmd("Page.getAppId"), cmd("Page.getInstallabilityErrors"), js("location.pathname + location.hash + ' · ' + document.title + ' · ' + (document.querySelector('h1')?.textContent || 'NO CARGÓ')")]);
    ws.close();
    return { a, man, app, err, here };
  }));
  const ids = new Set();
  for (const { a, man, app, err, here } of results) {
    const j = JSON.parse(man.data || "{}"), errors = [...(man.errors || []).map((e) => e.message), ...(err.installabilityErrors || []).map((e) => e.errorId)].filter((e) => e !== "in-incognito");
    const good = !errors.length && j.name === a.name && j.scope === a.path && !ids.has(app.appId) && !here.includes("NO CARGÓ");
    ids.add(app.appId); if (!good) bad++;
    console.log(good ? "ok  " : "FALLA", a.label.padEnd(10), "|", j.name, "|", j.short_name, "| id", app.appId, "| abre", here, errors.length ? "| " + errors.join(", ") : "");
  }
  console.log(`${ids.size} apps distintas, ${bad} con error`);
} finally { br.kill(); if (process.platform === "win32") spawnSync("taskkill", ["/pid", String(br.pid), "/T", "/F"], { stdio: "ignore" }); await wait(800); try { fs.rmSync(dir, { recursive: true, force: true }); } catch { /* lo limpia el sistema */ } }
process.exit(bad ? 1 : 0);
