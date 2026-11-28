// Migraciones del estado guardado. Cada vez que cambia la forma de los datos sube ESQUEMA y se agrega
// un paso aquí. Así los datos de este dispositivo, los de la nube y los respaldos viejos se actualizan
// solos al abrirse, sin perder nada: cada paso solo agrega lo que falta.

export const ESQUEMA = 2;

const PASOS = {
  // 1 → 2: funciones opcionales que el usuario activa en Ajustes (empiezan apagadas)
  2: (e) => ({ ...e, modulos: e.modulos && typeof e.modulos === 'object' && !Array.isArray(e.modulos) ? e.modulos : {} }),
};

/** Devuelve el estado con la forma de ESQUEMA. Unos datos de una versión más nueva de la app se dejan como están. */
export function migrar(estado) {
  if (!estado || typeof estado !== 'object') return estado;
  let v = Number(estado.version) || 1;
  if (v >= ESQUEMA) return estado;
  let out = estado;
  while (v < ESQUEMA) {
    v += 1;
    out = { ...PASOS[v](out), version: v };
  }
  return out;
}
