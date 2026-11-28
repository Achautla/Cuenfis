// Entrega 7: bóveda fiscal. Qué documentos pide la anual de cada año y cómo se guardan.
import { describe, it, expect, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';
import { calcular } from '../src/core/motor.js';
import { recordatorios } from '../src/core/recordatorios.js';
import { estadoVacio } from '../src/data/acciones.js';
import { TIPOS_DOC, delAnio, aniosBoveda, pendientesAnio, acusesMensuales, resumenAnio, tipoArchivo,
  agregarDocumento, cambiarDocumento, quitarDocumento } from '../src/core/boveda.js';

const sueldos = { regimenes: [{ reg: 'sueldos', desde: '2025-01-01' }] };
const resico = { regimenes: [{ reg: 'resico', desde: '2026-01-01' }] };
const cajita = { id: 'aho', nombre: 'Cajita', tipo: 'ahorro', saldoInicial: 10000, rendimiento: { activo: true, tasaAnual: 0.1, institucion: 'Nu', desde: '2025-06-01' } };
const estado = (perfil, extra = {}) => ({ ...estadoVacio(), perfil, ...extra });
const doc = (o) => ({ id: o.id ?? `d${Math.random()}`, anio: 2025, tipo: 'csf', nombre: 'x.pdf', mime: 'application/pdf', tam: 1000, local: true, en: '2026-01-10T00:00:00Z', ...o });

describe('Lo que pide la anual', () => {
  it('con sueldos pide la constancia fiscal y la de sueldos; nada más si no hay otra cosa', () => {
    const e = estado(sueldos);
    const p = pendientesAnio(e, calcular(e, '2026-11-28'), 2026);
    expect(p.map((x) => x.clave)).toEqual(['csf', 'sueldos']);
    expect(p.every((x) => !x.hecho)).toBe(true);
  });

  it('agrega una constancia de intereses por cada cuenta que generó intereses', () => {
    const e = estado(sueldos, { cuentas: [...estadoVacio().cuentas, cajita] });
    const p = pendientesAnio(e, calcular(e, '2026-11-28'), 2025);
    const int = p.find((x) => x.tipo === 'intereses');
    expect(int).toMatchObject({ clave: 'intereses:aho', cuenta: 'aho', hecho: false });
    expect(int.titulo).toContain('Nu');
  });

  it('el acuse de la anual se pide solo desde abril del año siguiente', () => {
    const e = estado(sueldos);
    expect(pendientesAnio(e, calcular(e, '2026-03-31'), 2025).some((x) => x.tipo === 'anual')).toBe(false);
    expect(pendientesAnio(e, calcular(e, '2026-04-01'), 2025).some((x) => x.tipo === 'anual')).toBe(true);
  });

  it('solo RESICO: no pide constancia de sueldos', () => {
    const e = estado(resico);
    const p = pendientesAnio(e, calcular(e, '2026-11-28'), 2026);
    expect(p.map((x) => x.tipo)).toEqual(['csf']);
  });

  it('un documento guardado del mismo tipo y año marca el punto como listo; el de otro año no', () => {
    let e = estado(sueldos, { cuentas: [...estadoVacio().cuentas, cajita] });
    e = agregarDocumento(e, doc({ id: 'a', tipo: 'csf', anio: 2025 }));
    e = agregarDocumento(e, doc({ id: 'b', tipo: 'sueldos', anio: 2024 }));
    e = agregarDocumento(e, doc({ id: 'c', tipo: 'intereses', anio: 2025, cuenta: 'otra' }));
    const p = pendientesAnio(e, calcular(e, '2026-11-28'), 2025);
    expect(p.find((x) => x.tipo === 'csf').hecho).toBe(true);
    expect(p.find((x) => x.tipo === 'sueldos').hecho).toBe(false);
    // La constancia de intereses es de otra cuenta: la de Cajita sigue pendiente
    expect(p.find((x) => x.clave === 'intereses:aho').hecho).toBe(false);
    expect(resumenAnio(e, calcular(e, '2026-11-28'), 2025)).toMatchObject({ documentos: 2 });
  });

  it('cuenta los acuses mensuales que tienen archivo', () => {
    const e = estado(resico, { declaraciones: {
      '2026-01': { estado: 'pagada', acuse: { ruta: 'u/2026-01.pdf' } },
      '2026-02': { estado: 'presentada' },
      '2026-03': { estado: 'pendiente' },
      '2025-12': { estado: 'pagada', acuse: { archivo: 'data:' } },
    } });
    expect(acusesMensuales(e, 2026)).toEqual({ presentadas: 2, conArchivo: 1 });
  });
});

describe('Documentos y años', () => {
  it('ordena por tipo y del más nuevo al más viejo', () => {
    let e = estado(sueldos);
    e = agregarDocumento(e, doc({ id: '1', tipo: 'otro' }));
    e = agregarDocumento(e, doc({ id: '2', tipo: 'nomina', en: '2026-01-01' }));
    e = agregarDocumento(e, doc({ id: '3', tipo: 'nomina', en: '2026-02-01' }));
    e = agregarDocumento(e, doc({ id: '4', tipo: 'csf' }));
    expect(delAnio(e, 2025).map((d) => d.id)).toEqual(['4', '3', '2', '1']);
  });

  it('cambiar y quitar no tocan los demás', () => {
    let e = agregarDocumento(agregarDocumento(estado(sueldos), doc({ id: 'a' })), doc({ id: 'b' }));
    e = cambiarDocumento(e, 'a', { ruta: 'u/boveda-a.pdf' });
    expect(e.boveda.find((d) => d.id === 'a').ruta).toBe('u/boveda-a.pdf');
    e = quitarDocumento(e, 'a');
    expect(e.boveda.map((d) => d.id)).toEqual(['b']);
  });

  it('años desde el primer régimen o documento, hasta 10 atrás', () => {
    expect(aniosBoveda(estado(sueldos), '2026-11-28')).toEqual([2026, 2025]);
    expect(aniosBoveda(agregarDocumento(estado(null), doc({ anio: 2022 })), '2026-11-28')).toEqual([2026, 2025, 2024, 2023, 2022]);
    expect(aniosBoveda(estado({ regimenes: [{ reg: 'sueldos', desde: '1990-01-01' }] }), '2026-11-28')).toHaveLength(11);
    expect(aniosBoveda(estadoVacio(), '2026-11-28')).toEqual([2026]);
  });

  it('acepta PDF, fotos y XML (también XML sin tipo); rechaza lo demás', () => {
    expect(tipoArchivo({ type: 'application/pdf', name: 'a.pdf' })).toBe('application/pdf');
    expect(tipoArchivo({ type: '', name: 'Constancia.XML' })).toBe('text/xml');
    expect(tipoArchivo({ type: 'image/jpeg', name: 'foto' })).toBe('image/jpeg');
    expect(tipoArchivo({ type: 'application/zip', name: 'a.zip' })).toBe('');
    expect(Object.keys(TIPOS_DOC)).toContain('csf');
  });
});

describe('Aviso de constancias de intereses', () => {
  it('deja de pedir la constancia de la cuenta que ya está en la bóveda y lleva a la bóveda', () => {
    const e = estado(sueldos, { cuentas: [...estadoVacio().cuentas, cajita] });
    const r = recordatorios(e, calcular(e, '2026-02-15')).find((x) => x.id === 'constancias-2025');
    expect(r.ruta).toBe('boveda?a=2025');
    const con = agregarDocumento(e, doc({ tipo: 'intereses', anio: 2025, cuenta: 'aho' }));
    expect(recordatorios(con, calcular(con, '2026-02-15')).some((x) => x.id === 'constancias-2025')).toBe(false);
  });
});

describe('Archivos en el dispositivo', () => {
  beforeEach(() => { globalThis.indexedDB = new IDBFactory(); });
  it('guarda, lee y borra el archivo por id', async () => {
    const m = await import('../src/data/boveda-archivos.js');
    await m.guardarArchivo('x1', new Blob(['hola'], { type: 'application/pdf' }));
    expect(await m.idsArchivos()).toEqual(['x1']);
    const b = await m.leerArchivo('x1');
    expect(await b.text()).toBe('hola');
    await m.borrarArchivo('x1');
    expect(await m.leerArchivo('x1')).toBeNull();
  });
});
