// Indicadores económicos oficiales (Banco de México): tasa de CETES a 28 días e inflación anual.
// Los guarda una función programada de Supabase en la tabla `indicadores`, sin IA. La app solo los lee
// y conserva una copia en el dispositivo para usarlos sin conexión. Si no hay datos, nada depende de ellos.
import * as nube from './nube.js';
import { fijarTiposHoy, MONEDAS } from '../core/monedas.js';

const COPIA = 'cuenfis:indicadores';
const CADA = 6 * 3600e3; // no pedirlos más de una vez cada 6 horas
const leer = () => { try { return JSON.parse(localStorage.getItem(COPIA)) ?? { filas: {}, en: null }; } catch { return { filas: {}, en: null }; } };
let copia = leer();
// Tipos de cambio FIX más recientes para valuar las cuentas en otra moneda
const pasarTipos = () => fijarTiposHoy(Object.fromEntries(Object.entries(MONEDAS).filter(([, m]) => m.serie && copia.filas?.[m.serie]).map(([k, m]) => [k, copia.filas[m.serie]])));
pasarTipos();
let pidiendo = null;

/** { valor, fecha, titulo } de una serie ('cetes28', 'inflacion_anual', 'inpc'), o null si no hay. */
export const indicador = (serie) => copia.filas?.[serie] ?? null;

/** Inflación anual como fracción (0.042 = 4.2%), o null. */
export function inflacionAnual() {
  const x = indicador('inflacion_anual');
  return x && Number.isFinite(Number(x.valor)) ? Number(x.valor) / 100 : null;
}

/** Trae los indicadores de la nube. Devuelve true si llegaron datos nuevos. */
export function actualizar({ forzar = false } = {}) {
  if (!nube.disponible || !nube.sb) return Promise.resolve(false);
  if (!forzar && copia.en && Date.now() - Date.parse(copia.en) < CADA) return Promise.resolve(false);
  pidiendo ??= (async () => {
    try {
      const { data, error } = await nube.sb.from('indicadores').select('serie, valor, fecha, titulo');
      if (error || !data?.length) return false;
      const filas = Object.fromEntries(data.filter((f) => f.serie && Number.isFinite(Number(f.valor))).map((f) => [f.serie, { valor: Number(f.valor), fecha: f.fecha, titulo: f.titulo ?? '' }]));
      const cambio = JSON.stringify(filas) !== JSON.stringify(copia.filas);
      copia = { filas, en: new Date().toISOString() };
      pasarTipos();
      try { localStorage.setItem(COPIA, JSON.stringify(copia)); } catch { /* sin espacio */ }
      return cambio;
    } catch { return false; } finally { pidiendo = null; }
  })();
  return pidiendo;
}
