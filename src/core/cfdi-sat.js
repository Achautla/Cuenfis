// Validar un CFDI ante el SAT: qué datos hacen falta y cómo se dice el resultado.
const RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;
const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;
const may = (s) => String(s ?? '').trim().toUpperCase();

/** Datos del CFDI para guardar en el movimiento (de un XML o del QR). */
export function datosCfdi(re, rr, tt) {
  const d = {};
  if (RFC.test(may(re))) d.re = may(re);
  if (RFC.test(may(rr))) d.rr = may(rr);
  if (Number(tt) > 0) d.tt = Math.round(Number(tt) * 100) / 100;
  return Object.keys(d).length ? d : null;
}

/** ¿Tú recibiste la factura (gasto o recibo de nómina) o la emitiste (cobro a un cliente)? */
export const soyReceptor = (mov) => mov.tipo === 'salida' || mov.categoria === 'sueldo';

/**
 * Lo que se manda al SAT, o qué falta.
 * @returns {{ ok:true, datos:{uuid,re,rr,tt} } | { ok:false, falta:'uuid'|'mi_rfc'|'otro_rfc' }}
 */
export function datosParaValidar(mov, perfil, { rfcOtro = '' } = {}) {
  const uuid = may(mov?.uuid);
  if (!UUID.test(uuid)) return { ok: false, falta: 'uuid' };
  const cd = mov.cfdiDatos ?? {};
  const mio = may(perfil?.rfc), otro = may(rfcOtro);
  const recibo = soyReceptor(mov);
  const re = may(cd.re) || (recibo ? otro : mio);
  const rr = may(cd.rr) || (recibo ? mio : otro);
  const faltaMio = recibo ? !RFC.test(rr) && !cd.rr : !RFC.test(re) && !cd.re;
  if (faltaMio && !RFC.test(mio)) return { ok: false, falta: 'mi_rfc' };
  if (!RFC.test(re) || !RFC.test(rr)) return { ok: false, falta: 'otro_rfc' };
  const tt = Number(cd.tt ?? mov.monto);
  return { ok: true, datos: { uuid, re, rr, tt: Math.round(tt * 100) / 100 } };
}

export const TEXTO_SAT = {
  vigente: 'Vigente en el SAT',
  cancelado: 'Cancelada en el SAT',
  no_encontrado: 'El SAT no la encuentra',
  desconocido: 'El SAT no dio una respuesta clara',
};

/** Explicación para la persona, según el resultado. */
export function explicacionSat(r, mov) {
  if (!r) return '';
  if (r.estado === 'vigente') return r.efos === 'en_lista' ? 'Vigente, pero el emisor está en la lista de empresas que facturan operaciones simuladas (EFOS): no la deduzcas.' : 'La factura es válida.';
  if (r.estado === 'cancelado') return soyReceptor(mov) ? 'La cancelaron: ya no la puedes deducir ni acreditar su IVA. Pide una nueva o desmarca «Tiene factura».' : 'Está cancelada: si cobraste, emite la factura que la sustituye.';
  if (r.estado === 'no_encontrado') return 'Revisa que el folio, los RFC y el total sean los de la factura. Si es muy reciente, el SAT puede tardar hasta 72 horas en tenerla.';
  return 'Intenta más tarde.';
}
