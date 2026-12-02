// Categoría automática: sugiere la categoría de un movimiento por su comercio o nota, a partir de las reglas
// que el usuario escribió ("Oxxo → Comida") y de lo que ya registró antes. Siempre es una sugerencia: se cambia
// tocando otra categoría, y las reglas se editan o borran en Ajustes.

import { subcategorias } from '../data/catalogo.js';

/** "OXXO Sucursal Centro #123" → "oxxo sucursal centro" */
export function normalizar(t) {
  return String(t ?? '').toLowerCase().normalize('NFD').replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9ñ ]+/g, ' ').replace(/\b\d+\b/g, ' ').replace(/\s+/g, ' ').trim();
}

const textoDe = (m) => normalizar(m.contraparte || m.nota || m.descripcion || '');

/** Lo que el usuario ya registró: texto → categoría más usada (empate: la más reciente), por tipo. */
export function aprendizaje(movimientos) {
  const cuenta = {};
  for (const m of movimientos ?? []) {
    if (m.tipo === 'transferencia' || !m.categoria || m.categoria === 'ajuste_saldo') continue;
    const k = textoDe(m);
    if (k.length < 3) continue;
    const x = ((cuenta[`${m.tipo}|${k}`] ??= {})[m.categoria] ??= { n: 0, ultima: '' });
    x.n += 1; if (m.fecha > x.ultima) x.ultima = m.fecha;
  }
  const out = {};
  for (const [k, cats] of Object.entries(cuenta)) {
    out[k] = Object.entries(cats).sort((a, b) => b[1].n - a[1].n || b[1].ultima.localeCompare(a[1].ultima))[0][0];
  }
  return out;
}

/**
 * Sugerencia para `{ tipo, contraparte, nota }`, o null.
 * Orden: regla del usuario cuyo texto aparezca en el comercio o nota; luego el mismo texto ya registrado;
 * luego un registro anterior cuyo texto empiece igual (primeras dos palabras).
 * @param {{texto:string, categoria:string, tipo?:string}[]} reglas
 */
export function sugerirCategoria(mov, { reglas = [], aprendido = {} } = {}) {
  const t = textoDe(mov);
  if (!t) return null;
  const tipo = mov.tipo;
  for (const r of reglas) {
    const rt = normalizar(r.texto);
    if (rt && (!r.tipo || r.tipo === tipo) && ` ${t} `.includes(` ${rt} `)) return { categoria: r.categoria, origen: 'regla', texto: r.texto };
  }
  const exacta = aprendido[`${tipo}|${t}`];
  if (exacta) return { categoria: exacta, origen: 'historial', texto: t };
  const pref = t.split(' ').slice(0, 2).join(' ');
  if (pref.length >= 3) {
    for (const [k, c] of Object.entries(aprendido)) {
      const [kt, kx] = [k.slice(0, k.indexOf('|')), k.slice(k.indexOf('|') + 1)];
      if (kt === tipo && kx.split(' ').slice(0, 2).join(' ') === pref) return { categoria: c, origen: 'historial', texto: kx };
    }
  }
  return null;
}

/** Atajo con el estado completo. */
export const sugerenciaDe = (estado, mov) => sugerirCategoria(mov, { reglas: estado.reglasCategoria ?? [], aprendido: aprendizaje(estado.movimientos) });

/**
 * Subcategoría sugerida dentro de `catId` para `{ contraparte, nota }`, o null.
 * Primero la que usaste la última vez con ese mismo comercio en esa categoría; luego los nombres conocidos
 * (Walmart → Supermercado, CFE → Luz). Solo dentro de la categoría elegida: nunca cambia la categoría.
 */
export function sugerirSub(catId, mov, movimientos = []) {
  const subs = subcategorias(catId);
  const t = textoDe(mov);
  if (!subs.length || !t) return null;
  let ult = null;
  for (const m of movimientos) if (m.categoria === catId && m.sub && textoDe(m) === t && (!ult || m.fecha >= ult.fecha)) ult = m;
  if (ult && subs.some((x) => x.id === ult.sub)) return ult.sub;
  return subs.find((x) => (x.claves ?? []).some((k) => ` ${t} `.includes(` ${k} `)))?.id ?? null;
}
