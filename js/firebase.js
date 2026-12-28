// Firebase: inicialización y exportaciones compartidas
import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  onAuthStateChanged, updatePassword, deleteUser, EmailAuthProvider, reauthenticateWithCredential,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  initializeFirestore, persistentLocalCache, persistentMultipleTabManager, memoryLocalCache, doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc,
  collection, query, where, orderBy, limit, getDocs, onSnapshot, serverTimestamp, Timestamp,
  runTransaction, writeBatch, increment, deleteField, documentId, startAt, endAt,
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

import { appOfPath } from "./apps.js";

export const firebaseConfig = {
  apiKey: "AIzaSyDupbsfNZJiyiebo6ImlLAczUYeJER_4Uk",
  authDomain: "ssas-pos.firebaseapp.com",
  projectId: "ssas-pos",
  storageBucket: "ssas-pos.firebasestorage.app",
  messagingSenderId: "484468582593",
  appId: "1:484468582593:web:05a7adabd076bcdaeecc40",
  measurementId: "G-8GHVRYXZCD",
};

// Clave VAPID para notificaciones push (Firebase Console → Configuración del proyecto →
// Cloud Messaging → Certificados push web → Generar par de claves). Vacía = solo notificaciones en la app.
export const VAPID_KEY = "";

// Dominio interno para convertir usuario/ID en correo de Firebase Auth (no se envían correos).
export const AUTH_DOMAIN = "teamaguilar.app";
export const ADMIN_USER = "aguilar";

// App instalada que está abierta (Director, Coach, Asistente, Atleta) o null en la portada y en la app nativa
export const APP = appOfPath(location.pathname);
// Cada app del equipo guarda su propia sesión: entrar a una no cierra la de otra en el mismo celular
export const app = APP?.staff ? initializeApp(firebaseConfig, `ta-${APP.key}`) : initializeApp(firebaseConfig);
export const auth = getAuth(app);
// Caché compartida entre pestañas (el coach puede tener el panel abierto en varias)
// Pruebas locales: con ?emu=1 en localhost se usan los emuladores de Firebase (nunca en producción)
export const EMULATOR = ["localhost", "127.0.0.1"].includes(location.hostname)
  && (new URLSearchParams(location.search).has("emu") || sessionStorage.getItem("ta_emu") === "1");
// Cloud Functions del proyecto (Wallet, respaldos, importación inteligente). Con emuladores, las locales.
export const FUNCTIONS_URL = EMULATOR ? "http://127.0.0.1:5101/ssas-pos/us-central1" : "https://us-central1-ssas-pos.cloudfunctions.net";
export const db = initializeFirestore(app, { localCache: EMULATOR ? memoryLocalCache() : persistentLocalCache({ tabManager: persistentMultipleTabManager() }) });
if (EMULATOR) {
  sessionStorage.setItem("ta_emu", "1");
  const [{ connectAuthEmulator }, { connectFirestoreEmulator }] = await Promise.all([
    import("https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js"), import("https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js")]);
  connectAuthEmulator(auth, "http://127.0.0.1:9311", { disableWarnings: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8180);
}

// Analytics solo si el navegador lo soporta
import("https://www.gstatic.com/firebasejs/10.12.2/firebase-analytics.js")
  .then(async (m) => { if (await m.isSupported()) m.getAnalytics(app); })
  .catch(() => {});

export {
  signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut, onAuthStateChanged,
  updatePassword, deleteUser, EmailAuthProvider, reauthenticateWithCredential,
  doc, getDoc, setDoc, updateDoc, addDoc, deleteDoc, collection, query, where, orderBy, limit,
  getDocs, onSnapshot, serverTimestamp, Timestamp, runTransaction, writeBatch, increment, deleteField, documentId, startAt, endAt,
};

export const adminEmail = () => `${ADMIN_USER}@${AUTH_DOMAIN}`;
export const memberEmail = (id, v) => `${String(id).toLowerCase()}-${v}@${AUTH_DOMAIN}`;
export const memberIdFromEmail = (email) => (email || "").split("@")[0].split("-")[0].toUpperCase();
// Equipo (admin, coach o asistente) = cualquier sesión que no sea de socio. El rol exacto se lee en js/roles.js
export const isMemberUser = (user) => !!user && /^ta\d+-\d+@/i.test(user.email || "");
export const isAdminUser = (user) => !!user && !isMemberUser(user);

// Push (FCM) — requiere VAPID_KEY; si falla, la app sigue funcionando con notificaciones internas.
// App nativa (Capacitor): token de FCM con el plugin @capacitor-firebase/messaging
async function registerNativePush(ownerKey) {
  const FM = window.Capacitor?.Plugins?.FirebaseMessaging;
  if (!FM) return null;
  try {
    const perm = await FM.requestPermissions();
    if (perm.receive !== "granted") return null;
    const { token } = await FM.getToken();
    if (token) await setDoc(doc(db, "tokens", token), { owner: ownerKey, at: serverTimestamp(), platform: window.Capacitor.getPlatform() });
    if (!window.__tsNativePush) {
      window.__tsNativePush = true;
      FM.createChannel?.({ id: "default", name: "Avisos", importance: 5 }).catch(() => {});
      // Al tocar la notificación se abre la sección indicada (ej. "./#/app/reservas")
      FM.addListener("notificationActionPerformed", (e) => {
        const l = e?.notification?.data?.link || "";
        if (l.includes("#")) location.hash = l.slice(l.indexOf("#"));
      });
    }
    return token;
  } catch (e) { console.warn("Push nativo no disponible:", e); return null; }
}

export async function registerPush(ownerKey) {
  if (window.Capacitor?.isNativePlatform?.()) return registerNativePush(ownerKey);
  if (!VAPID_KEY || !("serviceWorker" in navigator)) return null;
  try {
    const { getMessaging, getToken, isSupported, onMessage } =
      await import("https://www.gstatic.com/firebasejs/10.12.2/firebase-messaging.js");
    if (!(await isSupported())) return null;
    const reg = await navigator.serviceWorker.ready;
    const messaging = getMessaging(app);
    const token = await getToken(messaging, { vapidKey: VAPID_KEY, serviceWorkerRegistration: reg });
    if (token) await setDoc(doc(db, "tokens", token), { owner: ownerKey, at: serverTimestamp() });
    onMessage(messaging, () => {}); // en primer plano lo maneja el listener de Firestore
    return token;
  } catch (e) { console.warn("Push no disponible:", e); return null; }
}
