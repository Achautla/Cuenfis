// Piezas de interfaz que comparten varias pantallas.
import { categoria, etiquetaCategoria, FORMAS_PAGO, PAGADORES, REGIMENES } from '../data/catalogo.js';
import { icon } from '../ui/icons.js';
import { esc, money, fechaLarga, pct } from '../ui/dom.js';
import { getEstado } from '../data/store.js';
import { persona } from '../core/compartidos.js';
import { enMoneda } from '../core/monedas.js';

export function chipsFiscales(m) {
  const d = m.d, c = [];
  if (m.tipo === 'transferencia') return '<span class="chip">Transferencia</span>';
  if (d.clase === 'impuestos') return '<span class="chip sat">Pago al SAT</span>';
  if (d.clase === 'ajuste') return '<span class="chip">Ajuste de saldo</span>';
  if (Number(m.msi) > 1) c.push(`<span class="chip info">${Number(m.msi)} MSI</span>`);
  if (m.porCobrar > 0) c.push(`<span class="chip info">Compartido · te deben ${money(m.porCobrar)}</span>`);
  if (m.liquida) c.push('<span class="chip">Pago compartido</span>');
  if (d.fiscal && d.regimen && d.regimen !== 'sueldos') c.push(m.cfdi ? '<span class="chip ok">CFDI</span>' : '<span class="chip warn">Sin CFDI</span>');
  // Resultado de validar ante el SAT (solo si se consultó ese mismo folio)
  const sat = m.cfdi && m.satEstado?.uuid && m.satEstado.uuid === String(m.uuid ?? '').toUpperCase() ? m.satEstado.estado : null;
  if (sat === 'cancelado') c.push('<span class="chip neg">CFDI cancelado</span>');
  else if (sat === 'no_encontrado') c.push('<span class="chip warn">CFDI no encontrado</span>');
  else if (sat === 'vigente') c.push('<span class="chip ok">Vigente en el SAT</span>');
  if (d.clase === 'deduccion') c.push(d.deducible ? '<span class="chip ok">Deducible</span>' : '<span class="chip warn">No deducible</span>');
  if (d.clase === 'actividad') c.push(d.ivaAcreditable ? '<span class="chip ok">IVA acreditable</span>' : '<span class="chip warn">IVA no acreditable</span>');
  if (m.tipo === 'entrada' && d.regimen && !d.fiscal) c.push('<span class="chip warn">Fuera de régimen</span>');
  if (d.estimado) c.push('<span class="chip info">Bruto estimado</span>');
  return c.join('');
}

export function itemMovimiento(m, foto) {
  const cat = m.tipo === 'transferencia' ? { nombre: 'Transferencia', icono: 'swap', color: '#475569' } : etiquetaCategoria(m.categoria, m.sub);
  const cta = foto.cuentas.find((c) => c.id === m.cuenta)?.nombre ?? '';
  const dest = m.tipo === 'transferencia' ? ` → ${esc(foto.cuentas.find((c) => c.id === m.cuentaDestino)?.nombre ?? '')}` : '';
  const signo = m.tipo === 'entrada' ? '+' : m.tipo === 'salida' ? '−' : '';
  const cls = m.tipo === 'entrada' ? 'pos' : m.tipo === 'salida' ? '' : 'muted';
  const sub = m.tipo === 'entrada' && m.delSat ? `<small>Tuyo ${money(m.propio)}</small>` : m.d.ivaAcreditable ? `<small>Costo real ${money(m.gastoReal)}</small>` : '';
  return `<li><button class="mitem" data-mov="${esc(m.id)}">
    <span class="avatar" style="background:${cat.color}">${icon(cat.icono)}</span>
    <span><span class="t" style="display:block">${esc(m.nota || m.contraparte || cat.nombre)}</span>
      <span class="s">${esc(cat.nombre)} · ${esc(cta)}${dest} ${chipsFiscales(m)}</span></span>
    <span class="a"><span class="num ${cls}">${signo}${m.moneda ? enMoneda(m.montoMoneda, m.moneda) : money(m.monto)}</span>${m.moneda && !sub ? `<small>≈ ${money(m.monto)}</small>` : sub}</span>
  </button></li>`;
}

export function listaAgrupada(movs, foto, vacio) {
  if (!movs.length) return `<div class="empty">${icon('list')}<p>${esc(vacio)}</p></div>`;
  let html = '', dia = '';
  for (const m of movs) {
    if (m.fecha !== dia) { dia = m.fecha; html += `<li class="day">${esc(fechaLarga(dia))}</li>`; }
    html += itemMovimiento(m, foto);
  }
  return `<ul class="mlist">${html}</ul>`;
}

/** Desglose de un movimiento: subtotal, IVA, retenciones, lo que llegó, lo tuyo y lo del SAT. */
export function desgloseHTML(m) {
  const d = m.d, L = (a, b, cls = '') => `<div class="ln ${cls}"><span>${a}</span><span class="num">${b}</span></div>`;
  if (m.tipo === 'entrada' && d.regimen === 'sueldos') {
    return `<div class="breakdown">
      ${L('Sueldo bruto' + (d.estimado ? ' (estimado)' : ''), money(d.bruto))}
      ${L('ISR que te retuvo tu patrón', '−' + money(d.isrRet))}
      ${L('Llegó a tu cuenta', money(m.monto), 'total')}
      ${L('Es tuyo', money(m.propio), 'mine')}
      ${d.estimado ? '<div class="cap">El bruto se estimó desde el neto sin contar IMSS ni otras deducciones. Captura los datos de tu recibo de nómina para que la anual sea exacta.</div>' : ''}
    </div>`;
  }
  if (m.tipo === 'entrada' && d.regimen) {
    const t = d.subtotal ? d.iva / d.subtotal : 0;
    const calcula = d.fiscal && d.regimen === 'resico';
    return `<div class="breakdown">
      ${L('Subtotal (tu ingreso)', money(d.subtotal))}
      ${L(`IVA trasladado (${pct(t)})`, '+' + money(d.iva))}
      ${d.isrRet ? L('ISR que te retuvo la empresa (1.25%)', '−' + money(d.isrRet)) : ''}
      ${d.ivaRet ? L('IVA que te retuvo la empresa (2/3)', '−' + money(d.ivaRet)) : ''}
      ${L('Llegó a tu cuenta', money(m.monto), 'total')}
      ${calcula ? L(`ISR del mes por pagar (tasa ${pct(m.tasaMes ?? 0, 2)})`, '−' + money(m.isrPend)) : ''}
      ${calcula ? L('IVA por entregar al SAT', '−' + money(m.ivaPend)) : ''}
      ${L('Es tuyo', money(m.propio), 'mine')}
      ${calcula ? L('Es del SAT (aparta este dinero)', money(m.delSat), 'sat') : ''}
      ${calcula ? '<div class="cap">El ISR depende del total que cobres en el mes; puede cambiar si cobras más. El IVA de tus gastos con factura baja lo que entregas.</div>' : ''}
    </div>`;
  }
  if (m.tipo === 'salida' && d.iva) {
    return `<div class="breakdown">
      ${L('Subtotal', money(d.subtotal))}${L('IVA', money(d.iva))}${L('Pagaste', money(m.monto), 'total')}
      ${d.ivaAcreditable ? L('IVA que recuperas en tu declaración', '−' + money(d.ivaAcreditable), 'sat') : ''}
      ${L('Costo real para ti', money(m.gastoReal), 'mine')}
    </div>`;
  }
  return '';
}

/** Saldo de una cuenta para mostrar: en su moneda y, si no es en pesos, su valor en pesos. */
export function saldoCuentaHTML(c) {
  if (!c.moneda || c.moneda === 'MXN') return money(c.saldo);
  return `${enMoneda(c.saldoMoneda, c.moneda)}<small class="muted" style="display:block;font-weight:400">≈ ${money(c.saldo)}</small>`;
}

export function detalleTexto(m) {
  const filas = [];
  if (m.moneda) filas.push(['Monto en ' + m.moneda, enMoneda(m.montoMoneda, m.moneda)], ['Tipo de cambio', `${money(m.tc)} por ${m.moneda === 'USD' ? 'dólar' : m.moneda === 'EUR' ? 'euro' : m.moneda}`], ['En pesos', money(m.monto)]);
  if (m.monedaDestino) filas.push(['Llegó a la otra cuenta', enMoneda(m.enDestino, m.monedaDestino)]);
  if (m.formaPago) filas.push(['Forma de pago', FORMAS_PAGO[m.formaPago]]);
  if (m.pagador && m.d.regimen && m.d.regimen !== 'sueldos') filas.push(['Quién pagó', PAGADORES[m.pagador]]);
  if (m.d.regimen) filas.push(['Régimen', REGIMENES[m.d.regimen].corto]);
  if (Array.isArray(m.compartido) && m.compartido.length) {
    const e = getEstado();
    filas.push(['Compartido con', m.compartido.map((x) => `${persona(e, x.persona)?.nombre ?? 'Alguien'} (${money(x.monto)})`).join(', ')],
      ['Tu parte', money(m.monto - m.compartido.reduce((t, x) => t + (Number(x.monto) || 0), 0))]);
  }
  if (m.liquida) filas.push([m.tipo === 'entrada' ? 'Te pagó' : 'Le pagaste a', persona(getEstado(), m.liquida)?.nombre ?? 'Alguien']);
  if (m.uuid) filas.push(['Folio fiscal (UUID)', m.uuid]);
  if (m.uuid && m.satEstado?.uuid === String(m.uuid).toUpperCase()) filas.push(['Estado en el SAT', `${{ vigente: 'Vigente', cancelado: 'Cancelada', no_encontrado: 'No encontrada', desconocido: 'Sin respuesta clara' }[m.satEstado.estado] ?? ''} (consultado el ${fechaLarga(String(m.satEstado.en).slice(0, 10))})`]);
  if (m.contraparte) filas.push(['Cliente o proveedor', m.contraparte]);
  if (m.origen === 'intereses' && Number(m.isrRetenido) > 0) filas.push(['ISR que te retuvieron', money(Number(m.isrRetenido))], ['Interés antes de la retención', money(m.monto + Number(m.isrRetenido))]);
  if (Number(m.msi) > 1) filas.push(['Meses sin intereses', `${Number(m.msi)} mensualidades de ${money(Math.round(m.monto / Number(m.msi) * 100) / 100)}`]);
  return filas;
}
