// Almacén del estado. Guarda en IndexedDB (copia principal, sin el límite de 5 MB) y en localStorage
// (copia rápida para abrir al instante mientras quepa). La sincronización con Supabase se conecta aquí.
import { estadoVacio } from './acciones.js';
import { migrar } from './migraciones.js';
import { calcular } from '../core/motor.js';
import { hoyISO } from '../ui/dom.js';
import { leerCopia, escribirCopia, disponible as bdDisponible } from './bd.js';

const CLAVE = 'cuenfis:v1';
const MARCA = 'cuenfis:v1:en'; // cuándo se guardó la copia de localStorage (ms)
let marca = leerMarca();
let estado = cargar();
let foto = null;
const subs = new Set();

function leerMarca() { try { return Number(localStorage.getItem(MARCA)) || 0; } catch { return 0; } }

function desdeJson(datos) { return migrar({ ...estadoVacio(), version: 1, ...datos }); }

function cargar() {
  try {
    const raw = localStorage.getItem(CLAVE);
    if (raw) return desdeJson(JSON.parse(raw));
  } catch { /* modo privado o datos dañados */ }
  return estadoVacio();
}

// Escritura en IndexedDB en orden: si llegan varios cambios seguidos, solo se escribe el último
let escribiendo = null, pendiente = null;
function escribirBd(datos, en) {
  pendiente = { datos, en };
  if (escribiendo) return;
  escribiendo = (async () => {
    while (pendiente) {
      const p = pendiente; pendiente = null;
      try { await escribirCopia(p.datos, p.en); } catch (e) {
        if (!localOk) window.dispatchEvent?.(new CustomEvent('cuenfis:sin-espacio', { detail: String(e?.message ?? e) }));
      }
    }
  })().finally(() => { escribiendo = null; });
}

let localOk = true;
function guardar() {
  const en = Math.max(Date.now(), marca + 1);
  marca = en;
  localOk = true;
  try {
    localStorage.setItem(CLAVE, JSON.stringify(estado));
    localStorage.setItem(MARCA, String(en));
  } catch {
    // localStorage lleno: se libera (si no, también fallan sesión y preferencias) y la copia queda en IndexedDB
    localOk = false;
    // Sin marca local: al abrir, la copia de IndexedDB (más nueva) es la que se usa
    try { localStorage.removeItem(CLAVE); localStorage.removeItem(MARCA); } catch { /* */ }
  }
  if (bdDisponible()) escribirBd(structuredClone(estado), en);
  return localOk || bdDisponible();
}

/**
 * Se resuelve cuando ya se comparó la copia de IndexedDB con la de localStorage. Si la de IndexedDB es más
 * nueva (porque localStorage se llenó), se usa esa. La primera vez copia tus datos actuales a IndexedDB.
 */
export const listo = (async () => {
  if (!bdDisponible()) return;
  try {
    const copia = await leerCopia();
    if (copia?.datos && copia.en > marca) {
      estado = desdeJson(copia.datos);
      marca = copia.en;
      foto = null;
      subs.forEach((s) => s());
    } else if (!copia || copia.en < marca) {
      escribirBd(structuredClone(estado), marca || Date.now());
    }
  } catch { /* sin IndexedDB: sigue con localStorage como siempre */ }
})();

export const getEstado = () => estado;

/** Foto calculada (memorizada hasta el siguiente cambio). */
export function getFoto() {
  const hoy = hoyISO();
  if (!foto || foto.hoy !== hoy) foto = calcular(estado, hoy); // recalcula si cambió el día con la app abierta
  return foto;
}

/** Aplica una acción pura `fn(estado) => estado` y notifica a las pantallas. Devuelve false si no se pudo guardar. */
export function aplicar(fn) {
  estado = fn(estado);
  foto = null;
  const ok = guardar();
  subs.forEach((s) => s());
  return ok;
}

export const suscribir = (fn) => (subs.add(fn), () => subs.delete(fn));

// Pantallas que se vuelven a pintar cuando cambia algo que no son tus datos (p. ej. llegan reglas fiscales nuevas).
const vistas = new Set();
export const alRecalcular = (fn) => (vistas.add(fn), () => vistas.delete(fn));
/** Recalcula la foto sin tocar ni subir tus datos. */
export function recalcular() { foto = null; vistas.forEach((v) => v()); }

export function reemplazar(nuevo) { aplicar(() => migrar({ ...estadoVacio(), version: 1, ...nuevo })); }
export function reiniciar() { aplicar(() => estadoVacio()); }
