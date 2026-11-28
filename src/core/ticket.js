// Entender un ticket o factura a partir de su texto (leído con el lector propio del teléfono o de un PDF).
// Sin IA: reglas sobre el texto. Siempre es una propuesta: el usuario revisa y corrige antes de guardar.
import { leerFecha, leerMonto } from './importar.js';

const RFC = /\b([A-ZÑ&]{3,4})[\s-]?(\d{6})[\s-]?([A-Z\d]{3})\b/;
const UUID = /\b[0-9A-F]{8}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{4}-[0-9A-F]{12}\b/i;
const MONTO = /(?:\$\s*)?-?\d{1,3}(?:,\d{3})+\.\d{2}|(?:\$\s*)?-?\d+\.\d{2}/g;
const MESES = 'ene|feb|mar|abr|may|jun|jul|ago|sep|set|oct|nov|dic';
const FECHA = new RegExp(`\\b(\\d{4}[-/.]\\d{1,2}[-/.]\\d{1,2}|\\d{1,2}[-/.]\\d{1,2}[-/.]\\d{2,4}|\\d{1,2}[-/. ](?:${MESES})[a-z.]*[-/. ]\\d{2,4})\\b`, 'i');

const montos = (l) => (l.match(MONTO) ?? []).map(leerMonto).filter((n) => n != null && n > 0);
const limpia = (l) => l.replace(/\s+/g, ' ').trim();

/**
 * @param {string} texto texto completo (líneas separadas por salto de línea)
 * @returns {{ monto:number|null, fecha:string|null, comercio:string, rfc:string|null, uuid:string|null,
 *   iva:number|null, confianza:{monto:boolean, fecha:boolean, comercio:boolean} }}
 */
export function leerTicket(texto, hoy = null) {
  const lineas = String(texto ?? '').split(/\r?\n/).map(limpia).filter(Boolean);
  const may = lineas.map((l) => l.toUpperCase());

  // Total: la línea que dice TOTAL (no SUBTOTAL ni TOTAL DE ARTÍCULOS); si no hay, el monto más alto
  let monto = null, montoSeguro = false;
  const esTotal = (l) => /\b(TOTAL|IMPORTE TOTAL|TOTAL A PAGAR|TOTAL MXN|GRAN TOTAL)\b/.test(l) && !/SUB\s?-?TOTAL|ART[IÍ]CULOS|PIEZAS|PZAS|AHORRO|DESCUENTO|PUNTOS/.test(l);
  for (let i = 0; i < may.length; i++) {
    if (!esTotal(may[i])) continue;
    const enLinea = montos(lineas[i]);
    const siguiente = !enLinea.length && i + 1 < lineas.length ? montos(lineas[i + 1]) : [];
    const ms = enLinea.length ? enLinea : siguiente;
    if (ms.length) { monto = ms.at(-1); montoSeguro = true; } // el último TOTAL del ticket gana
  }
  if (monto == null) {
    const todos = lineas.flatMap(montos);
    if (todos.length) monto = Math.max(...todos);
  }

  // Fecha: la primera que sea válida y no futura
  let fecha = null;
  for (const l of lineas) {
    const m = FECHA.exec(l);
    const f = m ? leerFecha(m[1]) : null;
    if (f && (!hoy || f <= hoy)) { fecha = f; break; }
  }

  // RFC del emisor: el primero que no sea el genérico de público en general
  const rfcs = lineas.map((l) => RFC.exec(l.toUpperCase())).filter(Boolean).map((m) => m[1] + m[2] + m[3]);
  const rfc = rfcs.find((r) => !/^X[AE]XX010101000$/.test(r)) ?? null;
  const uuid = (lineas.map((l) => UUID.exec(l)).find(Boolean)?.[0] ?? '').toUpperCase() || null;

  // IVA: línea que dice IVA con un monto
  let iva = null;
  for (let i = 0; i < may.length; i++) if (/\bI\.?V\.?A\b/.test(may[i]) && !/INCLUIDO|EXENTO|TASA 0/.test(may[i])) { const ms = montos(lineas[i]); if (ms.length) { iva = ms.at(-1); break; } }

  // Comercio: la primera línea con letras que no sea un dato técnico
  const ruido = /^(R\.?F\.?C|RFC|TEL|FECHA|HORA|TICKET|FOLIO|CAJA|CAJERO|SUC|SUCURSAL|C\.?P\.?|COL\.|DOMICILIO|CALLE|AV\.|BIENVENID|GRACIAS|www\.|http)/i;
  const comercio = lineas.find((l) => /[A-Za-zÁÉÍÓÚÑ]{3,}/.test(l) && !ruido.test(l) && !RFC.test(l.toUpperCase()) && !FECHA.test(l) && montos(l).length === 0 && l.length <= 50) ?? '';

  return {
    monto, fecha, comercio: comercio.replace(/\s*(S\.?\s?A\.?(\s?DE\s?C\.?\s?V\.?)?|S\.?\s?DE\s?R\.?\s?L\.?.*)$/i, '').slice(0, 60),
    rfc, uuid, iva,
    confianza: { monto: montoSeguro, fecha: !!fecha, comercio: !!comercio },
  };
}

/**
 * Estado de cuenta en PDF: renglones que empiezan con fecha y traen montos. Devuelve filas como las de un CSV
 * (fecha, descripción, monto con signo) para pasarlas por la misma revisión que el CSV.
 * Con dos o más montos, el último suele ser el saldo: si el saldo sube es abono, si baja es cargo.
 */
export function filasDeEstadoPdf(texto, anioPorDefecto = null) {
  const lineas = String(texto ?? '').split(/\r?\n/).map(limpia).filter(Boolean);
  const inicio = new RegExp(`^(\\d{1,2}[-/.]\\d{1,2}(?:[-/.]\\d{2,4})?|\\d{4}-\\d{2}-\\d{2}|\\d{1,2}[-/. ]?(?:${MESES})[a-z.]*(?:[-/. ]\\d{2,4})?)\\s+(.+)$`, 'i');
  const crudas = [];
  for (const l of lineas) {
    const m = inicio.exec(l);
    if (!m) continue;
    let f = m[1];
    // Fechas sin año ("05/03" o "05 MAR"): se completa con el año del estado de cuenta
    if (anioPorDefecto && !/\d{4}|\d{1,2}[-/.]\d{1,2}[-/.]\d{2}\b/.test(f)) f = `${f}${/[a-z]/i.test(f) ? ' ' : '/'}${anioPorDefecto}`;
    const fecha = leerFecha(f);
    if (!fecha) continue;
    const resto = m[2];
    const ms = (resto.match(MONTO) ?? []).map((x) => ({ txt: x, n: leerMonto(x) })).filter((x) => x.n != null);
    if (!ms.length) continue;
    const desc = limpia(resto.slice(0, resto.indexOf(ms[0].txt))).replace(/[$-]\s*$/, '').trim();
    crudas.push({ fecha, desc, montos: ms.map((x) => x.n) });
  }
  let saldoPrevio = null;
  return crudas.map((c) => {
    let monto = c.montos[0];
    if (c.montos.length >= 2) {
      const saldo = c.montos.at(-1);
      monto = Math.abs(c.montos.at(-2));
      if (saldoPrevio != null) monto = saldo >= saldoPrevio ? monto : -monto;
      else monto = /DEP[OÓ]SITO|ABONO|TRANSFERENCIA RECIBIDA|SPEI RECIBIDO|NOMINA|N[OÓ]MINA|PAGO RECIBIDO|INTERES/i.test(c.desc) ? monto : -monto;
      saldoPrevio = saldo;
    } else if (monto > 0 && !/DEP[OÓ]SITO|ABONO|RECIBID|N[OÓ]MINA|INTERES/i.test(c.desc)) monto = -monto;
    return [c.fecha, c.desc, String(monto)];
  });
}
