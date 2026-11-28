// Calendario financiero: todo lo que tiene fecha en un mes, junto. Cortes y fechas límite de tarjetas,
// declaraciones, recurrentes, plazos que vencen, cobros esperados y metas, más lo que entró y salió cada día.
// Función pura sobre el estado y la foto del motor; no calcula nada nuevo, reúne lo que ya existe.
import { corteDelMes, limitePagoDeCorte, estadoTarjeta } from './deudas.js';
import { ocurrencias, recibidoDeFactura } from './agenda.js';
import { vigenteEnRango } from './regimen.js';
import { fechaLimiteMensual, r2 } from './fiscal.js';
import { cuentaRinde } from './rendimientos.js';
import { moduloActivo } from './modulos.js';

const pad = (n) => String(n).padStart(2, '0');
const finMes = (y, m) => new Date(Date.UTC(y, m, 0)).getUTCDate();
const mesAnterior = (y, m) => (m === 1 ? [y - 1, 12] : [y, m - 1]);

/** Primer y último día del mes `clave` (AAAA-MM). */
export function rangoClave(clave) {
  const [y, m] = clave.split('-').map(Number);
  return [`${clave}-01`, `${clave}-${pad(finMes(y, m))}`];
}

/**
 * @returns {{ clave, desde, hasta, eventos: {fecha, tipo, titulo, texto?, monto?, hecho?, ruta}[],
 *   dias: Record<string, {entradas:number, salidas:number, n:number}> }}
 * tipo: corte | pago | declaracion | anual | recurrente-entrada | recurrente-salida | plazo | cobro | meta
 */
export function calendarioMes(estado, foto, clave, hoy = foto.hoy) {
  const [y, m] = clave.split('-').map(Number);
  const [a, b] = rangoClave(clave);
  const dentro = (f) => f >= a && f <= b;
  const eventos = [];

  // Tarjetas: corte del mes y fecha límite de pago (de este corte o del anterior)
  for (const c of foto.cuentas.filter((x) => x.tipo === 'credito' && x.diaCorte)) {
    const corte = corteDelMes(c, y, m);
    eventos.push({ fecha: corte, tipo: 'corte', titulo: `Corte de ${c.nombre}`, ruta: 'deudas' });
    const actual = estadoTarjeta(foto, c, hoy);
    for (const k of [mesAnterior(y, m), [y, m]]) {
      const lim = limitePagoDeCorte(c, corteDelMes(c, ...k));
      if (!dentro(lim)) continue;
      const esActual = actual.configurada && lim === actual.limitePago;
      eventos.push({ fecha: lim, tipo: 'pago', titulo: `Pago de ${c.nombre}`, ruta: 'deudas',
        ...(esActual ? { monto: actual.pagoSinIntereses, hecho: actual.cubierto, texto: 'Para no generar intereses' } : {}) });
    }
  }

  // Préstamos con día de pago
  for (const c of foto.cuentas.filter((x) => x.tipo === 'prestamo' && x.diaPago && x.saldo > 0)) {
    eventos.push({ fecha: `${clave}-${pad(Math.min(c.diaPago, finMes(y, m)))}`, tipo: 'pago', titulo: `Pago de ${c.nombre}`,
      ...(Number(c.pagoMensual) > 0 ? { monto: Number(c.pagoMensual) } : {}), ruta: 'deudas' });
  }

  // Declaración mensual RESICO del mes anterior
  const [py, pm] = mesAnterior(y, m);
  const pk = `${py}-${pad(pm)}`;
  if (vigenteEnRango(foto.perfil, 'resico', `${pk}-01`, `${pk}-${pad(finMes(py, pm))}`)) {
    const lim = fechaLimiteMensual(pk);
    const mes = foto.meses[pk];
    if (dentro(lim)) eventos.push({ fecha: lim, tipo: 'declaracion', titulo: `Declaración RESICO de ${nombreMes(pm)}`, ruta: 'declaracion',
      ...(mes ? { monto: mes.totalPagar, hecho: mes.estado === 'pagada' || (mes.estado === 'presentada' && !mes.totalPagar) } : {}) });
  }

  // Declaración anual (abril) a quien tuvo sueldos el año anterior
  if (m === 4 && vigenteEnRango(foto.perfil, 'sueldos', `${y - 1}-01-01`, `${y - 1}-12-31`)) {
    eventos.push({ fecha: `${y}-04-30`, tipo: 'anual', titulo: `Declaración anual ${y - 1}`, ruta: 'declaracion' });
  }

  // Recurrentes
  for (const rec of estado.recurrentes ?? []) {
    if (rec.pausado) continue;
    const hechas = new Set(rec.hechas ?? []);
    for (const f of ocurrencias(rec, a, b)) {
      eventos.push({ fecha: f, tipo: rec.plantilla?.tipo === 'entrada' ? 'recurrente-entrada' : 'recurrente-salida', titulo: rec.nombre,
        monto: Number(rec.plantilla?.monto) || undefined, hecho: hechas.has(f), ruta: 'recurrentes' });
    }
  }

  // Plazos que vencen (con la función de rendimientos)
  if (moduloActivo(estado, 'rendimientos')) {
    for (const c of foto.cuentas.filter(cuentaRinde)) {
      const v = c.rendimiento.producto === 'plazo' ? c.rendimiento.vence : null;
      if (v && dentro(v)) eventos.push({ fecha: v, tipo: 'plazo', titulo: `Vence ${c.nombre}`, ruta: 'deudas?t=rendimientos' });
    }
  }

  // Cobros esperados de facturas
  for (const f of estado.facturas ?? []) {
    if (f.estado === 'cancelada' || f.estado === 'cobrada' || !f.vence || !dentro(f.vence)) continue;
    eventos.push({ fecha: f.vence, tipo: 'cobro', titulo: `Cobro a ${f.cliente}`, monto: recibidoDeFactura(f), ruta: 'clientes' });
  }

  // Metas con fecha
  for (const meta of estado.metas ?? []) if (meta.fecha && dentro(meta.fecha)) eventos.push({ fecha: meta.fecha, tipo: 'meta', titulo: `Meta: ${meta.nombre}`, ruta: 'metas' });

  // Lo que entró y salió cada día (sin transferencias ni ajustes de saldo)
  const dias = {};
  for (const mv of foto.movs) {
    if (!dentro(mv.fecha) || mv.tipo === 'transferencia' || mv.d?.clase === 'ajuste') continue;
    const d = (dias[mv.fecha] ??= { entradas: 0, salidas: 0, n: 0 });
    if (mv.tipo === 'entrada') d.entradas = r2(d.entradas + mv.monto); else d.salidas = r2(d.salidas + mv.monto);
    d.n += 1;
  }

  const orden = { declaracion: 0, anual: 0, pago: 1, corte: 2, cobro: 3, plazo: 3, 'recurrente-salida': 4, 'recurrente-entrada': 4, meta: 5 };
  eventos.sort((p, q) => p.fecha.localeCompare(q.fecha) || orden[p.tipo] - orden[q.tipo]);
  return { clave, desde: a, hasta: b, eventos, dias };
}

const NOMBRES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const nombreMes = (m) => NOMBRES[m - 1];

/** Semanas del mes para pintar la cuadrícula (lunes primero). Cada semana: 7 fechas ISO o null. */
export function semanasDelMes(clave) {
  const [y, m] = clave.split('-').map(Number);
  const primero = new Date(Date.UTC(y, m - 1, 1)).getUTCDay(); // 0 = domingo
  const hueco = (primero + 6) % 7;
  const celdas = [...Array(hueco).fill(null), ...Array.from({ length: finMes(y, m) }, (_, i) => `${clave}-${pad(i + 1)}`)];
  while (celdas.length % 7) celdas.push(null);
  return Array.from({ length: celdas.length / 7 }, (_, i) => celdas.slice(i * 7, i * 7 + 7));
}

