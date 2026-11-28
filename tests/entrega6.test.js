// Entrega 6: tus datos en IndexedDB (sin el límite de 5 MB de localStorage) sin perder nada al cambiar.
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { IDBFactory } from 'fake-indexeddb';

/** localStorage de prueba; `cupo` limita el tamaño total como en un teléfono lleno. */
function almacen(cupo = Infinity) {
  const m = new Map();
  const tam = () => [...m.values()].reduce((s, v) => s + v.length, 0);
  return {
    m,
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { const antes = m.get(k)?.length ?? 0; if (tam() - antes + String(v).length > cupo) throw new Error('QuotaExceededError'); m.set(k, String(v)); },
    removeItem: (k) => m.delete(k),
  };
}

const perfil = { nombre: 'Ana', regimenes: [{ reg: 'sueldos', desde: '2026-01-01' }] };
const mov = (i) => ({ id: `m${i}`, tipo: 'salida', categoria: 'comida', fecha: '2026-03-04', monto: 100 + i, cuenta: 'deb', formaPago: 'efectivo', nota: 'x'.repeat(200) });

async function abrirApp() {
  vi.resetModules();
  const store = await import('../src/data/store.js');
  await store.listo;
  return store;
}

beforeEach(() => {
  globalThis.indexedDB = new IDBFactory();
  globalThis.localStorage = almacen();
});

describe('Datos en IndexedDB', () => {
  it('la primera vez copia lo que ya tenías en localStorage, sin cambiarlo', async () => {
    localStorage.setItem('cuenfis:v1', JSON.stringify({ perfil, cuentas: [{ id: 'deb', nombre: 'Débito', tipo: 'debito', saldoInicial: 1000 }], movimientos: [mov(1)] }));
    const s = await abrirApp();
    expect(s.getEstado().movimientos).toHaveLength(1);
    await new Promise((r) => setTimeout(r, 50));
    const { leerCopia } = await import('../src/data/bd.js');
    expect((await leerCopia()).datos.movimientos[0].id).toBe('m1');
  });

  it('con localStorage lleno sigue guardando en IndexedDB y al volver a abrir no se pierde nada', async () => {
    const s = await abrirApp();
    s.aplicar((e) => ({ ...e, perfil, cuentas: [{ id: 'deb', nombre: 'Débito', tipo: 'debito', saldoInicial: 1000 }] }));
    // El teléfono se llena: localStorage ya no acepta más de 3 KB
    const ls = almacen(3000);
    for (const [k, v] of localStorage.m) ls.setItem(k, v);
    globalThis.localStorage = ls;
    let ok = true;
    for (let i = 0; i < 40; i++) ok = s.aplicar((e) => ({ ...e, movimientos: [...e.movimientos, mov(i)] })) && ok;
    expect(ok).toBe(true);
    expect(localStorage.getItem('cuenfis:v1')).toBeNull(); // se liberó el espacio para sesión y preferencias
    await new Promise((r) => setTimeout(r, 100));
    const s2 = await abrirApp();
    expect(s2.getEstado().movimientos).toHaveLength(40);
    expect(s2.getEstado().perfil.nombre).toBe('Ana');
  });

  it('si la copia de localStorage es más nueva (IndexedDB falló un momento) se queda la de localStorage', async () => {
    const s = await abrirApp();
    s.aplicar((e) => ({ ...e, perfil, movimientos: [mov(1)] }));
    await new Promise((r) => setTimeout(r, 50));
    // Cambio que solo llegó a localStorage
    const local = JSON.parse(localStorage.getItem('cuenfis:v1'));
    local.movimientos.push(mov(2));
    localStorage.setItem('cuenfis:v1', JSON.stringify(local));
    localStorage.setItem('cuenfis:v1:en', String(Date.now() + 10000));
    const s2 = await abrirApp();
    expect(s2.getEstado().movimientos.map((m) => m.id)).toEqual(['m1', 'm2']);
    await new Promise((r) => setTimeout(r, 50));
    const { leerCopia } = await import('../src/data/bd.js');
    expect((await leerCopia()).datos.movimientos).toHaveLength(2); // y se actualizó IndexedDB
  });

  it('sin IndexedDB funciona como antes', async () => {
    delete globalThis.indexedDB;
    const s = await abrirApp();
    expect(s.aplicar((e) => ({ ...e, perfil }))).toBe(true);
    expect(JSON.parse(localStorage.getItem('cuenfis:v1')).perfil.nombre).toBe('Ana');
  });
});

describe('Validar CFDI ante el SAT', async () => {
  const { revisarDatos, expresion, sobre, leerRespuesta } = await import('../supabase/functions/_shared/sat-cfdi.js');
  const resp = (estado, codigo, efos = '200') => `<s:Envelope xmlns:s="http://schemas.xmlsoap.org/soap/envelope/"><s:Body><ConsultaResponse xmlns="http://tempuri.org/"><ConsultaResult xmlns:a="http://schemas.datacontract.org/2004/07/Sat.Cfdi.Negocio.ConsultaCfdi.Servicio" xmlns:i="http://www.w3.org/2001/XMLSchema-instance"><a:CodigoEstatus>${codigo}</a:CodigoEstatus><a:EsCancelable>Cancelable sin aceptación</a:EsCancelable><a:Estado>${estado}</a:Estado><a:EstatusCancelacion/><a:ValidacionEFOS>${efos}</a:ValidacionEFOS></ConsultaResult></ConsultaResponse></s:Body></s:Envelope>`;
  it('arma la consulta como el QR, con el total a 6 decimales y escapada en XML', () => {
    const d = revisarDatos({ uuid: '6c8a1f0e-1234-4abc-9def-0123456789ab', re: 'nwm9709244w4', rr: 'GACJ940911ASA', tt: '1200.5' }).datos;
    expect(expresion(d)).toBe('?re=NWM9709244W4&rr=GACJ940911ASA&tt=1200.500000&id=6C8A1F0E-1234-4ABC-9DEF-0123456789AB');
    expect(sobre(d)).toContain('<tem:expresionImpresa>?re=NWM9709244W4&amp;rr=GACJ940911ASA&amp;tt=1200.500000&amp;id=');
  });
  it('rechaza datos mal formados', () => {
    expect(revisarDatos({ uuid: 'x', re: 'NWM9709244W4', rr: 'GACJ940911ASA', tt: 1 }).campo).toBe('uuid');
    expect(revisarDatos({ uuid: '6C8A1F0E-1234-4ABC-9DEF-0123456789AB', re: '<script>', rr: 'GACJ940911ASA', tt: 1 }).campo).toBe('re');
    expect(revisarDatos({ uuid: '6C8A1F0E-1234-4ABC-9DEF-0123456789AB', re: 'NWM9709244W4', rr: 'GACJ940911ASA', tt: 'abc' }).campo).toBe('tt');
  });
  it('lee vigente, cancelado y no encontrado', () => {
    expect(leerRespuesta(resp('Vigente', 'S - Comprobante obtenido satisfactoriamente.'))).toMatchObject({ estado: 'vigente', efos: 'no_en_lista', cancelable: 'Cancelable sin aceptación' });
    expect(leerRespuesta(resp('Cancelado', 'S - Comprobante obtenido satisfactoriamente.')).estado).toBe('cancelado');
    expect(leerRespuesta(resp('No Encontrado', 'N - 602: Comprobante no encontrado.', '')).estado).toBe('no_encontrado');
    expect(leerRespuesta(resp('Vigente', 'S - x', '100')).efos).toBe('en_lista');
    expect(leerRespuesta('basura').estado).toBe('desconocido');
  });
});

describe('Qué se manda al SAT desde un movimiento', async () => {
  const { datosParaValidar, datosCfdi, explicacionSat } = await import('../src/core/cfdi-sat.js');
  const { movimientoDeCfdi } = await import('../src/core/xml-cfdi.js');
  const uuid = '6c8a1f0e-1234-4abc-9def-0123456789ab';
  const perfil = { rfc: 'GACJ940911ASA' };
  it('con los datos del XML o del QR no pide nada', () => {
    const mov = { tipo: 'salida', uuid, monto: 999, cfdiDatos: datosCfdi('nwm9709244w4', 'GACJ940911ASA', 1200) };
    expect(datosParaValidar(mov, {})).toEqual({ ok: true, datos: { uuid: uuid.toUpperCase(), re: 'NWM9709244W4', rr: 'GACJ940911ASA', tt: 1200 } });
  });
  it('un gasto sin datos: tú eres el receptor y falta el RFC de quien facturó', () => {
    const mov = { tipo: 'salida', uuid, monto: 580 };
    expect(datosParaValidar(mov, perfil)).toEqual({ ok: false, falta: 'otro_rfc' });
    expect(datosParaValidar(mov, perfil, { rfcOtro: 'nwm9709244w4' }).datos).toEqual({ uuid: uuid.toUpperCase(), re: 'NWM9709244W4', rr: 'GACJ940911ASA', tt: 580 });
    expect(datosParaValidar(mov, {}, { rfcOtro: 'NWM9709244W4' }).falta).toBe('mi_rfc');
  });
  it('un cobro: tú eres el emisor; la nómina: tú eres el receptor', () => {
    expect(datosParaValidar({ tipo: 'entrada', uuid, monto: 1000 }, perfil, { rfcOtro: 'EKU9003173C9' }).datos).toMatchObject({ re: 'GACJ940911ASA', rr: 'EKU9003173C9' });
    expect(datosParaValidar({ tipo: 'entrada', categoria: 'sueldo', uuid, monto: 1000 }, perfil, { rfcOtro: 'EKU9003173C9' }).datos).toMatchObject({ re: 'EKU9003173C9', rr: 'GACJ940911ASA' });
  });
  it('sin folio no se valida', () => expect(datosParaValidar({ tipo: 'salida', monto: 1 }, perfil).falta).toBe('uuid'));
  it('el XML guarda los RFC y el total para validar después', () => {
    const c = { tipo: 'I', uuid: uuid.toUpperCase(), fecha: '2026-03-14', total: 1160, subtotal: 1000, moneda: 'MXN', emisor: { rfc: 'NWM9709244W4', nombre: 'X' }, receptor: { rfc: 'GACJ940911ASA', nombre: 'Y' }, iva: { tasa: 0.16, importe: 160 }, retenciones: { isr: 0, iva: 0 } };
    expect(movimientoDeCfdi(c, 'GACJ940911ASA').campos.cfdiDatos).toEqual({ re: 'NWM9709244W4', rr: 'GACJ940911ASA', tt: 1160 });
  });
  it('la explicación de una cancelada depende de si la recibiste o la emitiste', () => {
    expect(explicacionSat({ estado: 'cancelado' }, { tipo: 'salida' })).toMatch(/ya no la puedes deducir/);
    expect(explicacionSat({ estado: 'cancelado' }, { tipo: 'entrada' })).toMatch(/sustituye/);
    expect(explicacionSat({ estado: 'vigente', efos: 'en_lista' }, { tipo: 'salida' })).toMatch(/EFOS/);
  });
});
