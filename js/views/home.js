// 1. INDEX — portada minimalista estilo espacio: estrellas, horizonte, RESERVA / TEAM y redes.
// Se adapta: en teléfono todo va centrado en una columna; en computadora el texto va a la izquierda y el tigre a la derecha.
import { CONFIG, DEFAULT_CONFIG, icon, esc } from "../ui.js";
import { installCTA, bindInstallCTA } from "../install.js";
import { auth, isAdminUser, memberIdFromEmail } from "../firebase.js";
import { needsConfirmation, confirmBannerHTML, bindConfirmBanners, notifState, enableNotifications, maybePromptNotifications } from "../reminders.js";

// Si hay sesión, el dispositivo se registra a nombre del socio/admin (no como "device"), para no perder sus avisos
const ownerNow = () => { const u = auth.currentUser; return !u ? "device" : isAdminUser(u) ? "admin" : `member:${memberIdFromEmail(u.email)}`; };
// La portada antigua (con brillo dorado) ya no se usa como fondo: solo una imagen que suba el coach
const customCover = () => (CONFIG.cover && !/assets\/fondo\.jpg$/.test(CONFIG.cover) ? CONFIG.cover : "");

export async function render(root) {
  const L = CONFIG.links || {};
  const wa = CONFIG.whatsapp ? `https://wa.me/${CONFIG.whatsapp.replace(/\D/g, "")}` : "";
  // Se ocultan las redes sin configurar (vacías o solo "tiktok.com", "youtube.com"…, sin perfil)
  const placeholder = (u) => /^https?:\/\/(www\.)?(instagram|tiktok|youtube|facebook)\.com\/?$/i.test(u || "");
  const socials = [["instagram", L.instagram], ["tiktok", L.tiktok], ["youtube", L.youtube], ["facebook", L.facebook], ["whatsapp", wa]].filter(([, u]) => u && !placeholder(u));
  const loc = CONFIG.location || "";
  const mapUrl = CONFIG.mapsUrl || (loc ? `https://www.google.com/maps/search/${encodeURIComponent(`${CONFIG.gymName} ${loc}`)}` : "");
  let passes = [];
  try { passes = JSON.parse(localStorage.getItem("ta_passes") || "[]"); } catch {}
  const pending = passes.filter((r) => needsConfirmation(r));
  const cover = customCover();
  const ownLogo = CONFIG.logo && CONFIG.logo !== DEFAULT_CONFIG.logo;
  const words = String(CONFIG.gymName || "Team Aguilar").trim().split(/\s+/);
  const title = words.length > 1 ? `${esc(words[0])}<br>${esc(words.slice(1).join(" "))}` : esc(words[0]);
  document.body.classList.add("is-home");

  root.innerHTML = `
  <section class="hero">
    ${cover ? `<div class="hero-photo" style="background-image:url('${esc(cover)}')" aria-hidden="true"></div>` : ""}
    <header class="hero-top">
      <a href="#/" class="hero-brand" aria-label="${esc(CONFIG.gymName)}">
        ${ownLogo ? `<img src="${esc(CONFIG.logo)}" alt="" class="hero-logo">` : `<img src="assets/tigre.png" alt="" class="hero-mark">`}
        <span>${esc(CONFIG.gymName)}</span></a>
      <div class="hero-tools">${installCTA()}<button class="hero-bell" data-bell aria-label="Notificaciones">${icon("bell")}<i></i></button></div>
    </header>
    ${pending.length ? `<div class="hero-alerts">${pending.map(confirmBannerHTML).join("")}</div>` : ""}
    <div class="hero-main">
      <div class="hero-art" aria-hidden="true"><img src="assets/tigre.png" alt="" fetchpriority="high"></div>
      <div class="hero-copy">
        ${CONFIG.slogan ? `<p class="hero-eyebrow">${esc(CONFIG.slogan)}</p>` : ""}
        <h1 class="hero-title">${title}</h1>
        ${CONFIG.quote ? `<p class="hero-sub">${esc(CONFIG.quote)}</p>` : ""}
        <div class="hero-actions">
          <a href="#/reserva" class="hbtn hbtn-solid">${icon("calendar")}<span>Reservar</span></a>
          <a href="#/team" class="hbtn hbtn-line">${icon("users")}<span>Team</span></a>
        </div>
        ${passes.length ? `<a href="#/pases" class="hero-link">${icon("qr")} Mis pases (${passes.length})</a>` : ""}
      </div>
    </div>
    <footer class="hero-foot">
      <nav class="hero-social" aria-label="Redes sociales">
        ${socials.map(([n, u]) => `<a href="${esc(u)}" target="_blank" rel="noopener" aria-label="${n}">${icon(n)}</a>`).join("")}
        ${loc ? `<a class="hero-loc" href="${esc(mapUrl)}" target="_blank" rel="noopener">${pin()}<span>${esc(loc)}</span></a>` : ""}
      </nav>
      <a href="#/admin" class="hero-coach">Acceso coach</a>
    </footer>
  </section>`;

  // Campana: muestra el estado y activa las notificaciones
  const bell = root.querySelector("[data-bell]");
  const paint = () => { const s = notifState(); bell.classList.toggle("on", s === "granted"); bell.classList.toggle("ask", s === "default"); };
  paint();
  bell.onclick = async () => { await enableNotifications(ownerNow()); paint(); };
  const onChange = () => paint();
  document.addEventListener("ta-notif-change", onChange);
  bindConfirmBanners(root);
  bindInstallCTA(root);
  maybePromptNotifications(ownerNow());
  return { destroy: () => { document.removeEventListener("ta-notif-change", onChange); document.body.classList.remove("is-home"); } };
}

const pin = () => `<svg class="ic" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 21s-7-6.2-7-11.5A7 7 0 0 1 19 9.5C19 14.8 12 21 12 21z"/><circle cx="12" cy="9.5" r="2.5"/></svg>`;
