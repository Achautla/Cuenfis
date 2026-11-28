// Rendimientos: cuentas de débito, ahorro o inversión que generan intereses (cajitas, apartados,
// pagarés, CETES, fondos de deuda). Funciones puras sobre la foto del motor.
// El ISR de los intereses lo retiene la institución sobre el capital (arts. 54 y 135 LISR) y se acredita
// en la anual. Aquí todo es estimado: la constancia de la institución es el dato final.
import { r2, params } from './fiscal.js';
import { saldoAl, masDias } from './deudas.js';
import { ORIGENES_LIBRE } from '../data/catalogo.js';

export const INSTITUCIONES = {
  banco: 'Banco',
  sofipo: 'SOFIPO o caja de ahorro',
  fondo: 'Fondo de inversión',
  gobierno: 'CETES u otro de gobierno',
  otra: 'Otra',
};
export const PRODUCTOS = { vista: 'Disponible cuando quieras', plazo: 'A plazo fijo (pagaré, CETES)' };
export const TIPOS_QUE_RINDEN = ['debito', 'ahorro', 'inversion'];

export const puedeRendir = (c) => TIPOS_QUE_RINDEN.includes(c?.tipo);
export const cuentaRinde = (c) => puedeRendir(c) && !!c?.rendimiento?.activo && Number(c.rendimiento.tasaAnual) > 0;

/** Tasa de retención de ISR por intereses del año (fracción anual sobre el capital). */
export const tasaRetencion = (anio) => Number(params(anio)?.intereses?.retencionAnual) || 0;

const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

/**
 * Saldo promedio diario de una cuenta entre `a` y `b` (inclusive), con el saldo de cada día
 * limitado a `tope` si lo hay (muchas cuentas solo pagan rendimiento hasta cierto monto).
 */
export function saldoPromedio(foto, cuenta, a, b, tope = null) {
  if (a > b) return 0;
  // Cambios del saldo por día dentro del rango
  const delta = {};
  for (const m of foto.movs) {
    if (m.fecha < a || m.fecha > b) continue;
    let d = 0;
    if (m.cuenta === cuenta.id) d += m.tipo === 'entrada' ? m.monto : -m.monto;
    if (m.tipo === 'transferencia' && m.cuentaDestino === cuenta.id) d += m.monto;
    if (d) delta[m.fecha] = (delta[m.fecha] ?? 0) + d;
  }
  let s = saldoAl(foto, cuenta, masDias(a, -1));
  let suma = 0, n = 0;
  for (let f = a; f <= b; f = masDias(f, 1)) {
    s += delta[f] ?? 0;
    const base = Math.max(0, tope > 0 ? Math.min(s, tope) : s);
    suma += base; n += 1;
  }
  return n ? r2(suma / n) : 0;
}

/** Intereses registrados (Otro ingreso → "Intereses o rendimientos") de una cuenta o de todas, en un rango. */
export function interesesRegistrados(foto, a, b, cuentaId = null) {
  const ms = foto.movs.filter((m) => m.tipo === 'entrada' && m.categoria === 'otro_ingreso' && m.origen === 'intereses'
    && m.fecha >= a && m.fecha <= b && (!cuentaId || m.cuenta === cuentaId));
  const depositado = r2(ms.reduce((s, m) => s + m.monto, 0));
  const retenido = r2(ms.reduce((s, m) => s + (Number(m.isrRetenido) || 0), 0));
  return { movimientos: ms.length, depositado, retenido, nominal: r2(depositado + retenido) };
}

/**
 * Estado de una cuenta con rendimiento a la fecha `hoy`.
 * @param {number|null} inflacion inflación anual (fracción) si se conoce, para el rendimiento real aproximado
 */
export function estadoRendimiento(foto, cuenta, hoy = foto.hoy, inflacion = null) {
  const r = cuenta.rendimiento ?? {};
  const tasa = Number(r.tasaAnual) || 0;
  const tope = Number(r.tope) > 0 ? Number(r.tope) : null;
  const y = +hoy.slice(0, 4);
  const saldo = cuenta.saldo ?? saldoAl(foto, cuenta, hoy);
  const base = Math.max(0, tope ? Math.min(saldo, tope) : saldo);

  // Del 1 de enero (o desde que rinde, si empezó después) a hoy
  const desde = [`${y}-01-01`, r.desde].filter(Boolean).sort().at(-1);
  const diasAnio = desde <= hoy ? dias(desde, hoy) + 1 : 0;
  const promedio = diasAnio ? saldoPromedio(foto, cuenta, desde, hoy, tope) : 0;
  const ganadoEstimado = r2(promedio * tasa * diasAnio / 365);
  const retencionEstimada = r2(promedio * tasaRetencion(y) * diasAnio / 365);
  const registrados = interesesRegistrados(foto, `${y}-01-01`, hoy, cuenta.id);

  const out = {
    tasa, tope, saldo, base,
    estimadoMes: r2(base * tasa / 12),
    estimadoAnio: r2(base * tasa),
    retencionMes: r2(base * tasaRetencion(y) / 12),
    desde, promedio, ganadoEstimado, retencionEstimada, tasaRetencion: tasaRetencion(y),
    registrados,
    tasaReal: inflacion == null ? null : r2((tasa - inflacion) * 10000) / 10000,
  };
  if (r.producto === 'plazo' && r.vence) {
    const inicio = r.desde && r.desde <= r.vence ? r.desde : hoy;
    const plazo = Math.max(0, dias(inicio, r.vence));
    out.plazo = { vence: r.vence, diasParaVencer: dias(hoy, r.vence), plazoDias: plazo,
      interesAlVencer: r2(base * tasa * plazo / 365), reinvierte: !!r.reinvierte };
  }
  return out;
}

/** Resumen de todas las cuentas que rinden. */
export function resumenRendimientos(foto, hoy = foto.hoy, inflacion = null) {
  const cuentas = foto.cuentas.filter(cuentaRinde);
  const est = cuentas.map((c) => ({ cuenta: c, ...estadoRendimiento(foto, c, hoy, inflacion) }));
  const y = +hoy.slice(0, 4);
  return {
    cuentas: est,
    base: r2(est.reduce((s, x) => s + x.base, 0)),
    estimadoMes: r2(est.reduce((s, x) => s + x.estimadoMes, 0)),
    ganadoEstimado: r2(est.reduce((s, x) => s + x.ganadoEstimado, 0)),
    retencionEstimada: r2(est.reduce((s, x) => s + x.retencionEstimada, 0)),
    registrados: interesesRegistrados(foto, `${y}-01-01`, hoy),
  };
}

/** ¿Tuvo rendimientos en el año `y`? (cuentas marcadas o intereses registrados). Para el aviso de constancias. */
export function institucionesConIntereses(estado, foto, y) {
  const conMovs = new Set(foto.movs.filter((m) => m.tipo === 'entrada' && m.origen === 'intereses' && m.fecha.startsWith(String(y))).map((m) => m.cuenta));
  return (estado.cuentas ?? []).filter((c) => conMovs.has(c.id) || (puedeRendir(c) && c.rendimiento?.activo && (!c.rendimiento.desde || c.rendimiento.desde <= `${y}-12-31`)));
}

export const TEXTO_INTERESES = ORIGENES_LIBRE.intereses?.texto ?? '';
