import { describe, it, expect } from 'vitest';
import { revisarIndicadores, revisarNoticias, revisarReglas, revisarFlujos, revisarRama, cuerpoAviso } from '../scripts/salud.mjs';

const ahora = new Date('2026-12-02T15:00:00Z');
const fila = (serie, horas, fecha = '2026-12-01') => ({ serie, valor: 1, fecha, actualizado: new Date(ahora - horas * 3600e3).toISOString() });
const todas = (horas, fecha) => ['usd_fix', 'eur_fix', 'cetes28', 'inflacion_anual', 'inpc'].map((s) => fila(s, horas, fecha));

describe('vigilante de salud', () => {
  it('indicadores al día', () => {
    expect(revisarIndicadores(todas(2), ahora).nivel).toBe('ok');
  });
  it('indicadores sin actualizar (token vencido, cron apagado) es falla y dice cuáles', () => {
    const r = revisarIndicadores([...todas(2).filter((f) => f.serie !== 'eur_fix'), fila('eur_fix', 50)], ahora);
    expect(r.nivel).toBe('falla');
    expect(r.detalle).toContain('eur_fix');
    expect(r.que).toContain('BANXICO_TOKEN');
  });
  it('una serie que falta también es falla', () => {
    expect(revisarIndicadores(todas(2).filter((f) => f.serie !== 'usd_fix'), ahora).nivel).toBe('falla');
  });
  it('FIX atrasado más de 6 días es falla; un puente no', () => {
    expect(revisarIndicadores(todas(2, '2026-11-20'), ahora).nivel).toBe('falla');
    expect(revisarIndicadores(todas(2, '2026-11-28'), ahora).nivel).toBe('ok');
  });
  it('noticias', () => {
    expect(revisarNoticias(new Date(ahora - 5 * 3600e3).toISOString(), ahora).nivel).toBe('ok');
    expect(revisarNoticias(new Date(ahora - 40 * 3600e3).toISOString(), ahora).nivel).toBe('falla');
    expect(revisarNoticias(undefined, ahora).nivel).toBe('falla');
  });
  it('reglas: recordatorio en diciembre, gracia en enero, falla después', () => {
    expect(revisarReglas([2025, 2026], ahora)).toMatchObject({ nivel: 'aviso', titulo: expect.stringContaining('2027') });
    expect(revisarReglas([2025, 2026, 2027], ahora).nivel).toBe('ok');
    expect(revisarReglas([2025, 2026], new Date('2027-01-10T18:00:00Z')).nivel).toBe('aviso');
    expect(revisarReglas([2025, 2026], new Date('2027-01-20T18:00:00Z')).nivel).toBe('falla');
    expect(revisarReglas([2026], new Date('2026-06-01T18:00:00Z')).nivel).toBe('ok');
  });
  it('reglas: usa la fecha de la Ciudad de México (31 dic 8 p. m. sigue siendo 2026)', () => {
    expect(revisarReglas([2026], new Date('2027-01-01T02:00:00Z')).titulo).toContain('2027');
    expect(revisarReglas([2026], new Date('2027-01-01T02:00:00Z')).nivel).toBe('aviso');
  });
  it('rama principal', () => {
    expect(revisarRama('main').nivel).toBe('ok');
    const r = revisarRama('claude/project-thread-m1p1yl');
    expect(r.nivel).toBe('falla');
    expect(r.que).toContain('Default branch');
  });
  it('flujos: falla si el último de alguno no pasó; ignora los que no han corrido', () => {
    const ok = { conclusion: 'success', html_url: 'u' };
    expect(revisarFlujos({ 'publicar.yml': ok, 'pruebas.yml': ok }).nivel).toBe('ok');
    const r = revisarFlujos({ 'publicar.yml': ok, 'vigilar-reglas.yml': { conclusion: 'failure', html_url: 'https://x/1' } });
    expect(r.nivel).toBe('falla');
    expect(r.detalle).toContain('Vigilante del DOF');
  });
  it('el aviso explica qué hacer y lista lo que sí funciona', () => {
    const t = cuerpoAviso([revisarRama('vieja'), revisarNoticias(new Date(ahora - 3600e3).toISOString(), ahora)], '2 de diciembre');
    expect(t).toContain('🔴 La rama principal');
    expect(t).toContain('Qué hacer');
    expect(t).toContain('Noticias al día');
  });
});
