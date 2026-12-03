// Pases de Apple Wallet y Google Wallet para las reservas.
// GET /wallet?code=TA-XXXXXX&type=google  → redirige a "Guardar en Google Wallet"
// GET /wallet?code=TA-XXXXXX&type=apple   → descarga el .pkpass (Apple Wallet)
// GET /wallet?check=1                     → { google: bool, apple: bool } (qué está configurado)
//
// Configuración (la llena el coach en Configuración → Wallet; se guarda en /private/wallet, solo admin):
//   googleIssuerId                        → ID del emisor de Google Wallet (pay.google.com/business/console)
//   applePassTypeId, appleTeamId,
//   appleCert, appleKey, appleKeyPass,
//   appleWwdr                             → certificado del pase de Apple (PEM)
const { onRequest } = require("firebase-functions/v2/https");
const { getFirestore } = require("firebase-admin/firestore");
const { GoogleAuth } = require("google-auth-library");

const SITE = "https://ssas-pos.web.app";
const MONTHS = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
const fmtDate = (s) => { const [y, m, d] = s.split("-").map(Number); return `${d} ${MONTHS[m - 1]} ${y}`; };
const fmtTime = (t) => { const [h, m] = t.split(":").map(Number); return `${((h + 11) % 12) + 1}:${String(m).padStart(2, "0")} ${h < 12 ? "AM" : "PM"}`; };
const startIso = (r) => `${r.date}T${r.time}:00-06:00`;
const page = (title, msg) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<body style="margin:0;min-height:100vh;display:grid;place-items:center;background:#000;color:#eee;font:16px system-ui;text-align:center;padding:24px">
<div><img src="${SITE}/assets/icon-192.png" width="72" style="border-radius:16px"><h2>${title}</h2><p style="color:#aaa">${msg}</p><a style="color:#fff" href="${SITE}/#/pases">Volver</a></div>`;

async function loadConfig(db) {
  const [w, c] = await Promise.all([db.doc("private/wallet").get(), db.doc("config/app").get()]);
  return { w: w.data() || {}, gym: c.data()?.gymName || "Team Aguilar", phone: c.data()?.phone || "" };
}
const appleReady = (w) => !!(w.applePassTypeId && w.appleTeamId && w.appleCert && w.appleKey && w.appleWwdr);

/* ---------- Google Wallet (pase genérico, firmado por la cuenta de servicio de la función) ---------- */
async function googleSaveUrl(r, cfg) {
  const issuer = String(cfg.w.googleIssuerId).trim();
  const auth = new GoogleAuth({ scopes: ["https://www.googleapis.com/auth/cloud-platform"] });
  const creds = await auth.getCredentials();
  const email = creds.client_email || (await auth.getClient()).email;
  const safe = (s) => String(s).replace(/[^\w.-]/g, "_");
  const classId = `${issuer}.teamaguilar_reserva`;
  const object = {
    id: `${issuer}.${safe(r.code)}`, classId, state: "ACTIVE",
    hexBackgroundColor: "#000000",
    logo: { sourceUri: { uri: `${SITE}/assets/icon-192.png` }, contentDescription: { defaultValue: { language: "es-419", value: cfg.gym } } },
    cardTitle: { defaultValue: { language: "es-419", value: cfg.gym } },
    subheader: { defaultValue: { language: "es-419", value: r.className } },
    header: { defaultValue: { language: "es-419", value: `${fmtDate(r.date)} · ${fmtTime(r.time)}` } },
    textModulesData: [
      { id: "cliente", header: "Nombre", body: r.name },
      { id: "codigo", header: "Código", body: r.code },
      ...(cfg.phone ? [{ id: "tel", header: "Contacto", body: cfg.phone }] : []),
    ],
    barcode: { type: "QR_CODE", value: r.code, alternateText: r.code },
    validTimeInterval: { start: { date: `${r.date}T00:00:00-06:00` }, end: { date: `${r.date}T23:59:59-06:00` } },
    linksModuleData: { uris: [{ uri: `${SITE}/#/pases`, description: "Ver mi pase", id: "pase" }] },
  };
  const claims = {
    iss: email, aud: "google", typ: "savetowallet", iat: Math.floor(Date.now() / 1000),
    origins: [SITE],
    payload: { genericClasses: [{ id: classId }], genericObjects: [object] },
  };
  // Firma con la propia cuenta de servicio (sin archivos de llave)
  const client = await auth.getClient();
  const res = await client.request({
    url: `https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/${encodeURIComponent(email)}:signJwt`,
    method: "POST", data: { payload: JSON.stringify(claims) },
  });
  return `https://pay.google.com/gp/v/save/${res.data.signedJwt}`;
}

/* ---------- Apple Wallet (.pkpass) ---------- */
async function applePass(r, cfg) {
  const { PKPass } = require("passkit-generator");
  const img = async (p) => Buffer.from(await (await fetch(`${SITE}/assets/${p}`)).arrayBuffer());
  const [icon, logo] = await Promise.all([img("icon-192.png"), img("icon-192.png")]);
  const passJson = {
    formatVersion: 1, passTypeIdentifier: cfg.w.applePassTypeId, teamIdentifier: cfg.w.appleTeamId,
    serialNumber: r.code, organizationName: cfg.gym, description: `Reserva ${cfg.gym}`,
    foregroundColor: "rgb(240,240,240)", backgroundColor: "rgb(0,0,0)", labelColor: "rgb(170,170,170)", logoText: cfg.gym,
    relevantDate: startIso(r), expirationDate: `${r.date}T23:59:59-06:00`,
    eventTicket: {
      primaryFields: [{ key: "servicio", label: "SERVICIO", value: r.className }],
      secondaryFields: [{ key: "fecha", label: "FECHA", value: fmtDate(r.date) }, { key: "hora", label: "HORA", value: fmtTime(r.time) }],
      auxiliaryFields: [{ key: "nombre", label: "NOMBRE", value: r.name }, { key: "codigo", label: "CÓDIGO", value: r.code }],
      backFields: [{ key: "info", label: "Información", value: `Presenta este pase en recepción.${cfg.phone ? `\nContacto: ${cfg.phone}` : ""}\n${SITE}` }],
    },
    barcodes: [{ format: "PKBarcodeFormatQR", message: r.code, messageEncoding: "iso-8859-1", altText: r.code }],
  };
  const pass = new PKPass(
    { "pass.json": Buffer.from(JSON.stringify(passJson)), "icon.png": icon, "icon@2x.png": icon, "logo.png": logo, "logo@2x.png": logo },
    { wwdr: cfg.w.appleWwdr, signerCert: cfg.w.appleCert, signerKey: cfg.w.appleKey, signerKeyPassphrase: cfg.w.appleKeyPass || undefined },
  );
  return pass.getAsBuffer();
}

// Corre con su propia cuenta de servicio (la que se invita en la consola de Google Wallet)
const WALLET_SA = "wallet-signer@ssas-pos.iam.gserviceaccount.com";
exports.wallet = onRequest({ cors: [SITE, "https://ssas-pos.firebaseapp.com", "http://localhost:5180", "https://localhost", "capacitor://localhost"], memory: "256MiB", serviceAccount: WALLET_SA }, async (req, res) => {
  const db = getFirestore();
  try {
    const cfg = await loadConfig(db);
    if (req.query.check) { res.json({ google: !!cfg.w.googleIssuerId, apple: appleReady(cfg.w) }); return; }

    const code = String(req.query.code || "").toUpperCase().trim();
    if (!/^TA-[A-Z0-9]{6}$/.test(code)) { res.status(400).send(page("Código inválido", "Revisa el enlace de tu pase.")); return; }
    const snap = await db.doc(`reservations/${code}`).get();
    const r = snap.exists ? { code, ...snap.data() } : null;
    if (!r) { res.status(404).send(page("Reserva no encontrada", "Esta reserva ya no existe.")); return; }
    if (r.status === "cancelada") { res.status(410).send(page("Reserva cancelada", "Esta reserva ya no está activa.")); return; }

    if (req.query.type === "apple") {
      if (!appleReady(cfg.w)) { res.status(501).send(page("Apple Wallet aún no está disponible", "Guarda tu pase como imagen o agrégalo a tu calendario.")); return; }
      const buf = await applePass(r, cfg);
      res.set("Content-Type", "application/vnd.apple.pkpass");
      res.set("Content-Disposition", `attachment; filename="${code}.pkpass"`);
      res.send(buf);
      return;
    }
    if (!cfg.w.googleIssuerId) { res.status(501).send(page("Google Wallet aún no está disponible", "Guarda tu pase como imagen o agrégalo a tu calendario.")); return; }
    res.redirect(302, await googleSaveUrl(r, cfg));
  } catch (e) {
    console.error("wallet", e?.response?.data || e);
    res.status(500).send(page("No se pudo crear el pase", "Intenta de nuevo en un momento."));
  }
});
module.exports._test = { applePass, appleReady, googleSaveUrl };
