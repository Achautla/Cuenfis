// Vigilante de salud de Cuenfis: revisa a diario que todo lo que corre solo siga funcionando, y avisa
// (un issue con la etiqueta «salud») en cuanto algo deja de hacerlo. Nació de dos fallas que nadie vio a tiempo:
// la rama principal del repositorio se quedó en una rama vieja (las tareas programadas corrían código viejo)
// y el DOF cambió su certificado (el vigilante de reglas falló en silencio).
//
// Qué revisa:
//  - GitHub: que la rama principal sea main y que los últimos flujos (publicar, pruebas, APK, vigilante) hayan pasado.
//  - La app publicada: que responda y que el service worker traiga una versión con huella (si no, se quedan íconos viejos).
//  - Supabase: que responda (un proyecto gratuito se pausa solo), que los indicadores de Banxico estén al día,
//    que las noticias se sigan actualizando y que las funciones estén desplegadas.
//  - Reglas fiscales: que el año en curso tenga reglas propias y, en diciembre, recordar las del año siguiente.
//  - Servicios de terceros (Banxico, SAT, DOF): que contesten. Si no, es aviso: no depende de nosotros.
//
// Uso: node scripts/salud.mjs        (en GitHub Actions usa GITHUB_TOKEN y GITHUB_REPOSITORY)
// Sin GITHUB_TOKEN, o con SOLO_REPORTE=1, solo imprime el reporte y no abre ni cierra avisos.
import { readFileSync, appendFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const RAIZ = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const H = 3600e3, DIA = 24 * H;

export const LIMITES = {
  indicadoresHoras: 36, // la función corre a diario a las 7:05 a. m.: más de día y medio sin actualizar es falla
  fixDias: 6, // el FIX no se publica en fines de semana ni días inhábiles: 6 días cubre un puente largo
  noticiasHoras: 30, // corre cada 4 horas y publica algo casi siempre
};
export const SERIES_DIARIAS = ['usd_fix', 'eur_fix', 'cetes28', 'inflacion_anual'];
export const FLUJOS = [
  { archivo: 'publicar.yml', nombre: 'Publicar la app', rama: 'main' },
  { archivo: 'pruebas.yml', nombre: 'Pruebas', rama: 'main' },
  { archivo: 'android.yml', nombre: 'APK Android', rama: 'main' },
  { archivo: 'vigilar-reglas.yml', nombre: 'Vigilante del DOF', evento: 'schedule' },
];

const falla = (id, titulo, detalle, que) => ({ id, nivel: 'falla', titulo, detalle, que });
const aviso = (id, titulo, detalle, que) => ({ id, nivel: 'aviso', titulo, detalle, que });
const bien = (id, titulo, detalle = '') => ({ id, nivel: 'ok', titulo, detalle });

// ---------- Reglas puras (con pruebas en tests/salud.test.js) ----------

/** Indicadores de Banxico: cada serie actualizada hace poco y el FIX de días recientes. */
export function revisarIndicadores(filas, ahora = new Date()) {
  const por = Object.fromEntries((filas ?? []).map((f) => [f.serie, f]));
  const viejas = SERIES_DIARIAS.filter((s) => !por[s] || ahora - Date.parse(por[s].actualizado) > LIMITES.indicadoresHoras * H);
  if (viejas.length) {
    return falla('indicadores', 'Los indicadores de Banxico no se actualizan',
      `Sin actualizar en más de ${LIMITES.indicadoresHoras} h: ${viejas.join(', ')}.`,
      'Revisa en Supabase > Edge Functions > indicadores-banxico > Logs. Lo más común: el token BANXICO_TOKEN dejó de valer (se pide de nuevo en banxico.org.mx/SieAPIRest y se cambia en Edge Functions > Secrets) o el trabajo de pg_cron se desactivó.');
  }
  const fix = por.usd_fix;
  if (fix && ahora - Date.parse(`${fix.fecha}T12:00:00Z`) > LIMITES.fixDias * DIA) {
    return falla('indicadores', 'El tipo de cambio FIX está atrasado',
      `El dólar más reciente es del ${fix.fecha}. La app valúa las cuentas en dólares con ese dato.`,
      'Revisa los logs de indicadores-banxico: puede que Banxico haya cambiado la serie SF43718.');
  }
  return bien('indicadores', 'Indicadores de Banxico al día', `Dólar FIX del ${fix?.fecha ?? '—'}: ${fix?.valor ?? '—'}`);
}

/** Noticias automáticas: la más reciente debe ser de hace pocas horas. */
export function revisarNoticias(ultima, ahora = new Date()) {
  if (!ultima) return falla('noticias', 'No hay noticias publicadas', '', 'Revisa la función noticias-rss y su trabajo de pg_cron.');
  const horas = (ahora - Date.parse(ultima)) / H;
  if (horas > LIMITES.noticiasHoras) {
    return falla('noticias', 'Las noticias dejaron de actualizarse', `La última se publicó hace ${Math.round(horas)} h.`,
      'Revisa en Supabase > Table editor > noticias_corridas la columna detalle (fuentes con «falla» o errores «ia: 401» = la llave de Anthropic dejó de valer o se acabó el saldo).');
  }
  return bien('noticias', 'Noticias al día', `Última hace ${Math.max(0, Math.round(horas))} h`);
}

/** Reglas fiscales: el año en curso con reglas propias; en diciembre, recordatorio del siguiente. */
export function revisarReglas(aniosConReglas, ahora = new Date()) {
  const hoy = new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Mexico_City' }).format(ahora);
  const [y, m, d] = hoy.split('-').map(Number);
  if (!aniosConReglas.includes(y)) {
    // Las tarifas y la UMA del año nuevo salen entre diciembre y enero: dos semanas de gracia
    const r = m === 1 && d <= 15 ? aviso : falla;
    return r('reglas', `La app usa reglas provisionales para ${y}`, `Hay reglas de: ${aniosConReglas.join(', ')}.`,
      `Agrega src/core/params/${y}.js (o publícalo en la tabla reglas_fiscales) siguiendo docs/reglas-fiscales.md.`);
  }
  if (m === 12 && !aniosConReglas.includes(y + 1)) {
    return aviso('reglas', `Prepara las reglas fiscales de ${y + 1}`, 'Faltan en la app. El 1 de enero se usarán las de este año como provisionales.',
      'Cuando el DOF publique la RMF, el Anexo 8 y la UMA, crea el archivo del año (docs/reglas-fiscales.md).');
  }
  return bien('reglas', `Reglas fiscales de ${y} cargadas`);
}

/** Último resultado de cada flujo de GitHub Actions. */
export function revisarFlujos(ultimas) {
  const malas = FLUJOS.filter((f) => ultimas[f.archivo] && ultimas[f.archivo].conclusion && ultimas[f.archivo].conclusion !== 'success');
  if (!malas.length) return bien('flujos', 'Flujos de GitHub en verde');
  return falla('flujos', 'Un flujo de GitHub está fallando',
    malas.map((f) => `${f.nombre}: ${ultimas[f.archivo].conclusion} (${ultimas[f.archivo].html_url})`).join('\n'),
    'Abre la corrida, lee el paso en rojo y corrígelo. Si fue algo pasajero, vuelve a correrla.');
}

export function revisarRama(rama) {
  if (rama === 'main') return bien('rama', 'La rama principal es main');
  return falla('rama', 'La rama principal del repositorio no es main',
    `Es «${rama}». GitHub corre las tareas programadas con el código de la rama principal, así que corren código viejo.`,
    'Settings > General > Default branch > cambiar a main.');
}

/** Cuerpo del aviso en GitHub. */
export function cuerpoAviso(resultados, fecha) {
  const malos = resultados.filter((r) => r.nivel !== 'ok');
  return [
    `Revisión del ${fecha}. Esto se actualiza solo cada día y el aviso se cierra solo cuando todo vuelve a funcionar.`, '',
    ...malos.flatMap((r) => [`### ${r.nivel === 'falla' ? '🔴' : '🟡'} ${r.titulo}`, r.detalle, '', `**Qué hacer:** ${r.que}`, '']),
    '<details><summary>Lo que sí funciona</summary>', '',
    ...resultados.filter((r) => r.nivel === 'ok').map((r) => `- ${r.titulo}${r.detalle ? `: ${r.detalle}` : ''}`),
    '', '</details>',
  ].join('\n');
}

// ---------- Consultas ----------

async function pedir(url, opts = {}, intentos = 2) {
  for (let i = 1; ; i++) {
    try {
      return await fetch(url, { ...opts, headers: { 'User-Agent': 'cuenfis-salud', ...(opts.headers ?? {}) }, signal: AbortSignal.timeout(25000) });
    } catch (e) {
      if (i >= intentos) { const c = e?.cause; throw new Error([e?.message, c?.code].filter(Boolean).join(' · ')); }
      await new Promise((r) => setTimeout(r, 8000));
    }
  }
}

function configSupabase() {
  const env = Object.fromEntries(readFileSync(path.join(RAIZ, '.env.production'), 'utf8').split('\n')
    .map((l) => l.match(/^\s*([A-Z_]+)\s*=\s*(.*)\s*$/)).filter(Boolean).map((m) => [m[1], m[2]]));
  return { url: process.env.SUPABASE_URL || env.VITE_SUPABASE_URL, llave: process.env.SUPABASE_PUBLISHABLE_KEY || env.VITE_SUPABASE_PUBLISHABLE_KEY };
}

async function rest(sb, ruta) {
  const r = await pedir(`${sb.url}/rest/v1/${ruta}`, { headers: { apikey: sb.llave, Authorization: `Bearer ${sb.llave}` } });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

/** Corre una revisión sin dejar que una excepción tumbe a las demás. */
async function revisar(id, titulo, fn, nivelError = 'falla', que = '') {
  try { return await fn(); } catch (e) { return { id, nivel: nivelError, titulo, detalle: String(e?.message ?? e), que: que || 'Vuelve a correr el flujo «Salud de Cuenfis». Si se repite, el detalle dice qué servicio no contestó.' }; }
}

export async function revisarTodo({ token, repo, sitio, ahora = new Date() }) {
  const sb = configSupabase();
  const gh = (ruta) => pedir(`https://api.github.com/repos/${repo}${ruta}`, { headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' } }).then((r) => {
    if (!r.ok) throw new Error(`GitHub HTTP ${r.status}`);
    return r.json();
  });
  const conGitHub = !!(token && repo);
  const r = await Promise.all([
    conGitHub ? revisar('rama', 'No se pudo leer el repositorio', async () => revisarRama((await gh('')).default_branch)) : null,
    conGitHub ? revisar('flujos', 'No se pudieron leer los flujos', async () => {
      const ultimas = {};
      for (const f of FLUJOS) {
        const q = new URLSearchParams({ per_page: '1', ...(f.rama ? { branch: f.rama } : {}), ...(f.evento ? { event: f.evento } : {}), status: 'completed' });
        ultimas[f.archivo] = (await gh(`/actions/workflows/${f.archivo}/runs?${q}`)).workflow_runs?.[0];
      }
      return revisarFlujos(ultimas);
    }) : null,
    revisar('sitio', 'La app publicada no responde', async () => {
      const [pag, sw] = await Promise.all([pedir(sitio), pedir(new URL('sw.js', sitio))]);
      if (!pag.ok) throw new Error(`${sitio} contesta HTTP ${pag.status}`);
      const v = sw.ok && (await sw.text()).match(/const CACHE = '(cuenfis-[0-9a-f]{12})'/);
      if (!v) return falla('sitio', 'El service worker no trae versión con huella', 'Los teléfonos se quedarían con archivos e íconos viejos.', 'Revisa el plugin cuenfis-sw-version de vite.config.js y que Publicar haya corrido.');
      return bien('sitio', 'App publicada en línea', `Versión ${v[1]}`);
    }, 'falla', 'Revisa el flujo Publicar y Settings > Pages del repositorio.'),
    revisar('indicadores', 'Supabase no responde', async () => revisarIndicadores(await rest(sb, 'indicadores?select=serie,valor,fecha,actualizado'), ahora),
      'falla', 'Entra a supabase.com: si el proyecto aparece en pausa, reanúdalo (los proyectos gratuitos se pausan tras una semana sin uso).'),
    revisar('noticias', 'No se pudieron leer las noticias', async () => revisarNoticias((await rest(sb, 'noticias?select=creada&order=creada.desc&limit=1'))[0]?.creada, ahora)),
    revisar('reglas', 'No se pudieron revisar las reglas fiscales', async () => {
      const { aniosConReglas } = await import('../src/core/reglas.js');
      const remotas = (await rest(sb, 'reglas_fiscales?select=anio&publicada=eq.true')).map((x) => x.anio);
      return revisarReglas([...new Set([...aniosConReglas(), ...remotas])].sort(), ahora);
    }),
    revisar('funciones', 'Las funciones de Supabase no responden', async () => {
      const malas = [];
      for (const f of ['asistente', 'validar-cfdi']) {
        const x = await pedir(`${sb.url}/functions/v1/${f}`, { method: 'OPTIONS', headers: { Origin: 'https://achautla.github.io' } });
        if (x.status !== 200) malas.push(`${f}: HTTP ${x.status}`);
      }
      return malas.length ? falla('funciones', 'Una función de Supabase no responde', malas.join(', '), 'Revisa Supabase > Edge Functions: puede haberse borrado o fallar al arrancar.') : bien('funciones', 'Funciones del asistente y de facturas desplegadas');
    }),
    // De terceros: si no contestan es aviso (no depende de nosotros), pero conviene saberlo
    revisar('banxico', 'Banxico no contesta', async () => {
      const x = await pedir('https://www.banxico.org.mx/SieAPIRest/service/v1/series/SF43718/datos/oportuno');
      if (x.status >= 500) throw new Error(`HTTP ${x.status}`);
      return bien('banxico', 'Banxico contesta');
    }, 'aviso', 'Si dura más de un día, los indicadores se atrasan. No hay nada que corregir de nuestro lado.'),
    revisar('sat', 'El servicio del SAT para validar facturas no contesta', async () => {
      const x = await pedir('https://consultaqr.facturaelectronica.sat.gob.mx/ConsultaCFDIService.svc?wsdl');
      if (!x.ok) throw new Error(`HTTP ${x.status}`);
      return bien('sat', 'Servicio del SAT para validar facturas contesta');
    }, 'aviso', 'La validación de facturas mostrará «El SAT no respondió». Si dura días, revisa si el SAT cambió la dirección del servicio.'),
    revisar('dof', 'El DOF no contesta', async () => {
      const x = await pedir('https://dof.gob.mx/');
      if (x.status >= 500) throw new Error(`HTTP ${x.status}`);
      return bien('dof', 'DOF contesta');
    }, 'aviso', 'El vigilante de reglas fiscales no podrá revisar publicaciones mientras tanto.'),
  ]);
  return r.filter(Boolean);
}

async function gestionarAviso({ token, repo, resultados, fecha }) {
  const api = (ruta, opts = {}) => fetch(`https://api.github.com/repos/${repo}${ruta}`, {
    ...opts, headers: { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json', 'Content-Type': 'application/json' },
  });
  const abiertos = await (await api('/issues?labels=salud&state=open&per_page=10')).json();
  const actual = Array.isArray(abiertos) ? abiertos[0] : null;
  const fallas = resultados.filter((r) => r.nivel === 'falla');
  if (!fallas.length) {
    if (actual) {
      await api(`/issues/${actual.number}/comments`, { method: 'POST', body: JSON.stringify({ body: `Todo volvió a funcionar en la revisión del ${fecha}. Cierro el aviso.` }) });
      await api(`/issues/${actual.number}`, { method: 'PATCH', body: JSON.stringify({ state: 'closed' }) });
      return `aviso #${actual.number} cerrado`;
    }
    return 'sin aviso';
  }
  const titulo = `Salud de Cuenfis: ${fallas.map((f) => f.titulo.toLowerCase()).join('; ')}`.slice(0, 200);
  const body = cuerpoAviso(resultados, fecha);
  if (!actual) {
    const r = await api('/issues', { method: 'POST', body: JSON.stringify({ title: titulo, body, labels: ['salud'] }) });
    return r.ok ? `aviso abierto (#${(await r.json()).number})` : `no se pudo abrir el aviso (HTTP ${r.status})`;
  }
  // Mismo aviso abierto: se actualiza, y solo se comenta (notifica) si cambió qué está fallando
  const antes = actual.title;
  await api(`/issues/${actual.number}`, { method: 'PATCH', body: JSON.stringify({ title: titulo, body }) });
  if (antes !== titulo) await api(`/issues/${actual.number}/comments`, { method: 'POST', body: JSON.stringify({ body: `Cambió lo que falla (${fecha}): ${fallas.map((f) => f.titulo).join('; ')}.` }) });
  return `aviso #${actual.number} actualizado`;
}

async function main() {
  const { GITHUB_TOKEN: token, GITHUB_REPOSITORY: repo, SOLO_REPORTE } = process.env;
  const sitio = process.env.SITIO_URL || 'https://achautla.github.io/Cuenfis/';
  const fecha = new Intl.DateTimeFormat('es-MX', { timeZone: 'America/Mexico_City', dateStyle: 'long', timeStyle: 'short' }).format(new Date());
  const resultados = await revisarTodo({ token, repo, sitio });
  const icono = { ok: '✅', aviso: '🟡', falla: '🔴' };
  const lineas = resultados.map((r) => `- ${icono[r.nivel]} ${r.titulo}${r.detalle ? `: ${r.detalle.replace(/\n/g, ' · ')}` : ''}`);
  let nota = 'solo reporte';
  if (token && repo && SOLO_REPORTE !== '1') nota = await gestionarAviso({ token, repo, resultados, fecha }).catch((e) => `no se pudo gestionar el aviso: ${e.message}`);
  const resumen = ['# Salud de Cuenfis', '', `Revisión del ${fecha} (${nota}).`, '', ...lineas].join('\n');
  console.log(resumen);
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, resumen + '\n');
  if (resultados.some((r) => r.nivel === 'falla')) process.exit(1);
}

if (import.meta.url === `file://${process.argv[1]}`) main();
