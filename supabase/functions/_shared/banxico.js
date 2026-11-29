// Lectura de la API SIE del Banco de México (https://www.banxico.org.mx/SieAPIRest/service/v1/).
// Sin IA: solo números publicados. Compartido entre la función y las pruebas.

export const API = 'https://www.banxico.org.mx/SieAPIRest/service/v1';

/** Series que usa Cuenfis. Si Banxico cambia un identificador, solo se corrige aquí. */
export const SERIES = {
  cetes28: { id: 'SF282', titulo: 'CETES a 28 días: tasa de rendimiento en la subasta (anual)' },
  inpc: { id: 'SP1', titulo: 'Índice Nacional de Precios al Consumidor' },
  usd_fix: { id: 'SF43718', titulo: 'Tipo de cambio FIX: pesos por dólar' },
  eur_fix: { id: 'SF46410', titulo: 'Tipo de cambio: pesos por euro' },
};

/** "28/11/2026" → "2026-11-28" */
export function fechaISO(f) {
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(String(f ?? '').trim());
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

/** "1,234.56" → 1234.56; "N/E" u otro texto → null */
export function numero(d) {
  const n = Number(String(d ?? '').replace(/,/g, '').trim());
  return String(d ?? '').trim() !== '' && Number.isFinite(n) ? n : null;
}

/** Datos válidos de una respuesta SIE: { idSerie: [{ fecha, valor }] } ordenados por fecha. */
export function leerRespuesta(json) {
  const out = {};
  for (const s of json?.bmx?.series ?? []) {
    out[s.idSerie] = (s.datos ?? []).map((d) => ({ fecha: fechaISO(d.fecha), valor: numero(d.dato) }))
      .filter((d) => d.fecha && d.valor != null).sort((a, b) => a.fecha.localeCompare(b.fecha));
  }
  return out;
}

/** Inflación anual (%) con el INPC más reciente contra el del mismo mes un año antes. */
export function inflacionAnual(inpc) {
  const ult = inpc.at(-1);
  if (!ult) return null;
  const hace = `${+ult.fecha.slice(0, 4) - 1}${ult.fecha.slice(4, 7)}`;
  const base = inpc.find((d) => d.fecha.startsWith(hace));
  if (!base) return null;
  return { fecha: ult.fecha, valor: Math.round((ult.valor / base.valor - 1) * 10000) / 100 };
}

/** Filas para la tabla `indicadores` a partir de las series leídas. */
export function filasIndicadores(series) {
  const filas = [];
  const cetes = series[SERIES.cetes28.id]?.at(-1);
  if (cetes) filas.push({ serie: 'cetes28', valor: cetes.valor, fecha: cetes.fecha, titulo: SERIES.cetes28.titulo, fuente: 'Banco de México (SIE)' });
  const inpc = series[SERIES.inpc.id] ?? [];
  if (inpc.length) filas.push({ serie: 'inpc', valor: inpc.at(-1).valor, fecha: inpc.at(-1).fecha, titulo: SERIES.inpc.titulo, fuente: 'INEGI vía Banco de México (SIE)' });
  for (const k of ['usd_fix', 'eur_fix']) {
    const x = series[SERIES[k].id]?.at(-1);
    if (x) filas.push({ serie: k, valor: x.valor, fecha: x.fecha, titulo: SERIES[k].titulo, fuente: 'Banco de México (SIE)' });
  }
  const inf = inflacionAnual(inpc);
  if (inf) filas.push({ serie: 'inflacion_anual', valor: inf.valor, fecha: inf.fecha, titulo: 'Inflación anual (%), INPC contra el mismo mes del año anterior', fuente: 'INEGI vía Banco de México (SIE)' });
  return filas;
}
