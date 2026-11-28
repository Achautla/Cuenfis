// Lectura del XML de un CFDI 4.0 o 3.3 (factura emitida, recibida o recibo de nómina) para llenar un movimiento.
// Sin dependencias ni red: se leen los atributos con expresiones regulares (el XML del SAT es bien formado).
import { datosCfdi } from './cfdi-sat.js';

const attrs = (tag) => {
  const o = {};
  for (const m of tag.matchAll(/([A-Za-z_:][\w:.-]*)\s*=\s*"([^"]*)"/g)) o[m[1].replace(/^.*:/, '')] = m[2].replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&apos;/g, "'");
  return o;
};
/** Primeras etiquetas de apertura con ese nombre local (cualquier prefijo). */
const etiquetas = (xml, nombre) => [...xml.matchAll(new RegExp(`<(?:[\\w-]+:)?${nombre}\\b([^>]*)>`, 'g'))].map((m) => attrs(m[1]));
const num = (v) => (v == null || v === '' ? 0 : Number(v) || 0);
const r2 = (n) => Math.round((n + Number.EPSILON) * 100) / 100;

/** RFC genérico de público en general y de extranjeros. */
const GENERICOS = ['XAXX010101000', 'XEXX010101000'];

/**
 * @returns {{ tipo:'I'|'E'|'N'|'P'|'T', version, uuid, fecha, total, subtotal, descuento, moneda,
 *   emisor:{rfc,nombre}, receptor:{rfc,nombre}, iva:{tasa, importe}, retenciones:{isr, iva},
 *   nomina?: {fechaPago, percepciones, deducciones, isr, neto} } | null}
 */
export function leerXmlCfdi(xml) {
  const t = String(xml ?? '');
  const comp = etiquetas(t, 'Comprobante')[0];
  if (!comp || !comp.Total) return null;
  const em = etiquetas(t, 'Emisor')[0] ?? {};
  const re = etiquetas(t, 'Receptor')[0] ?? {};
  const timbre = etiquetas(t, 'TimbreFiscalDigital')[0] ?? {};
  // Impuestos del comprobante: el nodo Impuestos global va después de los conceptos y antes del complemento.
  // Si la factura no lo trae, se suman los de cada concepto.
  const finConceptos = t.search(/<\/(?:[\w-]+:)?Conceptos>/);
  const inicioComplemento = t.search(/<(?:[\w-]+:)?Complemento\b/);
  const zonaGlobal = finConceptos >= 0 ? t.slice(finConceptos, inicioComplemento > finConceptos ? inicioComplemento : undefined) : '';
  const zona = /<(?:[\w-]+:)?(Traslado|Retencion)\b/.test(zonaGlobal) ? zonaGlobal : t.slice(0, inicioComplemento >= 0 ? inicioComplemento : undefined);
  const tr = etiquetas(zona, 'Traslado').filter((x) => x.Impuesto === '002' || x.Impuesto === 'IVA');
  const rets = etiquetas(zona, 'Retencion');
  const tasas = [...new Set(tr.map((x) => (x.TipoFactor === 'Exento' ? 'exento' : x.TasaOCuota != null ? Number(x.TasaOCuota) : null)).filter((x) => x != null))];
  const out = {
    tipo: String(comp.TipoDeComprobante ?? 'I').toUpperCase().slice(0, 1),
    version: comp.Version ?? comp.version ?? '',
    uuid: (timbre.UUID ?? '').toUpperCase(),
    fecha: String(comp.Fecha ?? '').slice(0, 10),
    total: r2(num(comp.Total)), subtotal: r2(num(comp.SubTotal)), descuento: r2(num(comp.Descuento)),
    moneda: comp.Moneda ?? 'MXN',
    emisor: { rfc: (em.Rfc ?? em.rfc ?? '').toUpperCase(), nombre: em.Nombre ?? em.nombre ?? '' },
    receptor: { rfc: (re.Rfc ?? re.rfc ?? '').toUpperCase(), nombre: re.Nombre ?? re.nombre ?? '' },
    iva: { tasa: tasas.length === 1 ? tasas[0] : tasas.length ? Math.max(...tasas.filter((x) => typeof x === 'number'), 0) : null,
      importe: r2(tr.reduce((s, x) => s + num(x.Importe), 0)) },
    retenciones: {
      isr: r2(rets.filter((x) => x.Impuesto === '001' || x.Impuesto === 'ISR').reduce((s, x) => s + num(x.Importe), 0)),
      iva: r2(rets.filter((x) => x.Impuesto === '002' || x.Impuesto === 'IVA').reduce((s, x) => s + num(x.Importe), 0)),
    },
  };
  if (out.tipo === 'N') {
    const nom = etiquetas(t, 'Nomina')[0] ?? {};
    const deds = etiquetas(t, 'Deduccion');
    const isr = deds.filter((x) => x.TipoDeduccion === '002').reduce((s, x) => s + num(x.Importe), 0)
      || num((etiquetas(t, 'Deducciones')[0] ?? {}).TotalImpuestosRetenidos);
    const percepciones = num(nom.TotalPercepciones) + num(nom.TotalOtrosPagos) || out.subtotal;
    out.nomina = { fechaPago: nom.FechaPago ?? out.fecha, percepciones: r2(percepciones), deducciones: r2(num(nom.TotalDeducciones)), isr: r2(isr), neto: out.total };
  }
  return out;
}

const tipoRfc = (rfc) => (GENERICOS.includes(rfc) ? 'publico' : rfc.length === 12 ? 'pm' : 'pf');

/**
 * Convierte el CFDI en campos de un movimiento, según el RFC del usuario.
 * @returns {{ ok:boolean, motivo?:string, rol?: 'emitida'|'recibida'|'nomina', campos?: object }}
 */
export function movimientoDeCfdi(c, rfcUsuario = '') {
  if (!c) return { ok: false, motivo: 'No parece un XML de CFDI.' };
  if (c.moneda && c.moneda !== 'MXN') return { ok: false, motivo: `La factura está en ${c.moneda}. Por ahora solo se leen facturas en pesos.` };
  if (c.tipo === 'P') return { ok: false, motivo: 'Es un complemento de pago: registra el cobro con la factura original.' };
  if (c.tipo === 'T') return { ok: false, motivo: 'Es un CFDI de traslado: no lleva montos que registrar.' };
  if (c.tipo === 'E') return { ok: false, motivo: 'Es una nota de crédito (egreso): por ahora regístrala a mano.' };
  const rfc = String(rfcUsuario ?? '').trim().toUpperCase();
  const cd = datosCfdi(c.emisor?.rfc, c.receptor?.rfc, c.total);
  const base = { cfdi: true, ...(c.uuid ? { uuid: c.uuid } : {}), ...(cd ? { cfdiDatos: cd } : {}) };
  if (c.tipo === 'N') {
    return { ok: true, rol: 'nomina', campos: { ...base, tipo: 'entrada', categoria: 'sueldo', fecha: c.nomina.fechaPago || c.fecha, monto: c.nomina.neto,
      sueldoBruto: c.nomina.percepciones, isrRetenidoNomina: c.nomina.isr, contraparte: c.emisor.nombre } };
  }
  const tasaIva = c.iva.tasa === 'exento' ? 'exento' : c.iva.tasa != null ? c.iva.tasa : 0;
  const emitida = rfc ? c.emisor.rfc === rfc : false;
  if (rfc && !emitida && c.receptor.rfc !== rfc) return { ok: false, motivo: `La factura no es de tu RFC (${rfc}): es de ${c.emisor.rfc} para ${c.receptor.rfc}.` };
  if (emitida) {
    // Lo que llega a tu cuenta es el total (ya trae restadas las retenciones)
    return { ok: true, rol: 'emitida', campos: { ...base, tipo: 'entrada', fecha: c.fecha, monto: c.total, tasaIva, pagador: tipoRfc(c.receptor.rfc), contraparte: c.receptor.nombre } };
  }
  return { ok: true, rol: 'recibida', campos: { ...base, tipo: 'salida', fecha: c.fecha, monto: c.total, tasaIva, contraparte: c.emisor.nombre } };
}
