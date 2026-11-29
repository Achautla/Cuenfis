// Revisión entre módulos: recurrentes con gastos compartidos y dólares, saldos con partes de más,
// respaldos con las secciones nuevas y el tipo de cambio de lo que no captura el formulario.
import { describe, it, expect, beforeEach } from 'vitest';
import { agregarMovimiento, confirmarRecurrente, guardarRecurrente, problemaRespaldo, cuadrarSaldo, estadoVacio } from '../src/data/acciones.js';
import { saldos, partesDeOtros } from '../src/core/compartidos.js';
import { calcular } from '../src/core/motor.js';
import { fijarTiposHoy } from '../src/core/monedas.js';

const usd = { id: 'usd', nombre: 'Wise USD', tipo: 'debito', moneda: 'USD', tipoCambio: 17, saldoInicial: 0 };
const base = () => ({ ...estadoVacio(), perfil: { regimenes: [] }, personas: [{ id: 'ana', nombre: 'Ana' }], cuentas: [...estadoVacio().cuentas, usd] });

beforeEach(() => fijarTiposHoy({ USD: { valor: 18, fecha: '2026-11-27' } }));

describe('Movimientos que no pasan por el formulario', () => {
  it('en una cuenta en dólares guardan el tipo de cambio de hoy, no el del saldo inicial', () => {
    const e = agregarMovimiento(base(), { tipo: 'salida', categoria: 'comida', fecha: '2026-11-28', monto: 10, cuenta: 'usd' });
    expect(e.movimientos[0].tipoCambio).toBe(18);
    expect(calcular(e, '2026-11-28').movs[0].monto).toBe(180);
  });
  it('respetan el tipo de cambio que traen y no tocan las cuentas en pesos', () => {
    let e = agregarMovimiento(base(), { tipo: 'salida', categoria: 'comida', fecha: '2026-11-28', monto: 10, cuenta: 'usd', tipoCambio: 19 });
    e = agregarMovimiento(e, { tipo: 'salida', categoria: 'comida', fecha: '2026-11-28', monto: 10, cuenta: 'debito' });
    expect(e.movimientos.map((m) => m.tipoCambio)).toEqual([19, undefined]);
  });
  it('cuadrar el saldo de una cuenta en dólares lleva el tipo de cambio de hoy', () => {
    const e = cuadrarSaldo(base(), { cuenta: 'usd', saldoReal: 105, saldoApp: 100, fecha: '2026-11-28', esDeuda: false });
    expect(e.movimientos[0]).toMatchObject({ monto: 5, tipoCambio: 18 });
  });
});

describe('Recurrentes', () => {
  const rec = { id: 'r', nombre: 'Renta', frecuencia: 'mensual', dia: 1, desde: '2026-10-01', hechas: [],
    plantilla: { tipo: 'salida', categoria: 'vivienda', monto: 1000, cuenta: 'debito', compartido: [{ persona: 'ana', monto: 500 }] } };
  it('con otro monto, la parte de cada quien guarda su proporción', () => {
    const e = confirmarRecurrente(guardarRecurrente(base(), rec), 'r', '2026-11-01', 1200);
    expect(e.movimientos[0].compartido).toEqual([{ persona: 'ana', monto: 600 }]);
    expect(saldos(e)[0].saldo).toBe(600);
  });
  it('no arrastra el tipo de cambio ni lo que llegó de la primera vez', () => {
    const r = { ...rec, plantilla: { tipo: 'salida', categoria: 'ocio', monto: 10, cuenta: 'usd', tipoCambio: 16, montoDestino: 3 } };
    const e = confirmarRecurrente(guardarRecurrente(base(), r), 'r', '2026-11-01');
    expect(e.movimientos[0].tipoCambio).toBe(18);
    expect(e.movimientos[0].montoDestino).toBeUndefined();
  });
});

describe('Gastos compartidos', () => {
  it('si las partes suman más que el gasto, el saldo no pasa del gasto (igual que el motor)', () => {
    const m = { id: 'g', tipo: 'salida', categoria: 'comida', fecha: '2026-11-02', monto: 100, cuenta: 'debito', compartido: [{ persona: 'ana', monto: 150 }] };
    const e = { ...base(), movimientos: [m] };
    expect(partesDeOtros(m)).toBe(100);
    expect(saldos(e)[0].saldo).toBe(100);
  });
});

describe('Respaldos', () => {
  const ok = { perfil: {}, movimientos: [] };
  it('revisan las secciones nuevas', () => {
    expect(problemaRespaldo({ ...ok, personas: [], anotaciones: [], boveda: [] })).toBeNull();
    expect(problemaRespaldo({ ...ok, personas: {} })).toMatch(/personas/);
    expect(problemaRespaldo({ ...ok, boveda: 'x' })).toMatch(/boveda/);
    expect(problemaRespaldo({ ...ok, anotaciones: [{ persona: 'ana', monto: 5, fecha: 'ayer' }] })).toMatch(/anotación 1/);
  });
});
