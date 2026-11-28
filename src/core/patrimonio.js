// Patrimonio en el tiempo: cuánto tenías, cuánto debías y la diferencia al cierre de cada mes.
// Usa los saldos de las cuentas (la misma regla de signos del motor). Los impuestos por pagar
// solo se conocen al día de hoy, por eso el "Disponible real" se muestra aparte, en el mes actual.
import { saldoAl } from './deudas.js';
import { r2 } from './fiscal.js';

const pad = (n) => String(n).padStart(2, '0');
const finMes = (y, m) => `${y}-${pad(m)}-${pad(new Date(Date.UTC(y, m, 0)).getUTCDate())}`;

/** Últimos `n` meses (hasta el actual), desde el primer mes con movimientos. */
export function patrimonioMensual(foto, n = 12, hoy = foto.hoy) {
  const primero = foto.movs[0]?.fecha?.slice(0, 7) ?? hoy.slice(0, 7);
  let [y, m] = hoy.split('-').map(Number);
  const claves = [];
  for (let i = 0; i < n; i++) {
    const k = `${y}-${pad(m)}`;
    if (k < primero && claves.length) break;
    claves.unshift(k);
    m -= 1; if (m < 1) { m = 12; y -= 1; }
  }
  const meses = claves.map((k) => {
    const [ky, km] = k.split('-').map(Number);
    const fecha = k === hoy.slice(0, 7) ? hoy : finMes(ky, km);
    let tengo = 0, debo = 0;
    for (const c of foto.cuentas) {
      const s = saldoAl(foto, c, fecha);
      if (c.esDeuda) debo += s; else tengo += s;
    }
    tengo = r2(tengo); debo = r2(debo);
    return { clave: k, fecha, tengo, debo, neto: r2(tengo - debo) };
  });
  const ult = meses.at(-1), ant = meses.at(-2), pri = meses[0];
  return {
    meses,
    cambioMes: ant ? r2(ult.neto - ant.neto) : null,
    cambioPeriodo: meses.length > 1 ? r2(ult.neto - pri.neto) : null,
    mejoresMeses: meses.slice(1).filter((x, i) => x.neto > meses[i].neto).length,
  };
}
