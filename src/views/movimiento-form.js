// Captura, detalle y edición de movimientos.
import { CATEGORIAS, categoria, subcategorias, etiquetaCategoria, FORMAS_PAGO, PAGADORES, ORIGENES_LIBRE, NIVELES_COLEGIATURA } from '../data/catalogo.js';
import { categoriasDisponibles, categoriaDeCobro } from '../core/regimen.js';
import { calcular } from '../core/motor.js';
import { leerFoto, guardarFoto, borrarFoto } from '../data/fotos.js';
import { agregarMovimiento, editarMovimiento, borrarMovimiento, guardarRecurrente, nuevoId } from '../data/acciones.js';
import { getEstado, getFoto, aplicar } from '../data/store.js';
import { icon } from '../ui/icons.js';
import { $, $$, esc, money, hoyISO, toast, fechaLarga, nombreMes } from '../ui/dom.js';
import { conUma } from '../core/fiscal.js';
import { confirmar } from '../ui/confirmar.js';
import { desgloseHTML, detalleTexto, chipsFiscales } from './comun.js';
import { cruceDeUmbral } from '../core/presupuestos.js';
import { sonar, sonarMovimiento } from '../ui/sonidos.js';
import { ym } from '../core/motor.js';
import { moduloActivo } from '../core/modulos.js';
import { sugerenciaDe, sugerirSub } from '../core/autocategoria.js';
import { leerXmlCfdi, movimientoDeCfdi } from '../core/xml-cfdi.js';
import { leerTicket } from '../core/ticket.js';
import { leerQrCfdi } from '../ia/cfdi.js';
import { datosCfdi, datosParaValidar, soyReceptor, TEXTO_SAT, explicacionSat } from '../core/cfdi-sat.js';
import { monedaDe, tipoReferencia, enMoneda, MONEDAS } from '../core/monedas.js';
import { personas as listaPersonas, persona as personaDe, partesIguales, agregarPersona } from '../core/compartidos.js';

const MESES_MSI = [3, 6, 9, 10, 12, 13, 18, 24];
import '../styles/views/movimiento-form.css';

const dlg = () => $('#dlg');
const TIPOS = { entrada: ['Entrada', 'arrow-down-left'], salida: ['Salida', 'arrow-up-right'], transferencia: ['Transferencia', 'swap'] };

function cerrar() { dlg().oncancel = null; dlg().close(); }

/** Abre el formulario. `mov` existente = edición. */
/** Quincena a la que pertenece una fecha: el 15 o el último día del mes. */
function quincenaDe(fecha) {
  const [y, m, d] = fecha.split('-').map(Number);
  if (d <= 15) return `${fecha.slice(0, 8)}15`;
  return `${fecha.slice(0, 8)}${String(new Date(Date.UTC(y, m, 0)).getUTCDate()).padStart(2, '0')}`;
}
const formaDeCuenta = (c, tipo) => (c?.tipo === 'efectivo' ? 'efectivo' : tipo === 'salida' && (c?.tipo === 'credito' || c?.tipo === 'debito') ? 'tarjeta' : 'transferencia');

export function abrirFormulario({ tipo = 'entrada', mov = null, preset = null, ticket = false } = {}) {
  const estado = getEstado();
  const perfil = estado.perfil;
  const draft = mov ? structuredClone(mov) : {
    id: nuevoId(), tipo, fecha: hoyISO(), monto: '', cuenta: estado.cuentas.find((c) => c.tipo === 'debito')?.id ?? estado.cuentas[0]?.id,
    formaPago: formaDeCuenta(estado.cuentas.find((c) => c.tipo === 'debito') ?? estado.cuentas[0], tipo), pagador: 'pf', tasaIva: perfil?.frontera ? 0.08 : 0.16, cfdi: false, ...(preset ?? {}),
  };
  // Desde Gastos compartidos: "Gasto compartido" con alguien ya elegido
  if (draft.compartir) { draft.compartido = draft.compartir.map((persona) => ({ persona, monto: 0 })); delete draft.compartir; }
  // Partes iguales salvo que lo guardado tenga montos distintos
  let compModo = draft.compartido?.length && new Set(draft.compartido.map((x) => x.monto)).size > 1 ? 'montos' : 'igual';
  let repetir = '';
  let confirmarNegativo = false;
  let fotoLeida = null; // foto del ticket leído: se guarda junto con el movimiento
  let catManual = !!mov || !!preset?.categoria; // la categoría automática no pisa una elegida por el usuario
  let subManual = !!mov; // igual con la subcategoría: al editar se respeta la que tenía (o que no tuviera)
  let sugerida = null;

  const d = dlg();
  d.innerHTML = `<form id="movForm" novalidate>
    <div class="dlg-head"><h2>${mov ? 'Editar movimiento' : 'Registrar movimiento'}</h2>
      <button type="button" class="btn ghost icon" data-x aria-label="Cerrar">${icon('x')}</button></div>
    <div class="dlg-body">
      ${mov ? '' : `<div class="mf-xml"><label class="btn sm ghost">${icon('camera')}<span>Leer ticket o PDF</span><input type="file" id="ticketArch" accept="image/*,application/pdf" hidden /></label><label class="btn sm ghost">${icon('file')}<span>Leer XML</span><input type="file" id="xmlCfdi" accept=".xml,text/xml,application/xml" hidden /></label><span class="hint" id="xmlInfo" aria-live="polite"></span></div>`}
      <div class="seg full" role="group" aria-label="Tipo" id="fTipo">${Object.entries(TIPOS).map(([k, [t, i]]) =>
        `<button type="button" data-t="${k}" aria-pressed="${draft.tipo === k}">${icon(i)}${t}</button>`).join('')}</div>
      <label class="field amount-field"><span id="lblMonto">Monto</span>
        <div class="amount-wrap"><span>$</span><input name="monto" type="number" inputmode="decimal" step="0.01" min="0.01" required value="${esc(draft.monto)}" placeholder="0.00" /></div>
        <span class="hint" id="hintMonto"></span></label>
      <div class="cols-2">
        <label class="field"><span>Fecha</span><input name="fecha" type="date" required value="${esc(draft.fecha)}" /></label>
        <label class="field"><span id="lblCuenta">Cuenta</span><select name="cuenta">${estado.cuentas.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('')}</select></label>
      </div>
      <div id="zonaMoneda"></div>
      <div id="zonaCat"></div>
      <div id="zonaExtra"></div>
      ${mov ? '' : `<label class="field" id="zonaRep"><span>Repetir</span><select name="repetir"><option value="">Solo esta vez</option><option value="mensual">Cada mes, el mismo día</option><option value="quincenal">Cada quincena (15 y fin de mes)</option><option value="semanal">Cada semana</option><option value="anual">Cada año, la misma fecha</option></select>
        <span class="hint">Para renta, nómina o suscripciones. Te pediremos confirmarlo cada vez, con el monto real.</span></label>`}
      <div id="preview" aria-live="polite"></div>
    </div>
    <div class="dlg-foot">
      ${mov ? `<button type="button" class="btn danger" data-del>${icon('trash')}Borrar</button><span class="spacer"></span>` : ''}
      <button type="button" class="btn ghost" data-x>Cancelar</button>
      <button type="submit" class="btn primary" id="btnGuardar">${icon('check')}Guardar</button>
    </div></form>`;
  const f = $('#movForm', d);
  f.cuenta.value = draft.cuenta;

  const leer = () => {
    const fd = new FormData(f);
    draft.monto = fd.get('monto') === '' ? '' : Number(fd.get('monto'));
    draft.fecha = fd.get('fecha') || hoyISO();
    draft.cuenta = fd.get('cuenta');
    repetir = fd.get('repetir') ?? '';
    for (const k of ['cuentaDestino', 'formaPago', 'contraparte', 'nota', 'uuid']) if (fd.has(k)) draft[k] = fd.get(k);
    // Cuentas en otra moneda: tipo de cambio del movimiento y, en un cambio de divisas, lo que llegó a la otra cuenta
    const num = (k) => { const v = Number(String(fd.get(k) ?? '').replace(',', '.')); return v > 0 ? Math.round(v * 10000) / 10000 : undefined; };
    draft.tipoCambio = fd.has('tipoCambio') ? num('tipoCambio') : undefined;
    draft.montoDestino = fd.has('montoDestino') ? num('montoDestino') : undefined;
    if (fd.has('tasaIva')) { const v = fd.get('tasaIva'); draft.tasaIva = v === 'exento' ? 'exento' : Number(v); }
    draft.cfdi = fd.has('cfdi') ? true : (f.querySelector('[name=cfdi]') ? false : draft.cfdi);
    for (const k of ['sueldoBruto', 'isrRetenidoNomina']) if (fd.has(k)) draft[k] = fd.get(k) === '' ? undefined : Number(fd.get(k));
    // Meses sin intereses: solo en salidas con tarjeta de crédito y con la función activa (apagada, no se toca lo guardado)
    if (f.querySelector('[name=msiOn]')) draft.msi = fd.has('msiOn') ? Number(fd.get('msiMeses')) : undefined;
    else if (moduloActivo(getEstado(), 'msi')) draft.msi = undefined;
    // Solo se guardan si la categoría los pide: qué es un Otro ingreso, y alumno y nivel de una colegiatura
    for (const k of ['origen', 'alumno', 'nivel']) draft[k] = fd.has(k) && fd.get(k) !== '' ? String(fd.get(k)).trim() : undefined;
    // ISR que retuvo el banco: solo en intereses o rendimientos
    draft.isrRetenido = fd.has('isrRetenido') && fd.get('isrRetenido') !== '' ? Number(fd.get('isrRetenido')) : undefined;
    // Gasto compartido: lo que le toca a cada persona (solo en salidas)
    if (f.querySelector('#mfComp')) {
      const sel = fd.getAll('comp');
      compModo = fd.get('compModo') === 'montos' ? 'montos' : 'igual';
      const iguales = partesIguales(draft.monto, sel.length);
      draft.compartido = sel.length ? sel.map((persona, i) => ({ persona,
        monto: compModo === 'montos' ? Math.round((Number(fd.get(`compMonto_${persona}`)) || 0) * 100) / 100 : (iguales[i] ?? 0) })) : undefined;
    } else if (draft.tipo !== 'salida') draft.compartido = undefined;
    if (f.querySelector('[name=aj_subtotal]')) {
      const aj = {};
      for (const k of ['subtotal', 'iva', 'isrRet', 'ivaRet']) { const v = fd.get('aj_' + k); if (v !== '' && v != null) aj[k] = Number(v); }
      draft.ajuste = Object.keys(aj).length ? aj : undefined;
    } else draft.ajuste = undefined; // "Mi factura dice otra cosa" solo aplica a cobros con factura
  };

  const pintarCategorias = () => {
    const z = $('#zonaCat', d);
    if (draft.tipo === 'transferencia') { z.innerHTML = ''; draft.categoria = undefined; draft.sub = undefined; return; }
    const cats = categoriasDisponibles(perfil, draft.fecha, draft.tipo, CATEGORIAS, mov?.categoria);
    if (!cats.some((c) => c.id === draft.categoria)) {
      // Con un régimen de actividad (RESICO...), una entrada nueva empieza como cobro de esa actividad, no como sueldo
      const cobro = draft.tipo === 'entrada' ? categoriaDeCobro(perfil, draft.fecha, CATEGORIAS) : null;
      draft.categoria = (cobro && cats.some((c) => c.id === cobro.id) ? cobro.id : cats[0]?.id);
    }
    const sug = sugerida && sugerida.categoria === draft.categoria
      ? `<p class="hint mf-sug">${icon('sparkle')} Sugerida ${sugerida.origen === 'regla' ? `por tu regla «${esc(sugerida.texto)}»` : 'por lo que ya registraste'}. Toca otra si no es; tus reglas se editan en Ajustes.</p>` : '';
    z.innerHTML = `<p class="field-label">Categoría</p>${sug}<div class="catgrid" role="radiogroup" aria-label="Categoría">${cats.map((c) =>
      `<button type="button" role="radio" aria-checked="${c.id === draft.categoria}" data-c="${c.id}"><span class="avatar" style="background:${c.color}">${icon(c.icono)}</span><span>${esc(c.nombre)}</span></button>`).join('')}</div><div id="zonaSub"></div>`;
    pintarSub();
  };

  // Subcategoría (opcional): un detalle dentro de la categoría. Se sugiere por el comercio hasta que la tocas.
  const pintarSub = () => {
    const z = $('#zonaSub', d);
    const subs = draft.tipo === 'salida' ? subcategorias(draft.categoria) : [];
    if (!subs.some((x) => x.id === draft.sub)) draft.sub = undefined;
    if (!subManual && !draft.sub && subs.length) draft.sub = sugerirSub(draft.categoria, draft, getEstado().movimientos) ?? undefined;
    if (!z) return;
    // Misma categoría: solo se mueve la marca. Rehacer los botones a media pulsación (el comercio se confirma
    // al salir del campo, justo cuando tocas una opción) haría que ese toque se perdiera.
    if (subs.length && z.dataset.cat === draft.categoria) { $$('[data-sub]', z).forEach((b) => b.setAttribute('aria-checked', b.dataset.sub === draft.sub)); return; }
    z.dataset.cat = subs.length ? draft.categoria : '';
    z.innerHTML = subs.length ? `<p class="field-label">¿De qué fue? <span class="muted">(opcional)</span></p>
      <div class="subcats" role="radiogroup" aria-label="Detalle de ${esc(categoria(draft.categoria).nombre)}">${subs.map((x) =>
        `<button type="button" role="radio" aria-checked="${x.id === draft.sub}" data-sub="${x.id}">${icon(x.icono)}<span>${esc(x.nombre)}</span></button>`).join('')}</div>` : '';
  };

  const pintarMoneda = () => {
    const z = $('#zonaMoneda', d);
    const cs = getEstado().cuentas;
    const cta = cs.find((c) => c.id === draft.cuenta);
    const mo = monedaDe(cta);
    if (draft.tipo === 'transferencia' && !draft.cuentaDestino) draft.cuentaDestino = f.querySelector('[name=cuentaDestino]')?.value || undefined;
    const dest = draft.tipo === 'transferencia' ? cs.find((c) => c.id === draft.cuentaDestino) : null;
    const md = dest ? monedaDe(dest) : mo;
    let h = '';
    if (mo !== 'MXN') {
      const sugerido = draft.tipoCambio ?? (tipoReferencia(cta) || '');
      h += `<label class="field"><span>Tipo de cambio (pesos por ${mo === 'USD' ? 'dólar' : mo === 'EUR' ? 'euro' : mo})</span><input name="tipoCambio" inputmode="decimal" pattern="[0-9]+([.,][0-9]+)?" value="${esc(sugerido)}" required />
        <span class="hint" id="hintTc">${textoTc()}</span></label>`;
    }
    if (dest && md !== mo) {
      h += `<label class="field"><span>Lo que llegó a ${esc(dest.nombre)} (${md})</span><input name="montoDestino" inputmode="decimal" pattern="[0-9]+([.,][0-9]+)?" value="${esc(draft.montoDestino ?? '')}" placeholder="Si lo dejas vacío, se calcula con el tipo de cambio" />
        <span class="hint">Escribe lo que de verdad te dio el banco: así sabemos a cuánto compraste o vendiste.</span></label>`;
    }
    z.innerHTML = h;
    const sim = $('.amount-wrap > span', d);
    if (sim) sim.textContent = MONEDAS[mo]?.simbolo ?? '$';
  };
  function textoTc() {
    const cta = getEstado().cuentas.find((c) => c.id === draft.cuenta);
    const tc = Number(draft.tipoCambio) || tipoReferencia(cta);
    const pesos = draft.monto > 0 && tc > 0 ? ` Son ${money(draft.monto * tc)}.` : '';
    return `Escribe el que te aplicó tu banco.${pesos} En cobros de tu actividad, el SAT pide el FIX publicado en el DOF el día anterior.`;
  }

  const pintarExtra = () => {
    const z = $('#zonaExtra', d);
    const cat = draft.categoria ? categoria(draft.categoria) : null;
    let h = '';
    if (cat?.tip) h += `<div class="notice">${icon('info')}<span>${esc(cat.tip)}</span></div>`;
    if (cat?.id === 'otro_ingreso') {
      const o = ORIGENES_LIBRE[draft.origen];
      const cobro = categoriaDeCobro(perfil, draft.fecha, CATEGORIAS);
      h += `<label class="field"><span>¿Qué es este dinero?</span><select name="origen"><option value="">Elige una opción</option>${Object.entries(ORIGENES_LIBRE).map(([k, x]) =>
        `<option value="${k}" ${draft.origen === k ? 'selected' : ''}>${esc(x.nombre)}</option>`).join('')}</select>
        ${o ? `<span class="hint">${esc(conUma(o.texto, +String(draft.fecha ?? hoyISO()).slice(0, 4)))} Es una guía general: confírmalo con el SAT o con un contador.</span>` : '<span class="hint">Con esto sabemos si se declara, si está exento o si solo se informa en tu anual.</span>'}</label>`;
      if (draft.origen === 'intereses') h += `<label class="field"><span>ISR que te retuvieron (opcional)</span><input name="isrRetenido" type="number" step="0.01" min="0" inputmode="decimal" value="${esc(draft.isrRetenido ?? '')}" />
        <span class="hint">Viene en tu estado de cuenta o en la constancia. En el monto captura lo que llegó a tu cuenta.</span></label>`;
      if (draft.origen === 'actividad' && cobro) h += `<button type="button" class="btn sm" data-c="${cobro.id}" style="margin:-6px 0 14px">${icon('receipt')}Cambiar a ${esc(cobro.nombre)}</button>`;
    }
    if (cat?.id === 'colegiaturas') {
      h += `<div class="cols-2"><label class="field"><span>Alumno</span><input name="alumno" maxlength="40" value="${esc(draft.alumno ?? '')}" placeholder="Nombre corto, por ejemplo Sofi" /></label>
        <label class="field"><span>Nivel</span><select name="nivel"><option value="">Elige el nivel</option>${Object.entries(NIVELES_COLEGIATURA).map(([k, t]) =>
          `<option value="${k}" ${draft.nivel === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label></div>
        <p class="hint" style="margin:-6px 0 14px">El tope del estímulo es por alumno y por nivel, al año.</p>`;
    }
    if (draft.tipo === 'transferencia') {
      h += `<label class="field"><span>Cuenta destino</span><select name="cuentaDestino">${getEstado().cuentas.filter((c) => c.id !== draft.cuenta).map((c) => `<option value="${esc(c.id)}" ${c.id === draft.cuentaDestino ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select>
        <span class="hint">Mover dinero entre tus cuentas o pagar tu tarjeta no cuenta como gasto ni como ingreso.</span></label>`;
    } else {
      const esIngresoFiscal = draft.tipo === 'entrada' && cat?.clase === 'ingreso' && cat.reg !== 'sueldos';
      const conIva = esIngresoFiscal || (draft.tipo === 'salida' && ['actividad', 'deduccion'].includes(cat?.clase));
      if (esIngresoFiscal) {
        h += `<p class="field-label">¿Quién te pagó?</p><div class="seg full" id="fPagador">${Object.entries(PAGADORES).map(([k, t]) =>
          `<button type="button" data-p="${k}" aria-pressed="${draft.pagador === k}">${t}</button>`).join('')}</div>
          <p class="hint" style="margin:6px 0 14px">${draft.pagador === 'pm' ? 'Una empresa (persona moral) te retiene 1.25% de ISR y 2/3 del IVA. Captura lo que llegó a tu cuenta.' : 'Captura lo que llegó a tu cuenta, con IVA incluido.'}</p>`;
      }
      h += `<div class="cols-2"><label class="field"><span>Forma de pago</span><select name="formaPago">${Object.entries(FORMAS_PAGO).map(([k, t]) => `<option value="${k}" ${draft.formaPago === k ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
      const cta = getEstado().cuentas.find((c) => c.id === draft.cuenta);
      if (draft.tipo === 'salida' && cta?.tipo === 'credito' && moduloActivo(getEstado(), 'msi')) {
        h += `</div><div class="cols-2 msi-row"><label class="check"><input type="checkbox" name="msiOn" ${Number(draft.msi) > 1 ? 'checked' : ''}/> <span>Compra a meses sin intereses<small>El pago para no generar intereses sumará solo la mensualidad.</small></span></label>
          <label class="field"><span>Meses</span><select name="msiMeses">${MESES_MSI.map((n) => `<option value="${n}" ${Number(draft.msi) === n ? 'selected' : ''}>${n} meses${draft.monto > 0 ? ` de ${money(Math.round(draft.monto / n * 100) / 100)}` : ''}</option>`).join('')}</select></label>`;
      }
      if (conIva) h += `<label class="field"><span>IVA</span><select name="tasaIva">${[[0.16, '16%'], [0.08, '8% (frontera)'], [0, '0%'], ['exento', 'Exento']].map(([v, t]) => `<option value="${v}" ${String(draft.tasaIva) === String(v) ? 'selected' : ''}>${t}</option>`).join('')}</select></label>`;
      h += '</div>';
      if (conIva || (cat?.clase === 'ingreso')) {
        h += `<label class="check"><input type="checkbox" name="cfdi" ${draft.cfdi ? 'checked' : ''}/> <span>Tiene factura (CFDI)${cat?.reg === 'sueldos' ? ' o recibo de nómina' : ''}<small>${draft.tipo === 'salida' ? 'A tu RFC. Sin ella no se deduce ni se acredita el IVA.' : 'Guárdala: el SAT la cruza con tu declaración.'}</small></span></label>`;
        if (draft.cfdi) h += `<label class="field"><span>Folio fiscal (UUID), opcional</span><input name="uuid" maxlength="36" value="${esc(draft.uuid ?? '')}" placeholder="XXXXXXXX-XXXX-XXXX-XXXX-XXXXXXXXXXXX" /></label>`;
        if (draft.cfdi && String(draft.uuid ?? '').trim().length === 36) h += bloqueSat();
      }
      if (cat?.reg === 'sueldos') {
        h += `<details class="more" ${draft.sueldoBruto ? 'open' : ''}><summary>Datos de tu recibo de nómina (recomendado)</summary>
          <div class="cols-2"><label class="field"><span>Sueldo bruto del periodo</span><input name="sueldoBruto" type="number" step="0.01" min="0" value="${esc(draft.sueldoBruto ?? '')}" /></label>
          <label class="field"><span>ISR retenido</span><input name="isrRetenidoNomina" type="number" step="0.01" min="0" value="${esc(draft.isrRetenidoNomina ?? '')}" /></label></div>
          <p class="hint">Si los dejas vacíos, la app los estima desde lo que te depositaron.</p></details>`;
      }
      h += `<div class="cols-2"><label class="field"><span>${draft.tipo === 'entrada' ? 'Cliente o quién te pagó' : 'Proveedor o comercio'} (opcional)</span><input name="contraparte" maxlength="80" value="${esc(draft.contraparte ?? '')}" /></label>
        <label class="field"><span>Nota (opcional)</span><input name="nota" maxlength="80" value="${esc(draft.nota ?? '')}" /></label></div>`;
      if (draft.liquida) {
        const per = personaDe(getEstado(), draft.liquida);
        h += `<p class="notice mf-liquida">${icon('user')}<span>${draft.tipo === 'entrada' ? 'Pago de' : 'Pago a'} <b>${esc(per?.nombre ?? 'una persona')}</b> en tus gastos compartidos.</span></p>`;
      } else if (draft.tipo === 'salida' && !['impuestos', 'ajuste'].includes(cat?.clase)) h += bloqueCompartido();
      if (esIngresoFiscal) {
        const aj = draft.ajuste ?? {};
        h += `<details class="more" ${draft.ajuste ? 'open' : ''}><summary>Mi factura dice otra cosa</summary><p class="hint" style="margin-bottom:10px">Escribe solo lo que cambie. Lo demás se calcula.</p>
          <div class="cols-2">${[['subtotal', 'Subtotal'], ['iva', 'IVA'], ['isrRet', 'ISR retenido'], ['ivaRet', 'IVA retenido']].map(([k, t]) =>
            `<label class="field"><span>${t}</span><input name="aj_${k}" type="number" step="0.01" min="0" value="${esc(aj[k] ?? '')}" /></label>`).join('')}</div></details>`;
      }
    }
    z.innerHTML = h;
  };

  const pintarPreview = () => {
    const p = $('#preview', d);
    const mo = monedaDe(getEstado().cuentas.find((c) => c.id === draft.cuenta));
    $('#lblMonto', d).textContent = (draft.tipo === 'entrada' ? 'Monto que llegó a tu cuenta' : draft.tipo === 'salida' ? 'Monto que pagaste' : 'Monto que moviste') + (mo !== 'MXN' ? ` (en ${mo})` : '');
    const ht = $('#hintTc', d); if (ht) ht.textContent = textoTc();
    $('#lblCuenta', d).textContent = draft.tipo === 'transferencia' ? 'Cuenta origen' : 'Cuenta';
    if (!(draft.monto > 0) || draft.tipo === 'transferencia') { p.innerHTML = ''; return; }
    const e = getEstado();
    const sim = calcular({ ...e, movimientos: [...e.movimientos.filter((m) => m.id !== draft.id), draft] }, hoyISO());
    const m = sim.movs.find((x) => x.id === draft.id);
    const avisos = m.d.motivos.map((t) => `<div class="notice warn">${icon('alert')}<span>${esc(t)}</span></div>`).join('');
    const neg = sim.cuentas.find((c) => c.id === draft.cuenta);
    const negHTML = draft.tipo !== 'entrada' && neg && !neg.esDeuda && neg.saldo < 0
      ? `<div class="notice warn">${icon('alert')}<span><b>${esc(neg.nombre)} quedaría en ${money(neg.saldo)}.</b>${confirmarNegativo ? 'Toca Guardar otra vez para confirmar.' : 'Revisa el monto o la cuenta.'}</span></div>` : '';
    const des = desgloseHTML(m);
    p.innerHTML = `${des ? `<p class="field-label">Así queda</p>${des}` : ''}${avisos}${negHTML}`;
  };

  const todo = () => { pintarCategorias(); pintarExtra(); pintarMoneda(); pintarPreview(); };
  const aplicarSugerencia = () => {
    if (draft.tipo === 'transferencia') return false;
    const s = sugerenciaDe(getEstado(), draft);
    const cats = categoriasDisponibles(perfil, draft.fecha, draft.tipo, CATEGORIAS, mov?.categoria);
    if (!s || !cats.some((c) => c.id === s.categoria) || s.categoria === draft.categoria) return false;
    draft.categoria = s.categoria; sugerida = s; return true;
  };
  todo();

  // Lector propio: foto del ticket (en el teléfono) o PDF; se entienden total, fecha, comercio y folio
  $('#ticketArch', d)?.addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file) return;
    const info = $('#xmlInfo', d);
    info.textContent = 'Leyendo…';
    let texto = '', qr = null;
    try {
      const lector = await import('../lector/leer.js');
      if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
        texto = await lector.textoDePdf(file, 3);
        if (!texto.trim()) { info.textContent = 'Ese PDF es una imagen escaneada. Tómale una foto o usa el XML de la factura.'; return; }
      } else {
        const r = await lector.textoDeFoto(file);
        texto = r.texto; qr = r.qr ? leerQrCfdi(r.qr) : null; fotoLeida = r.blob;
        if (!texto && !qr) { info.textContent = lector.puedeLeerFotos() ? 'No encontramos texto. Prueba con más luz y el ticket derecho.' : 'Leer fotos de tickets funciona en la app de Android. Aquí puedes usar el XML o el PDF de la factura.'; return; }
      }
    } catch (e) { info.textContent = 'No pudimos leer ese archivo.'; toast(e?.message || 'No pudimos leer ese archivo', icon('alert')); return; }
    const t = leerTicket(texto, hoyISO());
    leer();
    draft.tipo = 'salida';
    const monto = qr?.total ?? t.monto;
    if (monto) draft.monto = monto;
    if (t.fecha) draft.fecha = t.fecha;
    if (t.comercio) draft.contraparte = t.comercio;
    const uuid = qr?.uuid ?? t.uuid;
    if (uuid) { draft.uuid = uuid; draft.cfdi = true; }
    if (qr) draft.cfdiDatos = datosCfdi(qr.rfcEmisor, qr.rfcReceptor, qr.total) ?? undefined;
    catManual = false; sugerida = null; aplicarSugerencia();
    f.monto.value = draft.monto; f.fecha.value = draft.fecha;
    $$('#fTipo button', d).forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === draft.tipo));
    sucio = true;
    todo();
    const dudas = [!monto && 'el total', !t.fecha && 'la fecha', !t.comercio && 'el comercio'].filter(Boolean);
    info.textContent = `Leído${monto ? `: ${money(monto)}` : ''}${t.comercio ? ` en ${t.comercio}` : ''}${t.fecha ? `, ${fechaLarga(t.fecha)}` : ''}.${dudas.length ? ` No encontramos ${dudas.join(', ')}: escríbelo.` : ''}${!qr && monto && !t.confianza.monto ? ' Revisa el total: no vimos la palabra TOTAL.' : ''} Revisa todo antes de guardar.`;
  });

  // Leer el XML de un CFDI (factura emitida o recibida, o recibo de nómina) y llenar el formulario
  $('#xmlCfdi', d)?.addEventListener('change', async (ev) => {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file) return;
    const info = $('#xmlInfo', d);
    let r;
    try { r = movimientoDeCfdi(leerXmlCfdi(await file.text()), perfil?.rfc); } catch { r = { ok: false, motivo: 'No pudimos leer ese archivo.' }; }
    if (!r.ok) { info.textContent = r.motivo; toast(r.motivo, icon('alert')); return; }
    leer();
    Object.assign(draft, r.campos);
    const cobro = r.rol === 'emitida' ? categoriaDeCobro(perfil, draft.fecha, CATEGORIAS) : null;
    catManual = r.rol === 'nomina';
    sugerida = null;
    if (cobro) { draft.categoria = cobro.id; catManual = true; } else if (r.rol === 'recibida') aplicarSugerencia();
    f.monto.value = draft.monto; f.fecha.value = draft.fecha;
    $$('#fTipo button', d).forEach((b) => b.setAttribute('aria-pressed', b.dataset.t === draft.tipo));
    sucio = true;
    todo();
    const dup = draft.uuid && getEstado().movimientos.some((m) => m.id !== draft.id && String(m.uuid ?? '').toUpperCase() === draft.uuid);
    info.textContent = `${{ nomina: 'Recibo de nómina', emitida: 'Factura que emitiste', recibida: 'Factura que recibiste' }[r.rol]} de ${money(draft.monto)}. Revisa la categoría y la cuenta antes de guardar.${dup ? ' Ojo: ya tienes un movimiento con ese folio fiscal.' : ''}`;
    if (dup) toast('Ya registraste una factura con ese folio fiscal', icon('alert'));
  });

  // Validar el CFDI ante el SAT (vigente, cancelado o no encontrado)
  function bloqueCompartido() {
    const gente = listaPersonas(getEstado());
    const sel = new Map((draft.compartido ?? []).map((x) => [x.persona, x.monto]));
    return `<details class="more" id="mfComp" ${sel.size ? 'open' : ''}><summary>Lo compartí con alguien</summary>
      <p class="hint">Solo tu parte cuenta como gasto tuyo. Lo demás queda en «Gastos compartidos» como lo que te deben.</p>
      <div class="mf-gente">${gente.map((p) => `<label class="chip-check"><input type="checkbox" name="comp" value="${esc(p.id)}" ${sel.has(p.id) ? 'checked' : ''} /><span>${esc(p.nombre)}</span></label>`).join('')}
        <span class="mf-nueva"><input name="compNueva" maxlength="40" placeholder="${gente.length ? 'Otra persona' : 'Nombre de la persona'}" aria-label="Agregar persona" autocomplete="off" /><button type="button" class="btn sm" data-comp-nueva>${icon('plus')}Agregar</button></span></div>
      ${sel.size ? `<div class="seg mf-modo" role="radiogroup" aria-label="Cómo se divide">
          <label><input type="radio" name="compModo" value="igual" ${compModo === 'igual' ? 'checked' : ''} /> <span>Partes iguales</span></label>
          <label><input type="radio" name="compModo" value="montos" ${compModo === 'montos' ? 'checked' : ''} /> <span>Cada quien un monto</span></label></div>
        ${compModo === 'montos' ? `<div class="cols-2">${[...sel].map(([id, monto]) => `<label class="field"><span>Parte de ${esc(personaDe(getEstado(), id)?.nombre ?? '')}</span><input name="compMonto_${esc(id)}" type="number" step="0.01" min="0" inputmode="decimal" value="${monto > 0 ? esc(monto) : ''}" /></label>`).join('')}</div>` : ''}
        <p class="hint" id="compHint">${textoCompartido()}</p>` : ''}
    </details>`;
  }
  function textoCompartido() {
    const otros = (draft.compartido ?? []).reduce((s, x) => s + (Number(x.monto) || 0), 0);
    if (!(draft.monto > 0)) return 'Escribe el monto para ver cuánto le toca a cada quien.';
    if (otros > draft.monto + 0.001) return `<span class="neg">Las partes suman ${money(otros)}, más que el gasto.</span>`;
    return `Tu parte: <b>${money(draft.monto - otros)}</b> · Te deben: <b>${money(otros)}</b>${compModo === 'igual' && draft.compartido?.length ? ` (${money(draft.compartido[0].monto)} cada quien)` : ''}`;
  }

  function bloqueSat() {
    const r = draft.satEstado?.uuid === String(draft.uuid).trim().toUpperCase() ? draft.satEstado : null;
    const pre = datosParaValidar(draft, perfil);
    return `<div class="mf-sat ${r ? `sat-${r.estado}` : ''}">
      ${r ? `<p><b>${esc(TEXTO_SAT[r.estado] ?? '')}</b> <span class="small muted">· consultado el ${esc(fechaLarga(String(r.en).slice(0, 10)))}</span><br><span class="small">${esc(explicacionSat(r, draft))}</span></p>` : ''}
      ${!pre.ok && pre.falta === 'otro_rfc' ? `<label class="field"><span>${soyReceptor(draft) ? 'RFC de quien te facturó' : 'RFC de tu cliente'}</span><input name="rfcOtroCfdi" maxlength="13" autocomplete="off" style="text-transform:uppercase" /></label>` : ''}
      ${!pre.ok && pre.falta === 'mi_rfc' ? '<p class="hint">Para validar ante el SAT, escribe tu RFC en <a href="#/ajustes">Ajustes</a>.</p>'
        : `<button type="button" class="btn sm ghost" data-validar-sat>${icon('check-circle')}<span>${r ? 'Validar de nuevo' : 'Validar ante el SAT'}</span></button>`}
      <span class="hint" data-sat-info aria-live="polite"></span></div>`;
  }
  f.addEventListener('click', async (ev) => {
    const b = ev.target.closest('[data-validar-sat]');
    if (!b) return;
    leer();
    const info = $('[data-sat-info]', d);
    const p = datosParaValidar(draft, perfil, { rfcOtro: f.rfcOtroCfdi?.value ?? '' });
    if (!p.ok) { info.textContent = p.falta === 'otro_rfc' ? 'Escribe el RFC completo (12 o 13 caracteres).' : p.falta === 'mi_rfc' ? 'Escribe tu RFC en Ajustes.' : 'Revisa el folio fiscal.'; return; }
    b.disabled = true; info.textContent = 'Consultando al SAT…';
    try {
      const { validarAnteSat } = await import('../data/validar-cfdi.js');
      const r = await validarAnteSat(p.datos);
      draft.satEstado = { uuid: p.datos.uuid, estado: r.estado, efos: r.efos || undefined, en: r.consultado };
      draft.cfdiDatos = { ...(draft.cfdiDatos ?? {}), re: p.datos.re, rr: p.datos.rr, tt: p.datos.tt };
      // En un movimiento ya guardado, el resultado se guarda al momento (aunque cierres sin guardar otros cambios)
      if (mov) aplicar((s) => ({ ...s, movimientos: s.movimientos.map((m) => (m.id === mov.id ? { ...m, satEstado: draft.satEstado, cfdiDatos: draft.cfdiDatos } : m)) }));
      pintarExtra();
      if (r.estado === 'cancelado') toast('Esa factura está cancelada en el SAT', icon('alert'));
    } catch (e) { b.disabled = false; info.textContent = e?.message ?? 'No se pudo consultar.'; }
  });

  // Candado: no perder lo capturado por un toque accidental en Cancelar, la X o la tecla Esc
  let sucio = false;
  const intentarCerrar = async () => {
    if (sucio && !(await confirmar({ titulo: mov ? '¿Descartar los cambios?' : '¿Descartar este movimiento?', accion: 'Descartar', texto: 'Lo que capturaste no se guardará.' }))) return;
    cerrar();
  };
  d.oncancel = (ev) => { ev.preventDefault(); intentarCerrar(); };

  f.addEventListener('click', (ev) => {
    if (ev.target.closest('[data-t], [data-c], [data-p]')) sucio = true;
    const t = ev.target.closest('[data-t]'); if (t) { leer(); draft.tipo = t.dataset.t; $$('#fTipo button', d).forEach((b) => b.setAttribute('aria-pressed', b === t)); todo(); return; }
    const c = ev.target.closest('[data-c]'); if (c) { leer(); catManual = true; sugerida = null; if (draft.categoria !== c.dataset.c) { draft.sub = undefined; subManual = false; } draft.categoria = c.dataset.c; const hs = $('.mf-sug', d); if (hs) hs.hidden = true; $$('.catgrid [data-c]', d).forEach((b) => b.setAttribute('aria-checked', b === c)); pintarSub(); pintarExtra(); pintarPreview(); return; }
    const sb = ev.target.closest('[data-sub]'); if (sb) { subManual = true; sucio = true; draft.sub = draft.sub === sb.dataset.sub ? undefined : sb.dataset.sub; $$('.subcats [data-sub]', d).forEach((b) => b.setAttribute('aria-checked', b.dataset.sub === draft.sub)); return; }
    const pg = ev.target.closest('[data-p]'); if (pg) { leer(); draft.pagador = pg.dataset.p; pintarExtra(); pintarPreview(); return; }
    if (ev.target.closest('[data-comp-nueva]')) { agregarDesdeForm(); return; }
    if (ev.target.closest('[data-x]')) intentarCerrar();
    if (ev.target.closest('[data-del]')) borrar();
  });
  const agregarDesdeForm = () => {
    const inp = f.querySelector('[name=compNueva]');
    const nombre = inp?.value.trim();
    if (!nombre) { inp?.focus(); return; }
    leer();
    const id = nuevoId();
    aplicar((s) => agregarPersona(s, { id, nombre }));
    draft.compartido = [...(draft.compartido ?? []), { persona: id, monto: 0 }];
    sucio = true;
    pintarExtra(); leer(); pintarExtra();
  };
  const borrar = async () => {
    const e = getEstado();
    const fac = (e.facturas ?? []).find((x) => x.movId === mov.id);
    const dec = e.declaraciones?.[mov.fecha.slice(0, 7)];
    const efectos = [`${categoria(mov.categoria).nombre ?? 'Transferencia'} por ${money(mov.monto)} del ${fechaLarga(mov.fecha)}.`];
    if (fac) efectos.push(`Es el cobro de la factura de ${fac.cliente}: volverá a quedar "por cobrar".`);
    if (dec && dec.estado !== 'pendiente' && categoria(mov.categoria).reg) efectos.push(`La declaración de ${nombreMes(mov.fecha.slice(0, 7))} ya está marcada como ${dec.estado}: cambiarían sus números y quizá debas presentar una complementaria.`);
    if (mov.recurrente) efectos.push('Viene de un recurrente; esa fecha no volverá a pedirse.');
    efectos.push('Se recalculan tus saldos, impuestos y presupuestos.');
    if (!(await confirmar({ titulo: '¿Borrar este movimiento?', accion: 'Borrar movimiento', efectos }))) return;
    aplicar((s) => borrarMovimiento(s, draft.id)); borrarFoto(draft.id); cerrar(); sonar('borrar'); toast('Movimiento borrado', icon('trash'));
  };
  let formaManual = !!mov;
  f.addEventListener('change', (ev) => {
    sucio = true;
    if (ev.target.name === 'formaPago') formaManual = true;
    if (ev.target.name === 'origen') { leer(); pintarExtra(); pintarPreview(); return; }
    if (ev.target.name === 'comp' || ev.target.name === 'compModo') { leer(); pintarExtra(); leer(); pintarExtra(); return; }
    // Categoría automática: al terminar de escribir el comercio o la nota, si el usuario no eligió una
    if ((ev.target.name === 'contraparte' || ev.target.name === 'nota') && !catManual) { leer(); if (aplicarSugerencia()) { pintarCategorias(); pintarExtra(); pintarPreview(); } else if (!subManual) { draft.sub = undefined; pintarSub(); } return; }
    if ((ev.target.name === 'contraparte' || ev.target.name === 'nota') && !subManual) { leer(); draft.sub = undefined; pintarSub(); return; }
    // Al cambiar la cuenta, la forma de pago la sigue (efectivo, tarjeta...), salvo que el usuario la haya elegido
    if (ev.target.name === 'cuenta' && !formaManual) {
      draft.formaPago = formaDeCuenta(getEstado().cuentas.find((c) => c.id === ev.target.value), draft.tipo);
      const sel = f.querySelector('[name=formaPago]'); if (sel) sel.value = draft.formaPago;
    }
  });
  f.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' && ev.target.name === 'compNueva') { ev.preventDefault(); agregarDesdeForm(); } });
  f.addEventListener('input', (ev) => {
    if (ev.target.name === 'compNueva') return;
    sucio = true;
    const n = ev.target.name; leer();
    if (n === 'fecha') { pintarCategorias(); pintarExtra(); }
    if (n === 'cfdi' || n === 'cuenta') pintarExtra();
    if (n === 'cuenta' || n === 'cuentaDestino') pintarMoneda();
    const hc = $('#compHint', d); if (hc) hc.innerHTML = textoCompartido();
    confirmarNegativo = false; pintarPreview();
  });
  f.addEventListener('submit', async (ev) => {
    ev.preventDefault(); leer();
    if (!(draft.monto > 0)) { $('#hintMonto', d).textContent = 'Escribe un monto mayor a cero.'; f.monto.focus(); return; }
    if (draft.tipo === 'transferencia' && !draft.cuentaDestino) { toast('Agrega otra cuenta en Ajustes para transferir'); return; }
    if (draft.tipo !== 'transferencia') delete draft.cuentaDestino; // no dejar una cuenta destino de cuando era transferencia
    if (draft.compartido?.length) {
      const otros = draft.compartido.reduce((s, x) => s + (Number(x.monto) || 0), 0);
      if (otros > draft.monto + 0.001) { $('#mfComp', d)?.setAttribute('open', ''); toast('Las partes de los demás suman más que el gasto.', icon('alert')); return; }
      draft.compartido = draft.compartido.filter((x) => Number(x.monto) > 0);
      if (!draft.compartido.length) draft.compartido = undefined;
    }
    const sim = calcular({ ...getEstado(), movimientos: [...getEstado().movimientos.filter((m) => m.id !== draft.id), draft] }, hoyISO());
    const c = sim.cuentas.find((x) => x.id === draft.cuenta);
    if (draft.tipo !== 'entrada' && c && !c.esDeuda && c.saldo < 0 && !confirmarNegativo) { confirmarNegativo = true; pintarPreview(); return; }
    const limpio = Object.fromEntries(Object.entries(draft).filter(([, v]) => v !== undefined && v !== ''));
    const igual = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null);
    if (mov && Object.keys({ ...mov, ...limpio }).filter((k) => !['historial'].includes(k)).every((k) => igual(mov[k], limpio[k]))) { cerrar(); return; }
    // Candado: cambiar un mes ya declarado
    const decls = getEstado().declaraciones ?? {};
    const fiscal = (x) => x && (categoria(x.categoria).reg || categoria(x.categoria).clase === 'actividad');
    const mesesDecl = [...new Set([mov && fiscal(mov) ? mov.fecha.slice(0, 7) : null, fiscal(draft) ? draft.fecha.slice(0, 7) : null])]
      .filter((k) => k && decls[k]?.estado && decls[k].estado !== 'pendiente');
    if (mesesDecl.length && !(await confirmar({ titulo: `¿${mov ? 'Cambiar' : 'Agregar'} un movimiento de un mes ya declarado?`, accion: 'Guardar de todos modos', peligro: false,
      efectos: [`${mesesDecl.map(nombreMes).join(' y ')} ya está marcado como ${mesesDecl.map((k) => decls[k].estado).join(' / ')}.`, 'Sus cálculos cambiarán y el SAT ya tiene los números anteriores: quizá debas presentar una declaración complementaria.'] }))) return;
    const antes = getFoto();
    // Al editar, los campos que se vaciaron (ajuste, sueldo bruto, nota...) se quitan del movimiento
    const quitados = Object.fromEntries(Object.keys(mov ?? {}).filter((k) => !(k in limpio) && !['id', 'historial'].includes(k)).map((k) => [k, undefined]));
    if (mov) aplicar((s) => editarMovimiento(s, mov.id, { ...quitados, ...limpio }));
    else aplicar((s) => agregarMovimiento(s, limpio));
    if (!mov && fotoLeida) guardarFoto(draft.id, fotoLeida).catch(() => {});
    if (!mov && repetir) {
      // El tipo de cambio y lo que llegó son de este día: cada repetición toma el del día en que la confirmas
      const { id, fecha, historial, uuid, tipoCambio, montoDestino, ...plantilla } = limpio;
      aplicar((s) => guardarRecurrente(s, { nombre: limpio.nota || limpio.contraparte || (limpio.categoria ? categoria(limpio.categoria).nombre : 'Transferencia'),
        frecuencia: repetir, dia: +fecha.slice(8, 10), desde: fecha, hechas: [repetir === 'quincenal' ? quincenaDe(fecha) : fecha], plantilla }));
    }
    cerrar();
    if (!mov && repetir) { sonarMovimiento(draft.tipo, false); toast('Guardado. Lo verás en Recurrentes para confirmarlo cada vez.', icon('clock')); return; }
    avisoAlGuardar(antes, getFoto(), draft, !!mov);
  });

  if (!d.open) d.showModal();
  // Desde el atajo "Ticket": Android solo abre la cámara con un toque tuyo, así que se señala el botón
  const btnTicket = ticket ? $('#ticketArch', d)?.closest('label') : null;
  if (btnTicket) {
    btnTicket.classList.add('resalta');
    btnTicket.tabIndex = 0;
    $('#xmlInfo', d).textContent = 'Toca «Leer ticket o PDF» para tomarle foto a tu ticket.';
    setTimeout(() => btnTicket.focus(), 50);
  } else setTimeout(() => f.monto.focus(), 50);
}

/** Detalle de un movimiento con su desglose y su historial. */
export function abrirDetalle(id) {
  const foto = getFoto();
  const m = foto.movs.find((x) => x.id === id);
  if (!m) return;
  const cat = m.tipo === 'transferencia' ? { nombre: 'Transferencia', icono: 'swap', color: '#475569' } : etiquetaCategoria(m.categoria, m.sub);
  const d = dlg();
  const filas = detalleTexto(m).map(([k, v]) => `<div class="ln"><span>${esc(k)}</span><span>${esc(v)}</span></div>`).join('');
  const hist = (m.historial ?? []).map((h) => `<li>${esc(h.accion === 'creado' ? 'Creado' : 'Editado')} el ${esc(new Date(h.en).toLocaleDateString('es-MX', { day: 'numeric', month: 'long', year: 'numeric' }))}${h.antes && Object.keys(h.antes).length ? ` <span class="muted">(antes: ${esc(Object.entries(h.antes).map(([k, v]) => `${k} ${typeof v === 'object' ? JSON.stringify(v) : v}`).join(', '))})</span>` : ''}</li>`).join('');
  d.innerHTML = `<div class="dlg-head"><span class="avatar" style="background:${cat.color}">${icon(cat.icono)}</span><h2>${esc(m.nota || m.contraparte || cat.nombre)}</h2>
      <button type="button" class="btn ghost icon" data-x aria-label="Cerrar">${icon('x')}</button></div>
    <div class="dlg-body detail">
      <p class="detail-amount num ${m.tipo === 'entrada' ? 'pos' : ''}">${m.tipo === 'entrada' ? '+' : m.tipo === 'salida' ? '−' : ''}${money(m.monto)}</p>
      <p class="muted">${esc(cat.nombre)} · ${esc(fechaLarga(m.fecha))}</p>
      <div class="row" style="margin:8px 0 16px">${chipsFiscales(m)}</div>
      ${desgloseHTML(m)}
      ${m.d.motivos.map((t) => `<div class="notice warn" style="margin-top:10px">${icon('alert')}<span>${esc(t)}</span></div>`).join('')}
      ${filas ? `<div class="breakdown" style="margin-top:12px">${filas}</div>` : ''}
      <figure class="mov-foto" id="movFoto" hidden><figcaption class="small muted">Foto del ticket, guardada solo en este dispositivo.</figcaption></figure>
      ${hist ? `<details class="more"><summary>Historial de cambios</summary><ul class="hist">${hist}</ul></details>` : ''}
    </div>
    <div class="dlg-foot"><label class="btn ghost" id="movFotoBtn">${icon('camera')}<span>Agregar foto</span><input type="file" accept="image/*" capture="environment" hidden /></label><span class="spacer"></span>${m.categoria === 'impuestos' ? '<span class="small muted">Se edita desde Mi declaración.</span>' : m.categoria === 'ajuste_saldo' ? `<button class="btn danger" data-del-aj>${icon('trash')}Borrar ajuste</button>` : `<button class="btn primary" data-edit>${icon('edit')}Editar</button>`}</div>`;
  d.onclick = (ev) => {
    if (ev.target.closest('[data-x]')) { d.onclick = null; cerrar(); }
    if (ev.target.closest('[data-edit]')) { d.onclick = null; abrirFormulario({ mov: getEstado().movimientos.find((x) => x.id === id) }); }
    if (ev.target.closest('[data-del-aj]')) borrarAjuste();
  };
  const borrarAjuste = async () => {
    const cta = foto.cuentas.find((c) => c.id === m.cuenta);
    if (!(await confirmar({ titulo: '¿Borrar este ajuste de saldo?', accion: 'Borrar ajuste',
      efectos: [`El saldo de ${cta?.nombre ?? 'la cuenta'} vuelve a como estaba antes de cuadrarlo (${(m.tipo === 'entrada') !== !!cta?.esDeuda ? '−' : '+'}${money(m.monto)}${cta?.esDeuda ? ' en lo que debes' : ''}).`, 'No cambia ningún gasto, ingreso ni impuesto.'] }))) return;
    d.onclick = null; aplicar((s) => borrarMovimiento(s, id)); cerrar(); toast('Ajuste borrado', icon('trash'));
  };
  const fig = d.querySelector('#movFoto'), btnFoto = d.querySelector('#movFotoBtn');
  const pintarFoto = async () => {
    const blob = await leerFoto(id);
    if (!fig.isConnected) return;
    fig.querySelector('img')?.remove();
    fig.hidden = !blob;
    btnFoto.querySelector('span').textContent = blob ? 'Cambiar foto' : 'Agregar foto';
    if (blob) { const img = new Image(); img.alt = 'Foto del ticket'; img.src = URL.createObjectURL(blob); img.onload = () => URL.revokeObjectURL(img.src); fig.prepend(img); }
  };
  btnFoto.querySelector('input').onchange = async (ev) => {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file) return;
    try { const { prepararFoto } = await import('../ia/imagen.js'); const f = await prepararFoto(file); await guardarFoto(id, f.blob); await pintarFoto(); toast('Foto guardada en este dispositivo', icon('check-circle')); }
    catch (e) { toast(e.message || 'No se pudo guardar la foto', icon('alert')); }
  };
  pintarFoto();
  if (!d.open) d.showModal();
}

// Clic en cualquier movimiento de cualquier pantalla abre su detalle
document.addEventListener('click', (ev) => {
  const b = ev.target.closest('[data-mov]');
  if (b && !b.closest('dialog')) abrirDetalle(b.dataset.mov);
});
// Cerrar al tocar el fondo
document.addEventListener('click', (ev) => {
  const d = dlg();
  if (ev.target !== d) return;
  // Pasa por el mismo candado que Esc: si hay algo capturado, pregunta antes de descartar
  if (d.oncancel) d.oncancel(new Event('cancel', { cancelable: true }));
  else cerrar();
});

/** Impuestos al momento y alertas de presupuesto, justo después de guardar. */
function avisoAlGuardar(antes, despues, draft, edicion) {
  const m = despues.movs.find((x) => x.id === draft.id);
  const cruce0 = m?.tipo === 'salida' ? cruceDeUmbral(antes, despues, getEstado().presupuestos, ym(m.fecha), m.categoria) : null;
  // Si se pasó del presupuesto suena el aviso (grave y suave); si no, el sonido del tipo de movimiento
  if (cruce0) sonar('aviso'); else sonarMovimiento(draft.tipo, edicion);
  if (m?.tipo === 'entrada' && m.d.fiscal && m.d.regimen === 'resico' && m.delSat > 0) {
    toast(`Guardado. Aparta ${money(m.delSat)} para el SAT: es el ISR y el IVA de este cobro.`, icon('landmark'));
    return;
  }
  if (m?.tipo === 'salida') {
    const cruce = cruceDeUmbral(antes, despues, getEstado().presupuestos, ym(m.fecha), m.categoria);
    if (cruce) {
      toast(cruce.nivel === 'excedido'
        ? `Te pasaste del presupuesto de ${categoria(m.categoria).nombre} por ${money(-cruce.restante)}.`
        : `Llevas el ${Math.round(cruce.uso * 100)}% del presupuesto de ${categoria(m.categoria).nombre}.`, icon('alert'));
      return;
    }
  }
  toast(edicion ? 'Cambios guardados' : 'Movimiento registrado', icon('check-circle'));
}
