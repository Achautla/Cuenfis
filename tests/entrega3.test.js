// Entrega 3 del plan de módulos: calendario, patrimonio, plan para salir de deudas, cierre de año,
// aviso de respaldo y UMA en pesos. Resultados calculados a mano.
import { describe, it, expect } from 'vitest';
import { calcular } from '../src/core/motor.js';
import { recordatorios } from '../src/core/recordatorios.js';
import { estadoVacio } from '../src/data/acciones.js';
import { calendarioMes, semanasDelMes, rangoClave } from '../src/core/calendario.js';
import { patrimonioMensual } from '../src/core/patrimonio.js';
import { deudasDelPlan, simular, compararEstrategias } from '../src/core/salir-deudas.js';
import { cierreAnio } from '../src/core/cierre.js';
import { limitePagoDeCorte, estadoTarjeta } from '../src/core/deudas.js';
import { conUma, fechaLimiteMensual } from '../src/core/fiscal.js';

const sueldos = { regimenes: [{ reg: 'sueldos', desde: '2026-01-01' }] };
const est = (extra) => ({ ...estadoVacio(), perfil: sueldos, ...extra });

describe('Fecha límite de pago de la tarjeta', () => {
  it('el día de pago siguiente al corte, o 20 días después si no hay día', () => {
    expect(limitePagoDeCorte({ diaPago: 5 }, '2026-03-20')).toBe('2026-04-05');
    expect(limitePagoDeCorte({ diaPago: 28 }, '2026-03-20')).toBe('2026-03-28');
    expect(limitePagoDeCorte({}, '2026-03-20')).toBe('2026-04-09');
  });
});

describe('Calendario', () => {
  const e = est({
    cuentas: [{ id: 'deb', nombre: 'Débito', tipo: 'debito', saldoInicial: 5000 },
      { id: 'tdc', nombre: 'Oro', tipo: 'credito', saldoInicial: 0, diaCorte: 10, diaPago: 30 }],
    movimientos: [
      { id: 'a', tipo: 'salida', categoria: 'comida', fecha: '2026-03-04', monto: 300, cuenta: 'tdc', formaPago: 'tarjeta' },
      { id: 'b', tipo: 'salida', categoria: 'comida', fecha: '2026-03-04', monto: 200, cuenta: 'deb', formaPago: 'tarjeta' },
      { id: 'c', tipo: 'entrada', categoria: 'sueldo', fecha: '2026-03-15', monto: 9000, cuenta: 'deb', formaPago: 'transferencia' },
      { id: 't', tipo: 'transferencia', fecha: '2026-03-15', monto: 1000, cuenta: 'deb', cuentaDestino: 'tdc' }],
    recurrentes: [{ id: 'r', nombre: 'Renta', frecuencia: 'mensual', dia: 5, desde: '2026-01-05', hechas: ['2026-03-05'], plantilla: { tipo: 'salida', monto: 7000 } }],
    metas: [{ id: 'm', nombre: 'Viaje', objetivo: 10000, fecha: '2026-03-31' }],
  });
  const foto = calcular(e, '2026-03-20');
  const cal = calendarioMes(e, foto, '2026-03');
  const de = (tipo) => cal.eventos.filter((x) => x.tipo === tipo).map((x) => x.fecha);

  it('junta corte, fecha de pago, recurrentes y metas del mes', () => {
    expect(de('corte')).toEqual(['2026-03-10']);
    expect(de('pago')).toEqual(['2026-03-30']); // el pago del corte de febrero cae el 28 de febrero
    expect(de('recurrente-salida')).toEqual(['2026-03-05']);
    expect(cal.eventos.find((x) => x.tipo === 'recurrente-salida').hecho).toBe(true);
    expect(de('meta')).toEqual(['2026-03-31']);
  });
  it('el pago del corte actual lleva el monto para no generar intereses', () => {
    const pago = cal.eventos.find((x) => x.tipo === 'pago');
    expect(pago.monto).toBe(estadoTarjeta(foto, foto.cuentas.find((c) => c.id === 'tdc')).pagoSinIntereses);
  });
  it('suma lo que entró y salió por día, sin transferencias', () => {
    expect(cal.dias['2026-03-04']).toEqual({ entradas: 0, salidas: 500, n: 2 });
    expect(cal.dias['2026-03-15']).toEqual({ entradas: 9000, salidas: 0, n: 1 });
  });
  it('a quien está en RESICO le marca la declaración del mes anterior', () => {
    const r = { ...e, perfil: { regimenes: [{ reg: 'resico', desde: '2026-01-01' }] } };
    const c = calendarioMes(r, calcular(r, '2026-03-20'), '2026-03');
    expect(c.eventos.filter((x) => x.tipo === 'declaracion').map((x) => x.fecha)).toEqual([fechaLimiteMensual('2026-02')]);
    expect(cal.eventos.some((x) => x.tipo === 'declaracion')).toBe(false);
  });
  it('cuadrícula de lunes a domingo', () => {
    const s = semanasDelMes('2026-03'); // el 1 de marzo de 2026 es domingo
    expect(s[0]).toEqual([null, null, null, null, null, null, '2026-03-01']);
    expect(s.flat().filter(Boolean)).toHaveLength(31);
    expect(rangoClave('2026-02')).toEqual(['2026-02-01', '2026-02-28']);
  });
});

describe('Patrimonio en el tiempo', () => {
  it('tengo, debo y la diferencia al cierre de cada mes', () => {
    const e = est({ cuentas: [{ id: 'deb', tipo: 'debito', saldoInicial: 1000 }, { id: 'tdc', tipo: 'credito', saldoInicial: 0 }],
      movimientos: [
        { id: 's', tipo: 'entrada', categoria: 'sueldo', fecha: '2026-01-15', monto: 5000, cuenta: 'deb', formaPago: 'transferencia' },
        { id: 'g', tipo: 'salida', categoria: 'comida', fecha: '2026-02-10', monto: 2000, cuenta: 'tdc', formaPago: 'tarjeta' }] });
    const pm = patrimonioMensual(calcular(e, '2026-03-10'));
    expect(pm.meses.map((x) => [x.clave, x.tengo, x.debo, x.neto])).toEqual([
      ['2026-01', 6000, 0, 6000], ['2026-02', 6000, 2000, 4000], ['2026-03', 6000, 2000, 4000]]);
    expect(pm.meses.at(-1).fecha).toBe('2026-03-10');
    expect([pm.cambioMes, pm.cambioPeriodo, pm.mejoresMeses]).toEqual([0, -2000, 0]);
  });
});

describe('Plan para salir de deudas', () => {
  const sinInteres = [
    { id: 'A', nombre: 'A', saldo: 1000, tasa: 0, tasaMensual: 0, minimo: 100 },
    { id: 'B', nombre: 'B', saldo: 300, tasa: 0, tasaMensual: 0, minimo: 100 }];
  it('lo liberado pasa a la siguiente deuda', () => {
    // Presupuesto 300/mes: B se liquida en el mes 2 y A en el 5 (900→700→400→100→0)
    const r = simular(sinInteres, 100, 'avalancha');
    expect([r.meses, r.intereses, r.pagado]).toEqual([5, 0, 1300]);
    expect(r.orden).toEqual([{ id: 'B', nombre: 'B', mes: 2 }, { id: 'A', nombre: 'A', mes: 5 }]);
  });
  it('solo mínimos: cada una a su ritmo', () => {
    const r = simular(sinInteres, 0, 'minimos');
    expect(r.meses).toBe(10);
    expect(r.orden.map((o) => o.mes)).toEqual([3, 10]);
  });
  it('avalancha paga menos intereses; bola de nieve liquida primero la chica', () => {
    const ds = [
      { id: 'cara', nombre: 'Cara', saldo: 5000, tasa: 0.6, tasaMensual: 0.05, minimo: 300 },
      { id: 'chica', nombre: 'Chica', saldo: 1000, tasa: 0.12, tasaMensual: 0.01, minimo: 100 }];
    const av = simular(ds, 300, 'avalancha'), bn = simular(ds, 300, 'bolaNieve');
    expect(av.intereses).toBeLessThan(bn.intereses);
    expect(bn.orden[0].id).toBe('chica');
    expect(av.orden[0].id).toBe('cara');
  });
  it('si el pago no cubre los intereses, no se termina nunca', () => {
    const r = simular([{ id: 'p', nombre: 'P', saldo: 10000, tasa: 0.24, tasaMensual: 0.02, minimo: 150 }], 0, 'minimos');
    expect(r.nunca).toBe(true);
    expect(r.meses).toBeNull();
  });
  it('toma las deudas de la foto; sin tasa o sin pago quedan fuera', () => {
    const e = est({ cuentas: [
      { id: 'deb', tipo: 'debito', saldoInicial: 0 },
      { id: 'tdc', nombre: 'Tarjeta', tipo: 'credito', saldoInicial: 10000, limite: 40000, tasaAnual: 0.48 },
      { id: 'tdc2', nombre: 'Sin tasa', tipo: 'credito', saldoInicial: 2000 },
      { id: 'pre', nombre: 'Préstamo', tipo: 'prestamo', saldoInicial: 20000, tasaAnual: 0.18, pagoMensual: 1000 }] });
    const foto = calcular(e, '2026-03-01');
    const { deudas, faltanDatos } = deudasDelPlan(foto);
    // Mínimo de tarjeta: el mayor entre 1.5% del saldo (150) y 1.25% del límite (500)
    expect(deudas.map((d) => [d.id, d.minimo])).toEqual([['tdc', 500], ['pre', 1000]]);
    expect(deudas[0].tasaMensual).toBeCloseTo(0.48 / 12 * 1.16, 10);
    expect(faltanDatos.map((d) => d.id)).toEqual(['tdc2']);
    const c = compararEstrategias(foto, 500);
    expect(c.mejor).toBe('avalancha');
    expect(c.ahorroContraMinimos).toBeGreaterThan(0);
  });
});

describe('Cierre de año', () => {
  const movs = [];
  for (let m = 1; m <= 10; m++) movs.push({ id: `s${m}`, tipo: 'entrada', categoria: 'sueldo', fecha: `2026-${String(m).padStart(2, '0')}-28`, monto: 26000, sueldoBruto: 30000, isrRetenidoNomina: 4000, cuenta: 'deb', formaPago: 'transferencia' });
  movs.push({ id: 'med', tipo: 'salida', categoria: 'salud', fecha: '2026-05-10', monto: 5000, cfdi: true, formaPago: 'tarjeta', cuenta: 'deb' });
  movs.push({ id: 'med2', tipo: 'salida', categoria: 'salud', fecha: '2026-06-10', monto: 800, formaPago: 'tarjeta', cuenta: 'deb' });
  const e = est({ cuentas: [{ id: 'deb', tipo: 'debito', saldoInicial: 0 }], movimientos: movs, modulos: { cierre: true } });

  it('cuánto falta para los topes y cuánto ahorraría de ISR', () => {
    const ci = cierreAnio(calcular(e, '2026-11-15'), 2026);
    // Ingresos 300,000: tope general = 15% = 45,000 (menor que 5 UMA); retiro = 10% = 30,000
    expect(ci.deducciones).toEqual({ usado: 5000, limite: 45000, falta: 40000 });
    expect(ci.retiro).toEqual({ usado: 0, limite: 30000, falta: 30000 });
    expect(ci.ahorroMax).toBeGreaterThan(0);
    expect(ci.diasRestantes).toBe(46);
    expect(ci.pendientes.deducciones).toEqual({ n: 1, monto: 800 });
  });
  it('avisa en noviembre y diciembre solo con la función encendida', () => {
    expect(recordatorios(e, calcular(e, '2026-11-15')).some((r) => r.id === 'cierre-2026-11')).toBe(true);
    expect(recordatorios(e, calcular(e, '2026-10-15')).some((r) => r.id.startsWith('cierre-'))).toBe(false);
    const off = { ...e, modulos: {} };
    expect(recordatorios(off, calcular(off, '2026-11-15')).some((r) => r.id.startsWith('cierre-'))).toBe(false);
  });
});

describe('Aviso de respaldo', () => {
  const base = est({ cuentas: [{ id: 'deb', tipo: 'debito', saldoInicial: 0 }],
    movimientos: [{ id: 'g', tipo: 'salida', categoria: 'comida', fecha: '2026-03-01', monto: 10, cuenta: 'deb', formaPago: 'tarjeta' }] });
  const tiene = (e, opciones) => recordatorios(e, calcular(e, '2026-03-20'), '2026-03-20', opciones).some((r) => r.id.startsWith('respaldo-'));
  it('sin nube y sin respaldo, avisa', () => expect(tiene(base, { sinNube: true })).toBe(true));
  it('con sesión en la nube no avisa', () => expect(tiene(base, { sinNube: false })).toBe(false));
  it('con respaldo de hace menos de 30 días no avisa; de más, sí', () => {
    expect(tiene({ ...base, preferencias: { respaldo: { ultimo: '2026-03-01' } } }, { sinNube: true })).toBe(false);
    expect(tiene({ ...base, preferencias: { respaldo: { ultimo: '2026-02-10' } } }, { sinNube: true })).toBe(true);
  });
  it('se puede apagar', () => expect(tiene({ ...base, preferencias: { respaldo: { aviso: false } } }, { sinNube: true })).toBe(false));
  it('sin movimientos no avisa', () => expect(tiene({ ...base, movimientos: [] }, { sinNube: true })).toBe(false));
});

describe('UMA en pesos en las notas', () => {
  it('3 UMA anuales salen de los parámetros del año', () => {
    // 117.31 × 365 × 3 = 128,454.45
    expect(conUma('Hasta 3 UMA ({uma3}).', 2026)).toBe('Hasta 3 UMA ($128,454 en 2026 con la UMA de $117.31 diarios).');
    expect(conUma('Sin marcas', 2026)).toBe('Sin marcas');
  });
});
