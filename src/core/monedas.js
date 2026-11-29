// Cuentas en dólares u otra moneda. Todo el motor trabaja en pesos: cada movimiento de una cuenta
// en otra moneda se convierte con su tipo de cambio (el que capturaste, o el de referencia de la cuenta),
// y el saldo de hoy se valúa con el tipo de cambio FIX más reciente de Banxico.
import { r2 } from './fiscal.js';

export const MONEDAS = {
  MXN: { nombre: 'Pesos mexicanos', simbolo: '$', serie: null },
  USD: { nombre: 'Dólares estadounidenses', simbolo: 'US$', serie: 'usd_fix' },
  EUR: { nombre: 'Euros', simbolo: '€', serie: 'eur_fix' },
};

export const monedaDe = (cuenta) => (cuenta?.moneda && MONEDAS[cuenta.moneda] ? cuenta.moneda : 'MXN');
export const esExtranjera = (cuenta) => monedaDe(cuenta) !== 'MXN';

// Tipo de cambio más reciente por moneda: { USD: { valor, fecha } }. Lo llena la capa de datos con los indicadores.
let hoy = {};
export function fijarTiposHoy(tipos) { hoy = { ...(tipos ?? {}) }; }
export const tipoHoy = (moneda) => (Number(hoy[moneda]?.valor) > 0 ? hoy[moneda] : null);

const valido = (x) => Number(x) > 0 && Number.isFinite(Number(x));

/** Tipo de cambio de referencia de una cuenta: el FIX más reciente o, sin él, el que capturaste en la cuenta. */
export function tipoReferencia(cuenta) {
  const m = monedaDe(cuenta);
  if (m === 'MXN') return 1;
  const fix = tipoHoy(m)?.valor;
  if (valido(fix)) return Number(fix);
  return valido(cuenta?.tipoCambio) ? Number(cuenta.tipoCambio) : 0;
}

/** Tipo de cambio con que se convierte un movimiento de esta cuenta. */
export function tipoDeMovimiento(mov, cuenta) {
  if (monedaDe(cuenta) === 'MXN') return 1;
  if (valido(mov?.tipoCambio)) return Number(mov.tipoCambio);
  if (valido(cuenta?.tipoCambio)) return Number(cuenta.tipoCambio);
  return tipoReferencia(cuenta);
}

/** Monto que llega a la cuenta destino de una transferencia, en la moneda de esa cuenta. */
export function montoEnDestino(mov, origen, destino) {
  const mo = Number(mov.monto) || 0;
  if (monedaDe(origen) === monedaDe(destino)) return mo;
  if (valido(mov.montoDestino)) return Number(mov.montoDestino);
  const enPesos = mo * tipoDeMovimiento(mov, origen);
  const td = monedaDe(destino) === 'MXN' ? 1 : (valido(mov.tipoCambioDestino) ? Number(mov.tipoCambioDestino) : tipoReferencia(destino));
  return td > 0 ? r2(enPesos / td) : 0;
}

/**
 * Valuación de una cuenta en otra moneda con costo promedio en pesos:
 * cuánto te costaron los dólares que tienes, cuánto valen hoy, y la ganancia o pérdida por tipo de cambio
 * de lo que ya gastaste o cambiaste en el año.
 * `flujos`: [{ fecha, cantidad (+ entra / − sale, en la moneda), tc }] en orden de fecha.
 */
export function valuar(saldoInicial, tcInicial, flujos, tcHoy, anio) {
  let unidades = Number(saldoInicial) || 0;
  let costo = unidades * (Number(tcInicial) || 0);
  let realizada = 0;
  for (const f of flujos) {
    if (f.cantidad > 0) { unidades += f.cantidad; costo += f.cantidad * f.tc; continue; }
    const sale = -f.cantidad;
    const prom = unidades > 0 ? costo / unidades : f.tc;
    const ganancia = sale * (f.tc - prom);
    if (!anio || String(f.fecha).startsWith(String(anio))) realizada += ganancia;
    unidades -= sale;
    costo -= sale * prom;
  }
  if (unidades <= 0.000001) { unidades = Math.max(0, unidades); costo = unidades > 0 ? costo : 0; }
  return {
    unidades: r2(unidades), costo: r2(costo), valorHoy: r2(unidades * (Number(tcHoy) || 0)),
    noRealizada: r2(unidades * (Number(tcHoy) || 0) - costo), realizadaAnio: r2(realizada),
  };
}

const fmt = new Intl.NumberFormat('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** "US$1,234.50", "€10.00" o "$1,234.50". */
export function enMoneda(n, moneda = 'MXN') {
  const v = Number(n) || 0;
  return `${v < 0 ? '-' : ''}${(MONEDAS[moneda] ?? MONEDAS.MXN).simbolo}${fmt.format(Math.abs(v))}`;
}
