// Lo que muestra el widget "Mi dinero" de Android. El widget no calcula: recibe este texto ya listo.
import { periodo, rangoMes, ym } from './motor.js';
import { recordatorios } from './recordatorios.js';

const MESES = ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'];
const mx = new Intl.NumberFormat('es-MX', { style: 'currency', currency: 'MXN' });
const pesos = (n) => mx.format(Number(n) || 0).replace('MX$', '$');

/**
 * @param {object} estado
 * @param {object} foto resultado de calcular()
 * @param {{oculto?:boolean, ahora?:Date, sinNube?:boolean}} opciones oculto: con huella activa no se ven cifras
 * @returns {{listo:boolean, oculto:boolean, etiqueta:string, disponible:string, detalle:string, proximo:string, actualizado:string}}
 */
export function resumenWidget(estado, foto, { oculto = false, ahora = new Date(), sinNube = false } = {}) {
  const hh = `${String(ahora.getHours()).padStart(2, '0')}:${String(ahora.getMinutes()).padStart(2, '0')}`;
  if (!estado?.perfil || !foto) return { listo: false, oculto: false, etiqueta: 'Cuenfis', disponible: '', detalle: '', proximo: '', actualizado: '' };
  const k = ym(foto.hoy);
  const mesNombre = MESES[+k.slice(5, 7) - 1];
  if (oculto) {
    return { listo: true, oculto: true, etiqueta: 'Disponible real', disponible: '$ •••••', detalle: 'Abre la app para ver tus cifras', proximo: '', actualizado: '' };
  }
  const [a, z] = rangoMes(k);
  const mes = periodo(foto, a, z);
  const prox = recordatorios(estado, foto, foto.hoy, { sinNube }).find((x) => x.nivel !== 'info');
  return {
    listo: true,
    oculto: false,
    etiqueta: 'Disponible real',
    disponible: pesos(foto.balance.disponible),
    detalle: `Gastos de ${mesNombre}: ${pesos(mes.gastos)}`,
    proximo: prox ? String(prox.titulo ?? '').slice(0, 80) : '',
    actualizado: hh,
  };
}

/** Acciones que llegan desde el widget o los atajos del ícono. */
export const ACCIONES = {
  gasto: { tipo: 'salida' },
  ingreso: { tipo: 'entrada' },
  ticket: { tipo: 'salida', ticket: true },
};
