import { getEstado, getFoto, aplicar, reemplazar, reiniciar } from '../data/store.js';
import { REGIMENES, TIPOS_CUENTA, CATEGORIAS, categoria } from '../data/catalogo.js';
import { MONEDAS, tipoHoy } from '../core/monedas.js';
import { saldoCuentaHTML } from './comun.js';
import { confirmar } from '../ui/confirmar.js';
import { version } from '../../package.json';
import * as nube from '../data/nube.js';
import { nuevoId, problemaRespaldo } from '../data/acciones.js';
import { datosDemo } from '../data/demo.js';
import { icon } from '../ui/icons.js';
import * as sonidos from '../ui/sonidos.js';
import { $, esc, money, fechaLarga, toast, descargar, hoyISO } from '../ui/dom.js';
import { leyenda } from '../ui/fuente.js';
import { iaActiva, decidir } from '../ia/consentimiento.js';
import { borrar as borrarConversacion } from '../ia/conversacion.js';
import '../styles/views/ajustes.css';


const opcionesCategoria = (sel) => ['salida', 'entrada'].map((t) => `<optgroup label="${t === 'salida' ? 'Salidas' : 'Entradas'}">${CATEGORIAS.filter((c) => c.tipo === t && !['impuestos', 'ajuste'].includes(c.clase))
  .map((c) => `<option value="${c.id}" ${c.id === sel ? 'selected' : ''}>${esc(c.nombre)}</option>`).join('')}</optgroup>`).join('');
const editarReglas = (fn) => aplicar((s) => ({ ...s, reglasCategoria: fn(s.reglasCategoria ?? []) }));

export function render(main) {
  const e = getEstado();
  const foto = getFoto();
  const p = e.perfil;
  const regs = [...(p.regimenes ?? [])].sort((a, b) => a.desde.localeCompare(b.desde));

  main.innerHTML = `<section class="view ajustes">
    <div class="page-head"><h1>Ajustes</h1></div>
    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h2>Perfil fiscal</h2></div>
        <form id="fPerfil">
          <label class="field"><span>Nombre</span><input name="nombre" required value="${esc(p.nombre)}" autocomplete="name" /></label>
          <label class="field"><span>RFC (opcional)</span><input name="rfc" maxlength="13" value="${esc(p.rfc ?? '')}" style="text-transform:uppercase" /></label>
          <label class="check"><input type="checkbox" name="frontera" ${p.frontera ? 'checked' : ''}/><span>Vivo en región fronteriza norte o sur<small>Tus cobros usarán IVA del 8% por omisión.</small></span></label>
          <button class="btn primary">${icon('check')}Guardar perfil</button>
        </form>
      </div>
      <div class="card">
        <div class="card-head"><h2>Mis regímenes</h2></div>
        <p class="small muted" style="margin-bottom:10px">Cada movimiento usa el régimen vigente en su fecha. Si cambias de régimen, termina el anterior y agrega el nuevo.</p>
        <ul class="timeline">${regs.map((r, i) => `<li><span class="dot ${r.hasta && r.hasta < foto.hoy ? 'off' : ''}"></span><span><b>${esc(REGIMENES[r.reg]?.nombre)}</b><span class="small muted" style="display:block">Desde ${esc(fechaLarga(r.desde))}${r.hasta ? ` hasta ${esc(fechaLarga(r.hasta))}` : ' · vigente'}</span>
          ${REGIMENES[r.reg]?.calculo ? '' : '<span class="chip warn" style="margin-top:4px">Cálculo en fase posterior</span>'}</span>
          <span class="row">${r.hasta ? '' : `<input type="date" data-fin="${i}" aria-label="Fecha de fin" value="${foto.hoy}" /><button class="btn sm" data-terminar="${i}">Terminar</button>`}<button class="btn ghost icon sm" data-quitar="${i}" aria-label="Quitar">${icon('trash')}</button></span></li>`).join('')}</ul>
        <form id="fReg" class="row add-row">
          <select name="reg" aria-label="Régimen">${Object.entries(REGIMENES).map(([k, r]) => `<option value="${k}">${esc(r.corto)}</option>`).join('')}</select>
          <input type="date" name="desde" required value="${foto.hoy.slice(0, 8)}01" aria-label="Desde" />
          <button class="btn">${icon('plus')}Agregar</button>
        </form>
      </div>
    </div>

    <div class="card">
      <div class="card-head"><h2>Cuentas</h2></div>
      <p class="small muted" style="margin-bottom:10px">En una tarjeta de crédito o préstamo, el saldo es lo que debes: una compra lo aumenta y un pago lo baja. El límite, el día de corte y la tasa se capturan en <a href="#/deudas">Tarjetas y deudas</a>.</p>
      <div class="table-wrap"><table class="acc-table"><thead><tr><th>Nombre</th><th>Tipo</th><th>Moneda</th><th class="n">Saldo inicial</th><th class="n">Saldo hoy</th><th></th></tr></thead><tbody>
      ${foto.cuentas.map((c) => { const usada = e.movimientos.some((m) => m.cuenta === c.id || m.cuentaDestino === c.id)
        || (e.recurrentes ?? []).some((r) => r.plantilla?.cuenta === c.id || r.plantilla?.cuentaDestino === c.id)
        || (e.metas ?? []).some((m) => m.cuenta === c.id); return `<tr data-cta="${esc(c.id)}">
        <td><input name="nombre" value="${esc(c.nombre)}" aria-label="Nombre" /></td>
        <td><select name="tipo" aria-label="Tipo">${Object.entries(TIPOS_CUENTA).map(([k, t]) => `<option value="${k}" ${c.tipo === k ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select></td>
        <td><select name="moneda" aria-label="Moneda" ${usada ? 'disabled title="Ya tiene movimientos: no se puede cambiar la moneda"' : ''}>${Object.keys(MONEDAS).map((k) => `<option value="${k}" ${(c.moneda ?? 'MXN') === k ? 'selected' : ''}>${k}</option>`).join('')}</select></td>
        <td class="n"><input name="saldoInicial" type="number" step="0.01" value="${esc(c.saldoInicial)}" aria-label="Saldo inicial${c.moneda && c.moneda !== 'MXN' ? ` en ${c.moneda}` : ''}" /></td>
        <td class="n num">${saldoCuentaHTML(c)}</td>
        <td>${usada ? '' : `<button class="btn ghost icon sm" data-borrar-cta aria-label="Borrar cuenta">${icon('trash')}</button>`}</td></tr>`; }).join('')}
      </tbody></table></div>
      <form id="fCta" class="row add-row">
        <input name="nombre" required placeholder="Nombre, p. ej. Nu o BBVA" aria-label="Nombre de la nueva cuenta" />
        <select name="tipo" aria-label="Tipo">${Object.entries(TIPOS_CUENTA).map(([k, t]) => `<option value="${k}">${esc(t.nombre)}</option>`).join('')}</select>
        <select name="moneda" aria-label="Moneda">${Object.entries(MONEDAS).map(([k, m]) => `<option value="${k}">${k} · ${esc(m.nombre)}</option>`).join('')}</select>
        <input name="saldoInicial" type="number" step="0.01" placeholder="Saldo inicial" aria-label="Saldo inicial" />
        <input name="tipoCambio" inputmode="decimal" pattern="[0-9]+([.][0-9]+)?" placeholder="Tipo de cambio" aria-label="Tipo de cambio de referencia (pesos por unidad)" hidden />
        <button class="btn">${icon('plus')}Agregar cuenta</button>
      </form>
    </div>

    <div class="card" id="cReglasCat">
      <div class="card-head"><h2>Categorías automáticas</h2></div>
      <p class="small muted" style="margin-bottom:10px">Al escribir el comercio o la nota, la app elige la categoría con tus reglas y con lo que ya registraste. Siempre puedes cambiarla al registrar.</p>
      ${(e.reglasCategoria ?? []).length ? `<ul class="reglas-cat">${e.reglasCategoria.map((r) => `<li data-regla="${esc(r.id)}">
        <input name="texto" value="${esc(r.texto)}" maxlength="40" aria-label="Si dice" />
        <span class="muted">→</span>
        <select name="categoria" aria-label="Categoría">${opcionesCategoria(r.categoria)}</select>
        <button type="button" class="btn ghost icon sm" data-borrar-regla aria-label="Borrar regla">${icon('trash')}</button></li>`).join('')}</ul>` : ''}
      <form id="fRegla" class="row add-row">
        <input name="texto" required maxlength="40" placeholder="Si dice, p. ej. Oxxo" aria-label="Si el comercio o la nota dice" />
        <select name="categoria" aria-label="Categoría">${opcionesCategoria('comida')}</select>
        <button class="btn">${icon('plus')}Agregar regla</button>
      </form>
    </div>

    <div>
      <div class="card">
        <div class="card-head"><h2>Asistente con IA</h2></div>
        <p class="small muted" style="margin-bottom:12px">${icon('sparkle')} ${iaActiva() ? 'Activado. Solo se usa cuando le preguntas; tus conversaciones se quedan en este dispositivo.' : 'Desactivado. Actívalo para preguntar sobre tu dinero y tus impuestos en tus palabras.'} <a href="#/privacidad">Aviso de privacidad</a></p>
        <div class="row">${iaActiva()
          ? `<a class="btn" href="#/asistente">${icon('sparkle')}Abrir asistente</a><button class="btn danger" id="iaOff">Desactivar asistente</button>`
          : `<button class="btn primary" id="iaOn">${icon('sparkle')}Activar asistente</button>`}</div>
      </div>
      <div class="card" id="cSon">
        <div class="card-head"><h2>Sonidos</h2></div>
        ${(() => { const sp = sonidos.preferencias(); return `
        <label class="check"><input type="checkbox" id="sonOn" ${sp.activo ? 'checked' : ''}/> <span>Sonidos de la app<small>Al iniciar sesión, al registrar o borrar movimientos y en avisos. Respetan el modo silencio del teléfono.</small></span></label>
        <div class="cols-2" ${sp.activo ? '' : 'hidden'} id="sonOps">
          <label class="field"><span>Estilo</span><select id="sonEst">${Object.entries(sonidos.ESTILOS).map(([k, x]) => `<option value="${k}" ${sp.estilo === k ? 'selected' : ''}>${esc(x.nombre)}: ${esc(x.texto)}</option>`).join('')}</select></label>
          <label class="field"><span>Volumen</span><input id="sonVol" type="range" min="0.1" max="1" step="0.1" value="${sp.volumen}" /></label>
        </div>
        <div class="row" ${sp.activo ? '' : 'hidden'} id="sonPrueba">${Object.entries(sonidos.EVENTOS).map(([k, x]) => `<button type="button" class="btn sm" data-son="${k}">${icon('play')}${esc(x.nombre)}</button>`).join('')}</div>`; })()}
      </div>
      <div class="card">
        <div class="card-head"><h2>Tus datos</h2></div>
        <p class="small muted" style="margin-bottom:12px">${icon('lock')} ${nube.getUsuario() ? `Con sesión iniciada (${esc(nube.getUsuario().email)}): tus datos se guardan en la nube y en este dispositivo.` : 'Tus datos se guardan solo en este dispositivo.'} <a href="#/cuenta">Cuenta y nube</a> · <a href="#/legal">Información legal</a></p>
        <div class="row">
          <button class="btn" id="exp">${icon('download')}Descargar respaldo</button>
          <label class="btn">${icon('upload')}Restaurar<input type="file" id="imp" accept="application/json" hidden /></label>
          <button class="btn" id="demo">${icon('sparkle')}Cargar datos de ejemplo</button>
          <button class="btn danger" id="borrar">${icon('trash')}Borrar todo</button>
        </div>
        ${nube.getUsuario() ? '' : `<label class="check" style="margin-top:14px"><input type="checkbox" id="avisoResp" ${e.preferencias?.respaldo?.aviso === false ? '' : 'checked'}/> <span>Recordarme cada mes descargar un respaldo<small>${e.preferencias?.respaldo?.ultimo ? `Último respaldo: ${esc(fechaLarga(e.preferencias.respaldo.ultimo))}.` : 'Aún no descargas ninguno.'}</small></span></label>`}
      </div>
    </div>
    <p class="disclaimer">Cuenfis ${version} · Cálculos estimados con ${esc(leyenda(+getFoto().hoy.slice(0, 4)))}, no son asesoría fiscal. <a href="#/legal">Información legal</a></p>
  </section>`;

  $('#fRegla', main).onsubmit = (ev) => {
    ev.preventDefault();
    const fd = new FormData(ev.target);
    const texto = String(fd.get('texto')).trim();
    if (!texto) return;
    const cat = categoria(fd.get('categoria'));
    editarReglas((rs) => [...rs.filter((r) => r.texto.toLowerCase() !== texto.toLowerCase()), { id: nuevoId(), texto, categoria: cat.id, tipo: cat.tipo }]);
    toast('Regla agregada', icon('check-circle'));
  };
  main.querySelectorAll('[data-regla]').forEach((li) => {
    const id = li.dataset.regla;
    li.querySelector('[name=texto]').onchange = (ev) => { const t = ev.target.value.trim(); if (t) editarReglas((rs) => rs.map((r) => (r.id === id ? { ...r, texto: t } : r))); };
    li.querySelector('[name=categoria]').onchange = (ev) => { const c = categoria(ev.target.value); editarReglas((rs) => rs.map((r) => (r.id === id ? { ...r, categoria: c.id, tipo: c.tipo } : r))); };
    li.querySelector('[data-borrar-regla]').onclick = () => { editarReglas((rs) => rs.filter((r) => r.id !== id)); toast('Regla borrada', icon('trash')); };
  });
  $('#sonOn', main)?.addEventListener('change', (ev) => {
    sonidos.guardar({ activo: ev.target.checked });
    $('#sonOps', main).hidden = $('#sonPrueba', main).hidden = !ev.target.checked;
    if (ev.target.checked) sonidos.sonar('cambio');
  });
  $('#sonEst', main)?.addEventListener('change', (ev) => { sonidos.guardar({ estilo: ev.target.value }); sonidos.sonar('entrada'); });
  $('#sonVol', main)?.addEventListener('change', (ev) => { sonidos.guardar({ volumen: Number(ev.target.value) }); sonidos.sonar('cambio'); });
  main.querySelectorAll('[data-son]').forEach((b) => (b.onclick = () => sonidos.sonar(b.dataset.son)));
  $('#iaOn', main)?.addEventListener('click', async () => { await decidir(true); toast('Asistente activado', icon('check-circle')); });
  $('#iaOff', main)?.addEventListener('click', async () => {
    const ok = await confirmar({ titulo: '¿Desactivar el asistente?', accion: 'Desactivar asistente',
      efectos: ['Se retira tu consentimiento y el servidor deja de atender preguntas de tu cuenta.', 'Se borra la conversación guardada en este dispositivo.', 'Tus movimientos no cambian. Puedes volver a activarlo cuando quieras.'] });
    if (!ok) return;
    borrarConversacion();
    await decidir(false);
    toast('Asistente desactivado', icon('check-circle'));
  });
  const editarPerfil = (fn) => aplicar((s) => ({ ...s, perfil: fn(s.perfil) }));
  $('#fPerfil', main).onsubmit = (ev) => { ev.preventDefault(); const f = new FormData(ev.target);
    editarPerfil((pp) => ({ ...pp, nombre: f.get('nombre').trim(), rfc: f.get('rfc').trim().toUpperCase(), frontera: f.has('frontera') })); toast('Perfil guardado', icon('check-circle')); };
  $('#fReg', main).onsubmit = (ev) => { ev.preventDefault(); const f = new FormData(ev.target);
    editarPerfil((pp) => ({ ...pp, regimenes: [...pp.regimenes, { reg: f.get('reg'), desde: f.get('desde') }] })); toast('Régimen agregado', icon('check-circle')); };
  // Movimientos que dependen de un régimen en un rango de fechas
  const movsDe = (reg, desde, hasta) => e.movimientos.filter((m) => categoria(m.categoria).reg === reg && m.fecha >= desde && (!hasta || m.fecha <= hasta)).length;
  main.querySelectorAll('[data-terminar]').forEach((b) => (b.onclick = async () => {
    const i = +b.dataset.terminar, fin = main.querySelector(`[data-fin="${i}"]`).value, r = regs[i];
    if (!fin || fin < r.desde) { toast('La fecha de fin debe ser posterior al inicio del régimen', icon('alert')); return; }
    const despues = e.movimientos.filter((m) => categoria(m.categoria).reg === r.reg && m.fecha > fin).length;
    const ok = await confirmar({ titulo: `¿Terminar ${REGIMENES[r.reg].corto} el ${fechaLarga(fin)}?`, accion: 'Terminar régimen',
      texto: 'Úsalo cuando presentaste tu aviso de baja o cambio ante el SAT.',
      efectos: [`Desde el día siguiente ya no verás categorías ni cálculos de ${REGIMENES[r.reg].corto}.`,
        ...(despues ? [`${despues} movimiento(s) con fecha posterior quedarán marcados como fuera de régimen y no se sumarán a tus declaraciones.`] : []),
        'Puedes deshacerlo quitando la fecha de fin con un régimen nuevo.'] });
    if (!ok) return;
    editarPerfil((pp) => ({ ...pp, regimenes: regs.map((x, j) => (j === i ? { ...x, hasta: fin } : x)) }));
    toast('Régimen terminado', icon('check-circle'));
  }));
  main.querySelectorAll('[data-quitar]').forEach((b) => (b.onclick = async () => {
    const r = regs[+b.dataset.quitar], n = movsDe(r.reg, r.desde, r.hasta);
    const ok = await confirmar({ titulo: `¿Quitar ${REGIMENES[r.reg].corto} de tus regímenes?`, accion: 'Quitar régimen',
      texto: 'Quitar no es lo mismo que terminar: es como si nunca lo hubieras tenido. Si dejaste el régimen, mejor usa "Terminar" con la fecha de baja.',
      efectos: [n ? `${n} movimiento(s) de ese régimen dejarán de sumarse a tus impuestos y declaraciones.` : 'No tienes movimientos registrados en ese régimen.',
        `Dejarás de ver sus categorías, declaraciones y consejos.`] });
    if (!ok) return;
    editarPerfil((pp) => ({ ...pp, regimenes: regs.filter((_, j) => j !== +b.dataset.quitar) }));
    toast('Régimen quitado', icon('trash'));
  }));

  main.querySelectorAll('tr[data-cta]').forEach((tr) => tr.addEventListener('change', async (ev) => {
    const id = tr.dataset.cta, k = ev.target.name, v = k === 'saldoInicial' ? Number(ev.target.value) || 0 : ev.target.value;
    const c = e.cuentas.find((x) => x.id === id);
    const usada = e.movimientos.filter((m) => m.cuenta === id || m.cuentaDestino === id).length;
    if (k === 'tipo' && usada && TIPOS_CUENTA[c.tipo]?.activo !== TIPOS_CUENTA[v]?.activo) {
      const ok = await confirmar({ titulo: `¿Cambiar ${c.nombre} a ${TIPOS_CUENTA[v].nombre}?`, accion: 'Cambiar tipo',
        texto: TIPOS_CUENTA[v].activo ? 'Pasará de ser una deuda a ser dinero que tienes.' : 'Pasará de ser dinero que tienes a ser una deuda.',
        efectos: [`Sus ${usada} movimiento(s) se recalculan con el sentido contrario: lo que antes sumaba, ahora resta.`, 'Cambian tu Balance y tu Disponible real.'] });
      if (!ok) { ev.target.value = c.tipo; return; }
    }
    if (k === 'saldoInicial' && usada && v !== Number(c.saldoInicial)) {
      const ok = await confirmar({ titulo: `¿Cambiar el saldo inicial de ${c.nombre}?`, accion: 'Cambiar saldo', peligro: false,
        texto: `De ${money(c.saldoInicial)} a ${money(v)}. Se recalcula el saldo de hoy y tu Disponible real; tus movimientos no cambian.` });
      if (!ok) { ev.target.value = c.saldoInicial; return; }
    }
    if (k === 'moneda') {
      if (usada) { ev.target.value = c.moneda ?? 'MXN'; return; }
      const tc = v === 'MXN' ? undefined : Number(c.tipoCambio) || Number(tipoHoy(v)?.valor) || undefined;
      if (v !== 'MXN' && !tc) toast('Sin tipo de cambio de referencia todavía: el saldo en pesos se verá en cero hasta tener uno.', icon('alert'));
      aplicar((s) => ({ ...s, cuentas: s.cuentas.map((x) => (x.id === id ? { ...x, moneda: v === 'MXN' ? undefined : v, tipoCambio: tc } : x)) }));
      return;
    }
    aplicar((s) => ({ ...s, cuentas: s.cuentas.map((x) => (x.id === id ? { ...x, [k]: v } : x)) }));
  }));
  main.querySelectorAll('[data-borrar-cta]').forEach((b) => (b.onclick = async () => {
    const id = b.closest('tr').dataset.cta, c = e.cuentas.find((x) => x.id === id);
    if (!(await confirmar({ titulo: `¿Borrar la cuenta ${c.nombre}?`, accion: 'Borrar cuenta', texto: 'No tiene movimientos, así que no cambia ningún cálculo. Recurrentes o metas ligadas a ella dejarán de tener cuenta.' }))) return;
    aplicar((s) => ({ ...s, cuentas: s.cuentas.filter((x) => x.id !== id) }));
    toast('Cuenta borrada', icon('trash'));
  }));
  const fCta = $('#fCta', main);
  // Cuenta en otra moneda: pide el tipo de cambio con que se valúa el saldo inicial (sugiere el FIX más reciente)
  fCta.moneda.addEventListener('change', () => {
    const otra = fCta.moneda.value !== 'MXN';
    fCta.tipoCambio.hidden = !otra; fCta.tipoCambio.required = otra;
    if (otra && !fCta.tipoCambio.value) fCta.tipoCambio.value = tipoHoy(fCta.moneda.value)?.valor ?? '';
    fCta.saldoInicial.placeholder = otra ? `Saldo inicial en ${fCta.moneda.value}` : 'Saldo inicial';
  });
  fCta.onsubmit = (ev) => { ev.preventDefault(); const f = new FormData(ev.target);
    const moneda = MONEDAS[f.get('moneda')] ? f.get('moneda') : 'MXN';
    const tc = Number(f.get('tipoCambio'));
    if (moneda !== 'MXN' && !(tc > 0)) { toast('Escribe el tipo de cambio: cuántos pesos vale cada unidad', icon('alert')); fCta.tipoCambio.focus(); return; }
    aplicar((s) => ({ ...s, cuentas: [...s.cuentas, { id: nuevoId(), nombre: f.get('nombre').trim(), tipo: f.get('tipo'), saldoInicial: Number(f.get('saldoInicial')) || 0,
      ...(moneda !== 'MXN' ? { moneda, tipoCambio: tc } : {}) }] })); toast('Cuenta agregada', icon('check-circle')); };

  const prefRespaldo = (cambios) => aplicar((s) => ({ ...s, preferencias: { ...(s.preferencias ?? {}), respaldo: { ...(s.preferencias?.respaldo ?? {}), ...cambios } } }));
  $('#exp', main).onclick = () => { descargar(`cuenfis-respaldo-${hoyISO()}.json`, JSON.stringify(getEstado(), null, 2), 'application/json'); prefRespaldo({ ultimo: hoyISO() }); };
  $('#avisoResp', main)?.addEventListener('change', (ev) => prefRespaldo({ aviso: ev.target.checked }));
  $('#imp', main).onchange = async (ev) => {
    let data;
    try { data = JSON.parse(await ev.target.files[0].text()); }
    catch { toast('No pudimos leer ese archivo. Elige un respaldo de Cuenfis (.json).', icon('alert')); ev.target.value = ''; return; }
    const problema = problemaRespaldo(data);
    if (problema) { toast(`Ese respaldo no se puede usar: ${problema}. Tus datos no cambiaron.`, icon('alert')); ev.target.value = ''; return; }
    const ok = await confirmar({ titulo: '¿Restaurar este respaldo?', accion: 'Reemplazar mis datos',
      efectos: [`Trae ${data.movimientos.length} movimiento(s) de ${data.perfil.nombre || 'un perfil sin nombre'}.`, `Reemplaza todo lo que tienes ahora (${e.movimientos.length} movimiento(s)). Descarga antes un respaldo si lo quieres conservar.`] });
    ev.target.value = '';
    if (!ok) return;
    reemplazar(data); toast('Respaldo restaurado', icon('check-circle'));
  };
  $('#demo', main).onclick = async () => {
    const conSesion = !!nube.getUsuario();
    if ((e.movimientos.length || conSesion) && !(await confirmar({ titulo: '¿Cargar datos de ejemplo?', accion: 'Reemplazar con ejemplo',
      efectos: [`Tus ${e.movimientos.length} movimiento(s), cuentas y regímenes se reemplazan por datos ficticios.`,
        ...(conSesion ? ['Tienes sesión iniciada: los datos ficticios también reemplazarán tu copia en la nube (la anterior queda en Versiones anteriores).'] : []),
        'Descarga antes un respaldo si quieres conservarlos.'] }))) return;
    reemplazar(datosDemo(hoyISO())); location.hash = '#/inicio'; toast('Datos de ejemplo cargados', icon('sparkle'));
  };
  $('#borrar', main).onclick = async () => {
    const ok = await confirmar({ titulo: '¿Borrar todos tus datos?', accion: 'Borrar todo', escribir: 'BORRAR',
      efectos: [`Se borran ${e.movimientos.length} movimiento(s), tus cuentas, regímenes, metas, recurrentes y acuses de este dispositivo.`,
        ...(nube.getUsuario() ? ['También se cierra tu sesión aquí. Tu copia en la nube NO se borra: para eso usa "Borrar mis datos de la nube" en Cuenta y nube.'] : ['No se puede deshacer. Descarga antes un respaldo si lo quieres conservar.'])] });
    if (!ok) return;
    if (nube.getUsuario()) await nube.salir();
    reiniciar(); location.hash = '#/inicio';
  };
}
