// Cuentas en dólares: conversión a pesos, saldos, cambio de divisas y ganancia cambiaria. Cifras a mano.
import { describe, it, expect, beforeEach } from 'vitest';
import { calcular, periodo } from '../src/core/motor.js';
import { saldoAl, saldoAlMoneda } from '../src/core/deudas.js';
import { estadoVacio } from '../src/data/acciones.js';
import { fijarTiposHoy, tipoReferencia, tipoDeMovimiento, montoEnDestino, valuar, enMoneda } from '../src/core/monedas.js';
import { filasIndicadores, SERIES } from '../supabase/functions/_shared/banxico.js';

const perfil = { regimenes: [{ reg: 'sueldos', desde: '2026-01-01' }] };
const usd = { id: 'usd', nombre: 'Wise USD', tipo: 'debito', moneda: 'USD', tipoCambio: 17, saldoInicial: 100 };
const pesos = { id: 'mxn', nombre: 'Débito', tipo: 'debito', saldoInicial: 10000 };
const estado = (movimientos = [], cuentas = [pesos, usd]) => ({ ...estadoVacio(), perfil, cuentas, movimientos });

beforeEach(() => fijarTiposHoy({ USD: { valor: 18, fecha: '2026-11-27' } }));

describe('Tipo de cambio', () => {
  it('del movimiento > de la cuenta > FIX de hoy', () => {
    expect(tipoDeMovimiento({ tipoCambio: 19 }, usd)).toBe(19);
    expect(tipoDeMovimiento({}, usd)).toBe(17);
    expect(tipoDeMovimiento({}, { ...usd, tipoCambio: undefined })).toBe(18);
    expect(tipoDeMovimiento({ tipoCambio: 19 }, pesos)).toBe(1);
    expect(tipoReferencia(usd)).toBe(18);
    fijarTiposHoy({});
    expect(tipoReferencia(usd)).toBe(17); // sin FIX, el de la cuenta
  });
  it('formato por moneda', () => {
    expect(enMoneda(1234.5, 'USD')).toBe('US$1,234.50');
    expect(enMoneda(-10, 'EUR')).toBe('-€10.00');
    expect(enMoneda(5)).toBe('$5.00');
  });
});

describe('Motor con una cuenta en dólares', () => {
  it('el gasto en dólares se cuenta en pesos; el saldo se lleva en dólares y se valúa con el FIX de hoy', () => {
    const e = estado([{ id: 'g', tipo: 'salida', categoria: 'comida', fecha: '2026-11-10', monto: 20, cuenta: 'usd', tipoCambio: 17.5, formaPago: 'tarjeta' }]);
    const foto = calcular(e, '2026-11-28');
    expect(periodo(foto, '2026-11-01', '2026-11-30').gastos).toBe(350); // 20 × 17.5
    const c = foto.cuentas.find((x) => x.id === 'usd');
    expect(c.saldoMoneda).toBe(80);
    expect(c.saldo).toBe(1440); // 80 × 18
    expect(foto.balance.tengo).toBe(11440);
    const m = foto.movs[0];
    expect([m.moneda, m.montoMoneda, m.tc, m.monto]).toEqual(['USD', 20, 17.5, 350]);
  });

  it('comprar dólares: la transferencia guarda lo que llegó y el costo real en pesos', () => {
    const e = estado([{ id: 't', tipo: 'transferencia', fecha: '2026-11-05', monto: 1800, cuenta: 'mxn', cuentaDestino: 'usd', montoDestino: 100 }]);
    const foto = calcular(e, '2026-11-28');
    expect(foto.cuentas.find((x) => x.id === 'mxn').saldo).toBe(8200);
    const c = foto.cuentas.find((x) => x.id === 'usd');
    expect(c.saldoMoneda).toBe(200);
    // 100 iniciales a 17 (1,700) + 100 comprados a 18 (1,800) = 3,500; hoy valen 200 × 18 = 3,600
    expect(c.cambio).toMatchObject({ costo: 3500, valorHoy: 3600, noRealizada: 100, realizadaAnio: 0 });
    // Comprar dólares no es gasto
    expect(periodo(foto, '2026-11-01', '2026-11-30').gastos).toBe(0);
  });

  it('sin el monto que llegó, se calcula con los tipos de cambio', () => {
    expect(montoEnDestino({ monto: 1800 }, pesos, usd)).toBe(100); // 1,800 / FIX 18
    expect(montoEnDestino({ monto: 100, tipoCambio: 18.5 }, usd, pesos)).toBe(1850);
    expect(montoEnDestino({ monto: 50 }, pesos, pesos)).toBe(50);
  });

  it('vender dólares registra la ganancia realizada con el costo promedio', () => {
    const e = estado([{ id: 'v', tipo: 'transferencia', fecha: '2026-11-20', monto: 50, cuenta: 'usd', cuentaDestino: 'mxn', montoDestino: 950 }]);
    const c = calcular(e, '2026-11-28').cuentas.find((x) => x.id === 'usd');
    // Costo promedio 17; los vendiste a 19 (950 / 50): ganaste 100
    expect(c.cambio.realizadaAnio).toBe(100);
    expect(c.cambio).toMatchObject({ unidades: 50, costo: 850 });
    expect(calcular(e, '2026-11-28').cuentas.find((x) => x.id === 'mxn').saldo).toBe(10950);
  });

  it('saldo a una fecha, en dólares y en pesos', () => {
    const e = estado([{ id: 'g', tipo: 'salida', categoria: 'comida', fecha: '2026-11-10', monto: 20, cuenta: 'usd', formaPago: 'tarjeta' }]);
    const foto = calcular(e, '2026-11-28');
    const c = foto.cuentas.find((x) => x.id === 'usd');
    expect(saldoAlMoneda(foto, c, '2026-11-09')).toBe(100);
    expect(saldoAlMoneda(foto, c, '2026-11-10')).toBe(80);
    expect(saldoAl(foto, c, '2026-11-10')).toBe(1440);
  });

  it('una cuenta en pesos no cambia (regresión)', () => {
    const e = estado([{ id: 'g', tipo: 'salida', categoria: 'comida', fecha: '2026-11-10', monto: 20, cuenta: 'mxn', tipoCambio: 99, formaPago: 'tarjeta' }]);
    const foto = calcular(e, '2026-11-28');
    expect(foto.movs[0].monto).toBe(20);
    expect(foto.movs[0].moneda).toBeUndefined();
    expect(foto.cuentas.find((x) => x.id === 'mxn').saldo).toBe(9980);
  });
});

describe('Valuación', () => {
  it('costo promedio, ganancia no realizada y realizada del año', () => {
    const v = valuar(0, 0, [
      { fecha: '2025-12-01', cantidad: 100, tc: 17 },
      { fecha: '2026-01-10', cantidad: 100, tc: 19 }, // promedio 18
      { fecha: '2026-02-01', cantidad: -50, tc: 20 }, // gana 2 × 50 = 100
    ], 21, 2026);
    expect(v).toEqual({ unidades: 150, costo: 2700, valorHoy: 3150, noRealizada: 450, realizadaAnio: 100 });
  });
});

describe('Tipo de cambio de Banxico', () => {
  it('guarda el FIX del dólar y el del euro como indicadores', () => {
    const filas = filasIndicadores({ [SERIES.usd_fix.id]: [{ fecha: '2026-11-27', valor: 18.0123 }], [SERIES.eur_fix.id]: [{ fecha: '2026-11-27', valor: 20.5 }] });
    expect(filas.map((f) => [f.serie, f.valor])).toEqual([['usd_fix', 18.0123], ['eur_fix', 20.5]]);
  });
});
