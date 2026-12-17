// Utilidades de texto sin dependencias (las comparten el modelo y los lectores de planes).
export const str = (v) => String(v ?? "");
/** Minúsculas y sin acentos. Con texto NFC conserva la longitud: los índices sirven también en el original. */
export const strip = (s) => str(s).normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
export const rows = (t) => str(t).split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
export const cap = (s) => (s ? s[0].toUpperCase() + s.slice(1) : "");
