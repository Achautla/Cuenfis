// Tarjetas de crédito y préstamos: corte, pago para no generar intereses, pago mínimo e interés estimado.
import { enCuenta } from './motor.js';
import { r2 } from './fiscal.js';
import { moduloActivo } from './modulos.js';

const IVA_INTERESES = 0.16;           // los intereses de tarjeta causan IVA
const MINIMO_SALDO = 0.015;           // regla de Banxico: 1.5% del saldo...
const MINIMO_LIMITE = 0.0125;         // ...o 1.25% del límite, lo que sea mayor

const pad = (n) => String(n).padStart(2, '0');
const finDeMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate(); // m: 1-12
const fechaDia = (y, m, d) => { while (m < 1) { m += 12; y -= 1; } while (m > 12) { m -= 12; y += 1; } return `${y}-${pad(m)}-${pad(Math.min(d, finDeMes(y, m)))}`; };
const masDias = (iso, n) => new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);

/** Deuda (o saldo) de una cuenta al cierre de `fecha`, con la misma regla de signos del motor. */
/** Saldo de la cuenta en su propia moneda al cierre de `fecha`. */
export function saldoAlMoneda(foto, cuenta, fecha) {
  const k = cuenta.esDeuda ? -1 : 1;
  let s = Number(cuenta.saldoInicial) || 0;
  for (const m of foto.movs) {
    if (m.fecha > fecha) break;
    s += k * enCuenta(m, cuenta.id);
  }
  return r2(s);
}
export function saldoAl(foto, cuenta, fecha) {
  const s = saldoAlMoneda(foto, cuenta, fecha);
  // Cuenta en otra moneda: se valúa en pesos con el tipo de cambio de hoy (no hay histórico diario)
  return cuenta.moneda && cuenta.moneda !== 'MXN' ? r2(s * (cuenta.tipoCambioHoy || 0)) : s;
}

/** Número de cortes de la tarjeta desde el primero que incluye `fecha` hasta `corte` (inclusive). */
function cortesDesde(fecha, diaCorte, corte) {
  const [y, m] = fecha.split('-').map(Number);
  let primero = fechaDia(y, m, diaCorte);
  if (primero < fecha) primero = fechaDia(y, m + 1, diaCorte);
  if (primero > corte) return 0;
  const [py, pm] = primero.split('-').map(Number), [cy, cm] = corte.split('-').map(Number);
  return (cy - py) * 12 + (cm - pm) + 1;
}

/**
 * Compras a meses sin intereses de una tarjeta. Cada corte cobra una mensualidad; lo que aún no vence
 * es deuda, pero no entra al pago para no generar intereses.
 * @returns {{compras: object[], pendienteAlCorte: number, porVencer: number, mensualidadesCorte: number}}
 */
export function comprasMsi(foto, cuenta, ultimoCorte) {
  const compras = [];
  let pendienteAlCorte = 0, porVencer = 0, mensualidadesCorte = 0;
  for (const m of foto.movs) {
    const n = Math.floor(Number(m.msi));
    if (m.cuenta !== cuenta.id || m.tipo !== 'salida' || !(n > 1)) continue;
    const mensualidad = r2(m.monto / n);
    const facturadas = Math.min(n, cortesDesde(m.fecha, cuenta.diaCorte, ultimoCorte));
    if (facturadas >= n) continue; // ya se cobraron todas: queda como una compra normal
    const restante = r2(m.monto - mensualidad * facturadas);
    if (m.fecha <= ultimoCorte) { pendienteAlCorte = r2(pendienteAlCorte + restante); mensualidadesCorte = r2(mensualidadesCorte + mensualidad); }
    porVencer = r2(porVencer + restante);
    compras.push({ id: m.id, fecha: m.fecha, nota: m.nota || m.contraparte || '', monto: m.monto, meses: n, mensualidad, facturadas, restante });
  }
  return { compras, pendienteAlCorte, porVencer, mensualidadesCorte };
}

/** Fecha límite de pago de un corte: el día de pago siguiente al corte (o 20 días después si no se capturó). */
export function limitePagoDeCorte(cuenta, corte) {
  if (!cuenta.diaPago) return masDias(corte, 20);
  const [cy, cm] = corte.split('-').map(Number);
  const f = fechaDia(cy, cm, cuenta.diaPago);
  return f <= corte ? fechaDia(cy, cm + 1, cuenta.diaPago) : f;
}

/** Fecha de corte de la tarjeta en el mes de `y`-`m` (1-12). */
export const corteDelMes = (cuenta, y, m) => fechaDia(y, m, cuenta.diaCorte);

/** Estado de una tarjeta de crédito a la fecha `hoy`. */
export function estadoTarjeta(foto, cuenta, hoy = foto.hoy) {
  const limite = Number(cuenta.limite) || 0;
  const tasa = Number(cuenta.tasaAnual) || 0;
  const saldo = cuenta.saldo;
  const base = { saldo, limite, disponible: limite ? r2(limite - saldo) : null, uso: limite ? saldo / limite : null, configurada: false };
  if (!cuenta.diaCorte) return base;

  const [y, m, d] = hoy.split('-').map(Number);
  const corteEsteMes = fechaDia(y, m, cuenta.diaCorte);
  const ultimoCorte = corteEsteMes <= hoy ? corteEsteMes : fechaDia(y, m - 1, cuenta.diaCorte);
  const [cy, cm] = ultimoCorte.split('-').map(Number);
  const proximoCorte = fechaDia(cy, cm + 1, cuenta.diaCorte);
  const limitePago = limitePagoDeCorte(cuenta, ultimoCorte);

  const saldoTotalCorte = Math.max(0, saldoAl(foto, cuenta, ultimoCorte));
  // Con "Compras a meses" activa, las mensualidades que aún no vencen no entran al pago del corte
  const msi = moduloActivo(foto, 'msi') ? comprasMsi(foto, cuenta, ultimoCorte) : null;
  const saldoCorte = msi ? r2(Math.max(0, saldoTotalCorte - msi.pendienteAlCorte)) : saldoTotalCorte;
  const pagosDespues = r2(foto.movs.filter((x) => x.fecha > ultimoCorte && x.fecha <= hoy &&
    ((x.tipo === 'transferencia' && x.cuentaDestino === cuenta.id) || (x.tipo === 'entrada' && x.cuenta === cuenta.id && x.categoria !== 'ajuste_saldo')))
    .reduce((s, x) => s + x.monto, 0));
  const minimoTeorico = Math.min(saldoCorte, Math.max(saldoCorte * MINIMO_SALDO, limite * MINIMO_LIMITE));
  const pagoSinIntereses = r2(Math.max(0, saldoCorte - pagosDespues));
  const pagoMinimo = r2(Math.max(0, minimoTeorico - pagosDespues));
  // Si solo pagas el mínimo, el resto genera intereses (más IVA) en el siguiente periodo
  const interesSiMinimo = r2(Math.max(0, saldoCorte - Math.max(minimoTeorico, pagosDespues)) * tasa / 12 * (1 + IVA_INTERESES));
  const diasParaPagar = Math.round((Date.parse(limitePago) - Date.parse(hoy)) / 864e5);
  return { ...base, configurada: true, ultimoCorte, proximoCorte, limitePago, diasParaPagar, saldoCorte, pagosDespues,
    pagoSinIntereses, pagoMinimo, interesSiMinimo, tasa, cubierto: pagoSinIntereses === 0,
    ...(msi ? { msi, saldoTotalCorte } : {}) };
}

/** Préstamo con pagos fijos: meses para liquidar e intereses totales. */
export function estadoPrestamo(cuenta) {
  const P = cuenta.saldo, A = Number(cuenta.pagoMensual) || 0, i = (Number(cuenta.tasaAnual) || 0) / 12;
  if (!(P > 0) || !(A > 0)) return { saldo: P, configurado: false };
  if (i === 0) { const n = Math.ceil(P / A); return { saldo: P, configurado: true, meses: n, interesesTotales: 0, pagoMensual: A }; }
  if (A <= P * i) return { saldo: P, configurado: true, nuncaSeLiquida: true, interesMensual: r2(P * i), pagoMensual: A };
  const n = Math.ceil(-Math.log(1 - (i * P) / A) / Math.log(1 + i));
  // Intereses reales simulando mes a mes (el último pago es menor)
  let s = P, intereses = 0;
  for (let k = 0; k < n && s > 0; k++) { const int = s * i; intereses += int; s = s + int - A; }
  return { saldo: P, configurado: true, meses: n, interesesTotales: r2(intereses), pagoMensual: A };
}

export { fechaDia, masDias };
