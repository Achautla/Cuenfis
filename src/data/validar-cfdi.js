// Pregunta al SAT (a través de la función validar-cfdi de Supabase) si un CFDI está vigente.
import * as nube from './nube.js';

export async function validarAnteSat(datos) {
  if (!nube.disponible || !nube.sb) throw new Error('Validar facturas necesita conexión con la nube.');
  const { data } = await nube.sb.auth.getSession();
  const token = data.session?.access_token;
  if (!token) throw new Error('Inicia sesión en Cuenta y nube para validar facturas ante el SAT.');
  let r;
  try {
    r = await fetch(`${nube.URL_SB}/functions/v1/validar-cfdi`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, apikey: nube.KEY_SB, 'Content-Type': 'application/json' },
      body: JSON.stringify(datos),
    });
  } catch { throw new Error('Sin conexión. Intenta de nuevo cuando tengas internet.'); }
  const j = await r.json().catch(() => ({}));
  if (!r.ok || !j.ok) throw new Error(j.mensaje ?? 'El SAT no respondió. Intenta más tarde.');
  return j;
}
