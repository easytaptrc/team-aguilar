// Fotos de los platillos: se comprimen en el dispositivo y se guardan aparte del plan (mealphotos/{id}),
// para que el plan siga ligero. Se descargan solo cuando la tarjeta se abre y se ve en pantalla (una vez por sesión).
import { db, doc, getDoc, setDoc, serverTimestamp, auth } from "./firebase.js";
import { compressImage } from "./ui.js";

const MAX_BYTES = 280000; // las reglas aceptan hasta 300 000 caracteres por foto
const cache = new Map(); // id → Promise<string|null>
const newPhotoId = () => "f" + Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

/** Comprime y guarda la foto. → id para guardar en la opción */
export async function uploadMealPhoto(file) {
  if (!file || !/^image\//.test(file.type)) throw new Error("Elige una imagen (JPG, PNG o WebP).");
  if (file.size > 15 * 1024 * 1024) throw new Error("La imagen pesa más de 15 MB.");
  let data = await compressImage(file, 720, 0.74);
  if (data.length > MAX_BYTES) data = await compressImage(file, 560, 0.62);
  if (data.length > MAX_BYTES) throw new Error("No se pudo reducir la foto lo suficiente. Prueba con otra.");
  const id = newPhotoId();
  await setDoc(doc(db, "mealphotos", id), { data, by: auth.currentUser?.uid || "", at: serverTimestamp() });
  cache.set(id, Promise.resolve(data));
  return id;
}

/** Imagen de una foto (null si no existe o no se pudo leer) */
export function mealPhoto(id) {
  if (!id) return Promise.resolve(null);
  if (!cache.has(id)) cache.set(id, getDoc(doc(db, "mealphotos", id)).then((s) => s.data()?.data || null).catch(() => { cache.delete(id); return null; }));
  return cache.get(id);
}

/** Carga las <img data-photo> de un contenedor cuando aparecen en pantalla. Si falla, se quita el espacio (nunca una imagen rota). */
let io = null;
export function hydratePhotos(root) {
  const load = async (img) => {
    const src = await mealPhoto(img.dataset.photo);
    const box = img.closest(".nu-photo");
    if (!src) { box?.remove(); return; }
    img.onload = () => box?.classList.add("ready");
    img.src = src;
  };
  const imgs = [...root.querySelectorAll("img[data-photo]:not([src])")];
  if (!imgs.length) return;
  if (!("IntersectionObserver" in window)) { imgs.forEach(load); return; }
  io ||= new IntersectionObserver((list) => list.forEach((e) => { if (e.isIntersecting) { io.unobserve(e.target); load(e.target); } }), { rootMargin: "200px" });
  imgs.forEach((i) => io.observe(i));
}
