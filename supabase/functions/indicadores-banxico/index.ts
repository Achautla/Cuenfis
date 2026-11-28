// Indicadores de Banxico para Cuenfis: CETES a 28 días e inflación anual (INPC).
// La llama pg_cron una vez al día con una clave interna. Sin IA: lee la API SIE y guarda los números.
// Requiere el secreto BANXICO_TOKEN (gratuito, se pide en https://www.banxico.org.mx/SieAPIRest/service/v1/token).
import { createClient } from 'npm:@supabase/supabase-js@2';
import { API, SERIES, leerRespuesta, filasIndicadores } from '../_shared/banxico.js';

const json = (c: unknown, s = 200) => new Response(JSON.stringify(c), { status: s, headers: { 'Content-Type': 'application/json' } });

function llave(clasica: string, nueva: string) {
  const v = Deno.env.get(clasica);
  if (v) return v;
  try { const j = JSON.parse(Deno.env.get(nueva) ?? '{}'); return j.default ?? Object.values(j)[0] as string; } catch { return ''; }
}

function iguales(a: string, b: string) {
  if (a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function sie(ruta: string, token: string) {
  const r = await fetch(`${API}${ruta}`, { headers: { 'Bmx-Token': token, Accept: 'application/json' }, signal: AbortSignal.timeout(20000) });
  if (!r.ok) throw new Error(`banxico ${r.status}`);
  return leerRespuesta(await r.json());
}

Deno.serve(async (req) => {
  if (req.method !== 'POST') return json({ error: 'metodo' }, 405);
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, llave('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), { auth: { persistSession: false } });
  const { data: aj } = await admin.from('ajustes_servidor').select('valor').eq('clave', 'indicadores_cron').maybeSingle();
  if (!aj?.valor || !iguales(req.headers.get('x-cuenfis-cron') ?? '', aj.valor)) return json({ error: 'no_autorizado' }, 401);

  const token = Deno.env.get('BANXICO_TOKEN');
  if (!token) return json({ error: 'falta_BANXICO_TOKEN' }, 500);

  const hoy = new Date().toISOString().slice(0, 10);
  const hace = new Date(Date.now() - 430 * 864e5).toISOString().slice(0, 10); // 14 meses de INPC para la inflación anual
  try {
    const [cetes, inpc] = await Promise.all([
      sie(`/series/${SERIES.cetes28.id}/datos/oportuno`, token),
      sie(`/series/${SERIES.inpc.id}/datos/${hace}/${hoy}`, token),
    ]);
    const filas = filasIndicadores({ ...cetes, ...inpc }).map((f) => ({ ...f, actualizado: new Date().toISOString() }));
    if (filas.length) {
      const { error } = await admin.from('indicadores').upsert(filas, { onConflict: 'serie' });
      if (error) return json({ error: 'guardar', detalle: error.message }, 500);
    }
    return json({ ok: true, filas: filas.map((f) => [f.serie, f.valor, f.fecha]) });
  } catch (e) {
    return json({ error: 'banxico', detalle: String((e as Error)?.message ?? e) }, 502);
  }
});
