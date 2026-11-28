// Recordatorios: lo que el usuario debe atender pronto, según SU régimen y sus datos.
// Funciones puras: sirven para la pantalla de Avisos y para las notificaciones del dispositivo.
import { vigente, vigenteEnRango } from './regimen.js';
import { estadoTarjeta } from './deudas.js';
import { pendientesRecurrentes, resumenClientes } from './agenda.js';
import { estadoPresupuestos } from './presupuestos.js';
import { ym } from './motor.js';
import { r2, params, fechaLimiteMensual } from './fiscal.js';
import { cuentaRinde, estadoRendimiento, institucionesConIntereses } from './rendimientos.js';
import { cierreAnio } from './cierre.js';
import { moduloActivo } from './modulos.js';

const dias = (a, b) => Math.round((Date.parse(b) - Date.parse(a)) / 864e5);
const pad = (n) => String(n).padStart(2, '0');
const nombreMesCorto = (k) => ['enero', 'febrero', 'marzo', 'abril', 'mayo', 'junio', 'julio', 'agosto', 'septiembre', 'octubre', 'noviembre', 'diciembre'][+k.slice(5) - 1];
const fmt = (n) => '$' + r2(n).toLocaleString('es-MX', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * @param {{sinNube?: boolean}} opciones sinNube: el usuario no tiene sesión en la nube (para el aviso de respaldo)
 * @returns {{id, nivel: 'urgente'|'pronto'|'info', titulo, texto, fecha, ruta}[]} ordenados por urgencia y fecha
 */
export function recordatorios(estado, foto, hoy = foto.hoy, opciones = {}) {
  const out = [];
  const [y, m] = hoy.split('-').map(Number);

  // Declaraciones mensuales RESICO: vencen el día 17 del mes siguiente (art. 113-E)
  for (const mes of Object.values(foto.meses)) {
    if (mes.futuro || mes.estado === 'pagada' || !mes.cerrado) continue;
    if (mes.estado === 'presentada' && !mes.totalPagar) continue; // presentada en ceros: ya no hay nada que hacer
    const limite = fechaLimiteMensual(mes.clave);
    const d = dias(hoy, limite);
    const vencida = d < 0;
    if (!vencida && d > 10) continue;
    out.push({ id: `decl-${mes.clave}-${mes.estado}`, nivel: vencida || d <= 3 ? 'urgente' : 'pronto', fecha: limite, ruta: 'declaracion',
      titulo: vencida ? `Declaración de ${nombreMesCorto(mes.clave)} vencida` : `Declaración de ${nombreMesCorto(mes.clave)}: ${d === 0 ? 'vence hoy' : `faltan ${d} días`}`,
      texto: mes.estado === 'presentada' ? `Ya la presentaste; falta pagar ${fmt(mes.totalPagar)}.` : mes.totalPagar ? `Total estimado ${fmt(mes.totalPagar)} (ISR + IVA).` : 'Preséntala en ceros aunque no hayas cobrado.' });
  }

  // Tarjetas: fecha límite de pago
  for (const c of foto.cuentas.filter((x) => x.tipo === 'credito')) {
    const t = estadoTarjeta(foto, c, hoy);
    if (!t.configurada || t.cubierto || t.pagoSinIntereses <= 0) continue;
    if (t.diasParaPagar > 5) continue;
    out.push({ id: `tdc-${c.id}-${t.limitePago}`, nivel: t.diasParaPagar <= 2 ? 'urgente' : 'pronto', fecha: t.limitePago, ruta: 'deudas',
      titulo: t.diasParaPagar < 0 ? `Pago de ${c.nombre} vencido` : `Paga ${c.nombre} ${t.diasParaPagar === 0 ? 'hoy' : `en ${t.diasParaPagar} días`}`,
      texto: `${fmt(t.pagoSinIntereses)} para no generar intereses.` });
  }

  // Recurrentes por confirmar
  const pend = pendientesRecurrentes(estado, hoy);
  if (pend.length) out.push({ id: `rec-${pend.map((p) => p.rec.id + p.fecha).join('|')}`, nivel: 'pronto', fecha: pend[0].fecha, ruta: 'recurrentes',
    titulo: pend.length === 1 ? `Confirma ${pend[0].rec.nombre}` : `${pend.length} recurrentes por confirmar`,
    texto: pend.slice(0, 3).map((p) => p.rec.nombre).join(', ') });

  // Facturas vencidas (solo a quien factura)
  if ((estado.facturas ?? []).length) {
    const cx = resumenClientes(estado, hoy);
    if (cx.vencido > 0) out.push({ id: `cxc-${cx.vencido}`, nivel: 'pronto', fecha: hoy, ruta: 'clientes',
      titulo: `Te deben ${fmt(cx.vencido)} vencidos`, texto: 'Da seguimiento a tus clientes.' });
  }

  // Presupuestos excedidos este mes
  const pres = estadoPresupuestos(foto, estado.presupuestos ?? {}, ym(hoy));
  const exc = pres.filas.filter((f) => f.nivel === 'excedido');
  if (exc.length) out.push({ id: `pres-${ym(hoy)}-${exc.map((f) => f.categoria).join('|')}`, nivel: 'info', fecha: hoy, ruta: 'presupuestos',
    titulo: `${exc.length} presupuesto(s) excedido(s)`, texto: 'Revisa en qué categorías te pasaste este mes.' });

  // Anual de personas físicas: abril. Se avisa en marzo y abril a quien tuvo sueldos (u otro régimen que la presenta)
  const anioAnual = y - 1;
  if ((m === 3 || m === 4) && vigenteEnRango(foto.perfil, 'sueldos', `${anioAnual}-01-01`, `${anioAnual}-12-31`)) {
    const an = foto.anual(anioAnual);
    if (an.obligado || an.aFavor) out.push({ id: `anual-${anioAnual}`, nivel: m === 4 ? 'pronto' : 'info', fecha: `${y}-04-30`, ruta: 'declaracion',
      titulo: `Declaración anual ${anioAnual}: hasta el 30 de abril`,
      texto: an.aFavor ? `Saldo a favor estimado ${fmt(an.aFavor)}: preséntala para recuperarlo.` : `A cargo estimado ${fmt(an.aCargo)}.` });
  }

  // Rendimientos (función opcional): plazos que vencen y constancias de intereses para la anual
  if (moduloActivo(estado, 'rendimientos')) {
    for (const c of foto.cuentas.filter(cuentaRinde)) {
      const r = estadoRendimiento(foto, c, hoy);
      if (!r.plazo || r.plazo.diasParaVencer < 0 || r.plazo.diasParaVencer > 7) continue;
      out.push({ id: `plazo-${c.id}-${r.plazo.vence}`, nivel: 'pronto', fecha: r.plazo.vence, ruta: 'deudas',
        titulo: r.plazo.diasParaVencer === 0 ? `${c.nombre} vence hoy` : `${c.nombre} vence en ${r.plazo.diasParaVencer} días`,
        texto: r.plazo.reinvierte ? 'Se reinvierte solo. Revisa la tasa nueva.' : 'Decide si lo reinviertes o lo mueves a otra cuenta.' });
    }
    // Las instituciones entregan su constancia de intereses (CFDI de retenciones) a más tardar en febrero
    if (m >= 2 && m <= 4) {
      // Las que ya guardaste en la bóveda fiscal dejan de pedirse
      const guardadas = new Set((estado.boveda ?? []).filter((d) => d.tipo === 'intereses' && d.anio === y - 1).map((d) => d.cuenta));
      const inst = institucionesConIntereses(estado, foto, y - 1).filter((c) => !guardadas.has(c.id));
      if (inst.length) out.push({ id: `constancias-${y - 1}`, nivel: 'info', fecha: `${y}-04-30`, ruta: `boveda?a=${y - 1}`,
        titulo: `Descarga tus constancias de intereses de ${y - 1}`,
        texto: `De: ${inst.slice(0, 4).map((c) => c.nombre).join(', ')}${inst.length > 4 ? ' y otras' : ''}. Las necesitas para tu declaración anual; guárdalas en tu bóveda fiscal.` });
    }
  }

  // Cierre de año (función opcional): en noviembre y diciembre, lo que aún se puede hacer para la anual
  if (moduloActivo(estado, 'cierre') && m >= 11) {
    const ci = cierreAnio(foto, y, hoy);
    const falta = r2((ci.deducciones?.falta ?? 0) + (ci.retiro?.falta ?? 0));
    const sinCfdi = ci.pendientes.deducciones.n + ci.pendientes.actividad.n + ci.pendientes.cobros.n;
    if (ci.hayAcciones && (falta > 0 || sinCfdi)) out.push({ id: `cierre-${y}-${m}`, nivel: 'info', fecha: `${y}-12-31`, ruta: 'declaracion',
      titulo: `Cierre de ${y}: quedan ${ci.diasRestantes} días`,
      texto: [falta > 0 && ci.ahorroMax > 0 ? `Aún puedes deducir hasta ${fmt(falta)} (te ahorraría unos ${fmt(ci.ahorroMax)} de ISR).` : '',
        sinCfdi ? `${sinCfdi} movimiento(s) del año sin CFDI o sin cumplir requisitos.` : ''].filter(Boolean).join(' ') });
  }

  // Respaldo: quien no usa la nube lo pierde todo si pierde el teléfono. Un aviso al mes, se puede apagar.
  const resp = estado.preferencias?.respaldo ?? {};
  if (opciones.sinNube && resp.aviso !== false && (estado.movimientos ?? []).length) {
    const ultimo = resp.ultimo ?? null;
    if (!ultimo || dias(ultimo, hoy) >= 30) out.push({ id: `respaldo-${ym(hoy)}`, nivel: 'info', fecha: hoy, ruta: 'ajustes',
      titulo: ultimo ? `Tu último respaldo es del ${ultimo.slice(8, 10)} de ${nombreMesCorto(ultimo.slice(0, 7))}` : 'Descarga un respaldo de tus datos',
      texto: 'Tus datos solo están en este teléfono. Descarga un respaldo o crea una cuenta para guardarlos en la nube.' });
  }

  // RESICO cerca del límite anual de ingresos
  if (vigente(foto.perfil, 'resico', hoy)) {
    const ing = Object.values(foto.meses).filter((x) => x.clave.startsWith(String(y))).reduce((s, x) => s + x.total, 0);
    const lim = params(y).resico.limiteAnual;
    if (ing > lim * 0.8) out.push({ id: `limite-resico-${y}`, nivel: 'urgente', fecha: hoy, ruta: 'declaracion',
      titulo: 'Te acercas al límite de RESICO', texto: `Llevas ${fmt(ing)} de ${fmt(lim)} este año. Si lo pasas, sales del régimen.` });
  }

  const peso = { urgente: 0, pronto: 1, info: 2 };
  return out.sort((a, b) => peso[a.nivel] - peso[b.nivel] || a.fecha.localeCompare(b.fecha));
}
