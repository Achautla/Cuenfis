// Consulta del estado de un CFDI en el servicio público del SAT (ConsultaCFDIService).
// Compartido entre la función validar-cfdi y las pruebas (sin red).

export const SERVICIO = 'https://consultaqr.facturaelectronica.sat.gob.mx/ConsultaCFDIService.svc';
export const ACCION = 'http://tempuri.org/IConsultaCFDIService/Consulta';

const RFC = /^[A-ZÑ&]{3,4}\d{6}[A-Z\d]{3}$/;
const UUID = /^[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}$/;

/** Revisa y normaliza los datos. Devuelve { ok:true, datos } o { ok:false, campo }. */
export function revisarDatos(b) {
  const uuid = String(b?.uuid ?? '').trim().toUpperCase();
  const re = String(b?.re ?? '').trim().toUpperCase();
  const rr = String(b?.rr ?? '').trim().toUpperCase();
  const tt = Number(b?.tt);
  if (!UUID.test(uuid)) return { ok: false, campo: 'uuid' };
  if (!RFC.test(re)) return { ok: false, campo: 're' };
  if (!RFC.test(rr)) return { ok: false, campo: 'rr' };
  if (!Number.isFinite(tt) || tt < 0 || tt > 1e12) return { ok: false, campo: 'tt' };
  return { ok: true, datos: { uuid, re, rr, tt } };
}

const xml = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Expresión impresa como la del QR. El total va con 6 decimales, como lo pide el SAT. */
export const expresion = ({ re, rr, tt, uuid }) => `?re=${re}&rr=${rr}&tt=${tt.toFixed(6)}&id=${uuid}`;

export const sobre = (d) => `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:tem="http://tempuri.org/"><soapenv:Header/><soapenv:Body><tem:Consulta><tem:expresionImpresa>${xml(expresion(d))}</tem:expresionImpresa></tem:Consulta></soapenv:Body></soapenv:Envelope>`;

const campo = (t, n) => {
  const m = String(t).match(new RegExp(`<(?:\\w+:)?${n}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${n}>`, 'i'));
  return m ? m[1].replace(/&amp;/g, '&').trim() : '';
};

/**
 * Respuesta del SAT en un objeto sencillo:
 * estado 'vigente' | 'cancelado' | 'no_encontrado' | 'desconocido', con los textos originales.
 */
export function leerRespuesta(t) {
  const codigo = campo(t, 'CodigoEstatus');
  const estadoSat = campo(t, 'Estado');
  const e = estadoSat.toLowerCase();
  const estado = e.startsWith('vigente') ? 'vigente' : e.startsWith('cancelado') ? 'cancelado'
    : (e.includes('no encontrado') || /^N\b/.test(codigo)) ? 'no_encontrado' : 'desconocido';
  const efos = campo(t, 'ValidacionEFOS');
  return {
    estado, estadoSat, codigo,
    cancelable: campo(t, 'EsCancelable'),
    estatusCancelacion: campo(t, 'EstatusCancelacion'),
    // 200: el emisor no está en la lista de EFOS (empresas que facturan operaciones simuladas)
    efos: efos === '100' ? 'en_lista' : efos === '200' ? 'no_en_lista' : '',
  };
}
