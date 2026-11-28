// Archivos de la bóveda fiscal guardados en este dispositivo (IndexedDB). La llave es el id del documento.
// Con sesión iniciada también se suben a tu nube privada (ver nube.subirDocumento); esta copia sirve sin conexión.
const BD = 'cuenfis-boveda', TABLA = 'archivos';
let abierta = null;

function abrir() {
  if (abierta) return abierta;
  abierta = new Promise((res, rej) => {
    if (typeof indexedDB === 'undefined') { rej(new Error('Este dispositivo no permite guardar archivos.')); return; }
    const r = indexedDB.open(BD, 1);
    r.onupgradeneeded = () => r.result.createObjectStore(TABLA);
    r.onsuccess = () => res(r.result);
    r.onerror = () => rej(r.error);
  });
  abierta.catch(() => { abierta = null; });
  return abierta;
}

async function tx(modo, fn) {
  const db = await abrir();
  return new Promise((res, rej) => {
    const t = db.transaction(TABLA, modo);
    const r = fn(t.objectStore(TABLA));
    t.oncomplete = () => res(r?.result);
    t.onerror = () => rej(t.error);
    t.onabort = () => rej(t.error);
  });
}

export const guardarArchivo = (id, blob) => tx('readwrite', (s) => s.put({ blob, en: new Date().toISOString() }, id));
export const leerArchivo = async (id) => { try { return (await tx('readonly', (s) => s.get(id)))?.blob ?? null; } catch { return null; } };
export const borrarArchivo = (id) => tx('readwrite', (s) => s.delete(id)).catch(() => {});
export const borrarTodos = () => tx('readwrite', (s) => s.clear()).catch(() => {});
export const idsArchivos = async () => { try { return await tx('readonly', (s) => s.getAllKeys()); } catch { return []; } };
