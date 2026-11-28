// Copia principal de tus datos en IndexedDB (espacio grande del navegador o del teléfono).
// localStorage solo guarda unos 5 MB; con años de movimientos se puede llenar. Aquí no.
const BD = 'cuenfis-datos', TABLA = 'estado', LLAVE = 'actual';
let abierta = null;

const hay = () => typeof indexedDB !== 'undefined';

function abrir() {
  if (abierta) return abierta;
  abierta = new Promise((res, rej) => {
    if (!hay()) { rej(new Error('sin_indexeddb')); return; }
    const r = indexedDB.open(BD, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLA);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
    r.onblocked = () => rej(new Error('bloqueada'));
  });
  abierta.catch(() => { abierta = null; });
  return abierta;
}

function tx(modo, fn) {
  return abrir().then((db) => new Promise((res, rej) => {
    const t = db.transaction(TABLA, modo);
    const r = fn(t.objectStore(TABLA));
    t.oncomplete = () => res(r?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error ?? new Error('abortada'));
  }));
}

/** { datos, en } guardado, o null. */
export const leerCopia = () => tx('readonly', (s) => s.get(LLAVE)).then((x) => x ?? null);
/** Guarda el estado completo con la marca de tiempo `en` (ms). */
export const escribirCopia = (datos, en) => tx('readwrite', (s) => s.put({ datos, en }, LLAVE));
export const disponible = hay;
