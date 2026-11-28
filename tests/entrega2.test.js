// Entrega 2 del plan de módulos: rendimientos e intereses, avisos, anual e indicadores de Banxico.
// Resultados calculados a mano.
import { describe, it, expect } from 'vitest';
import { calcular } from '../src/core/motor.js';
import { recordatorios } from '../src/core/recordatorios.js';
import { estadoVacio } from '../src/data/acciones.js';
import { cuentaRinde, puedeRendir, tasaRetencion, saldoPromedio, interesesRegistrados, estadoRendimiento, resumenRendimientos } from '../src/core/rendimientos.js';
import { fechaISO, numero, leerRespuesta, inflacionAnual, filasIndicadores } from '../supabase/functions/_shared/banxico.js';

const perfil = { regimenes: [{ reg: 'sueldos', desde: '2026-01-01' }] };
const ahorro = (rend) => ({ id: 'aho', nombre: 'Cajita', tipo: 'ahorro', saldoInicial: 10000, rendimiento: rend });
const estado = (cuentas, movimientos = [], modulos = { rendimientos: true }) => ({ ...estadoVacio(), perfil, cuentas, movimientos, modulos });

describe('Qué cuentas pueden rendir', () => {
  it('débito, ahorro e inversión sí; crédito y préstamo no', () => {
    expect(['debito', 'ahorro', 'inversion', 'credito', 'prestamo', 'efectivo'].map((tipo) => puedeRendir({ tipo }))).toEqual([true, true, true, false, false, false]);
  });
  it('rinde solo si está marcada y con tasa', () => {
    expect(cuentaRinde(ahorro({ activo: true, tasaAnual: 0.1 }))).toBe(true);
    expect(cuentaRinde(ahorro({ activo: false, tasaAnual: 0.1 }))).toBe(false);
    expect(cuentaRinde(ahorro({ activo: true, tasaAnual: 0 }))).toBe(false);
    expect(cuentaRinde(ahorro(undefined))).toBe(false);
  });
  it('retención de ISR sobre el capital: 0.50% en 2025 y 0.90% en 2026', () => {
    expect(tasaRetencion(2025)).toBe(0.005);
    expect(tasaRetencion(2026)).toBe(0.009);
  });
});

describe('Estimación de intereses', () => {
  it('saldo promedio diario con depósitos a medio periodo y con tope', () => {
    // 10,000 del 1 al 10 de enero, 20,000 del 11 al 20: promedio 15,000; con tope 12,000: (10×10,000 + 10×12,000)/20 = 11,000
    const e = estado([ahorro({ activo: true, tasaAnual: 0.1 })], [
      { id: 'd', tipo: 'entrada', categoria: 'otro_ingreso', origen: 'ahorro', fecha: '2026-01-11', monto: 10000, cuenta: 'aho' }]);
    const foto = calcular(e, '2026-01-20');
    const c = foto.cuentas[0];
    expect(saldoPromedio(foto, c, '2026-01-01', '2026-01-20')).toBe(15000);
    expect(saldoPromedio(foto, c, '2026-01-01', '2026-01-20', 12000)).toBe(11000);
  });
  it('estimado del mes, del año y retención con el saldo de hoy', () => {
    const e = estado([ahorro({ activo: true, tasaAnual: 0.12, desde: '2026-01-01' })]);
    const foto = calcular(e, '2026-03-01');
    const r = estadoRendimiento(foto, foto.cuentas[0]);
    expect(r.base).toBe(10000);
    expect(r.estimadoMes).toBe(100); // 10,000 × 12% / 12
    expect(r.estimadoAnio).toBe(1200);
    expect(r.retencionMes).toBe(7.5); // 10,000 × 0.9% / 12
    // Del 1 de enero al 1 de marzo son 60 días: 10,000 × 12% × 60/365
    expect(r.ganadoEstimado).toBe(197.26);
    expect(r.retencionEstimada).toBe(14.79);
  });
  it('el tope limita lo que rinde', () => {
    const foto = calcular(estado([ahorro({ activo: true, tasaAnual: 0.15, tope: 5000 })]), '2026-03-01');
    const r = estadoRendimiento(foto, foto.cuentas[0]);
    expect([r.base, r.estimadoMes]).toEqual([5000, 62.5]);
  });
  it('rendimiento real aproximado con la inflación', () => {
    const foto = calcular(estado([ahorro({ activo: true, tasaAnual: 0.1 })]), '2026-03-01');
    expect(estadoRendimiento(foto, foto.cuentas[0], foto.hoy, 0.04).tasaReal).toBe(0.06);
    expect(estadoRendimiento(foto, foto.cuentas[0]).tasaReal).toBeNull();
  });
  it('plazo fijo: días para vencer e interés al vencimiento', () => {
    const foto = calcular(estado([ahorro({ activo: true, tasaAnual: 0.0730, producto: 'plazo', desde: '2026-03-01', vence: '2026-03-29', reinvierte: true })]), '2026-03-25');
    const p = estadoRendimiento(foto, foto.cuentas[0]).plazo;
    expect(p.diasParaVencer).toBe(4);
    expect(p.plazoDias).toBe(28);
    expect(p.interesAlVencer).toBe(56); // 10,000 × 7.30% × 28/365
    expect(p.reinvierte).toBe(true);
  });
  it('suma intereses registrados con lo depositado más lo retenido', () => {
    const e = estado([ahorro({ activo: true, tasaAnual: 0.1 })], [
      { id: 'i1', tipo: 'entrada', categoria: 'otro_ingreso', origen: 'intereses', fecha: '2026-01-31', monto: 80, isrRetenido: 7.5, cuenta: 'aho' },
      { id: 'i2', tipo: 'entrada', categoria: 'otro_ingreso', origen: 'intereses', fecha: '2026-02-28', monto: 75, cuenta: 'aho' },
      { id: 'x', tipo: 'entrada', categoria: 'otro_ingreso', origen: 'regalo', fecha: '2026-02-10', monto: 500, cuenta: 'aho' }]);
    const foto = calcular(e, '2026-03-01');
    expect(interesesRegistrados(foto, '2026-01-01', '2026-12-31')).toEqual({ movimientos: 2, depositado: 155, retenido: 7.5, nominal: 162.5 });
    const res = resumenRendimientos(foto);
    expect(res.cuentas).toHaveLength(1);
    expect(res.registrados.nominal).toBe(162.5);
    // En la anual: aparte de otros ingresos, solo informa
    expect(foto.anual(2026).intereses).toMatchObject({ movimientos: 2, depositado: 155, retenido: 7.5, nominal: 162.5 });
  });
});

describe('Avisos de rendimientos', () => {
  const plazo = ahorro({ activo: true, tasaAnual: 0.08, producto: 'plazo', vence: '2026-03-27' });
  it('avisa del plazo que vence en 7 días o menos, solo con la función encendida', () => {
    const on = estado([plazo]);
    expect(recordatorios(on, calcular(on, '2026-03-22')).some((r) => r.id === 'plazo-aho-2026-03-27')).toBe(true);
    expect(recordatorios(on, calcular(on, '2026-03-10')).some((r) => r.id.startsWith('plazo-'))).toBe(false);
    const off = estado([plazo], [], {});
    expect(recordatorios(off, calcular(off, '2026-03-22')).some((r) => r.id.startsWith('plazo-'))).toBe(false);
  });
  it('de febrero a abril recuerda bajar las constancias del año anterior', () => {
    const e = estado([ahorro({ activo: true, tasaAnual: 0.1, desde: '2025-06-01' })]);
    expect(recordatorios(e, calcular(e, '2026-02-15')).some((r) => r.id === 'constancias-2025')).toBe(true);
    expect(recordatorios(e, calcular(e, '2026-06-15')).some((r) => r.id === 'constancias-2025')).toBe(false);
  });
});

describe('Indicadores de Banxico (API SIE)', () => {
  it('lee fechas y números del formato de Banxico', () => {
    expect(fechaISO('28/11/2026')).toBe('2026-11-28');
    expect(fechaISO('2026-11-28')).toBeNull();
    expect(numero('1,234.56')).toBe(1234.56);
    expect(numero('N/E')).toBeNull();
    expect(numero('')).toBeNull();
  });
  it('arma CETES e inflación anual a partir de la respuesta', () => {
    const json = { bmx: { series: [
      { idSerie: 'SF282', datos: [{ fecha: '20/11/2026', dato: '7.05' }] },
      { idSerie: 'SP1', datos: [{ fecha: '01/10/2025', dato: '140.000' }, { fecha: '01/10/2026', dato: '145.600' }, { fecha: '01/09/2026', dato: 'N/E' }] }] } };
    const series = leerRespuesta(json);
    expect(series.SP1).toHaveLength(2);
    expect(inflacionAnual(series.SP1)).toEqual({ fecha: '2026-10-01', valor: 4 });
    const filas = filasIndicadores(series);
    expect(filas.map((f) => [f.serie, f.valor, f.fecha])).toEqual([['cetes28', 7.05, '2026-11-20'], ['inpc', 145.6, '2026-10-01'], ['inflacion_anual', 4, '2026-10-01']]);
  });
  it('sin el mes del año anterior no inventa la inflación', () => {
    expect(inflacionAnual([{ fecha: '2026-10-01', valor: 145 }])).toBeNull();
    expect(filasIndicadores({})).toEqual([]);
  });
});
