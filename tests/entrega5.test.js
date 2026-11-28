// Entrega 5: widgets de Android y registro rápido (widget y atajos del ícono).
import { describe, it, expect, vi } from 'vitest';
import fs from 'node:fs';
import { calcular } from '../src/core/motor.js';
import { estadoVacio } from '../src/data/acciones.js';
import { resumenWidget, ACCIONES } from '../src/core/widget.js';

const sueldos = { regimenes: [{ reg: 'sueldos', desde: '2026-01-01' }] };
const e = {
  ...estadoVacio(), perfil: sueldos,
  cuentas: [{ id: 'deb', nombre: 'Débito', tipo: 'debito', saldoInicial: 5000 },
    { id: 'tdc', nombre: 'Oro', tipo: 'credito', saldoInicial: 0, diaCorte: 10, diaPago: 30 }],
  movimientos: [
    { id: 'a', tipo: 'salida', categoria: 'comida', fecha: '2026-03-04', monto: 200, cuenta: 'deb', formaPago: 'tarjeta' },
    { id: 'b', tipo: 'salida', categoria: 'comida', fecha: '2026-03-05', monto: 300, cuenta: 'tdc', formaPago: 'tarjeta' }],
};
const ahora = new Date(2026, 2, 20, 9, 5);

describe('Resumen del widget', () => {
  it('disponible real, gastos del mes y lo más próximo', () => {
    const r = resumenWidget(e, calcular(e, '2026-03-20'), { ahora });
    // 5,000 − 200 en débito, menos 300 que se deben en la tarjeta
    expect(r).toMatchObject({ listo: true, oculto: false, etiqueta: 'Disponible real', disponible: '$4,500.00', detalle: 'Gastos de marzo: $500.00', actualizado: '09:05' });
    expect(r.proximo).toBe(''); // falta más de 5 días para pagar la tarjeta
    expect(resumenWidget(e, calcular(e, '2026-03-27'), { ahora }).proximo).toBe('Paga Oro en 3 días');
  });
  it('con huella activa no enseña cifras en la pantalla de inicio', () => {
    const r = resumenWidget(e, calcular(e, '2026-03-20'), { oculto: true, ahora });
    expect([r.oculto, r.disponible, r.detalle, r.proximo]).toEqual([true, '$ •••••', 'Abre la app para ver tus cifras', '']);
    expect(JSON.stringify(r)).not.toMatch(/4,500|500\.00/);
  });
  it('sin perfil pide abrir la app', () => {
    expect(resumenWidget(estadoVacio(), null).listo).toBe(false);
  });
  it('acciones del widget y los atajos', () => {
    expect(ACCIONES).toEqual({ gasto: { tipo: 'salida' }, ingreso: { tipo: 'entrada' }, ticket: { tipo: 'salida', ticket: true } });
  });
});

describe('Android: piezas del widget en su lugar', () => {
  const leer = (p) => fs.readFileSync(new URL(`../android/app/src/main/${p}`, import.meta.url), 'utf8');
  it('manifiesto con los dos widgets y los atajos', () => {
    const m = leer('AndroidManifest.xml');
    expect(m).toMatch(/android:name="\.ResumenWidget"/);
    expect(m).toMatch(/android:name="\.RapidoWidget"/);
    expect(m).toMatch(/android\.app\.shortcuts/);
  });
  it('los atajos mandan las mismas acciones que entiende la app', () => {
    const a = leer('res/xml/atajos.xml');
    const valores = [...a.matchAll(/name="cuenfis_accion" android:value="(\w+)"/g)].map((x) => x[1]);
    expect(valores).toEqual(Object.keys(ACCIONES));
    expect(leer('java/mx/cuenfis/app/WidgetPlugin.java')).toMatch(/EXTRA = "cuenfis_accion"/);
  });
  it('cada id que usa el código existe en el diseño del widget', () => {
    const java = leer('java/mx/cuenfis/app/ResumenWidget.java');
    const ids = [...new Set([...java.matchAll(/R\.id\.(\w+)/g)].map((x) => x[1]))];
    const lay = leer('res/layout/widget_resumen.xml');
    for (const id of ids) expect(lay, id).toContain(`@+id/${id}`);
    const rap = leer('res/layout/widget_rapido.xml');
    for (const id of ['w_gasto', 'w_ingreso', 'w_ticket']) expect(rap).toContain(`@+id/${id}`);
    expect(leer('java/mx/cuenfis/app/MainActivity.java')).toMatch(/registerPlugin\(WidgetPlugin\.class\)/);
  });
});

// El plugin es un Proxy de Capacitor: nunca se resuelve una promesa con él
const proxy = (metodos) => new Proxy({}, { get: (_, p) => (p in metodos ? metodos[p] : () => { throw new Error(`Widget.${String(p)}() is not implemented on android`); }) });

describe('Puente con el widget', () => {
  it('manda el resumen y abre el registro rápido con la acción pendiente', async () => {
    vi.resetModules();
    const enviados = [];
    let oyente = null;
    vi.doMock('../src/native.js', () => ({ nativo: true }));
    vi.doMock('@capacitor/core', () => ({ registerPlugin: () => proxy({
      actualizar: async (d) => { enviados.push(d); },
      pendiente: async () => ({ accion: 'gasto' }),
      addListener: async (_, fn) => { oyente = fn; return { remove() {} }; },
    }) }));
    vi.doMock('../src/ui/huella.js', () => ({ activa: () => false, bloqueadaAhora: () => false, alDesbloquear: (fn) => fn() }));
    vi.doMock('../src/data/nube.js', () => ({ getUsuario: () => null }));
    vi.doMock('../src/data/store.js', () => ({ getEstado: () => e, getFoto: () => calcular(e, '2026-03-20') }));
    globalThis.document ??= { addEventListener() {}, visibilityState: 'visible' };
    vi.useFakeTimers();
    const w = await import('../src/ui/widget.js');
    const abiertos = [];
    w.escucharAcciones((a) => abiertos.push(a));
    w.actualizarWidget();
    await vi.advanceTimersByTimeAsync(1000);
    expect(enviados).toHaveLength(1);
    expect(enviados[0].disponible).toBe('$4,500.00');
    expect(abiertos).toEqual([{ tipo: 'salida' }]);
    oyente({ accion: 'ticket' });
    oyente({ accion: 'otra' });
    await vi.advanceTimersByTimeAsync(1000);
    expect(abiertos).toEqual([{ tipo: 'salida' }, { tipo: 'salida', ticket: true }]);
    // Sin cambios no se vuelve a mandar
    w.actualizarWidget();
    await vi.advanceTimersByTimeAsync(1000);
    expect(enviados).toHaveLength(1);
    vi.useRealTimers();
    vi.resetModules();
  });
});
