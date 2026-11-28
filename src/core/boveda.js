// Bóveda fiscal: los documentos que pide la declaración anual, ordenados por año.
// Aquí solo vive la lógica (sin archivos ni pantalla): qué tipos hay, qué te toca juntar cada año
// según tus ingresos, y las acciones puras que cambian estado.boveda.
import { institucionesConIntereses } from './rendimientos.js';
import { regimenesEnRango } from './regimen.js';

export const TIPOS_DOC = {
  csf: { nombre: 'Constancia de situación fiscal', corto: 'Constancia fiscal', ico: 'landmark', texto: 'Se descarga del portal del SAT. Confirma tu RFC, régimen y domicilio fiscal.' },
  sueldos: { nombre: 'Constancia de sueldos y retenciones', corto: 'Constancia de sueldos', ico: 'briefcase', texto: 'Te la da tu patrón. Trae lo que ganaste y el ISR que te retuvieron en el año.' },
  nomina: { nombre: 'Recibo de nómina (CFDI)', corto: 'Recibo de nómina', ico: 'receipt', texto: 'Los recibos timbrados de cada pago de sueldo.' },
  intereses: { nombre: 'Constancia de intereses', corto: 'Constancia de intereses', ico: 'trending', texto: 'La emite cada banco, SOFIPO o casa de bolsa. Trae el interés real y el ISR retenido.' },
  retiro: { nombre: 'Aportación voluntaria al retiro', corto: 'Aportación al retiro', ico: 'piggy', texto: 'Constancia de tu AFORE o plan personal de retiro, si vas a deducirla.' },
  anual: { nombre: 'Acuse de la declaración anual', corto: 'Acuse de la anual', ico: 'file', texto: 'El acuse y la declaración que presentaste en abril.' },
  opinion: { nombre: 'Opinión de cumplimiento', corto: 'Opinión de cumplimiento', ico: 'check-circle', texto: 'Dice si estás al corriente con el SAT. Te la pueden pedir para un crédito o un contrato.' },
  otro: { nombre: 'Otro documento fiscal', corto: 'Otro', ico: 'file', texto: 'Requerimientos, cartas invitación, pagos de derechos o lo que quieras guardar.' },
};

/** Tipos que puede tener un archivo. El bucket de la nube acepta los mismos. */
export const TIPOS_ARCHIVO = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic', 'text/xml', 'application/xml'];
export const MAX_NUBE = 5 * 1024 * 1024;
export const MAX_LOCAL = 10 * 1024 * 1024;

export const documentos = (estado) => (Array.isArray(estado?.boveda) ? estado.boveda : []);
export const delAnio = (estado, y) => documentos(estado).filter((d) => d.anio === y)
  .sort((a, b) => Object.keys(TIPOS_DOC).indexOf(a.tipo) - Object.keys(TIPOS_DOC).indexOf(b.tipo) || String(b.en).localeCompare(String(a.en)));

/** Años para elegir: del más reciente al más antiguo, desde que usas la app o tienes documentos. */
export function aniosBoveda(estado, hoy) {
  const y = +hoy.slice(0, 4);
  const desde = [
    ...documentos(estado).map((d) => d.anio),
    ...(estado?.perfil?.regimenes ?? []).map((r) => +String(r.desde ?? '').slice(0, 4)).filter(Boolean),
    ...(estado?.movimientos ?? []).map((m) => +String(m.fecha ?? '').slice(0, 4)).filter(Boolean),
  ];
  const min = Math.max(y - 10, Math.min(y, ...desde));
  const out = [];
  for (let a = y; a >= min; a--) out.push(a);
  return out;
}

/** Tipo de archivo aceptado. Algunos teléfonos mandan el XML sin tipo, por eso también se ve la extensión. */
export function tipoArchivo(file) {
  const t = String(file?.type ?? '').toLowerCase();
  if (TIPOS_ARCHIVO.includes(t)) return t;
  const ext = String(file?.name ?? '').toLowerCase().split('.').pop();
  return { pdf: 'application/pdf', jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', heic: 'image/heic', xml: 'text/xml' }[ext] ?? '';
}

/**
 * Lo que te toca juntar para la anual del año `y`, según lo que registraste.
 * Cada punto dice por qué te lo pedimos y qué documentos de la bóveda lo cumplen.
 */
export function pendientesAnio(estado, foto, y) {
  const docs = delAnio(estado, y);
  const de = (tipo, f = () => true) => docs.filter((d) => d.tipo === tipo && f(d));
  const hoyY = +foto.hoy.slice(0, 4);
  const out = [];

  out.push({ clave: 'csf', tipo: 'csf', titulo: TIPOS_DOC.csf.nombre, porque: `Una actualizada en ${y}, para confirmar tu RFC y tus regímenes.`, docs: de('csf') });

  const regs = regimenesEnRango(estado?.perfil ?? {}, `${y}-01-01`, `${y}-12-31`);
  const an = y <= hoyY ? foto.anual(y) : null;
  if (regs.includes('sueldos') || an?.tieneSueldos || an?.sueldos?.recibos > 0) {
    const recibos = de('nomina');
    out.push({ clave: 'sueldos', tipo: 'sueldos', titulo: TIPOS_DOC.sueldos.nombre, porque: 'Tuviste sueldos. Si cambiaste de trabajo, pide una a cada patrón.', docs: de('sueldos'), extra: recibos.length ? `${recibos.length} recibo${recibos.length === 1 ? '' : 's'} de nómina guardado${recibos.length === 1 ? '' : 's'}` : '' });
  }

  for (const c of institucionesConIntereses(estado, foto, y)) {
    const inst = c.rendimiento?.institucion || c.nombre;
    out.push({ clave: `intereses:${c.id}`, tipo: 'intereses', cuenta: c.id, titulo: `${TIPOS_DOC.intereses.nombre} · ${inst}`, porque: `Tu cuenta «${c.nombre}» generó intereses en ${y}.`, docs: de('intereses', (d) => d.cuenta === c.id) });
  }

  if (an?.deducciones?.aplicables?.afore > 0) {
    out.push({ clave: 'retiro', tipo: 'retiro', titulo: TIPOS_DOC.retiro.nombre, porque: 'Registraste aportaciones al retiro que vas a deducir.', docs: de('retiro') });
  }

  // La anual se presenta en abril del año siguiente: el acuse se pide a partir de entonces
  if (foto.hoy >= `${y + 1}-04-01`) {
    out.push({ clave: 'anual', tipo: 'anual', titulo: TIPOS_DOC.anual.nombre, porque: `La de ${y} se presentó en abril de ${y + 1}.`, docs: de('anual'), opcional: !an?.obligado });
  }
  return out.map((p) => ({ ...p, hecho: p.docs.length > 0 }));
}

/** Acuses de las declaraciones mensuales del año, que se guardan en «Mi declaración». */
export function acusesMensuales(estado, y) {
  const decl = Object.entries(estado?.declaraciones ?? {}).filter(([k, d]) => k.startsWith(`${y}-`) && d?.estado && d.estado !== 'pendiente');
  return { presentadas: decl.length, conArchivo: decl.filter(([, d]) => d.acuse?.ruta || d.acuse?.archivo).length };
}

/** Resumen corto para otras pantallas (la anual). */
export function resumenAnio(estado, foto, y) {
  const p = pendientesAnio(estado, foto, y).filter((x) => !x.opcional);
  return { total: p.length, listos: p.filter((x) => x.hecho).length, documentos: delAnio(estado, y).length };
}

/* ---------- Acciones puras sobre estado.boveda ---------- */

export function agregarDocumento(estado, doc) {
  return { ...estado, boveda: [...documentos(estado), doc] };
}
export function cambiarDocumento(estado, id, cambios) {
  return { ...estado, boveda: documentos(estado).map((d) => (d.id === id ? { ...d, ...cambios } : d)) };
}
export function quitarDocumento(estado, id) {
  return { ...estado, boveda: documentos(estado).filter((d) => d.id !== id) };
}
