// Importar estado de cuenta (CSV): elegir cuenta y archivo, revisar cada movimiento propuesto y guardar.
// Los que ya están registrados se marcan y vienen sin palomita. Nada se guarda sin revisar.
import { getEstado, aplicar } from '../data/store.js';
import { CATEGORIAS, categoria } from '../data/catalogo.js';
import { categoriasDisponibles } from '../core/regimen.js';
import { leerCsv, detectarColumnas, propuestas } from '../core/importar.js';
import { filasDeEstadoPdf } from '../core/ticket.js';
import { agregarMovimiento, nuevoId } from '../data/acciones.js';
import { icon } from '../ui/icons.js';
import { $, esc, money, fechaCorta, toast } from '../ui/dom.js';
import '../styles/views/importar.css';

let st = { cuenta: null, nombre: '', filas: null, mapa: null, invertir: false, props: [], errores: [] };
const reiniciar = () => { st = { cuenta: st.cuenta, nombre: '', filas: null, mapa: null, invertir: false, props: [], errores: [] }; };
const forma = (c) => (c?.tipo === 'efectivo' ? 'efectivo' : c?.tipo === 'credito' ? 'tarjeta' : 'transferencia');

function recalcular() {
  const r = propuestas(st.filas, st.mapa, { cuenta: st.cuenta, estado: getEstado(), invertir: st.invertir });
  st.props = r.propuestas; st.errores = r.errores;
}

function columnas() {
  const enc = st.mapa.encabezado ? st.filas[0] : st.filas[0].map((_, i) => `Columna ${i + 1}`);
  const sel = (k, t) => `<label class="field"><span>${t}</span><select data-col="${k}"><option value="-1">—</option>${enc.map((h, i) => `<option value="${i}" ${st.mapa[k] === i ? 'selected' : ''}>${esc(h || `Columna ${i + 1}`)}</option>`).join('')}</select></label>`;
  return `<details class="more" ${st.mapa.fecha < 0 || (st.mapa.monto < 0 && st.mapa.cargo < 0 && st.mapa.abono < 0) ? 'open' : ''}><summary>Columnas del archivo</summary>
    <div class="imp-cols">${sel('fecha', 'Fecha')}${sel('descripcion', 'Descripción')}${sel('cargo', 'Cargo (sale)')}${sel('abono', 'Abono (entra)')}${sel('monto', 'Monto con signo')}</div>
    <label class="check"><input type="checkbox" id="impEnc" ${st.mapa.encabezado ? 'checked' : ''}/> <span>La primera fila son títulos</span></label>
    ${st.mapa.cargo < 0 && st.mapa.abono < 0 ? `<label class="check"><input type="checkbox" id="impInv" ${st.invertir ? 'checked' : ''}/> <span>Los cargos vienen en positivo<small>Común en estados de cuenta de tarjeta de crédito.</small></span></label>` : ''}
  </details>`;
}

function tabla(perfil) {
  if (!st.props.length) return `<div class="empty">${icon('file')}<p>No encontramos movimientos. Revisa las columnas.</p></div>`;
  return `<ul class="imp-lista">${st.props.map((p, i) => {
    const cats = categoriasDisponibles(perfil, p.fecha, p.tipo, CATEGORIAS, p.categoria);
    const cat = p.categoria && cats.some((c) => c.id === p.categoria) ? p.categoria : null;
    return `<li class="${p.incluir ? '' : 'fuera'}" data-i="${i}">
      <label class="imp-ok"><input type="checkbox" data-inc ${p.incluir ? 'checked' : ''} aria-label="Importar este movimiento"/></label>
      <span class="imp-main"><b>${esc(p.contraparte || 'Sin descripción')}</b>
        <span class="small muted">${esc(fechaCorta(p.fecha))}${p.duplicado ? ' · <span class="chip warn">Ya registrado</span>' : ''}${p.sugerida ? ` · ${p.sugerida === 'regla' ? 'categoría por tu regla' : 'categoría por tu historial'}` : ''}</span>
        <select data-cat aria-label="Categoría"><option value="">${p.tipo === 'entrada' ? 'Otro ingreso' : 'Otro gasto'} (elige)</option>${cats.map((c) => `<option value="${c.id}" ${c.id === cat ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></span>
      <button type="button" class="imp-monto num ${p.tipo === 'entrada' ? 'pos' : ''}" data-flip title="Tocar para cambiar entre entrada y salida">${p.tipo === 'entrada' ? '+' : '−'}${money(p.monto)}</button></li>`;
  }).join('')}</ul>`;
}

export function render(main) {
  const estado = getEstado();
  const cuentas = estado.cuentas.filter((c) => c.tipo !== 'prestamo');
  if (!cuentas.some((c) => c.id === st.cuenta)) st.cuenta = cuentas.find((c) => c.tipo === 'debito')?.id ?? cuentas[0]?.id ?? null;
  const n = st.props.filter((p) => p.incluir).length;
  const dups = st.props.filter((p) => p.duplicado).length;

  main.innerHTML = `<section class="view importar">
    <div class="page-head"><div><h1>Importar estado de cuenta</h1><p class="sub">Sube el CSV o el PDF de tu banco, revisa y guarda. Los que ya registraste no se duplican.</p></div></div>
    <div class="card">
      <div class="imp-top">
        <label class="field"><span>Cuenta</span><select id="impCta">${cuentas.map((c) => `<option value="${esc(c.id)}" ${c.id === st.cuenta ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</select></label>
        <label class="btn">${icon('upload')}<span>${st.filas ? 'Elegir otro archivo' : 'Elegir CSV o PDF'}</span><input type="file" id="impArch" accept=".csv,.txt,.pdf,text/csv,text/plain,application/pdf" hidden /></label>
      </div>
      ${st.filas ? `<p class="small muted">${esc(st.nombre)} · ${st.filas.length - (st.mapa.encabezado ? 1 : 0)} renglones${st.errores.length ? ` · ${st.errores.length} sin fecha o monto, se omiten` : ''}${dups ? ` · ${dups} ya registrados` : ''}</p>${columnas()}`
        : `<p class="small muted">En la app o portal de tu banco busca «Descargar movimientos» o «Exportar» y elige CSV. También puedes subir el PDF del estado de cuenta: el lector de la app saca los movimientos. El archivo no sale de tu dispositivo.</p>`}
    </div>
    ${st.filas ? `<div class="card">
      <div class="card-head"><h2>Revisa antes de guardar</h2><span class="spacer"></span>
        <button type="button" class="btn sm ghost" id="impTodos">${st.props.every((p) => p.incluir || p.duplicado) ? 'Quitar todos' : 'Marcar todos'}</button></div>
      ${tabla(estado.perfil)}
      <div class="imp-pie"><button type="button" class="btn ghost" id="impCancelar">Cancelar</button><span class="spacer"></span>
        <button type="button" class="btn primary" id="impGuardar" ${n ? '' : 'disabled'}>${icon('check')}Importar ${n} movimiento${n === 1 ? '' : 's'}</button></div>
    </div>` : ''}
  </section>`;

  $('#impCta', main).onchange = (ev) => { st.cuenta = ev.target.value; if (st.filas) { st.invertir = st.mapa.cargo < 0 && st.mapa.abono < 0 && getEstado().cuentas.find((c) => c.id === st.cuenta)?.tipo === 'credito'; recalcular(); } render(main); };
  $('#impArch', main).onchange = async (ev) => {
    const file = ev.target.files?.[0]; ev.target.value = '';
    if (!file) return;
    if (file.size > 5e6) { toast('El archivo es muy grande (más de 5 MB).', icon('alert')); return; }
    let filas, mapa = null;
    if (file.type === 'application/pdf' || /\.pdf$/i.test(file.name)) {
      toast('Leyendo el PDF…', icon('file'));
      let texto = '';
      try { texto = await (await import('../lector/leer.js')).textoDePdf(file); } catch { toast('No pudimos abrir ese PDF.', icon('alert')); return; }
      if (!texto.trim()) { toast('Ese PDF es una imagen escaneada: descarga el CSV de tu banco.', icon('alert')); return; }
      const datos = filasDeEstadoPdf(texto, new Date().getFullYear());
      if (!datos.length) { toast('No encontramos movimientos en ese PDF. Prueba con el CSV de tu banco.', icon('alert')); return; }
      filas = [['Fecha', 'Descripción', 'Monto'], ...datos];
      mapa = { encabezado: true, fecha: 0, descripcion: 1, monto: 2, cargo: -1, abono: -1 };
    } else filas = leerCsv(await file.text());
    if (filas.length < 1) { toast('El archivo está vacío.', icon('alert')); return; }
    st.filas = filas; st.nombre = file.name; st.mapa = mapa ?? detectarColumnas(filas);
    st.invertir = st.mapa.cargo < 0 && st.mapa.abono < 0 && getEstado().cuentas.find((c) => c.id === st.cuenta)?.tipo === 'credito';
    recalcular();
    if (!st.props.length) toast('No encontramos fechas y montos. Elige las columnas a mano.', icon('alert'));
    render(main);
  };
  main.querySelectorAll('[data-col]').forEach((s) => (s.onchange = () => { st.mapa[s.dataset.col] = Number(s.value); if (['cargo', 'abono'].includes(s.dataset.col) && Number(s.value) >= 0) st.mapa.monto = -1; recalcular(); render(main); }));
  $('#impEnc', main)?.addEventListener('change', (ev) => { st.mapa.encabezado = ev.target.checked; recalcular(); render(main); });
  $('#impInv', main)?.addEventListener('change', (ev) => { st.invertir = ev.target.checked; recalcular(); render(main); });
  main.querySelectorAll('.imp-lista [data-i]').forEach((li) => {
    const p = st.props[+li.dataset.i];
    li.querySelector('[data-inc]').onchange = (ev) => { p.incluir = ev.target.checked; render(main); };
    li.querySelector('[data-cat]').onchange = (ev) => { p.categoria = ev.target.value || null; p.sugerida = null; };
    li.querySelector('[data-flip]').onclick = () => { p.tipo = p.tipo === 'entrada' ? 'salida' : 'entrada'; p.categoria = null; p.sugerida = null; render(main); };
  });
  $('#impTodos', main)?.addEventListener('click', () => {
    const todos = st.props.every((p) => p.incluir || p.duplicado);
    st.props.forEach((p) => { p.incluir = todos ? false : !p.duplicado || p.incluir; });
    render(main);
  });
  $('#impCancelar', main)?.addEventListener('click', () => { reiniciar(); render(main); });
  $('#impGuardar', main)?.addEventListener('click', () => {
    const cta = getEstado().cuentas.find((c) => c.id === st.cuenta);
    const elegidos = st.props.filter((p) => p.incluir);
    aplicar((s) => elegidos.reduce((acc, p) => agregarMovimiento(acc, {
      id: nuevoId(), tipo: p.tipo, fecha: p.fecha, monto: p.monto, cuenta: st.cuenta, formaPago: forma(cta),
      categoria: p.categoria && categoria(p.categoria).tipo === p.tipo ? p.categoria : p.tipo === 'entrada' ? 'otro_ingreso' : 'otro_gasto',
      ...(p.contraparte ? { contraparte: p.contraparte } : {}), importado: true, pagador: 'pf', cfdi: false,
    }), s));
    toast(`${elegidos.length} movimiento${elegidos.length === 1 ? '' : 's'} importado${elegidos.length === 1 ? '' : 's'}`, icon('check-circle'));
    reiniciar();
    location.hash = '#/movimientos';
  });
}
