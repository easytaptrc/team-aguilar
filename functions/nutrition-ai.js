/* Importación inteligente de planes de nutrición (lee el texto de un plan y lo regresa estructurado).
   - La clave del proveedor de IA vive solo aquí, como secreto de Firebase (ANTHROPIC_API_KEY). El navegador nunca la ve.
   - Solo el equipo puede usarla (dueño, admin o coach activo) y cada persona tiene un límite diario.
   - No se guarda el texto del plan ni se escribe en los registros: solo errores sin contenido.
   - La respuesta se valida y se limpia aquí; el panel la vuelve a revisar y el coach la edita antes de publicar.
   GET ?status=1 → { configured } (el panel muestra el motor solo si está listo). POST { text } → { diet, warnings }. */
const { onRequest } = require("firebase-functions/v2/https");
const { defineSecret } = require("firebase-functions/params");
const { getFirestore, FieldValue } = require("firebase-admin/firestore");
const { getAuth } = require("firebase-admin/auth");
const Anthropic = require("@anthropic-ai/sdk").default;

const ANTHROPIC_API_KEY = defineSecret("ANTHROPIC_API_KEY");
const ADMIN_EMAIL = "aguilar@teamaguilar.app";
const ORIGINS = ["https://teamaguilarmx.com", "https://www.teamaguilarmx.com", "https://ssas-pos.web.app", "https://ssas-pos.firebaseapp.com", "http://localhost:5180", "https://localhost", "capacitor://localhost"];
const MODEL = "claude-opus-5-5";
const MAX_TEXT = 60000;      // caracteres de entrada (≈ 25 páginas)
const DAILY_LIMIT = 40;      // importaciones por persona al día
const TZ_OFFSET_H = 6;       // Monterrey

/* ---------- Quién llama ---------- */
async function staffOf(req) {
  const m = /^Bearer (.+)$/.exec(req.get("Authorization") || "");
  if (!m) return null;
  try {
    const t = await getAuth().verifyIdToken(m[1]);
    if (t.email === ADMIN_EMAIL) return { uid: t.uid, role: "root" };
    const s = await getFirestore().doc(`staff/${t.uid}`).get();
    const d = s.exists ? s.data() : null;
    return d && d.active === true && ["admin", "coach"].includes(d.role) ? { uid: t.uid, role: d.role } : null;
  } catch { return null; }
}
/** Cuenta una importación del día; false si ya llegó al límite. Transacción: dos pestañas a la vez no lo saltan. */
async function takeQuota(uid) {
  const day = new Date(Date.now() - TZ_OFFSET_H * 3600e3).toISOString().slice(0, 10);
  const ref = getFirestore().doc(`aiusage/${uid}`);
  return getFirestore().runTransaction(async (tx) => {
    const d = (await tx.get(ref)).data() || {};
    const n = d.day === day ? Number(d.n) || 0 : 0;
    if (n >= DAILY_LIMIT) return false;
    tx.set(ref, { day, n: n + 1, at: FieldValue.serverTimestamp() });
    return true;
  });
}

/* ---------- Forma de la respuesta (salida estructurada) ---------- */
const num = { anyOf: [{ type: "number" }, { type: "null" }] };
const str = { type: "string" };
const obj = (props) => ({ type: "object", properties: props, required: Object.keys(props), additionalProperties: false });
const DAYS = ["lunes", "martes", "miercoles", "jueves", "viernes", "sabado", "domingo"];
const SCHEMA = obj({
  tabs: { type: "array", items: obj({
    name: str,
    type: { type: "string", enum: ["entreno", "activo", "descanso", "alto", "medio", "bajo", "custom"] },
    days: { type: "array", items: { type: "string", enum: DAYS } },
    target: obj({ kcal: num, p: num, c: num, f: num, water: num }),
    notes: str,
    meals: { type: "array", items: obj({
      name: str, time: str, notes: str,
      options: { type: "array", items: obj({
        name: str, desc: str, kcal: num, p: num, c: num, f: num,
        basis: { type: "string", enum: ["", "crudo", "cocido"] },
        ingredients: { type: "array", items: obj({ name: str, qty: num, unit: str, state: str, note: str, raw: str }) },
        prep: str, special: str, raw: str,
      }) },
    }) },
  }) },
  notes: str,
  warnings: { type: "array", items: str },
});

const SYSTEM = `Eres un asistente que convierte planes de alimentación escritos por nutriólogos y coaches (en español) a datos estructurados.
Reglas obligatorias:
- Nunca inventes datos. Si un valor no aparece en el texto (calorías, macros, cantidades, horarios), usa null o cadena vacía. No calcules calorías ni macros que el texto no diga.
- Copia los nombres de comidas, platillos e ingredientes tal como aparecen; corrige solo espacios.
- Cada tipo de día (entrenamiento, descanso activo, descanso total, día alto/medio/bajo en carbohidratos, etc.) es un elemento de "tabs" con sus propias metas, comidas e indicaciones. Si el plan no distingue tipos de día, usa un solo elemento tipo "custom" llamado "Plan diario".
- "days": solo los días de la semana que el texto asigna explícitamente a ese tipo de día; si no lo dice, deja la lista vacía.
- "target": metas diarias del tipo de día (kcal, proteína p, carbohidratos c, grasa f en gramos, agua en litros), solo si el texto las da.
- Una comida con alternativas ("Opción 1/2/3", "Opción A/B", "Alternativa", "Menú 1/2") es UNA comida con varias opciones. Una comida sin alternativas (por ejemplo pre o post entreno) tiene una sola opción.
- Si el texto organiza menús completos de día ("Menú 1" con desayuno, comida y cena), conviértelos en opciones de cada comida: Desayuno opción 1, opción 2…
- Ingredientes: "qty" es el número (convierte fracciones: 1/2 = 0.5; un rango "3-4" usa el menor y anota el rango en "note"); "unit" usa: g, kg, ml, l, pz, taza, cda, cdta, porcion, scoop, reb, lata, sobre, oz, o cadena vacía si no hay unidad. No conviertas entre unidades. "state" = crudo, cocido, asado, etc. si el texto lo dice. "raw" = la línea original exacta del ingrediente.
- "basis" = "crudo" o "cocido" cuando el plan indique que los pesos son en crudo o en cocido.
- "raw" de cada opción = el texto original completo de esa opción, para conservarlo.
- "prep" = preparación; "special" = indicaciones especiales; "notes" de la comida = indicaciones de esa comida; "notes" global = indicaciones generales del plan (agua, suplementos, sustituciones…).
- "warnings": frases cortas en español sobre lo que sea ambiguo, incompleto o contradictorio (por ejemplo "La cena de descanso no dice cantidades"). No repitas el plan.`;

/* ---------- Limpieza de lo que regresa el modelo (nunca se confía en la forma) ---------- */
const clip = (s, n) => String(s ?? "").replace(/\s+/g, " ").trim().slice(0, n);
const clipText = (s, n) => String(s ?? "").replace(/\r/g, "").trim().slice(0, n);
const numOk = (v, max) => (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= max ? Math.round(v * 10) / 10 : null);
const UNITS = new Set(["", "g", "kg", "ml", "l", "pz", "taza", "cda", "cdta", "porcion", "scoop", "reb", "lata", "sobre", "oz"]);
const TYPES = new Set(["entreno", "activo", "descanso", "alto", "medio", "bajo", "custom"]);
function clean(out) {
  const tabs = (Array.isArray(out?.tabs) ? out.tabs : []).slice(0, 8).map((t, ti) => ({
    name: clip(t.name, 60) || `Plan ${ti + 1}`,
    type: TYPES.has(t.type) ? t.type : "custom",
    days: (Array.isArray(t.days) ? t.days : []).filter((d) => DAYS.includes(d)),
    target: { kcal: numOk(t.target?.kcal, 15000), p: numOk(t.target?.p, 1500), c: numOk(t.target?.c, 2000), f: numOk(t.target?.f, 800), water: numOk(t.target?.water, 20) },
    notes: clipText(t.notes, 4000),
    meals: (Array.isArray(t.meals) ? t.meals : []).slice(0, 12).map((m) => ({
      name: clip(m.name, 60), time: clip(m.time, 30), notes: clipText(m.notes, 1500),
      options: (Array.isArray(m.options) ? m.options : []).slice(0, 10).map((o) => ({
        name: clip(o.name, 100), desc: clipText(o.desc, 600),
        kcal: numOk(o.kcal, 5000), p: numOk(o.p, 500), c: numOk(o.c, 800), f: numOk(o.f, 400),
        basis: ["crudo", "cocido"].includes(o.basis) ? o.basis : "",
        ingredients: (Array.isArray(o.ingredients) ? o.ingredients : []).slice(0, 60).map((x) => ({
          name: clip(x.name, 100), qty: numOk(x.qty, 100000), unit: UNITS.has(x.unit) ? x.unit : "", state: clip(x.state, 40), note: clip(x.note, 160), raw: clip(x.raw, 200),
        })).filter((x) => x.name || x.raw),
        prep: clipText(o.prep, 2000), special: clipText(o.special, 1000), raw: clipText(o.raw, 4000),
      })),
    })).filter((m) => m.name || m.options.length),
  }));
  return { tabs, notes: clipText(out?.notes, 6000), warnings: (Array.isArray(out?.warnings) ? out.warnings : []).slice(0, 30).map((w) => clip(w, 240)).filter(Boolean) };
}

/* ---------- Endpoint ---------- */
exports.nutritionImport = onRequest({ cors: ORIGINS, secrets: [ANTHROPIC_API_KEY], timeoutSeconds: 300, memory: "512MiB", maxInstances: 5 }, async (req, res) => {
  const key = ANTHROPIC_API_KEY.value();
  if (req.method === "GET" && req.query.status) {
    const who = await staffOf(req);
    if (!who) return res.status(403).json({ error: "Solo el equipo" });
    return res.json({ configured: !!key, limit: DAILY_LIMIT });
  }
  if (req.method !== "POST") return res.status(405).json({ error: "Método no permitido" });
  const who = await staffOf(req);
  if (!who) return res.status(403).json({ error: "Solo el equipo puede usar la importación inteligente" });
  if (!key) return res.status(503).json({ error: "La importación inteligente no está configurada", code: "not_configured" });
  const text = typeof req.body?.text === "string" ? req.body.text.replace(/\u0000/g, "").trim() : "";
  if (text.length < 20) return res.status(400).json({ error: "El texto es muy corto para leer un plan" });
  if (text.length > MAX_TEXT) return res.status(413).json({ error: `El texto es muy largo (máximo ${MAX_TEXT.toLocaleString("es-MX")} caracteres). Impórtalo por partes.`, code: "too_long" });
  if (!(await takeQuota(who.uid).catch(() => false))) return res.status(429).json({ error: `Llegaste al límite de ${DAILY_LIMIT} importaciones de hoy. Puedes usar el lector sin IA.`, code: "quota" });

  const client = new Anthropic({ apiKey: key, maxRetries: 2, timeout: 280000 });
  let stream = null, closed = false;
  // Si el coach cancela (cierra la petición), se detiene la generación para no gastar de más
  res.on("close", () => { closed = true; if (!res.writableEnded) stream?.abort(); });
  try {
    stream = client.beta.messages.stream({
      model: MODEL,
      max_tokens: 64000,
      betas: ["server-side-fallback-2026-07-01"],
      fallbacks: "default",
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      system: SYSTEM,
      messages: [{ role: "user", content: `Convierte este plan de alimentación. Texto del plan entre las marcas:\n<plan>\n${text}\n</plan>` }],
    });
    const msg = await stream.finalMessage();
    if (closed) return;
    if (msg.stop_reason === "refusal") return res.status(422).json({ error: "El servicio no pudo procesar este texto. Usa el lector sin IA.", code: "refusal" });
    if (msg.stop_reason === "max_tokens") return res.status(422).json({ error: "El plan es demasiado largo para leerlo completo de una vez. Impórtalo por partes.", code: "incomplete" });
    const raw = msg.content.filter((b) => b.type === "text").map((b) => b.text).join("");
    let out;
    try { out = JSON.parse(raw); } catch { return res.status(502).json({ error: "La respuesta llegó incompleta. Inténtalo de nuevo.", code: "invalid_json" }); }
    const diet = clean(out);
    if (!diet.tabs.some((t) => t.meals.length)) return res.status(422).json({ error: "No se encontraron comidas en el texto.", code: "empty" });
    return res.json({ diet, model: msg.model, usage: { input: msg.usage?.input_tokens || 0, output: msg.usage?.output_tokens || 0 } });
  } catch (e) {
    if (closed) return;
    // Sin el texto del plan en el registro: solo el tipo de error
    console.error("nutritionImport", e?.constructor?.name, e?.status || "");
    if (e instanceof Anthropic.APIUserAbortError) return;
    if (e instanceof Anthropic.RateLimitError) return res.status(429).json({ error: "El servicio de IA está ocupado. Espera un minuto e inténtalo de nuevo.", code: "busy" });
    if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.PermissionDeniedError) return res.status(503).json({ error: "La clave del servicio de IA no es válida. Revisa la configuración.", code: "not_configured" });
    if (e instanceof Anthropic.BadRequestError) return res.status(422).json({ error: "El servicio de IA no aceptó este texto.", code: "bad_request" });
    if (e instanceof Anthropic.APIConnectionTimeoutError || e instanceof Anthropic.APIConnectionError) return res.status(503).json({ error: "No hubo conexión con el servicio de IA. Inténtalo de nuevo.", code: "connection" });
    if (e instanceof Anthropic.APIError) return res.status(502).json({ error: "El servicio de IA tuvo un problema. Inténtalo de nuevo.", code: "provider" });
    return res.status(500).json({ error: "Error del servidor", code: "server" });
  }
});

// Para pruebas locales sin llamar al servicio
exports._test = { clean, SCHEMA };
