import { getFoto, getEstado, aplicar } from '../data/store.js';
import { estadoTarjeta, estadoPrestamo } from '../core/deudas.js';
import { moduloActivo } from '../core/modulos.js';
import { INSTITUCIONES, PRODUCTOS, puedeRendir, cuentaRinde, estadoRendimiento, resumenRendimientos } from '../core/rendimientos.js';
import { TIPOS_CUENTA } from '../data/catalogo.js';
import { compararEstrategias } from '../core/salir-deudas.js';
import * as indicadores from '../data/indicadores.js';
import { icon } from '../ui/icons.js';
import { $, esc, money, pct, fechaLarga, toast, nombreMes } from '../ui/dom.js';

// Banxico publica CETES e inflación como dato del mes: se muestra «octubre 2026», no «1 de octubre»
const fechaInd = (f) => (String(f).endsWith('-01') ? nombreMes(f.slice(0, 7)).toLowerCase() : fechaLarga(f));
import { abrirFormulario } from './movimiento-form.js';
import '../styles/views/deudas.css';

const editarCuenta = (id, cambios) => aplicar((s) => ({ ...s, cuentas: s.cuentas.map((c) => (c.id === id ? { ...c, ...cambios } : c)) }));
const num = (v) => (v === '' || v == null ? undefined : Number(v));

function msiHTML(t) {
  if (!t.msi?.compras.length) return '';
  return `<details class="more d-msi"><summary>Compras a meses sin intereses · ${money(t.msi.porVencer)} por pagar en mensualidades</summary>
    <ul class="d-msi-list">${t.msi.compras.map((x) => `<li><span><b>${esc(x.nota || 'Compra')}</b><span class="small muted">${esc(fechaLarga(x.fecha))} · ${money(x.monto)} a ${x.meses} meses</span></span>
      <span class="num">${money(x.mensualidad)}<small>${x.facturadas} de ${x.meses} cobradas · faltan ${money(x.restante)}</small></span></li>`).join('')}</ul>
    <p class="small muted">Cada corte cobra una mensualidad. Lo que falta sí es deuda, pero no genera intereses si pagas a tiempo.</p></details>`;
}

function tarjeta(foto, c) {
  const t = estadoTarjeta(foto, c);
  const nivelUso = t.uso == null ? '' : t.uso > 0.7 ? 'alto' : t.uso > 0.3 ? 'medio' : 'ok';
  const urgente = t.configurada && !t.cubierto && t.diasParaPagar <= 5;
  return `<article class="card deuda" data-cta="${esc(c.id)}">
    <div class="card-head"><span class="d-ico">${icon('credit-card')}</span><div><h2>${esc(c.nombre)}</h2><span class="small muted">Tarjeta de crédito</span></div><span class="spacer"></span>
      <button class="btn sm primary" data-pagar="${esc(c.id)}" data-monto="${t.pagoSinIntereses ?? ''}">${icon('swap')}Pagar</button></div>
    <div class="d-saldo"><div><span>Debes hoy</span><b class="num">${money(t.saldo)}</b></div>
      ${t.limite ? `<div><span>Disponible</span><b class="num">${money(t.disponible)}</b></div>` : ''}</div>
    ${t.limite ? `<div class="d-uso ${nivelUso}"><span class="d-track"><i style="--w:${Math.min(100, Math.max(0, t.uso) * 100)}%"></i></span><span class="small">Usas el ${pct(Math.max(0, t.uso))} de tu línea de ${money(t.limite)}</span></div>
      ${t.uso > 0.3 ? `<p class="small muted">Usar menos del 30% de tu línea ayuda a tu historial en Buró de Crédito.</p>` : ''}` : ''}
    ${t.configurada ? `
      <div class="d-pagos ${urgente ? 'urgente' : ''}">
        <div class="main"><span>Pago para no generar intereses</span><b class="num">${money(t.pagoSinIntereses)}</b>
          <small>${t.cubierto ? `${icon('check')} Ya cubriste el saldo del corte del ${esc(fechaLarga(t.ultimoCorte))}` : `Antes del ${esc(fechaLarga(t.limitePago))} · ${t.diasParaPagar < 0 ? 'vencido' : t.diasParaPagar === 0 ? 'vence hoy' : `faltan ${t.diasParaPagar} días`}`}</small></div>
        <div><span>Pago mínimo</span><b class="num">${money(t.pagoMinimo)}</b><small>Estimado: 1.5% del saldo o 1.25% del límite</small></div>
        <div><span>Si solo pagas el mínimo</span><b class="num ${t.interesSiMinimo ? 'neg' : ''}">${money(t.interesSiMinimo)}</b><small>${t.tasa ? `Interés del siguiente mes con tasa ${pct(t.tasa, 0)} anual + IVA` : 'Captura la tasa anual para estimarlo'}</small></div>
      </div>
      <p class="small muted">Saldo al corte (${esc(fechaLarga(t.ultimoCorte))}): ${money(t.saldoCorte)}${t.msi?.pendienteAlCorte ? ` (sin contar ${money(t.msi.pendienteAlCorte)} de mensualidades que aún no vencen)` : ''}${t.pagosDespues ? ` · pagos desde el corte: ${money(t.pagosDespues)}` : ''} · próximo corte: ${esc(fechaLarga(t.proximoCorte))}</p>
      ${msiHTML(t)}`
    : `<div class="notice">${icon('info')}<span><b>Captura tu día de corte.</b>Con él calculamos cuánto pagar para no generar intereses y cuándo vence.</span></div>`}
    <details class="more" ${t.configurada ? '' : 'open'}><summary>Datos de la tarjeta</summary>
      <form class="d-form cols-4" data-form="${esc(c.id)}">
        <label class="field"><span>Límite de crédito</span><input name="limite" type="number" min="0" step="0.01" value="${esc(c.limite ?? '')}" /></label>
        <label class="field"><span>Día de corte</span><input name="diaCorte" type="number" min="1" max="31" value="${esc(c.diaCorte ?? '')}" /></label>
        <label class="field"><span>Día límite de pago</span><input name="diaPago" type="number" min="1" max="31" value="${esc(c.diaPago ?? '')}" /><span class="hint">Vacío: 20 días después del corte</span></label>
        <label class="field"><span>Tasa anual (%)</span><input name="tasa" type="number" min="0" max="200" step="0.01" value="${esc(c.tasaAnual != null ? +(c.tasaAnual * 100).toFixed(2) : '')}" /><span class="hint">Viene en tu estado de cuenta</span></label>
        <button class="btn">${icon('check')}Guardar datos</button>
      </form></details>
  </article>`;
}

function prestamo(c) {
  const p = estadoPrestamo(c);
  return `<article class="card deuda" data-cta="${esc(c.id)}">
    <div class="card-head"><span class="d-ico">${icon('landmark')}</span><div><h2>${esc(c.nombre)}</h2><span class="small muted">Préstamo</span></div><span class="spacer"></span>
      <button class="btn sm primary" data-pagar="${esc(c.id)}" data-monto="${c.pagoMensual ?? ''}">${icon('swap')}Abonar</button></div>
    <div class="d-saldo"><div><span>Debes hoy</span><b class="num">${money(c.saldo)}</b></div>
      ${p.configurado && !p.nuncaSeLiquida ? `<div><span>Terminas en</span><b class="num">${p.meses} ${p.meses === 1 ? 'mes' : 'meses'}</b></div>` : ''}</div>
    ${p.nuncaSeLiquida ? `<div class="notice warn">${icon('alert')}<span><b>Con ${money(p.pagoMensual)} al mes no terminas de pagar.</b>El interés mensual es de ${money(p.interesMensual)}: tu pago apenas lo cubre. Abona más a capital.</span></div>`
      : p.configurado ? `<p class="small muted">Con pagos de ${money(p.pagoMensual)} pagarás ${money(p.interesesTotales)} de intereses en total (estimado, sin comisiones ni seguros).</p>`
      : `<div class="notice">${icon('info')}<span>Captura tu pago mensual y la tasa para saber en cuánto tiempo terminas y cuánto pagas de intereses.</span></div>`}
    <details class="more" ${p.configurado ? '' : 'open'}><summary>Datos del préstamo</summary>
      <form class="d-form cols-4" data-form="${esc(c.id)}">
        <label class="field"><span>Pago mensual</span><input name="pagoMensual" type="number" min="0" step="0.01" value="${esc(c.pagoMensual ?? '')}" /></label>
        <label class="field"><span>Tasa anual (%)</span><input name="tasa" type="number" min="0" max="200" step="0.01" value="${esc(c.tasaAnual != null ? +(c.tasaAnual * 100).toFixed(2) : '')}" /></label>
        <button class="btn">${icon('check')}Guardar datos</button>
      </form></details>
  </article>`;
}

const pestana = () => (new URLSearchParams(location.hash.split('?')[1] ?? '').get('t') === 'rendimientos' ? 'rendimientos' : 'adeudos');
const fmtPct = (x, d = 2) => `${(x * 100).toFixed(d).replace(/\.?0+$/, '')}%`;

function cuentaRend(foto, c, inflacion) {
  const r = c.rendimiento ?? {};
  const activa = cuentaRinde(c);
  const e = activa ? estadoRendimiento(foto, c, foto.hoy, inflacion) : null;
  const y = foto.hoy.slice(0, 4);
  return `<article class="card rend" data-cta="${esc(c.id)}">
    <div class="card-head"><span class="d-ico">${icon(TIPOS_CUENTA[c.tipo]?.icono ?? 'trending')}</span><div><h2>${esc(c.nombre)}</h2><span class="small muted">${esc(TIPOS_CUENTA[c.tipo]?.nombre ?? '')}${activa && r.institucion ? ` · ${esc(INSTITUCIONES[r.institucion] ?? '')}` : ''}</span></div><span class="spacer"></span>
      ${activa ? `<button class="btn sm in" data-rendir="${esc(c.id)}" data-monto="${Math.max(0, Math.round((e.estimadoMes - e.retencionMes) * 100) / 100)}" data-ret="${e.retencionMes}">${icon('plus')}Registrar rendimiento</button>` : ''}</div>
    ${activa ? `<div class="r-datos">
        <div><span>Saldo que rinde</span><b class="num">${money(e.base)}</b>${e.tope && e.saldo > e.tope ? `<small>Tope ${money(e.tope)}</small>` : ''}</div>
        <div><span>Tasa anual</span><b class="num">${fmtPct(e.tasa)}</b>${e.tasaReal != null ? `<small>Real aprox. ${fmtPct(e.tasaReal)}</small>` : ''}</div>
        <div><span>Estimado al mes</span><b class="num pos">${money(e.estimadoMes)}</b><small>Retención aprox. ${money(e.retencionMes)}</small></div>
        <div><span>Estimado al año</span><b class="num">${money(e.estimadoAnio)}</b><small>Con el saldo de hoy</small></div>
      </div>
      ${e.plazo ? `<div class="notice ${e.plazo.diasParaVencer >= 0 && e.plazo.diasParaVencer <= 7 ? 'warn' : ''}">${icon('clock')}<span><b>${e.plazo.diasParaVencer < 0 ? `Venció el ${esc(fechaLarga(e.plazo.vence))}` : `Vence el ${esc(fechaLarga(e.plazo.vence))} · faltan ${e.plazo.diasParaVencer} días`}.</b>A ${e.plazo.plazoDias} días te daría unos ${money(e.plazo.interesAlVencer)} de interés antes de la retención${e.plazo.reinvierte ? '; se reinvierte solo' : ''}.</span></div>` : ''}
      <p class="small muted">En ${y}: registraste ${money(e.registrados.nominal)} de intereses${e.registrados.retenido ? ` (ISR retenido ${money(e.registrados.retenido)})` : ''}. Según tus saldos desde el ${esc(fechaLarga(e.desde))}, debieron ser unos ${money(e.ganadoEstimado)}, con una retención de unos ${money(e.retencionEstimada)} (${fmtPct(e.tasaRetencion)} anual sobre el capital).</p>`
    : `<p class="small muted">${r.activo ? 'Captura la tasa anual para estimar cuánto te rinde.' : '¿Esta cuenta te paga intereses? Márcala y captura su tasa.'}</p>`}
    <details class="more" ${activa ? '' : r.activo ? 'open' : ''}><summary>Datos del rendimiento</summary>
      <form class="d-form" data-rform="${esc(c.id)}">
        <label class="check"><input type="checkbox" name="activo" ${r.activo ? 'checked' : ''}/> <span>Esta cuenta genera rendimiento</span></label>
        <div class="cols-2">
          <label class="field"><span>Tasa anual (%)</span><input name="tasa" type="number" min="0" max="100" step="0.01" inputmode="decimal" value="${esc(r.tasaAnual != null ? +(r.tasaAnual * 100).toFixed(4) : '')}" /><span class="hint">La que anuncia tu banco (GAT nominal)</span></label>
          <label class="field"><span>Institución</span><select name="institucion">${Object.entries(INSTITUCIONES).map(([k, t]) => `<option value="${k}" ${(r.institucion ?? 'banco') === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
          <label class="field"><span>Tipo</span><select name="producto">${Object.entries(PRODUCTOS).map(([k, t]) => `<option value="${k}" ${(r.producto ?? 'vista') === k ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select></label>
          <label class="field"><span>Rinde solo hasta (opcional)</span><input name="tope" type="number" min="0" step="0.01" inputmode="decimal" value="${esc(r.tope ?? '')}" /><span class="hint">Si la tasa aplica hasta cierto saldo</span></label>
          <label class="field"><span>Desde (opcional)</span><input name="desde" type="date" value="${esc(r.desde ?? '')}" /></label>
          <label class="field" data-plazo><span>Vence el</span><input name="vence" type="date" value="${esc(r.vence ?? '')}" /></label>
        </div>
        <label class="check" data-plazo><input type="checkbox" name="reinvierte" ${r.reinvierte ? 'checked' : ''}/> <span>Se reinvierte solo al vencer</span></label>
        <button class="btn">${icon('check')}Guardar datos</button>
      </form></details>
  </article>`;
}

function rendimientosHTML(foto) {
  const inflacion = indicadores.inflacionAnual();
  const cetes = indicadores.indicador('cetes28');
  const inf = indicadores.indicador('inflacion_anual');
  const cuentas = foto.cuentas.filter(puedeRendir);
  const res = resumenRendimientos(foto, foto.hoy, inflacion);
  const y = foto.hoy.slice(0, 4);
  return `${res.cuentas.length ? `<div class="card d-sum">
      <div><span>Te rinde</span><b class="num">${money(res.base)}</b></div>
      <div><span>Estimado al mes</span><b class="num pos">${money(res.estimadoMes)}</b></div>
      <div><span>Intereses registrados en ${y}</span><b class="num">${money(res.registrados.nominal)}</b>${res.registrados.retenido ? `<small>ISR retenido ${money(res.registrados.retenido)}</small>` : ''}</div>
    </div>` : ''}
    ${cetes || inf ? `<p class="small muted r-ind">${icon('chart')} ${cetes ? `CETES a 28 días: <b>${fmtPct(cetes.valor / 100)}</b> (${esc(fechaInd(cetes.fecha))})` : ''}${cetes && inf ? ' · ' : ''}${inf ? `Inflación anual: <b>${fmtPct(inf.valor / 100)}</b> (${esc(fechaInd(inf.fecha))})` : ''}. Fuente: Banco de México.</p>` : ''}
    ${cuentas.length ? cuentas.map((c) => cuentaRend(foto, c, inflacion)).join('') : `<div class="card empty">${icon('trending')}<p>No tienes cuentas de débito, ahorro o inversión.</p><a class="btn" href="#/ajustes">${icon('plus')}Agregar en Ajustes</a></div>`}
    <div class="notice">${icon('book')}<span><b>Los intereses se consideran en tu anual.</b>Tu banco o SOFIPO te retiene ISR sobre el capital (${fmtPct(res.cuentas[0]?.tasaRetencion ?? 0.009)} anual en ${y}) y en febrero te da una constancia con el interés real y lo retenido. Registra cada rendimiento con lo que llegó a tu cuenta y, si lo sabes, el ISR retenido. Por ahora Cuenfis solo te informa: no suma los intereses a tu cálculo de la anual.</span></div>`;
}

const meses = (n) => (n == null ? 'nunca' : n < 12 ? `${n} ${n === 1 ? 'mes' : 'meses'}` : `${Math.floor(n / 12)} ${n < 24 ? 'año' : 'años'}${n % 12 ? ` y ${n % 12} ${n % 12 === 1 ? 'mes' : 'meses'}` : ''}`);

function planHTML(foto) {
  const plan = getEstado().planDeudas ?? {};
  const extra = Number(plan.extra) || 0;
  const r = compararEstrategias(foto, extra);
  const col = (k, titulo, texto) => {
    const s = r[k];
    return `<div class="pl-op ${r.mejor === k ? 'mejor' : ''}"><span class="pl-t">${titulo}${r.mejor === k ? ' <span class="chip ok">Te conviene</span>' : ''}</span>
      <small>${texto}</small>
      ${s.nunca ? `<b class="neg">No terminas</b><small>El pago no alcanza a cubrir los intereses.</small>`
        : `<b class="num">${meses(s.meses)}</b><small>Intereses: <span class="num">${money(s.intereses)}</span></small>
        ${k !== 'minimos' ? `<ol class="pl-orden">${s.orden.map((o) => `<li>${esc(o.nombre)} <span class="muted">· mes ${o.mes}</span></li>`).join('')}</ol>` : ''}`}
    </div>`;
  };
  return `<article class="card plan-deudas">
    <div class="card-head"><span class="d-ico">${icon('target')}</span><div><h2>Plan para salir de deudas</h2><span class="small muted">Con un monto fijo al mes, ¿cuál pagas primero?</span></div></div>
    ${r.vacio ? `<p class="small muted">${r.faltanDatos.length ? `Captura la tasa anual${r.faltanDatos.some((d) => d.tipo === 'prestamo') ? ' y el pago mensual' : ''} de ${esc(r.faltanDatos.map((d) => d.nombre).join(', '))} para armar tu plan.` : 'No tienes deudas con saldo. ¡Bien!'}</p>` : `
    <form class="pl-form" id="fPlan">
      <label class="field"><span>Además de los mínimos, puedo pagar al mes</span><input name="extra" type="number" min="0" step="0.01" inputmode="decimal" value="${extra || ''}" placeholder="0" /><span class="hint">Mínimos de hoy: ${money(r.avalancha.presupuesto - extra)} al mes · total con lo extra: ${money(r.avalancha.presupuesto)}</span></label>
      <button class="btn">${icon('check')}Calcular</button>
    </form>
    <div class="pl-ops">
      ${col('avalancha', 'Primero la más cara', 'La de tasa más alta. Pagas menos intereses.')}
      ${col('bolaNieve', 'Primero la más chica', 'La de menor saldo. Liquidas una deuda antes y te motiva.')}
      ${col('minimos', 'Solo los mínimos', 'Para comparar: sin abonar de más.')}
    </div>
    ${r.ahorroContraMinimos > 0 ? `<div class="notice">${icon('piggy')}<span><b>Con este plan te ahorras unos ${money(r.ahorroContraMinimos)} de intereses</b>contra pagar solo los mínimos. Cuando termines una deuda, pasa su pago a la siguiente.</span></div>` : ''}
    ${r.faltanDatos.length ? `<p class="small muted">No entran al plan por falta de datos: ${esc(r.faltanDatos.map((d) => d.nombre).join(', '))}. Captura su tasa${r.faltanDatos.some((d) => d.tipo === 'prestamo') ? ' y pago mensual' : ''}.</p>` : ''}
    <p class="small muted">Estimado con las tasas que capturaste más IVA en tarjetas, sin comisiones, seguros ni compras nuevas. El mínimo de las tarjetas se toma como el de hoy.</p>`}
  </article>`;
}

function adeudosHTML(foto) {
  const tdc = foto.cuentas.filter((c) => c.tipo === 'credito');
  const pres = foto.cuentas.filter((c) => c.tipo === 'prestamo');
  const total = [...tdc, ...pres].reduce((s, c) => s + Math.max(0, c.saldo), 0);
  const porPagar = tdc.reduce((s, c) => s + (estadoTarjeta(foto, c).pagoSinIntereses ?? 0), 0);
  return `${tdc.length || pres.length ? `<div class="card d-sum">
      <div><span>Deuda total</span><b class="num">${money(total)}</b></div>
      ${tdc.length ? `<div><span>Para no generar intereses este periodo</span><b class="num">${money(porPagar)}</b></div>` : ''}
    </div>
    ${tdc.map((c) => tarjeta(foto, c)).join('')}${pres.map(prestamo).join('')}
    ${moduloActivo(getEstado(), 'salirDeudas') ? planHTML(foto) : ''}
    <div class="notice">${icon('book')}<span><b>Paga el total, no el mínimo.</b>Si pagas completo el saldo al corte antes de la fecha límite, la tarjeta no te cobra intereses. Pagar transfiriendo desde tu débito no es un gasto: el gasto ya lo registraste al comprar.</span></div>`
    : `<div class="card empty">${icon('credit-card')}<p>No tienes tarjetas de crédito ni préstamos registrados.</p><a class="btn" href="#/ajustes">${icon('plus')}Agregar en Ajustes</a></div>`}
    <p class="disclaimer">Estimaciones con las reglas generales de Banxico. Tu banco puede calcular distinto: confirma con tu estado de cuenta.</p>`;
}

export function render(main) {
  const foto = getFoto();
  if (moduloActivo(getEstado(), 'rendimientos')) return renderConPestanas(main, foto);
  main.innerHTML = `<section class="view deudas">
    <div class="page-head"><div><h1>Tarjetas y deudas</h1><p class="sub">Cuánto pagar, cuándo y cuánto te cuesta no hacerlo.</p></div></div>
    ${adeudosHTML(foto)}
  </section>`;
  enlazarAdeudos(main, foto);
}

function renderConPestanas(main, foto) {
  const t = pestana();
  main.innerHTML = `<section class="view deudas">
    <div class="page-head"><div><h1>Tarjetas y deudas</h1><p class="sub">${t === 'adeudos' ? 'Cuánto pagar, cuándo y cuánto te cuesta no hacerlo.' : 'Cuánto te rinde tu dinero y qué implica en tus impuestos.'}</p></div></div>
    <div class="seg full d-tabs" role="tablist" aria-label="Sección">
      <button type="button" role="tab" data-tab="adeudos" aria-pressed="${t === 'adeudos'}" aria-selected="${t === 'adeudos'}">${icon('credit-card')}Adeudos</button>
      <button type="button" role="tab" data-tab="rendimientos" aria-pressed="${t === 'rendimientos'}" aria-selected="${t === 'rendimientos'}">${icon('trending')}Rendimientos</button>
    </div>
    ${t === 'adeudos' ? adeudosHTML(foto) : rendimientosHTML(foto)}
  </section>`;
  main.querySelectorAll('[data-tab]').forEach((b) => (b.onclick = () => {
    const nuevo = `#/deudas${b.dataset.tab === 'rendimientos' ? '?t=rendimientos' : ''}`;
    if (location.hash !== nuevo) location.hash = nuevo;
  }));
  if (t === 'adeudos') enlazarAdeudos(main, foto);
  else {
    enlazarRendimientos(main, foto);
    // Indicadores de Banxico: se piden de fondo; si llegan datos nuevos se vuelve a pintar
    indicadores.actualizar().then((cambio) => { if (cambio && main.isConnected && pestana() === 'rendimientos' && location.hash.startsWith('#/deudas')) render(main); });
  }
}

function enlazarRendimientos(main, foto) {
  main.querySelectorAll('[data-rform]').forEach((f) => {
    const plazo = () => f.querySelectorAll('[data-plazo]').forEach((x) => (x.hidden = f.producto.value !== 'plazo'));
    plazo(); f.producto.onchange = plazo;
    f.onsubmit = (ev) => {
      ev.preventDefault();
      const fd = new FormData(f);
      const tasa = fd.get('tasa') === '' ? undefined : Number(fd.get('tasa')) / 100;
      if (fd.has('activo') && !(tasa > 0)) { toast('Escribe la tasa anual, por ejemplo 12', icon('alert')); return; }
      const producto = fd.get('producto');
      const vence = producto === 'plazo' && fd.get('vence') ? fd.get('vence') : undefined;
      const desde = fd.get('desde') || undefined;
      if (vence && desde && vence < desde) { toast('La fecha de vencimiento debe ser después del inicio', icon('alert')); return; }
      const rendimiento = { activo: fd.has('activo'), tasaAnual: tasa, institucion: fd.get('institucion'), producto, tope: num(fd.get('tope')), desde, vence, reinvierte: producto === 'plazo' && fd.has('reinvierte') };
      editarCuenta(f.dataset.rform, { rendimiento: JSON.parse(JSON.stringify(rendimiento)) });
      toast('Datos guardados', icon('check-circle'));
    };
  });
  main.querySelectorAll('[data-rendir]').forEach((b) => (b.onclick = () => abrirFormulario({ tipo: 'entrada',
    preset: { categoria: 'otro_ingreso', origen: 'intereses', cuenta: b.dataset.rendir, monto: Number(b.dataset.monto) > 0 ? Number(b.dataset.monto) : '', isrRetenido: Number(b.dataset.ret) > 0 ? Number(b.dataset.ret) : undefined, formaPago: 'transferencia', nota: 'Rendimiento' } })));
}

function enlazarAdeudos(main, foto) {
  main.querySelector('#fPlan')?.addEventListener('submit', (ev) => {
    ev.preventDefault();
    const extra = Math.max(0, Number(new FormData(ev.target).get('extra')) || 0);
    aplicar((s) => ({ ...s, planDeudas: { ...(s.planDeudas ?? {}), extra } }));
  });
  main.querySelectorAll('[data-form]').forEach((f) => (f.onsubmit = (ev) => {
    ev.preventDefault();
    const fd = new FormData(f), c = {};
    for (const k of ['limite', 'diaCorte', 'diaPago', 'pagoMensual']) if (fd.has(k)) c[k] = num(fd.get(k));
    if (fd.has('tasa')) c.tasaAnual = fd.get('tasa') === '' ? undefined : Number(fd.get('tasa')) / 100;
    for (const k of ['diaCorte', 'diaPago']) if (c[k] != null && !(c[k] >= 1 && c[k] <= 31)) { toast('El día debe estar entre 1 y 31', icon('alert')); return; }
    editarCuenta(f.dataset.form, c);
    toast('Datos guardados', icon('check-circle'));
  }));
  main.querySelectorAll('[data-pagar]').forEach((b) => (b.onclick = () => {
    const origen = foto.cuentas.find((c) => c.tipo === 'debito') ?? foto.cuentas.find((c) => !c.esDeuda);
    if (!origen) { toast('Agrega una cuenta de débito o efectivo para pagar', icon('alert')); return; }
    abrirFormulario({ tipo: 'transferencia', preset: { cuenta: origen.id, cuentaDestino: b.dataset.pagar, monto: Number(b.dataset.monto) || '', nota: 'Pago de tarjeta' } });
  }));
}
