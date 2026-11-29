// Acciones puras sobre el estado. Devuelven un estado nuevo; la persistencia vive en store.js.
import { calcular } from '../core/motor.js';
import { ESQUEMA } from './migraciones.js';
import { esExtranjera, tipoReferencia } from '../core/monedas.js';

export const nuevoId = () => (globalThis.crypto?.randomUUID?.() ?? `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`);

const ahora = () => new Date().toISOString();

export function agregarMovimiento(estado, mov) {
  const m = { id: mov.id ?? nuevoId(), ...mov, historial: [{ en: ahora(), accion: 'creado' }] };
  // En una cuenta en otra moneda, el movimiento guarda el tipo de cambio de hoy (si no trae uno).
  // Sin esto, lo importado, los ajustes y las recurrentes se convertirían con el tipo de cambio del saldo inicial.
  const cta = (estado.cuentas ?? []).find((c) => c.id === m.cuenta);
  if (esExtranjera(cta) && !(Number(m.tipoCambio) > 0)) { const tc = tipoReferencia(cta); if (tc > 0) m.tipoCambio = tc; }
  return { ...estado, movimientos: [...estado.movimientos, m] };
}

export function editarMovimiento(estado, id, cambios) {
  return {
    ...estado,
    movimientos: estado.movimientos.map((m) => {
      if (m.id !== id) return m;
      const antes = Object.fromEntries(Object.keys(cambios).filter((k) => m[k] !== cambios[k]).map((k) => [k, m[k]]));
      return { ...m, ...cambios, historial: [...(m.historial ?? []), { en: ahora(), accion: 'editado', antes }] };
    }),
  };
}

export function borrarMovimiento(estado, id) {
  return {
    ...estado,
    movimientos: estado.movimientos.filter((m) => m.id !== id),
    // Si era el cobro de una factura, la factura vuelve a "por cobrar"
    facturas: (estado.facturas ?? []).map((f) => (f.movId === id ? { ...f, estado: 'pendiente', movId: undefined, cobradaEl: undefined } : f)),
  };
}

/* ---------- Cuadrar saldo ---------- */

/**
 * Registra un ajuste para que el saldo de una cuenta quede igual al que muestra el banco.
 * `saldoApp` es el saldo que calcula la app en `fecha`. En una tarjeta o préstamo el saldo es lo que debes.
 * No cuenta como gasto ni como ingreso. Devuelve el mismo estado si no hay diferencia.
 */
export function cuadrarSaldo(estado, { cuenta, saldoReal, saldoApp, fecha, esDeuda }) {
  const dif = Math.round((Number(saldoReal) - Number(saldoApp)) * 100) / 100;
  if (!Number.isFinite(dif) || dif === 0) return estado;
  // En una cuenta de lo que tienes, subir el saldo es una entrada; en una deuda, subirla es una salida
  const sube = dif > 0;
  const tipo = esDeuda ? (sube ? 'salida' : 'entrada') : (sube ? 'entrada' : 'salida');
  return agregarMovimiento(estado, { tipo, categoria: 'ajuste_saldo', fecha, monto: Math.abs(dif), cuenta,
    nota: `Ajuste para cuadrar con el banco (saldo real ${Number(saldoReal).toFixed(2)})` });
}

/* ---------- Recurrentes ---------- */

export function guardarRecurrente(estado, rec) {
  const lista = estado.recurrentes ?? [];
  const existe = lista.some((r) => r.id === rec.id);
  const nuevo = { hechas: [], ...rec, id: rec.id ?? nuevoId() };
  return { ...estado, recurrentes: existe ? lista.map((r) => (r.id === rec.id ? { ...r, ...rec } : r)) : [...lista, nuevo] };
}

export function borrarRecurrente(estado, id) {
  return { ...estado, recurrentes: (estado.recurrentes ?? []).filter((r) => r.id !== id) };
}

/** Confirma una ocurrencia: crea el movimiento (con el monto que diga el usuario) y la marca como hecha. */
export function confirmarRecurrente(estado, id, fecha, monto) {
  const rec = (estado.recurrentes ?? []).find((r) => r.id === id);
  if (!rec) return estado;
  const real = Number(monto ?? rec.plantilla.monto);
  const plantilla = { ...rec.plantilla };
  // Con otro monto, los datos fijos de la plantilla (ajuste de factura, sueldo bruto, ISR retenido) ya no aplican
  if (Math.abs(real - Number(rec.plantilla.monto)) > 0.005) {
    delete plantilla.ajuste; delete plantilla.sueldoBruto; delete plantilla.isrRetenidoNomina;
    // Un gasto compartido conserva la proporción de cada quien con el monto nuevo
    const base = Number(rec.plantilla.monto) || 0;
    if (Array.isArray(plantilla.compartido) && base > 0) plantilla.compartido = plantilla.compartido.map((p) => ({ ...p, monto: Math.floor(Number(p.monto) * real / base * 100) / 100 }));
  }
  delete plantilla.tipoCambio; delete plantilla.montoDestino; // recurrentes creadas antes de que se quitaran de la plantilla
  const conMov = agregarMovimiento(estado, { ...plantilla, id: nuevoId(), fecha, monto: real, recurrente: id });
  return { ...conMov, recurrentes: conMov.recurrentes.map((r) => (r.id === id ? { ...r, hechas: [...(r.hechas ?? []), fecha] } : r)) };
}

export function omitirRecurrente(estado, id, fecha) {
  return { ...estado, recurrentes: (estado.recurrentes ?? []).map((r) => (r.id === id ? { ...r, hechas: [...(r.hechas ?? []), fecha] } : r)) };
}

/* ---------- Metas ---------- */

export function guardarMeta(estado, meta) {
  const lista = estado.metas ?? [];
  return { ...estado, metas: lista.some((m) => m.id === meta.id) ? lista.map((m) => (m.id === meta.id ? { ...m, ...meta } : m)) : [...lista, { ...meta, id: meta.id ?? nuevoId() }] };
}
export function borrarMeta(estado, id) { return { ...estado, metas: (estado.metas ?? []).filter((m) => m.id !== id) }; }

/* ---------- Facturas por cobrar ---------- */

export function guardarFactura(estado, f) {
  const lista = estado.facturas ?? [];
  return { ...estado, facturas: lista.some((x) => x.id === f.id) ? lista.map((x) => (x.id === f.id ? { ...x, ...f } : x)) : [...lista, { estado: 'pendiente', ...f, id: f.id ?? nuevoId() }] };
}

/**
 * Marca una factura como cobrada: genera la entrada (lo que llegó a tu cuenta) con la categoría
 * del régimen vigente ese día. Solo lo cobrado cuenta para tus impuestos.
 */
export function cobrarFactura(estado, id, { fecha, cuenta, monto, categoria }) {
  const f = (estado.facturas ?? []).find((x) => x.id === id);
  if (!f || f.estado === 'cobrada') return estado;
  const movId = nuevoId();
  const conMov = agregarMovimiento(estado, { id: movId, tipo: 'entrada', categoria, fecha, monto: Number(monto), cuenta,
    formaPago: 'transferencia', pagador: f.pagador ?? 'pf', tasaIva: f.tasaIva ?? 0.16, cfdi: true, uuid: f.uuid, contraparte: f.cliente,
    nota: f.concepto || `Factura ${f.folio ?? ''}`.trim(), factura: id });
  return { ...conMov, facturas: conMov.facturas.map((x) => (x.id === id ? { ...x, estado: 'cobrada', movId, cobradaEl: fecha } : x)) };
}

export function cancelarFactura(estado, id) {
  return { ...estado, facturas: (estado.facturas ?? []).map((x) => (x.id === id && x.estado !== 'cobrada' ? { ...x, estado: 'cancelada' } : x)) };
}

/* ---------- Acuses ---------- */

export function guardarAcuse(estado, clave, acuse) {
  const dec = estado.declaraciones?.[clave] ?? { estado: 'presentada' };
  return { ...estado, declaraciones: { ...estado.declaraciones, [clave]: { ...dec, acuse: { ...(dec.acuse ?? {}), ...acuse } } } };
}

/**
 * Marca la declaración de un mes. Al marcarla "pagada" genera una salida a "Pago al SAT"
 * por el total calculado, desde la cuenta indicada. Así el pago baja Tengo y vacía la bolsa SAT.
 */
export function marcarDeclaracion(estado, clave, nuevoEstado, { cuenta, fecha, hoy }) {
  const foto = calcular(estado, hoy);
  const mes = foto.meses[clave];
  if (!mes) return estado;
  let movimientos = estado.movimientos.filter((m) => !(m.categoria === 'impuestos' && m.declaracion === clave));
  const declaraciones = { ...estado.declaraciones };
  if (nuevoEstado === 'pendiente') {
    // Conserva el acuse si ya se había guardado: regresar a pendiente no debe perder documentos
    if (declaraciones[clave]?.acuse) declaraciones[clave] = { acuse: declaraciones[clave].acuse };
    else delete declaraciones[clave];
  }
  else declaraciones[clave] = { ...(declaraciones[clave] ?? {}), estado: nuevoEstado, monto: mes.totalPagar, isr: mes.isrCargo, iva: mes.ivaCargo, fecha: fecha ?? hoy };
  if (nuevoEstado === 'pagada' && mes.totalPagar > 0) {
    movimientos = [...movimientos, { id: nuevoId(), tipo: 'salida', categoria: 'impuestos', declaracion: clave,
      monto: mes.totalPagar, fecha: fecha ?? hoy, cuenta, formaPago: 'transferencia', cfdi: false,
      nota: `Declaración ${clave} (ISR ${mes.isrCargo} + IVA ${mes.ivaCargo})`, historial: [{ en: ahora(), accion: 'creado' }] }];
  }
  return { ...estado, movimientos, declaraciones };
}

export function estadoVacio() {
  return {
    version: ESQUEMA,
    perfil: null,
    cuentas: [
      { id: 'efectivo', nombre: 'Efectivo', tipo: 'efectivo', saldoInicial: 0 },
      { id: 'debito', nombre: 'Cuenta de débito', tipo: 'debito', saldoInicial: 0 },
    ],
    movimientos: [],
    declaraciones: {},
    presupuestos: {},
    recurrentes: [],
    metas: [],
    facturas: [],
    preferencias: { metaAhorro: 0, diaAviso: 10 },
    modulos: {},
  };
}

/**
 * Revisa que un respaldo (.json) tenga la forma que la app entiende antes de restaurarlo.
 * Devuelve null si está bien, o un texto con el primer problema encontrado.
 * Evita que un archivo dañado o editado a mano deje la app con cálculos en NaN o pantallas rotas.
 */
export function problemaRespaldo(d) {
  if (!d || typeof d !== 'object' || Array.isArray(d)) return 'no es un respaldo de Cuenfis';
  if (!d.perfil || typeof d.perfil !== 'object') return 'le falta el perfil';
  if (!Array.isArray(d.movimientos)) return 'le faltan los movimientos';
  for (const k of ['cuentas', 'recurrentes', 'metas', 'facturas', 'personas', 'anotaciones', 'boveda']) {
    if (d[k] != null && !Array.isArray(d[k])) return `la sección "${k}" está dañada`;
  }
  if (d.presupuestos != null && (typeof d.presupuestos !== 'object' || Array.isArray(d.presupuestos))) return 'la sección "presupuestos" está dañada';
  if (d.modulos != null && (typeof d.modulos !== 'object' || Array.isArray(d.modulos))) return 'la sección "modulos" está dañada';
  if (d.reglasCategoria != null && (!Array.isArray(d.reglasCategoria) || d.reglasCategoria.some((r) => !r || typeof r.texto !== 'string' || typeof r.categoria !== 'string'))) return 'las reglas de categoría están dañadas';
  const fecha = /^\d{4}-\d{2}-\d{2}$/;
  for (const [i, a] of (d.anotaciones ?? []).entries()) {
    if (!a || typeof a !== 'object' || typeof a.fecha !== 'string' || !fecha.test(a.fecha) || !Number.isFinite(Number(a.monto))) return `la anotación ${i + 1} de gastos compartidos está dañada`;
  }
  for (const [i, m] of d.movimientos.entries()) {
    if (!m || typeof m !== 'object') return `el movimiento ${i + 1} está dañado`;
    if (!['entrada', 'salida', 'transferencia'].includes(m.tipo)) return `el movimiento ${i + 1} tiene un tipo desconocido`;
    if (typeof m.monto !== 'number' || !Number.isFinite(m.monto)) return `el movimiento ${i + 1} tiene un monto inválido`;
    if (typeof m.fecha !== 'string' || !fecha.test(m.fecha)) return `el movimiento ${i + 1} tiene una fecha inválida`;
  }
  return null;
}
