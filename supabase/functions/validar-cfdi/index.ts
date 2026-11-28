// Validar un CFDI ante el SAT: dice si la factura está vigente, cancelada o no existe.
// El navegador no puede llamar directo al servicio del SAT (no permite CORS), por eso pasa por aquí.
// Exige sesión iniciada. No guarda nada: solo reenvía la consulta y regresa el resultado.
import { createClient } from 'npm:@supabase/supabase-js@2';
import { SERVICIO, ACCION, revisarDatos, sobre, leerRespuesta } from '../_shared/sat-cfdi.js';

const ORIGENES = (Deno.env.get('ORIGENES_PERMITIDOS') ??
  'https://achautla.github.io,capacitor://localhost,https://localhost,http://localhost,http://localhost:5173').split(',');

function cors(origen: string | null) {
  const ok = origen && ORIGENES.includes(origen);
  return {
    'Access-Control-Allow-Origin': ok ? origen! : ORIGENES[0],
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-cuenfis-cron',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin',
  };
}
const json = (c: unknown, s: number, h: Record<string, string>) => new Response(JSON.stringify(c), { status: s, headers: { ...h, 'Content-Type': 'application/json' } });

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

Deno.serve(async (req) => {
  const h = cors(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response('ok', { headers: h });
  if (req.method !== 'POST') return json({ error: 'metodo' }, 405, h);
  const url = Deno.env.get('SUPABASE_URL')!;

  // Sesión del usuario, o la clave interna del servidor (para la prueba programada)
  const token = req.headers.get('Authorization')?.replace(/^Bearer\s+/i, '') ?? '';
  const interna = req.headers.get('x-cuenfis-cron') ?? '';
  let permitido = false;
  if (interna) {
    const admin = createClient(url, llave('SUPABASE_SERVICE_ROLE_KEY', 'SUPABASE_SECRET_KEYS'), { auth: { persistSession: false } });
    const { data: aj } = await admin.from('ajustes_servidor').select('valor').eq('clave', 'indicadores_cron').maybeSingle();
    permitido = !!aj?.valor && iguales(interna, aj.valor);
  } else if (token) {
    const c = createClient(url, llave('SUPABASE_ANON_KEY', 'SUPABASE_PUBLISHABLE_KEYS'), { global: { headers: { Authorization: `Bearer ${token}` } } });
    const { data: u } = await c.auth.getUser(token);
    permitido = !!u?.user;
  }
  if (!permitido) return json({ error: 'sin_sesion', mensaje: 'Inicia sesión para validar facturas.' }, 401, h);

  let b: unknown;
  try { b = JSON.parse((await req.text()).slice(0, 2000)); } catch { return json({ error: 'json' }, 400, h); }
  const r = revisarDatos(b);
  if (!r.ok) return json({ error: 'peticion', campo: r.campo }, 400, h);

  try {
    const s = await fetch(SERVICIO, {
      method: 'POST',
      headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${ACCION}"`, Accept: 'text/xml' },
      body: sobre(r.datos),
      signal: AbortSignal.timeout(15000),
    });
    const texto = await s.text();
    if (!s.ok) return json({ error: 'sat', mensaje: 'El SAT no respondió. Intenta más tarde.', http: s.status }, 502, h);
    return json({ ok: true, ...leerRespuesta(texto), consultado: new Date().toISOString() }, 200, h);
  } catch (e) {
    return json({ error: 'sat', mensaje: 'El SAT no respondió. Intenta más tarde.', detalle: String((e as Error)?.name ?? '') }, 502, h);
  }
});
