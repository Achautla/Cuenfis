// Plan para salir de deudas: compara pagar primero la deuda con tasa más alta (avalancha) contra la de
// saldo más chico (bola de nieve), con un monto fijo al mes. Cuando una deuda se liquida, su pago pasa a la
// siguiente. Estimado: no incluye comisiones, seguros ni compras nuevas.
import { r2 } from './fiscal.js';

const IVA_INTERESES = 0.16; // el interés de tarjetas y créditos al consumo causa IVA
const MINIMO_SALDO = 0.015, MINIMO_LIMITE = 0.0125; // pago mínimo de tarjeta (Banxico)
const TOPE_MESES = 600;

/** Deudas con saldo que entran al plan. Las que no tienen datos suficientes van en `faltanDatos`. */
export function deudasDelPlan(foto) {
  const deudas = [], faltanDatos = [];
  for (const c of foto.cuentas) {
    if (!c.esDeuda || !(c.saldo > 0) || !['credito', 'prestamo'].includes(c.tipo)) continue;
    const tasa = Number(c.tasaAnual) || 0;
    let minimo;
    if (c.tipo === 'credito') minimo = r2(Math.min(c.saldo, Math.max(c.saldo * MINIMO_SALDO, (Number(c.limite) || 0) * MINIMO_LIMITE)));
    else minimo = Number(c.pagoMensual) || 0;
    const d = { id: c.id, nombre: c.nombre, tipo: c.tipo, saldo: c.saldo, tasa, minimo,
      tasaMensual: tasa / 12 * (c.tipo === 'credito' ? 1 + IVA_INTERESES : 1) };
    if (c.tasaAnual == null || !(minimo > 0)) faltanDatos.push(d); else deudas.push(d);
  }
  return { deudas, faltanDatos };
}

const ORDEN = {
  avalancha: (p, q) => q.tasa - p.tasa || p.s - q.s,
  bolaNieve: (p, q) => p.s - q.s || q.tasa - p.tasa,
};

/**
 * Simula mes a mes. `estrategia`: 'avalancha' | 'bolaNieve' | 'minimos' (cada deuda solo paga su mínimo, sin pasar lo liberado).
 * @returns {{meses:number|null, intereses:number, pagado:number, orden:{id,nombre,mes}[], nunca:boolean}}
 */
export function simular(deudas, extra = 0, estrategia = 'avalancha') {
  const ds = deudas.map((d) => ({ ...d, s: d.saldo, fin: null }));
  const presupuesto = r2(ds.reduce((t, d) => t + d.minimo, 0) + Math.max(0, Number(extra) || 0));
  let intereses = 0, pagado = 0, mes = 0, anterior = Infinity;
  while (ds.some((d) => d.s > 0.005)) {
    mes += 1;
    if (mes > TOPE_MESES) return { meses: null, intereses: r2(intereses), pagado: r2(pagado), orden: [], nunca: true, presupuesto };
    for (const d of ds) if (d.s > 0) { const i = d.s * d.tasaMensual; d.s += i; intereses += i; }
    let disponible = presupuesto;
    for (const d of ds) if (d.s > 0) { const p = Math.min(d.minimo, d.s); d.s -= p; disponible -= p; pagado += p; }
    if (estrategia !== 'minimos') {
      for (const d of ds.filter((x) => x.s > 0).sort(ORDEN[estrategia])) {
        if (disponible <= 0) break;
        const p = Math.min(disponible, d.s); d.s -= p; disponible -= p; pagado += p;
      }
    }
    for (const d of ds) if (d.s <= 0.005 && d.fin == null) { d.s = 0; d.fin = mes; }
    const total = ds.reduce((t, d) => t + d.s, 0);
    // Si en un año la deuda no baja, con este pago no se termina nunca
    if (mes % 12 === 0) { if (total >= anterior - 0.01) return { meses: null, intereses: r2(intereses), pagado: r2(pagado), orden: [], nunca: true, presupuesto }; anterior = total; }
  }
  return { meses: mes, intereses: r2(intereses), pagado: r2(pagado), nunca: false, presupuesto,
    orden: ds.slice().sort((p, q) => p.fin - q.fin).map((d) => ({ id: d.id, nombre: d.nombre, mes: d.fin })) };
}

/** Las tres opciones lado a lado y cuál conviene. */
export function compararEstrategias(foto, extra = 0) {
  const { deudas, faltanDatos } = deudasDelPlan(foto);
  if (!deudas.length) return { deudas, faltanDatos, vacio: true };
  const minimos = simular(deudas, 0, 'minimos');
  const avalancha = simular(deudas, extra, 'avalancha');
  const bolaNieve = simular(deudas, extra, 'bolaNieve');
  const mejor = avalancha.nunca ? null : bolaNieve.nunca || avalancha.intereses <= bolaNieve.intereses ? 'avalancha' : 'bolaNieve';
  return { deudas, faltanDatos, minimos, avalancha, bolaNieve, mejor,
    ahorroContraMinimos: !minimos.nunca && mejor ? r2(minimos.intereses - (mejor === 'avalancha' ? avalancha : bolaNieve).intereses) : null };
}
