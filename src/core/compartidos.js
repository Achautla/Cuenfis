// Gastos compartidos: dividir un gasto con tu pareja, familia o amigos y llevar quién le debe a quién.
// Las personas no tienen cuenta en la app: solo un nombre. Los saldos no se guardan, se calculan:
//  - un gasto tuyo con mov.compartido = [{ persona, monto }] → esa persona te debe su parte
//  - una anotación (estado.anotaciones) → alguien pagó por ti (le debes) o tú pagaste por alguien fuera de la app (te debe)
//  - un movimiento con mov.liquida = persona → un pago entre ustedes (entrada: te pagó; salida: le pagaste)
import { r2 } from './fiscal.js';

export const personas = (estado) => (Array.isArray(estado?.personas) ? estado.personas : []);
export const anotaciones = (estado) => (Array.isArray(estado?.anotaciones) ? estado.anotaciones : []);
export const persona = (estado, id) => personas(estado).find((p) => p.id === id) ?? null;

/** Lo que otros te deben de este gasto (nunca más que el gasto). */
export function partesDeOtros(mov) {
  if (mov?.tipo !== 'salida' || !Array.isArray(mov.compartido)) return 0;
  const t = mov.compartido.reduce((s, p) => s + (Number(p.monto) > 0 ? Number(p.monto) : 0), 0);
  return r2(Math.min(t, Number(mov.monto) || 0));
}

/** Tu parte de un gasto compartido, como fracción del total (1 si no es compartido). */
export function fraccionPropia(mov) {
  const monto = Number(mov?.monto) || 0;
  if (!(monto > 0)) return 1;
  return (monto - partesDeOtros(mov)) / monto;
}

/**
 * Partes iguales entre tú y `n` personas. Los centavos que sobran se quedan en tu parte,
 * para que la suma siempre sea exacta.
 */
export function partesIguales(monto, n) {
  const total = Math.round((Number(monto) || 0) * 100);
  if (!(n > 0) || !(total > 0)) return [];
  const cada = Math.floor(total / (n + 1));
  return Array.from({ length: n }, () => cada / 100);
}

/** Saldo con cada persona. saldo > 0: te debe. saldo < 0: le debes. Con su historial, del más nuevo al más viejo. */
export function saldos(estado) {
  const filas = new Map(personas(estado).map((p) => [p.id, { persona: p, saldo: 0, historial: [] }]));
  const de = (id) => filas.get(id);
  for (const m of estado?.movimientos ?? []) {
    if (m.tipo === 'salida' && Array.isArray(m.compartido)) {
      // Igual que partesDeOtros: si las partes suman más que el gasto, se ajustan para no deber de más
      const suma = m.compartido.reduce((t, p) => t + (Number(p.monto) > 0 ? Number(p.monto) : 0), 0);
      const escala = suma > (Number(m.monto) || 0) && suma > 0 ? (Number(m.monto) || 0) / suma : 1;
      for (const p of m.compartido) {
        const f = de(p.persona); const v = r2((Number(p.monto) || 0) * escala);
        if (!f || !(v > 0)) continue;
        f.saldo += v;
        f.historial.push({ fecha: m.fecha, tipo: 'gasto', monto: v, total: m.monto, texto: m.nota || m.contraparte || '', mov: m.id });
      }
    }
    if (m.liquida && (m.tipo === 'entrada' || m.tipo === 'salida')) {
      const f = de(m.liquida); if (!f) continue;
      const v = Number(m.monto) || 0;
      f.saldo += m.tipo === 'entrada' ? -v : v;
      f.historial.push({ fecha: m.fecha, tipo: m.tipo === 'entrada' ? 'te_pago' : 'le_pagaste', monto: v, texto: m.nota || '', mov: m.id });
    }
  }
  for (const a of anotaciones(estado)) {
    const f = de(a.persona); const v = Number(a.monto) || 0;
    if (!f || !(v > 0)) continue;
    f.saldo += a.pago === 'yo' ? v : -v;
    f.historial.push({ fecha: a.fecha, tipo: a.pago === 'yo' ? 'pagaste_tu' : 'pago_por_ti', monto: v, texto: a.concepto || '', anotacion: a.id });
  }
  return [...filas.values()].map((f) => ({ ...f, saldo: r2(f.saldo), historial: f.historial.sort((a, b) => b.fecha.localeCompare(a.fecha)) }))
    .sort((a, b) => Math.abs(b.saldo) - Math.abs(a.saldo) || a.persona.nombre.localeCompare(b.persona.nombre));
}

export function totales(estado) {
  const s = saldos(estado);
  return { teDeben: r2(s.filter((x) => x.saldo > 0).reduce((t, x) => t + x.saldo, 0)), debes: r2(-s.filter((x) => x.saldo < 0).reduce((t, x) => t + x.saldo, 0)) };
}

/** ¿Se puede quitar a esta persona? Solo si no aparece en ningún movimiento ni anotación. */
export function personaEnUso(estado, id) {
  return (estado?.movimientos ?? []).some((m) => m.liquida === id || (Array.isArray(m.compartido) && m.compartido.some((p) => p.persona === id)))
    || anotaciones(estado).some((a) => a.persona === id);
}

/* ---------- Acciones puras ---------- */

export function agregarPersona(estado, p) {
  const nombre = String(p.nombre ?? '').trim().slice(0, 40);
  if (!nombre) return estado;
  return { ...estado, personas: [...personas(estado), { id: p.id, nombre }] };
}
export function renombrarPersona(estado, id, nombre) {
  const n = String(nombre ?? '').trim().slice(0, 40);
  if (!n) return estado;
  return { ...estado, personas: personas(estado).map((p) => (p.id === id ? { ...p, nombre: n } : p)) };
}
export function quitarPersona(estado, id) {
  if (personaEnUso(estado, id)) return estado;
  return { ...estado, personas: personas(estado).filter((p) => p.id !== id) };
}
export function anotar(estado, a) {
  return { ...estado, anotaciones: [...anotaciones(estado), a] };
}
export function quitarAnotacion(estado, id) {
  return { ...estado, anotaciones: anotaciones(estado).filter((a) => a.id !== id) };
}
