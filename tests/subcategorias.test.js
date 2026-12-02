// Subcategorías de gasto: catálogo coherente, íconos que existen y sugerencia por comercio.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CATEGORIAS, SUBCATEGORIAS, subcategoria, etiquetaCategoria, categoria } from '../src/data/catalogo.js';
import { sugerirSub, sugerirCategoria, aprendizaje } from '../src/core/autocategoria.js';

const iconos = readFileSync(new URL('../src/ui/icons.js', import.meta.url), 'utf8');
const existe = (n) => new RegExp(`^  '?${n}'?:`, 'm').test(iconos);

describe('Catálogo de subcategorías', () => {
  it('cada subcategoría cuelga de una categoría de gasto personal (nunca de una deducción) y tiene id único', () => {
    const ids = [];
    for (const [cat, subs] of Object.entries(SUBCATEGORIAS)) {
      const c = categoria(cat);
      expect(CATEGORIAS.some((x) => x.id === cat), cat).toBe(true);
      expect([c.tipo, c.clase]).toEqual(['salida', 'personal']);
      for (const s of subs) { ids.push(s.id); expect(s.nombre.length).toBeGreaterThan(2); }
    }
    expect(new Set(ids).size).toBe(ids.length);
  });
  it('todos los íconos de categorías y subcategorías existen', () => {
    const faltan = [...CATEGORIAS.map((c) => c.icono), ...Object.values(SUBCATEGORIAS).flat().map((s) => s.icono)].filter((n) => !existe(n));
    expect(faltan).toEqual([]);
  });
  it('etiqueta: la subcategoría solo cuenta dentro de su categoría', () => {
    expect(etiquetaCategoria('comida', 'supermercado')).toMatchObject({ nombre: 'Comida · Supermercado', corto: 'Supermercado', icono: 'cart' });
    expect(etiquetaCategoria('transporte', 'supermercado')).toMatchObject({ nombre: 'Transporte', icono: 'car' });
    expect(subcategoria('comida', undefined)).toBeNull();
  });
});

describe('Sugerencia de subcategoría', () => {
  it('por el nombre del comercio, solo dentro de la categoría elegida', () => {
    expect(sugerirSub('comida', { contraparte: 'WALMART SUPERCENTER 1234' })).toBe('supermercado');
    expect(sugerirSub('comida', { nota: 'Oxxo Insurgentes' })).toBe('tiendita');
    expect(sugerirSub('servicios', { contraparte: 'CFE Suministrador' })).toBe('luz');
    expect(sugerirSub('transporte', { contraparte: 'Uber' })).toBe('taxi');
    expect(sugerirSub('comida', { contraparte: 'Uber Eats' })).toBe('domicilio');
    expect(sugerirSub('transporte', { contraparte: 'Walmart' })).toBeNull();
    expect(sugerirSub('salud', { contraparte: 'Farmacia Guadalajara' })).toBeNull(); // deducción: sin subcategorías
  });
  it('lo que elegiste antes con ese comercio gana', () => {
    const movs = [{ tipo: 'salida', categoria: 'comida', sub: 'mercado', contraparte: 'Walmart', fecha: '2026-11-01' }];
    expect(sugerirSub('comida', { contraparte: 'Walmart' }, movs)).toBe('mercado');
  });
  it('no cambia la sugerencia de categoría que ya existía', () => {
    const movs = [{ tipo: 'salida', categoria: 'comida', sub: 'tiendita', contraparte: 'Oxxo', fecha: '2026-11-01' }];
    expect(sugerirCategoria({ tipo: 'salida', contraparte: 'Oxxo' }, { aprendido: aprendizaje(movs) })?.categoria).toBe('comida');
  });
});
