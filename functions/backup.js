/* Respaldos automáticos de TODA la base de datos (Firestore → Cloud Storage).
   - dailyBackup: cada noche a las 3:00 (hora de Monterrey) guarda respaldos/AAAA-MM-DD.json.gz
   - backups: el panel del coach lista, descarga o crea un respaldo al momento (solo admin)
   El formato es el mismo del respaldo que se descarga desde el panel, así se puede restaurar desde ahí. */
const { onSchedule } = require("firebase-functions/v2/scheduler");
const { onRequest } = require("firebase-functions/v2/https");
const { getFirestore, Timestamp } = require("firebase-admin/firestore");
const { getStorage } = require("firebase-admin/storage");
const { getAuth } = require("firebase-admin/auth");
const zlib = require("zlib");

const TZ = "America/Monterrey";
const ADMIN_EMAIL = "aguilar@teamaguilar.app";
const KEEP_DAYS = 60;
const SITE = "https://ssas-pos.web.app";
const bucketName = () => `${process.env.GCLOUD_PROJECT || "ssas-pos"}-respaldos`;

const enc = (v) => v instanceof Timestamp ? { __ts: v.toMillis() } : Array.isArray(v) ? v.map(enc)
  : v && typeof v === "object" && v.constructor === Object ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, enc(x)])) : v;

async function dumpDoc(d) {
  const entry = { data: enc(d.data()) };
  for (const sub of await d.ref.listCollections()) {
    const ss = await sub.get();
    if (ss.size) entry[sub.id] = Object.fromEntries(ss.docs.map((x) => [x.id, enc(x.data())]));
  }
  return entry;
}

async function bucket() {
  const b = getStorage().bucket(bucketName());
  const [exists] = await b.exists();
  if (!exists) {
    await b.create({ location: "US-CENTRAL1", storageClass: "STANDARD" });
    await b.setMetadata({ lifecycle: { rule: [{ action: { type: "Delete" }, condition: { age: KEEP_DAYS } }] } });
  }
  return b;
}

async function runBackup(tag = "") {
  const db = getFirestore();
  const out = { app: "team-aguilar", version: 1, createdAt: new Date().toISOString(), collections: {} };
  for (const col of await db.listCollections()) {
    const snap = await col.get();
    out.collections[col.id] = {};
    for (const d of snap.docs) out.collections[col.id][d.id] = await dumpDoc(d);
  }
  const day = new Date(Date.now() - 6 * 3600e3).toISOString().slice(0, 10); // fecha en hora del gimnasio (UTC-6)
  const name = `respaldos/${day}${tag ? "-" + tag : ""}.json.gz`;
  const b = await bucket();
  await b.file(name).save(zlib.gzipSync(JSON.stringify(out)), { contentType: "application/gzip", resumable: false });
  const count = Object.values(out.collections).reduce((a, c) => a + Object.keys(c).length, 0);
  console.log(`Respaldo ${name}: ${count} documentos`);
  return { name, count };
}

exports.dailyBackup = onSchedule({ schedule: "0 3 * * *", timeZone: TZ, memory: "1GiB", timeoutSeconds: 540, retryCount: 2 }, async () => {
  await runBackup();
});

async function isAdminReq(req) {
  const m = /^Bearer (.+)$/.exec(req.get("Authorization") || "");
  if (!m) return false;
  try {
    const t = await getAuth().verifyIdToken(m[1]);
    if (t.email === ADMIN_EMAIL) return true;
    // Solo un admin del equipo ACTIVO (un staff desactivado pierde el acceso a los respaldos)
    const s = await getFirestore().doc(`staff/${t.uid}`).get();
    return s.exists && s.get("active") === true && s.get("role") === "admin";
  } catch { return false; }
}

exports.backups = onRequest({ cors: [SITE, "https://ssas-pos.firebaseapp.com", "http://localhost:5180", "https://localhost", "capacitor://localhost"], memory: "1GiB", timeoutSeconds: 540 }, async (req, res) => {
  if (!(await isAdminReq(req))) return res.status(403).json({ error: "Solo el administrador" });
  try {
    if (req.method === "POST" && req.query.run) {
      const hh = new Date(Date.now() - 6 * 3600e3).toISOString().slice(11, 16).replace(":", "");
      return res.json(await runBackup(`manual-${hh}`));
    }
    const b = await bucket();
    if (req.query.list) {
      const [files] = await b.getFiles({ prefix: "respaldos/" });
      return res.json({ files: files.map((f) => ({ name: f.name, size: Number(f.metadata.size || 0), updated: f.metadata.updated }))
        .sort((x, y) => y.updated.localeCompare(x.updated)) });
    }
    if (req.query.file) {
      const name = String(req.query.file);
      if (!/^respaldos\/[\w.-]+\.json\.gz$/.test(name)) return res.status(400).json({ error: "Archivo inválido" });
      const [buf] = await b.file(name).download();
      res.set("Content-Type", "application/json");
      res.set("Content-Disposition", `attachment; filename="${name.split("/").pop().replace(/\.gz$/, "")}"`);
      return res.send(zlib.gunzipSync(buf));
    }
    res.status(400).json({ error: "Petición inválida" });
  } catch (e) {
    console.error("backups", e);
    res.status(500).json({ error: "Error del servidor" });
  }
});
