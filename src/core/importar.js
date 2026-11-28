// Importar un estado de cuenta en CSV: leer el archivo, adivinar las columnas, convertir cada renglón en un
// movimiento propuesto y marcar los que ya están registrados. Nada se guarda sin que el usuario lo revise.
import { normalizar, sugerirCategoria, aprendizaje } from './autocategoria.js';

/** Separa un CSV respetando comillas. Detecta coma, punto y coma o tabulador. */
export function leerCsv(texto) {
  const t = String(texto ?? '').replace(/^﻿/, '').replace(/\r\n?/g, '\n');
  const primera = t.split('\n').find((l) => l.trim()) ?? '';
  const sep = [',', ';', '\t'].map((s) => [s, primera.split(s).length]).sort((a, b) => b[1] - a[1])[0][0];
  const filas = [];
  let fila = [], campo = '', comillas = false;
  for (let i = 0; i < t.length; i++) {
    const c = t[i];
    if (comillas) {
      if (c === '"' && t[i + 1] === '"') { campo += '"'; i++; } else if (c === '"') comillas = false; else campo += c;
    } else if (c === '"') comillas = true;
    else if (c === sep) { fila.push(campo.trim()); campo = ''; }
    else if (c === '\n') { fila.push(campo.trim()); filas.push(fila); fila = []; campo = ''; }
    else campo += c;
  }
  if (campo !== '' || fila.length) { fila.push(campo.trim()); filas.push(fila); }
  return filas.filter((f) => f.some((x) => x !== ''));
}

const MESES = { ene: 1, feb: 2, mar: 3, abr: 4, may: 5, jun: 6, jul: 7, ago: 8, sep: 9, set: 9, oct: 10, nov: 11, dic: 12,
  jan: 1, apr: 4, aug: 8, dec: 12 };
const pad = (n) => String(n).padStart(2, '0');
const valida = (y, m, d) => m >= 1 && m <= 12 && d >= 1 && d <= new Date(Date.UTC(y, m, 0)).getUTCDate();

/** "31/01/2026", "2026-01-31", "31-ene-2026", "31 ENE 26", "01/31/2026" (si el día pasa de 12) → "2026-01-31" o null. */
export function leerFecha(v) {
  const s = String(v ?? '').trim().toLowerCase();
  let m = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/.exec(s);
  if (m) return valida(+m[1], +m[2], +m[3]) ? `${m[1]}-${pad(m[2])}-${pad(m[3])}` : null;
  m = /^(\d{1,2})[-/. ]([a-zé]{3})[a-z.]*[-/. ](\d{2,4})/.exec(s);
  if (m && MESES[m[2]]) { const y = +m[3] < 100 ? 2000 + +m[3] : +m[3]; return valida(y, MESES[m[2]], +m[1]) ? `${y}-${pad(MESES[m[2]])}-${pad(m[1])}` : null; }
  m = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{2,4})/.exec(s);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    let [d, mes] = [+m[1], +m[2]];
    if (mes > 12 && d <= 12) [d, mes] = [mes, d]; // formato de EE. UU.
    return valida(y, mes, d) ? `${y}-${pad(mes)}-${pad(d)}` : null;
  }
  return null;
}

/** "$1,234.56", "-1234.56", "(1,234.56)", "1.234,56", "1234.56 CR" → número con signo, o null. */
export function leerMonto(v) {
  let s = String(v ?? '').trim();
  if (!s) return null;
  let neg = /^\(.*\)$/.test(s) || /^-/.test(s) || /-$/.test(s) || /\b(cargo|db|dr)\b/i.test(s);
  s = s.replace(/[()$\s]|mxn|cr|db|dr|cargo|abono/gi, '').replace(/-/g, '');
  if (/^\d{1,3}(\.\d{3})+(,\d{1,2})?$/.test(s) || /^\d+,\d{1,2}$/.test(s)) s = s.replace(/\./g, '').replace(',', '.');
  else s = s.replace(/,/g, '');
  const n = Number(s);
  if (!Number.isFinite(n) || s === '') return null;
  return Math.round((neg ? -n : n) * 100) / 100;
}

const PISTAS = {
  fecha: /fecha|date|dia|operaci/,
  descripcion: /descrip|concepto|detalle|referencia|movimiento|comercio|establec|description|memo|narrat/,
  cargo: /cargo|retiro|debito|debe|egreso|salida|withdraw|debit/,
  abono: /abono|deposito|credito|haber|ingreso|entrada|deposit|credit/,
  monto: /monto|importe|cantidad|amount|valor/,
};

/** Adivina qué columna es cada cosa por el encabezado (o por el contenido si no hay encabezado). */
export function detectarColumnas(filas) {
  const enc = (filas[0] ?? []).map((h) => normalizar(h));
  const tieneEncabezado = enc.some((h) => Object.values(PISTAS).some((re) => re.test(h))) && !leerFecha(filas[0]?.[0]);
  const mapa = { fecha: -1, descripcion: -1, cargo: -1, abono: -1, monto: -1, encabezado: tieneEncabezado };
  if (tieneEncabezado) {
    for (const k of ['fecha', 'cargo', 'abono', 'monto', 'descripcion']) {
      mapa[k] = enc.findIndex((h, i) => PISTAS[k].test(h) && !Object.entries(mapa).some(([kk, v]) => kk !== k && v === i));
    }
    if (mapa.cargo >= 0 && mapa.abono >= 0) mapa.monto = -1;
  }
  // Sin encabezado (o sin pistas): por contenido de las primeras filas de datos
  const datos = filas.slice(tieneEncabezado ? 1 : 0, tieneEncabezado ? 11 : 10);
  const cols = Math.max(0, ...filas.map((f) => f.length));
  const proporcion = (i, fn) => datos.filter((f) => fn(f[i])).length / Math.max(1, datos.length);
  if (mapa.fecha < 0) mapa.fecha = [...Array(cols).keys()].find((i) => proporcion(i, leerFecha) > 0.6) ?? -1;
  if (mapa.monto < 0 && mapa.cargo < 0 && mapa.abono < 0) {
    const nums = [...Array(cols).keys()].filter((i) => i !== mapa.fecha && proporcion(i, (x) => leerMonto(x) != null && /\d/.test(x ?? '')) > 0.6);
    mapa.monto = nums[0] ?? -1;
  }
  if (mapa.descripcion < 0) {
    const largo = (i) => datos.reduce((s, f) => s + (leerMonto(f[i]) == null && !leerFecha(f[i]) ? String(f[i] ?? '').length : 0), 0);
    mapa.descripcion = [...Array(cols).keys()].filter((i) => ![mapa.fecha, mapa.monto, mapa.cargo, mapa.abono].includes(i)).sort((a, b) => largo(b) - largo(a))[0] ?? -1;
  }
  return mapa;
}

/**
 * Renglones → movimientos propuestos para una cuenta.
 * Con columnas de cargo y abono, el cargo es salida. Con una sola columna de monto, negativo es salida
 * (o al revés si `invertir`, como en los estados de cuenta de tarjeta de crédito).
 * @returns {{ propuestas: object[], errores: {fila:number, motivo:string}[] }}
 */
export function propuestas(filas, mapa, { cuenta, estado, invertir = false } = {}) {
  const out = [], errores = [];
  const reglas = estado?.reglasCategoria ?? [];
  const aprendido = aprendizaje(estado?.movimientos ?? []);
  const existentes = (estado?.movimientos ?? []).filter((m) => m.cuenta === cuenta && m.tipo !== 'transferencia');
  const usados = new Set();
  filas.slice(mapa.encabezado ? 1 : 0).forEach((f, i) => {
    const n = i + (mapa.encabezado ? 2 : 1);
    const fecha = leerFecha(f[mapa.fecha]);
    let monto = null;
    if (mapa.cargo >= 0 || mapa.abono >= 0) {
      const c = Math.abs(leerMonto(f[mapa.cargo]) ?? 0), a = Math.abs(leerMonto(f[mapa.abono]) ?? 0);
      monto = a ? a : c ? -c : null;
    } else monto = leerMonto(f[mapa.monto]);
    if (monto != null && invertir) monto = -monto;
    const descripcion = String(f[mapa.descripcion] ?? '').replace(/\s+/g, ' ').trim().slice(0, 80);
    if (!fecha) { errores.push({ fila: n, motivo: 'sin fecha válida' }); return; }
    if (!monto) { errores.push({ fila: n, motivo: 'sin monto' }); return; }
    const tipo = monto > 0 ? 'entrada' : 'salida';
    const mov = { tipo, fecha, monto: Math.abs(monto), cuenta, contraparte: descripcion };
    const sug = sugerirCategoria(mov, { reglas, aprendido });
    // Ya registrado: misma cuenta, tipo, monto y fecha a ±2 días (cada movimiento existente cuenta una sola vez)
    const dup = existentes.find((m) => !usados.has(m.id) && m.tipo === tipo && Math.abs(m.monto - mov.monto) < 0.005
      && Math.abs(Date.parse(m.fecha) - Date.parse(fecha)) <= 2 * 864e5);
    if (dup) usados.add(dup.id);
    out.push({ fila: n, ...mov, categoria: sug?.categoria ?? null, sugerida: sug?.origen ?? null, duplicado: dup?.id ?? null, incluir: !dup });
  });
  return { propuestas: out, errores };
}
