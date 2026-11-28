// Cierre de año: lo que todavía se puede hacer antes del 31 de diciembre para la anual,
// con las reglas que la app ya calcula (topes de deducciones, aportaciones al retiro, CFDI pendientes).
import { params, r2, isrTarifa } from './fiscal.js';

const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);

export function cierreAnio(foto, y = +foto.hoy.slice(0, 4), hoy = foto.hoy) {
  const an = foto.anual(y);
  const p = params(y);
  const ded = an.deducciones;
  const out = { anio: y, diasRestantes: Math.max(0, dias(hoy, `${y}-12-31`)), tieneSueldos: an.tieneSueldos };

  if (an.tieneSueldos && an.sueldos.ingresos > 0) {
    const faltaGeneral = r2(Math.max(0, ded.limGeneral - ded.aplicables.general));
    const faltaAfore = r2(Math.max(0, ded.limAfore - ded.aplicables.afore));
    // Lo que ahorrarías de ISR si usaras todo lo que falta (la base no puede quedar negativa)
    const baseCon = Math.max(0, an.base - faltaGeneral - faltaAfore);
    const ahorroMax = r2(isrTarifa(an.base, p.tarifaAnual) - isrTarifa(baseCon, p.tarifaAnual));
    out.deducciones = { usado: ded.aplicables.general, limite: ded.limGeneral, falta: faltaGeneral };
    out.retiro = { usado: ded.aplicables.afore, limite: ded.limAfore, falta: faltaAfore };
    out.ahorroMax = ahorroMax;
    out.tasaMarginal = an.base > 0 && faltaGeneral + faltaAfore > 0 && ahorroMax > 0 ? r2(ahorroMax / (an.base - baseCon) * 100) / 100 : null;
  }

  // Gastos y cobros del año que aún no cumplen por falta de CFDI o por la forma de pago
  const delAnio = foto.movs.filter((m) => m.fecha.startsWith(String(y)));
  const sinCumplir = delAnio.filter((m) => m.tipo === 'salida' && m.d.clase === 'deduccion' && !m.d.deducible);
  const actividadSinCfdi = delAnio.filter((m) => m.tipo === 'salida' && m.d.clase === 'actividad' && !m.cfdi);
  const cobrosSinCfdi = delAnio.filter((m) => m.tipo === 'entrada' && m.d.fiscal && m.d.regimen !== 'sueldos' && !m.cfdi);
  const resumen = (xs) => ({ n: xs.length, monto: r2(xs.reduce((s, m) => s + m.monto, 0)) });
  out.pendientes = { deducciones: resumen(sinCumplir), actividad: resumen(actividadSinCfdi), cobros: resumen(cobrosSinCfdi) };
  out.hayAcciones = !!(out.deducciones?.falta || out.retiro?.falta || sinCumplir.length || actividadSinCfdi.length || cobrosSinCfdi.length);
  return out;
}
