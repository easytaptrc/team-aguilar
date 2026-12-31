// Mensualidad del sistema (solo director): tarjeta, próximo cobro e historial. El cobro lo hace Stripe (ver functions-cobro/).
// La tarjeta se escribe en la página de Stripe; este panel nunca ve sus datos completos.
import { auth, FUNCTIONS_URL, APP } from "../firebase.js";
import { $, esc, icon, toast, setBusy, money, fmtDate } from "../ui.js";

async function api(accion) {
  const r = await fetch(`${FUNCTIONS_URL}/mensualidad`, { method: "POST", body: JSON.stringify({ accion, app: APP?.key || "director" }),
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${await auth.currentUser.getIdToken()}` } });
  if (!r.ok) throw new Error("HTTP " + r.status);
  return r.json();
}
const MARCA = { visa: "Visa", mastercard: "Mastercard", amex: "American Express", carnet: "Carnet" };
const PAGO = { pagado: ["Pagado", "activo"], pendiente: ["Pendiente", "vencido"], anulado: ["Anulado", "inactivo"] };
const falta = (d) => d.estado !== "activa";

/** Aviso en el menú si falta la tarjeta o hay un cobro pendiente. Si el cobro aún no está publicado, no muestra nada. */
export const mensualidadBadge = async (set) => { try { set(falta(await api("estado")) ? 1 : 0); } catch { /* sin conexión o sin publicar */ } };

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
  S.onMensualidad?.(falta(d) ? 1 : 0);

  const c = d.tarjeta, hay = d.estado === "activa" || d.estado === "pendiente";
  const [txt, chip] = { activa: ["Cobro automático activo", "activo"], pendiente: ["Pago pendiente", "vencido"], cancelada: ["Cancelada", "inactivo"], sin_tarjeta: ["Falta tu tarjeta", "riesgo"] }[d.estado];
  el.innerHTML = `
    ${d.prueba ? `<div class="alert alert-warn">${icon("shield")} Modo de prueba: no se cobra dinero real.</div>` : ""}
    ${d.estado === "pendiente" ? `<div class="alert alert-warn mt">${icon("money")} No se pudo cobrar tu tarjeta. Al registrar otra se cobra lo pendiente en ese momento.</div>` : ""}
    <div class="card mt">
      <div class="row between wrap gap"><h3 class="card-title">Mensualidad del sistema</h3><span class="chip chip-cs-${chip}">${txt}</span></div>
      <p class="mens-total">${money(d.importe)} <small>MXN al mes</small></p>
      <div class="kv"><span>Se cobra</span><b>El último día de cada mes</b></div>
      ${hay ? `<div class="kv"><span>Próximo cobro</span><b>${d.proximo ? fmtDate(new Date(d.proximo)) : "Sin próximo cobro"}</b></div>` : ""}
      ${hay && c ? `<div class="kv"><span>Tarjeta</span><b>${esc(MARCA[c.marca] || "Tarjeta")} •••• ${esc(c.ultimos)} · vence ${esc(c.vence)}</b></div>` : ""}
      <button class="btn ${d.estado === "activa" ? "btn-ghost" : "btn-metal"} w100 mt" data-card>${icon("lock")} ${hay ? "Cambiar tarjeta" : "Registrar tarjeta"}</button>
      <p class="muted small mt">${hay ? "" : `Al registrarla autorizas un cobro automático de ${money(d.importe)} MXN el último día de cada mes. Registrarla no genera ningún cobro. `}Los datos de tu tarjeta se escriben en la página segura de Stripe; este sistema no los guarda.</p>
    </div>
    ${d.pagos.length ? `<div class="card table-wrap mt"><table class="table"><thead><tr><th>Fecha</th><th>Estado</th><th class="r">Monto</th><th></th></tr></thead><tbody>${d.pagos.map((p) => `<tr><td>${fmtDate(new Date(p.fecha))}</td>
      <td><span class="chip chip-cs-${PAGO[p.estado][1]}">${PAGO[p.estado][0]}</span></td><td class="r"><b>${money(p.importe)}</b></td>
      <td class="r">${/^https:\/\//.test(p.recibo || "") ? `<a class="link" target="_blank" rel="noopener" href="${esc(p.recibo)}">${p.estado === "pendiente" ? "Pagar" : "Recibo"}</a>` : ""}</td></tr>`).join("")}</tbody></table></div>`
    : hay ? `<p class="muted small mt">Aquí aparecerán tus pagos y recibos.</p>` : ""}`;
  $("[data-card]", el).onclick = async (e) => {
    const b = e.currentTarget; setBusy(b, true, "Abriendo Stripe…");
    try { location.href = (await api("tarjeta")).url; }
    catch (err) { console.error(err); setBusy(b, false); toast("No se pudo abrir la página de pago. Inténtalo de nuevo.", "err"); }
  };
}
