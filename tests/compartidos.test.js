// Gastos compartidos: partes, saldos con cada persona y efecto en tus gastos. Cifras a mano.
import { describe, it, expect } from 'vitest';
import { calcular, periodo } from '../src/core/motor.js';
import { estadoVacio } from '../src/data/acciones.js';
import { partesIguales, partesDeOtros, fraccionPropia, saldos, totales, personaEnUso, agregarPersona, quitarPersona, renombrarPersona, anotar, quitarAnotacion } from '../src/core/compartidos.js';

const perfil = { regimenes: [{ reg: 'sueldos', desde: '2026-01-01' }] };
const base = (extra = {}) => ({ ...estadoVacio(), perfil, personas: [{ id: 'ana', nombre: 'Ana' }, { id: 'luis', nombre: 'Luis' }], ...extra });
const cena = { id: 'c1', tipo: 'salida', categoria: 'comida', fecha: '2026-11-10', monto: 900, cuenta: 'debito', formaPago: 'tarjeta',
  compartido: [{ persona: 'ana', monto: 300 }, { persona: 'luis', monto: 300 }] };

describe('Partes', () => {
  it('partes iguales: los centavos que sobran quedan en tu parte', () => {
    expect(partesIguales(100, 2)).toEqual([33.33, 33.33]); // tú: 33.34
    expect(partesIguales(900, 2)).toEqual([300, 300]);
    expect(partesIguales(0, 2)).toEqual([]);
    expect(partesIguales(100, 0)).toEqual([]);
  });
  it('lo que te deben nunca pasa del gasto', () => {
    expect(partesDeOtros(cena)).toBe(600);
    expect(partesDeOtros({ ...cena, compartido: [{ persona: 'ana', monto: 2000 }] })).toBe(900);
    expect(partesDeOtros({ ...cena, tipo: 'entrada' })).toBe(0);
    expect(fraccionPropia(cena)).toBeCloseTo(1 / 3);
  });
});

describe('Efecto en tus números', () => {
  it('solo tu parte cuenta como gasto; el saldo de la cuenta baja completo', () => {
    const e = base({ movimientos: [cena] });
    const foto = calcular(e, '2026-11-28');
    const p = periodo(foto, '2026-11-01', '2026-11-30');
    expect(p.gastos).toBe(300);
    expect(p.porCategoria.comida).toBe(300);
    expect(p.salidas).toBe(900);
    expect(foto.cuentas.find((c) => c.id === 'debito').saldo).toBe(-900);
  });

  it('cuando te pagan, el dinero entra a tu cuenta pero no es ingreso tuyo nuevo', () => {
    const pago = { id: 'p1', tipo: 'entrada', categoria: 'otro_ingreso', origen: 'reembolso', fecha: '2026-11-12', monto: 300, cuenta: 'debito', liquida: 'ana' };
    const foto = calcular(base({ movimientos: [cena, pago] }), '2026-11-28');
    const p = periodo(foto, '2026-11-01', '2026-11-30');
    expect(p.propios).toBe(0);
    expect(p.entradas).toBe(300);
    expect(p.ahorro).toBe(-300); // gastaste tu parte (300); lo que te devolvieron no cuenta como ganancia
    expect(foto.cuentas.find((c) => c.id === 'debito').saldo).toBe(-600);
  });

  it('un gasto sin compartir no cambia (regresión)', () => {
    const { compartido, ...solo } = cena;
    const p = periodo(calcular(base({ movimientos: [solo] }), '2026-11-28'), '2026-11-01', '2026-11-30');
    expect(p.gastos).toBe(900);
  });
});

describe('Saldos con cada persona', () => {
  it('suma partes y anotaciones, y resta pagos', () => {
    let e = base({ movimientos: [cena,
      { id: 'p1', tipo: 'entrada', categoria: 'otro_ingreso', origen: 'reembolso', fecha: '2026-11-12', monto: 100, cuenta: 'debito', liquida: 'ana' },
      { id: 'p2', tipo: 'salida', categoria: 'comida', fecha: '2026-11-15', monto: 50, cuenta: 'debito', liquida: 'luis' }] });
    e = anotar(e, { id: 'a1', persona: 'luis', pago: 'persona', monto: 500, fecha: '2026-11-14', concepto: 'súper' });
    e = anotar(e, { id: 'a2', persona: 'ana', pago: 'yo', monto: 20, fecha: '2026-11-16' });
    const s = Object.fromEntries(saldos(e).map((x) => [x.persona.id, x]));
    expect(s.ana.saldo).toBe(220); // 300 de la cena − 100 que pagó + 20 que le pagaste
    expect(s.luis.saldo).toBe(-150); // 300 de la cena − 500 que pagó por ti + 50 que le pagaste
    expect(s.ana.historial.map((h) => h.tipo)).toEqual(['pagaste_tu', 'te_pago', 'gasto']);
    expect(totales(e)).toEqual({ teDeben: 220, debes: 150 });
    expect(saldos(quitarAnotacion(e, 'a1')).find((x) => x.persona.id === 'luis').saldo).toBe(350);
  });

  it('personas: agregar, renombrar y solo quitar si no tienen historial', () => {
    let e = agregarPersona(base(), { id: 'eva', nombre: '  Eva  ' });
    expect(e.personas.at(-1)).toEqual({ id: 'eva', nombre: 'Eva' });
    expect(agregarPersona(e, { id: 'x', nombre: '   ' }).personas).toHaveLength(3);
    e = renombrarPersona(e, 'eva', 'Eva M.');
    expect(e.personas.at(-1).nombre).toBe('Eva M.');
    expect(quitarPersona(e, 'eva').personas.map((p) => p.id)).toEqual(['ana', 'luis']);
    const conGasto = base({ movimientos: [cena] });
    expect(personaEnUso(conGasto, 'ana')).toBe(true);
    expect(quitarPersona(conGasto, 'ana').personas).toHaveLength(2);
  });

  it('sin personas ni datos nuevos, todo funciona con el estado viejo', () => {
    const viejo = { ...estadoVacio(), perfil };
    expect(saldos(viejo)).toEqual([]);
    expect(totales(viejo)).toEqual({ teDeben: 0, debes: 0 });
  });
});
