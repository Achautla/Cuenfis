// Entrega 1 del plan de módulos: migraciones, funciones opcionales, cuadrar saldo,
// meses sin intereses y más periodos en recurrentes. Resultados calculados a mano.
import { describe, it, expect } from 'vitest';
import { calcular } from '../src/core/motor.js';
import { estadoTarjeta, comprasMsi } from '../src/core/deudas.js';
import { ocurrencias, pendientesRecurrentes, proximaOcurrencia, vecesAlMes } from '../src/core/agenda.js';
import { cuadrarSaldo, estadoVacio, problemaRespaldo } from '../src/data/acciones.js';
import { migrar, ESQUEMA } from '../src/data/migraciones.js';
import { moduloActivo } from '../src/core/modulos.js';

const perfil = { regimenes: [{ reg: 'sueldos', desde: '2026-01-01' }] };

describe('Migraciones de datos', () => {
  it('datos viejos (versión 1) reciben la sección de funciones opcionales, apagadas', () => {
    const viejo = { version: 1, perfil, cuentas: [], movimientos: [{ id: 'a' }] };
    const nuevo = migrar(viejo);
    expect(nuevo.version).toBe(ESQUEMA);
    expect(nuevo.modulos).toEqual({});
    expect(nuevo.movimientos).toEqual(viejo.movimientos);
  });
  it('sin número de versión se trata como versión 1', () => expect(migrar({ perfil }).modulos).toEqual({}));
  it('respeta los módulos que ya traía', () => expect(migrar({ version: 1, modulos: { msi: true } }).modulos).toEqual({ msi: true }));
  it('no toca datos de una versión más nueva', () => { const e = { version: ESQUEMA + 3, x: 1 }; expect(migrar(e)).toBe(e); });
  it('el estado vacío ya nace en la versión actual', () => { expect(estadoVacio().version).toBe(ESQUEMA); expect(estadoVacio().modulos).toEqual({}); });
  it('un respaldo con módulos dañados se rechaza', () => expect(problemaRespaldo({ perfil, movimientos: [], modulos: [] })).toMatch(/modulos/));
  it('las funciones opcionales empiezan apagadas', () => { expect(moduloActivo(estadoVacio(), 'msi')).toBe(false); expect(moduloActivo({ modulos: { msi: true } }, 'msi')).toBe(true); });
});

describe('Cuadrar saldo con el banco', () => {
  const base = { ...estadoVacio(), perfil, cuentas: [
    { id: 'deb', tipo: 'debito', saldoInicial: 1000 },
    { id: 'tdc', tipo: 'credito', saldoInicial: 0 }], movimientos: [
    { id: 'g', tipo: 'salida', categoria: 'comida', fecha: '2026-03-05', monto: 200, cuenta: 'deb', formaPago: 'tarjeta' },
    { id: 's', tipo: 'entrada', categoria: 'sueldo', fecha: '2026-03-15', monto: 5000, cuenta: 'deb', formaPago: 'transferencia' }] };

  it('si el banco tiene más, registra una entrada por la diferencia y el saldo cuadra', () => {
    // App: 1000 − 200 + 5000 = 5800. Banco: 5850 → +50
    const e = cuadrarSaldo(base, { cuenta: 'deb', saldoReal: 5850, saldoApp: 5800, fecha: '2026-03-20', esDeuda: false });
    const aj = e.movimientos.at(-1);
    expect([aj.tipo, aj.monto, aj.categoria]).toEqual(['entrada', 50, 'ajuste_saldo']);
    expect(calcular(e, '2026-03-20').cuentas.find((c) => c.id === 'deb').saldo).toBe(5850);
  });
  it('si el banco tiene menos, registra una salida', () => {
    const e = cuadrarSaldo(base, { cuenta: 'deb', saldoReal: 5750.5, saldoApp: 5800, fecha: '2026-03-20', esDeuda: false });
    expect([e.movimientos.at(-1).tipo, e.movimientos.at(-1).monto]).toEqual(['salida', 49.5]);
  });
  it('en una tarjeta, deber más es una salida y deber menos una entrada', () => {
    const mas = cuadrarSaldo(base, { cuenta: 'tdc', saldoReal: 300, saldoApp: 0, fecha: '2026-03-20', esDeuda: true });
    expect(mas.movimientos.at(-1).tipo).toBe('salida');
    expect(calcular(mas, '2026-03-20').cuentas.find((c) => c.id === 'tdc').saldo).toBe(300);
    expect(cuadrarSaldo(mas, { cuenta: 'tdc', saldoReal: 100, saldoApp: 300, fecha: '2026-03-21', esDeuda: true }).movimientos.at(-1).tipo).toBe('entrada');
  });
  it('sin diferencia no registra nada', () => expect(cuadrarSaldo(base, { cuenta: 'deb', saldoReal: 5800, saldoApp: 5800, fecha: '2026-03-20' })).toBe(base));
  it('no es gasto, ingreso, ahorro ni impuesto', () => {
    const conAjustes = cuadrarSaldo(cuadrarSaldo(base, { cuenta: 'deb', saldoReal: 6000, saldoApp: 5800, fecha: '2026-03-20' }),
      { cuenta: 'deb', saldoReal: 5900, saldoApp: 6000, fecha: '2026-03-25' });
    const a = calcular(base, '2026-03-31').periodo('2026-03-01', '2026-03-31');
    const b = calcular(conAjustes, '2026-03-31').periodo('2026-03-01', '2026-03-31');
    for (const k of ['entradas', 'salidas', 'propios', 'gastos', 'ahorro', 'delSat']) expect(b[k]).toBe(a[k]);
    expect(b.porCategoria).toEqual(a.porCategoria);
    expect(calcular(conAjustes, '2026-03-31').anual(2026).isrAnual).toBe(calcular(base, '2026-03-31').anual(2026).isrAnual);
  });
  it('un ajuste que baja la deuda de la tarjeta no cuenta como pago del corte', () => {
    const e = { ...base, cuentas: [base.cuentas[0], { id: 'tdc', tipo: 'credito', saldoInicial: 0, diaCorte: 10, limite: 10000 }],
      movimientos: [{ id: 'c', tipo: 'salida', categoria: 'comida', fecha: '2026-03-05', monto: 1000, cuenta: 'tdc', formaPago: 'tarjeta' }] };
    const conAj = cuadrarSaldo(e, { cuenta: 'tdc', saldoReal: 900, saldoApp: 1000, fecha: '2026-03-15', esDeuda: true });
    const f = calcular(conAj, '2026-03-20');
    expect(estadoTarjeta(f, f.cuentas.find((c) => c.id === 'tdc')).pagosDespues).toBe(0);
  });
});

describe('Compras a meses sin intereses', () => {
  const tdc = { id: 'tdc', tipo: 'credito', saldoInicial: 0, limite: 50000, diaCorte: 10, diaPago: 30, tasaAnual: 0.48 };
  const estado = (modulos) => ({ ...estadoVacio(), perfil, modulos, cuentas: [{ id: 'deb', tipo: 'debito', saldoInicial: 50000 }, tdc], movimientos: [
    { id: 'tv', tipo: 'salida', categoria: 'otro_gasto', fecha: '2026-01-20', monto: 12000, cuenta: 'tdc', formaPago: 'tarjeta', msi: 6, nota: 'Televisión' },
    { id: 'super', tipo: 'salida', categoria: 'comida', fecha: '2026-03-02', monto: 1500, cuenta: 'tdc', formaPago: 'tarjeta' },
    { id: 'p1', tipo: 'transferencia', fecha: '2026-02-25', monto: 2000, cuenta: 'deb', cuentaDestino: 'tdc' }] });

  // Cortes: 10-feb (1.ª mensualidad), 10-mar (2.ª). Al 20-mar: saldo al corte 12000 + 1500 − 2000 = 11500.
  // Faltan 4 mensualidades de 2000 = 8000 que no vencen: pago para no generar intereses = 11500 − 8000 = 3500
  // (2.ª mensualidad 2000 + súper 1500).
  it('con la función activa, el pago del corte suma solo la mensualidad', () => {
    const f = calcular(estado({ msi: true }), '2026-03-20');
    const t = estadoTarjeta(f, f.cuentas.find((c) => c.id === 'tdc'));
    expect(t.saldoTotalCorte).toBe(11500);
    expect(t.msi.pendienteAlCorte).toBe(8000);
    expect(t.saldoCorte).toBe(3500);
    expect(t.pagoSinIntereses).toBe(3500);
    expect(t.msi.compras).toEqual([{ id: 'tv', fecha: '2026-01-20', nota: 'Televisión', monto: 12000, meses: 6, mensualidad: 2000, facturadas: 2, restante: 8000 }]);
  });
  it('la deuda total no cambia: la compra completa sigue en lo que debes', () => {
    const f = calcular(estado({ msi: true }), '2026-03-20');
    expect(f.cuentas.find((c) => c.id === 'tdc').saldo).toBe(11500);
    expect(f.balance.deudas).toBe(calcular(estado({}), '2026-03-20').balance.deudas);
  });
  it('con la función apagada, todo se calcula como antes', () => {
    const f = calcular(estado({}), '2026-03-20');
    const t = estadoTarjeta(f, f.cuentas.find((c) => c.id === 'tdc'));
    expect(t.saldoCorte).toBe(11500);
    expect(t.msi).toBeUndefined();
  });
  it('una compra hecha el día de corte entra en ese corte', () => {
    const e = estado({ msi: true });
    e.movimientos = [{ id: 'x', tipo: 'salida', categoria: 'otro_gasto', fecha: '2026-03-10', monto: 3000, cuenta: 'tdc', msi: 3 }];
    const f = calcular(e, '2026-03-12');
    expect(comprasMsi(f, tdc, '2026-03-10')).toMatchObject({ pendienteAlCorte: 2000, mensualidadesCorte: 1000 });
  });
  it('una compra después del corte aún no cobra mensualidad, pero se lista', () => {
    const e = estado({ msi: true });
    e.movimientos = [{ id: 'x', tipo: 'salida', categoria: 'otro_gasto', fecha: '2026-03-15', monto: 3000, cuenta: 'tdc', msi: 3 }];
    const f = calcular(e, '2026-03-20');
    const t = estadoTarjeta(f, f.cuentas.find((c) => c.id === 'tdc'));
    expect(t.pagoSinIntereses).toBe(0);
    expect(t.msi.porVencer).toBe(3000);
    expect(t.msi.compras[0].facturadas).toBe(0);
  });
  it('al cobrarse la última mensualidad, la compra deja de listarse', () => {
    const f = calcular(estado({ msi: true }), '2026-07-20'); // cortes feb–jul: 6 mensualidades
    const t = estadoTarjeta(f, f.cuentas.find((c) => c.id === 'tdc'));
    expect(t.msi.compras).toEqual([]);
    expect(t.saldoCorte).toBe(t.saldoTotalCorte);
  });
  it('mensualidades con centavos: la última absorbe el redondeo', () => {
    const e = estado({ msi: true });
    e.movimientos = [{ id: 'x', tipo: 'salida', categoria: 'otro_gasto', fecha: '2026-01-05', monto: 1000, cuenta: 'tdc', msi: 3 }];
    const f = calcular(e, '2026-02-12'); // cortes 10-ene y 10-feb: 2 de 3
    expect(comprasMsi(f, tdc, '2026-02-10').compras[0]).toMatchObject({ mensualidad: 333.33, facturadas: 2, restante: 333.34 });
  });
});

describe('Recurrentes con más periodos', () => {
  const rec = (frecuencia, extra = {}) => ({ id: 'r', frecuencia, desde: '2026-01-31', dia: 31, hechas: [], plantilla: { tipo: 'salida', monto: 600 }, ...extra });
  it('cada 2 meses, el mismo día (o el último si el mes es corto)', () => expect(ocurrencias(rec('bimestral'), '2026-01-01', '2026-12-31')).toEqual(['2026-01-31', '2026-03-31', '2026-05-31', '2026-07-31', '2026-09-30', '2026-11-30']));
  it('cada 3 meses', () => expect(ocurrencias(rec('trimestral'), '2026-01-01', '2026-12-31')).toEqual(['2026-01-31', '2026-04-30', '2026-07-31', '2026-10-31']));
  it('cada 6 meses', () => expect(ocurrencias(rec('semestral'), '2026-01-01', '2027-12-31')).toEqual(['2026-01-31', '2026-07-31', '2027-01-31', '2027-07-31']));
  it('cada año', () => expect(ocurrencias(rec('anual', { desde: '2024-02-29', dia: 29 }), '2024-01-01', '2027-12-31')).toEqual(['2024-02-29', '2025-02-28', '2026-02-28', '2027-02-28']));
  it('personalizado cada 10 días', () => expect(ocurrencias(rec('personalizada', { cada: 10, unidad: 'dias', desde: '2026-03-01' }), '2026-03-01', '2026-03-31')).toEqual(['2026-03-01', '2026-03-11', '2026-03-21', '2026-03-31']));
  it('personalizado cada 2 semanas, consultado meses después', () => expect(ocurrencias(rec('personalizada', { cada: 2, unidad: 'semanas', desde: '2026-01-02' }), '2026-06-01', '2026-06-30')).toEqual(['2026-06-05', '2026-06-19']));
  it('personalizado cada 4 meses', () => expect(ocurrencias(rec('personalizada', { cada: 4, unidad: 'meses', desde: '2026-01-15', dia: 15 }), '2026-01-01', '2026-12-31')).toEqual(['2026-01-15', '2026-05-15', '2026-09-15']));
  it('solo pide confirmar las fechas que ya tocaron', () => {
    const e = { recurrentes: [rec('trimestral', { hechas: ['2026-01-31'] })] };
    expect(pendientesRecurrentes(e, '2026-08-01').map((p) => p.fecha)).toEqual(['2026-04-30', '2026-07-31']);
  });
  it('la próxima fecha de un anual aparece aunque falten meses', () => expect(proximaOcurrencia(rec('anual', { desde: '2026-02-10', dia: 10 }), '2026-03-01')).toBe('2027-02-10'));
  it('equivalente al mes para los totales fijos', () => {
    expect(vecesAlMes(rec('mensual'))).toBe(1);
    expect(vecesAlMes(rec('quincenal'))).toBe(2);
    expect(vecesAlMes(rec('semanal'))).toBe(52 / 12);
    expect(vecesAlMes(rec('semestral'))).toBeCloseTo(1 / 6);
    expect(vecesAlMes(rec('anual'))).toBeCloseTo(1 / 12);
  });
  it('los mensuales, quincenales y semanales siguen igual', () => {
    expect(ocurrencias(rec('mensual'), '2026-01-01', '2026-04-30')).toEqual(['2026-01-31', '2026-02-28', '2026-03-31', '2026-04-30']);
    expect(ocurrencias(rec('quincenal', { desde: '2026-02-01' }), '2026-02-01', '2026-02-28')).toEqual(['2026-02-15', '2026-02-28']);
    expect(ocurrencias(rec('semanal', { desde: '2026-03-02' }), '2026-03-01', '2026-03-20')).toEqual(['2026-03-02', '2026-03-09', '2026-03-16']);
  });
});
