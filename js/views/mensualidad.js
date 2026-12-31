// Mensualidad del sistema (solo director): tarjeta, próximo cobro e historial. El cobro lo hace Stripe (ver functions-cobro/).
// La tarjeta se escribe en la página de Stripe; este panel nunca ve sus datos completos.
import { auth, FUNCTIONS_URL, APP } from "../firebase.js";
import { $, esc, icon, toast, modal, setBusy, money, fmtDate } from "../ui.js";

async function api(accion) {
  const r = await fetch(`${FUNCTIONS_URL}/mensualidad`, { method: "POST", body: JSON.stringify({ accion, app: APP?.key || "director" }),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const MARCA = { visa: "Visa", mastercard: "Mastercard", amex: "American Express", carnet: "Carnet" };
const PAGO = { pagado: ["Pagado", "activo"], pendiente: ["Pendiente", "vencido"], anulado: ["Anulado", "inactivo"] };
export const falta = (d) => d.estado !== "activa";
const f = (ms) => esc(fmtDate(new Date(ms)));
/** Qué se debe y hasta cuándo hay para pagarlo */
const debeHTML = (d) => d.estado === "pendiente" ? "No se pudo cobrar tu tarjeta. Al registrar otra se cobra lo pendiente en ese momento."
  : d.cobraHoy ? `El pago de ${money(d.importe)} MXN venció el ${f(d.vence)}. Al registrar tu tarjeta se cobra en ese momento, y después el día 5 de cada mes.`
  : `El primer cobro de ${money(d.importe)} MXN será el ${f(d.vence)} y después el día 5 de cada mes. Registrar la tarjeta hoy no genera ningún cobro.`;
const limiteHTML = (d) => `Si el pago no se realiza en 15 días, la página y la aplicación de tu equipo dejarán de funcionar. <b>Fecha límite: ${f(d.ultimoDia)}.</b>`;

/** Estado al entrar (director). Si el servidor no responde devuelve null: una falla nuestra nunca detiene un panel. */
export const mensualidadEstado = () => api("estado").catch(() => null);
/** ¿Está en pausa el panel de un coach o asistente? */
export const panelEnPausa = () => api("acceso").then((d) => d.bloqueado === true, () => false);

/** Lleva a la página de Stripe */
async function abrirStripe(b) {
  setBusy(b, true, "Abriendo Stripe…");
  try { location.href = (await api("tarjeta")).url; }
  catch (err) { console.error(err); setBusy(b, false); toast("No se pudo abrir la página de pago. Inténtalo de nuevo.", "err"); }
}

/** Mensaje al entrar al panel cuando falta la tarjeta o hay un pago pendiente */
export function avisoMensualidad(d) {
  const m = modal(`<h3 class="h3">${d.estado === "pendiente" ? "Tienes un pago pendiente" : "Registra tu tarjeta"}</h3>
    <p class="mt">${debeHTML(d)}</p>
    <div class="alert alert-warn mt"><div>${limiteHTML(d)}</div></div>
    <button class="btn btn-metal w100 mt" data-card>${icon("lock")} ${d.estado === "pendiente" ? "Cambiar tarjeta" : "Registrar tarjeta"}</button>
    <button class="btn btn-ghost w100 mt" data-later>Más tarde</button>`);
  $("[data-card]", m.el).onclick = (e) => abrirStripe(e.currentTarget);
  $("[data-later]", m.el).onclick = m.close;
  return m;
}

export async function mensualidadSection(el, S) {
  // Al regresar de Stripe se quita la marca de la dirección para no repetir el aviso al recargar
  const q = new URLSearchParams(location.search), back = q.get("mensualidad") === "lista";
  if (back) { q.delete("mensualidad"); history.replaceState(null, "", location.pathname + (q.size ? "?" + q : "") + location.hash); }
  el.innerHTML = `<div class="center pad"><span class="spinner"></span></div>`;
  let d;
  try { d = await api("estado"); }
  catch (e) {
    console.warn(e);
    el.innerHTML = `<div class="card center pad"><p class="muted">No se pudo consultar la mensualidad. Revisa tu conexión e inténtalo de nuevo.</p><button class="btn btn-ghost mt" data-retry>Reintentar</button></div>`;
    $("[data-retry]", el).onclick = () => mensualidadSection(el, S);
    return;
  }
  if (back) toast(d.estado === "activa" ? "Tarjeta registrada" : d.estado === "pendiente" ? "Tarjeta guardada, pero el cobro sigue pendiente" : "Aún no vemos tu tarjeta; vuelve a abrir esta sección en un minuto", d.estado === "activa" ? "ok" : "info");
  S.onMensualidad?.(d);

  const c = d.tarjeta, hay = d.estado === "activa" || d.estado === "pendiente";
  const [txt, chip] = { activa: ["Cobro automático activo", "activo"], pendiente: ["Pago pendiente", "vencido"], cancelada: ["Cancelada", "inactivo"], sin_tarjeta: ["Falta tu tarjeta", "riesgo"] }[d.estado];
  el.innerHTML = `
    ${d.prueba ? `<div class="alert alert-warn">${icon("shield")} Modo de prueba: no se cobra dinero real.</div>` : ""}
    ${d.bloqueado ? `<div class="alert alert-warn mt"><div><b>Tu panel está en pausa por falta de pago.</b> ${debeHTML(d)} Al completarse el pago se reactiva al momento. La app de tus atletas sigue funcionando.</div></div>`
      : falta(d) && d.ultimoDia ? `<div class="alert alert-warn mt"><div>${debeHTML(d)} ${limiteHTML(d)}</div></div>` : ""}
    <div class="card mt">
      <div class="row between wrap gap"><h3 class="card-title">Mensualidad del sistema</h3><span class="chip chip-cs-${chip}">${txt}</span></div>
      <p class="mens-total">${money(d.importe)} <small>MXN al mes</small></p>
      <div class="kv"><span>Se cobra</span><b>El día 5 de cada mes</b></div>
      ${d.estado === "sin_tarjeta" ? `<div class="kv"><span>${d.cobraHoy ? "Pago vencido" : "Primer cobro"}</span><b>${f(d.vence)}</b></div>` : ""}
      ${hay ? `<div class="kv"><span>Próximo cobro</span><b>${d.proximo ? fmtDate(new Date(d.proximo)) : "Sin próximo cobro"}</b></div>` : ""}
      ${hay && c ? `<div class="kv"><span>Tarjeta</span><b>${esc(MARCA[c.marca] || "Tarjeta")} •••• ${esc(c.ultimos)} · vence ${esc(c.vence)}</b></div>` : ""}
      <button class="btn ${d.estado === "activa" ? "btn-ghost" : "btn-metal"} w100 mt" data-card>${icon("lock")} ${hay ? "Cambiar tarjeta" : "Registrar tarjeta"}</button>
      <p class="muted small mt">${hay ? "" : `Al registrarla autorizas un cobro automático de ${money(d.importe)} MXN el día 5 de cada mes. `}Los datos de tu tarjeta se escriben en la página segura de Stripe; este sistema no los guarda.</p>
    </div>
    ${d.pagos.length ? `<div class="card table-wrap mt"><table class="table"><thead><tr><th>Fecha</th><th>Estado</th><th class="r">Monto</th><th></th></tr></thead><tbody>${d.pagos.map((p) => `<tr><td>${fmtDate(new Date(p.fecha))}</td>
      <td><span class="chip chip-cs-${PAGO[p.estado][1]}">${PAGO[p.estado][0]}</span></td><td class="r"><b>${money(p.importe)}</b></td>
      <td class="r">${/^https:\/\//.test(p.recibo || "") ? `<a class="link" target="_blank" rel="noopener" href="${esc(p.recibo)}">${p.estado === "pendiente" ? "Pagar" : "Recibo"}</a>` : ""}</td></tr>`).join("")}</tbody></table></div>`
    : hay ? `<p class="muted small mt">Aquí aparecerán tus pagos y recibos.</p>` : ""}`;
  $("[data-card]", el).onclick = (e) => abrirStripe(e.currentTarget);
}
