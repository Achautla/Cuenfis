// Prueba de regresión de cifras: calcula todo con los datos de ejemplo en fechas fijas y lo compara
// con la "foto" guardada en tests/__snapshots__. Si un cambio mueve cualquier cifra (saldos, impuestos,
// tarjetas, recurrentes, anual), esta prueba falla y obliga a revisar si el cambio era intencional.
// Para aceptar un cambio intencional: npx vitest run tests/regresion.test.js -u (y explicarlo en el PR).
import { describe, it, expect } from 'vitest';
import { datosDemo } from '../src/data/demo.js';
import { calcular, colchon } from '../src/core/motor.js';
import { estadoTarjeta, estadoPrestamo } from '../src/core/deudas.js';
import { pendientesRecurrentes, proximaOcurrencia, progresoMeta, resumenClientes } from '../src/core/agenda.js';
import { recordatorios } from '../src/core/recordatorios.js';
import { estadoPresupuestos } from '../src/core/presupuestos.js';

const FECHAS = ['2026-03-20', '2026-08-14', '2026-12-31'];

function resumen(hoy) {
  const estado = datosDemo(hoy);
  const foto = calcular(estado, hoy);
  const y = +hoy.slice(0, 4);
  const per = foto.periodo(`${y}-01-01`, hoy);
  const an = foto.anual(y);
  return {
    balance: foto.balance,
    cuentas: foto.cuentas.map((c) => [c.id, c.saldo]),
    meses: Object.values(foto.meses).map((m) => [m.clave, m.total, m.tasa, m.isrDet, m.isrRet, m.isrCargo, m.ivaTrasladado, m.ivaRet, m.ivaAcred, m.ivaCargo, m.favorSiguiente, m.totalPagar, m.estado]),
    movs: foto.movs.map((m) => [m.categoria ?? m.tipo, m.fecha, m.monto, m.propio, m.delSat, m.gastoReal, m.retenido]),
    periodo: { entradas: per.entradas, salidas: per.salidas, propios: per.propios, gastos: per.gastos, ahorro: per.ahorro, delSat: per.delSat, porCategoria: per.porCategoria },
    anual: { base: an.base, isrAnual: an.isrAnual, diferencia: an.diferencia, deducciones: an.deducciones.total, sueldos: an.sueldos, resico: an.resico, otros: an.otrosIngresos },
    tarjetas: foto.cuentas.filter((c) => c.tipo === 'credito').map((c) => estadoTarjeta(foto, c)),
    prestamos: foto.cuentas.filter((c) => c.tipo === 'prestamo').map((c) => estadoPrestamo(c)),
    recurrentes: { pendientes: pendientesRecurrentes(estado, hoy).map((p) => [p.rec.id, p.fecha]), proximas: (estado.recurrentes ?? []).map((r) => [r.id, proximaOcurrencia(r, hoy)]) },
    metas: (estado.metas ?? []).map((m) => progresoMeta(m, foto)),
    clientes: resumenClientes(estado, hoy),
    presupuestos: estadoPresupuestos(foto, estado.presupuestos ?? {}, hoy.slice(0, 7)),
    colchon: colchon(foto),
    avisos: foto.avisos.map((a) => a.texto),
    recordatorios: recordatorios(estado, foto, hoy).map((r) => [r.nivel, r.texto ?? r.titulo]),
  };
}

describe('Regresión de cifras con los datos de ejemplo', () => {
  for (const hoy of FECHAS) it(`todas las cifras al ${hoy} siguen iguales`, () => expect(resumen(hoy)).toMatchSnapshot());
});
