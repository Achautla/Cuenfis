// Gastos compartidos: quién te debe y a quién le debes. Las personas solo tienen nombre;
// los saldos salen de tus movimientos y de lo que anotes aquí.
import { getEstado, getFoto, aplicar } from '../data/store.js';
import { nuevoId } from '../data/acciones.js';
import { saldos, totales, persona, personaEnUso, agregarPersona, renombrarPersona, quitarPersona, anotar, quitarAnotacion } from '../core/compartidos.js';
import { abrirFormulario, abrirDetalle } from './movimiento-form.js';
import { icon } from '../ui/icons.js';
import { $, $$, esc, money, toast, fechaLarga } from '../ui/dom.js';
import { confirmar } from '../ui/confirmar.js';
import '../styles/views/compartidos.css';

const params = () => new URLSearchParams(location.hash.split('?')[1] ?? '');
const saldoTexto = (s) => (s > 0 ? `Te debe ${money(s)}` : s < 0 ? `Le debes ${money(-s)}` : 'Están a mano');
const HIST = {
  gasto: { ico: 'receipt', txt: (h) => `Su parte de un gasto de ${money(h.total)}`, signo: 1 },
  te_pago: { ico: 'arrow-down-left', txt: () => 'Te pagó', signo: -1 },
  le_pagaste: { ico: 'arrow-up-right', txt: () => 'Le pagaste', signo: 1 },
  pago_por_ti: { ico: 'hand-heart', txt: () => 'Pagó algo por ti', signo: -1 },
  pagaste_tu: { ico: 'wallet', txt: () => 'Pagaste algo por esa persona', signo: 1 },
};

export function render(main) {
  const id = params().get('p');
  if (id && persona(getEstado(), id)) detalle(main, id);
  else lista(main);
}

function lista(main) {
  const estado = getEstado();
  const filas = saldos(estado);
  const t = totales(estado);
  main.innerHTML = `<section class="view compartidos">
    <div class="page-head"><div><h1>Gastos compartidos</h1><p class="sub">Divide gastos con tu pareja, familia o amigos y lleva quién le debe a quién. Las demás personas no necesitan la app.</p></div></div>

    ${filas.length ? `<div class="card gc-sum">
      <div><span>Te deben</span><b class="num pos">${money(t.teDeben)}</b></div>
      <div><span>Debes</span><b class="num ${t.debes ? 'neg' : ''}">${money(t.debes)}</b></div>
    </div>` : ''}

    <div class="card">
      <div class="card-head"><h2>Personas</h2></div>
      ${filas.length ? `<ul class="gc-lista">${filas.map((f) => `<li><a href="#/compartidos?p=${esc(f.persona.id)}">
        <span class="gc-av" aria-hidden="true">${esc(f.persona.nombre.slice(0, 1).toUpperCase())}</span>
        <span class="gc-main"><b>${esc(f.persona.nombre)}</b><span class="small ${f.saldo > 0 ? 'pos' : f.saldo < 0 ? 'neg' : 'muted'}">${esc(saldoTexto(f.saldo))}</span></span>
        ${icon('chevron-right')}</a></li>`).join('')}</ul>`
        : `<div class="empty">${icon('user')}<p>Agrega a las personas con las que compartes gastos.</p></div>`}
      <form class="row gc-nueva" id="fPersona">
        <label class="field"><span>Nombre</span><input name="nombre" maxlength="40" required placeholder="Ej. Ana" autocomplete="off" /></label>
        <button class="btn primary">${icon('plus')}Agregar</button>
      </form>
    </div>

    <div class="notice">${icon('info')}<span><b>Cómo dividir un gasto</b>Al registrar una salida, abre «Lo compartí con alguien» y elige con quién. Solo tu parte cuenta como gasto tuyo en presupuestos y reportes; lo demás queda como «te deben».</span></div>
  </section>`;

  const f = $('#fPersona', main);
  f.onsubmit = (ev) => {
    ev.preventDefault();
    const nombre = f.nombre.value.trim();
    if (!nombre) return;
    aplicar((s) => agregarPersona(s, { id: nuevoId(), nombre }));
    toast(`Listo, ${nombre} ya está en tus gastos compartidos`, icon('check-circle'));
  };
}

function detalle(main, id) {
  const estado = getEstado();
  const f = saldos(estado).find((x) => x.persona.id === id);
  const p = f.persona;
  const hoy = getFoto().hoy;
  const cats = ['otro_gasto', 'comida', 'transporte', 'vivienda', 'servicios', 'ocio'];
  main.innerHTML = `<section class="view compartidos">
    <div class="page-head"><div><a class="btn ghost sm gc-volver" href="#/compartidos">${icon('chevron-left')}Gastos compartidos</a><h1>${esc(p.nombre)}</h1></div></div>

    <div class="card gc-saldo ${f.saldo > 0 ? 'pos' : f.saldo < 0 ? 'neg' : ''}">
      <span>${f.saldo > 0 ? 'Te debe' : f.saldo < 0 ? 'Le debes' : 'Están a mano'}</span>
      ${f.saldo ? `<b class="num">${money(Math.abs(f.saldo))}</b>` : ''}
      <div class="row gc-acc">
        ${f.saldo > 0 ? `<button class="btn primary" id="mePago">${icon('arrow-down-left')}Me pagó</button>` : ''}
        ${f.saldo < 0 ? `<button class="btn primary" id="lePague">${icon('arrow-up-right')}Le pagué</button>` : ''}
        <button class="btn" id="nuevoGasto">${icon('plus')}Gasto compartido</button>
      </div>
      ${f.saldo < 0 ? `<label class="field gc-cat"><span>El pago cuenta como gasto en</span><select id="catPago">${cats.map((c) => `<option value="${c}">${esc({ otro_gasto: 'Otro gasto', comida: 'Comida', transporte: 'Transporte', vivienda: 'Vivienda', servicios: 'Servicios', ocio: 'Entretenimiento' }[c])}</option>`).join('')}</select><span class="hint">Lo que pagó por ti fue un gasto tuyo: se cuenta cuando se lo pagas.</span></label>` : ''}
    </div>

    <div class="card">
      <div class="card-head"><h2>Historial</h2></div>
      ${f.historial.length ? `<ul class="gc-hist">${f.historial.map((h) => {
        const t = HIST[h.tipo];
        return `<li ${h.mov ? `data-mov="${esc(h.mov)}" tabindex="0" role="button"` : ''}>
          <span class="gc-hico">${icon(t.ico)}</span>
          <span class="gc-main"><b>${esc(t.txt(h))}</b><span class="small muted">${esc(fechaLarga(h.fecha))}${h.texto ? ` · ${esc(h.texto)}` : ''}</span></span>
          <span class="num ${t.signo > 0 ? 'pos' : 'neg'}">${t.signo > 0 ? '+' : '−'}${money(h.monto)}</span>
          ${h.anotacion ? `<button class="btn ghost icon sm" data-quitar="${esc(h.anotacion)}" aria-label="Borrar anotación">${icon('trash')}</button>` : ''}
        </li>`;
      }).join('')}</ul><p class="small muted">+ suma a lo que te debe; − resta.</p>` : `<div class="empty">${icon('history')}<p>Aún no hay nada con ${esc(p.nombre)}.</p></div>`}
    </div>

    <form class="card" id="fAnota">
      <div class="card-head"><h2>Anotar algo sin movimiento</h2></div>
      <p class="small muted">Para lo que no pasó por tus cuentas: ${esc(p.nombre)} pagó la cena, o tú le prestaste efectivo que no registraste.</p>
      <div class="seg full" role="radiogroup" id="segPago">
        <label><input type="radio" name="pago" value="persona" checked /> <span>${esc(p.nombre)} pagó por mí</span></label>
        <label><input type="radio" name="pago" value="yo" /> <span>Yo pagué por ${esc(p.nombre)}</span></label>
      </div>
      <div class="gc-form">
        <label class="field"><span>Concepto</span><input name="concepto" maxlength="60" placeholder="Ej. cena del viernes" /></label>
        <label class="field"><span>Monto</span><input name="monto" type="number" step="0.01" min="0.01" required inputmode="decimal" /></label>
        <label class="field"><span>Fecha</span><input name="fecha" type="date" value="${hoy}" max="${hoy}" required /></label>
      </div>
      <button class="btn">${icon('check')}Anotar</button>
    </form>

    <div class="card gc-ajustes">
      <form class="row" id="fNombre"><label class="field"><span>Nombre</span><input name="nombre" maxlength="40" value="${esc(p.nombre)}" required /></label><button class="btn">Cambiar nombre</button></form>
      <button class="btn ghost danger" id="quitarPersona">${icon('trash')}Quitar a ${esc(p.nombre)}</button>
    </div>
  </section>`;

  const pagar = (tipo) => {
    const monto = Math.abs(f.saldo);
    if (tipo === 'entrada') abrirFormulario({ tipo, preset: { monto, categoria: 'otro_ingreso', origen: 'reembolso', liquida: id, nota: `Pago de ${p.nombre}`.slice(0, 80) } });
    else abrirFormulario({ tipo, preset: { monto, categoria: $('#catPago', main)?.value || 'otro_gasto', liquida: id, nota: `Pago a ${p.nombre}`.slice(0, 80) } });
  };
  $('#mePago', main)?.addEventListener('click', () => pagar('entrada'));
  $('#lePague', main)?.addEventListener('click', () => pagar('salida'));
  $('#nuevoGasto', main).addEventListener('click', () => abrirFormulario({ tipo: 'salida', preset: { compartir: [id] } }));

  $$('[data-mov]', main).forEach((li) => {
    const abrir = () => abrirDetalle(li.dataset.mov);
    li.addEventListener('click', (ev) => { if (!ev.target.closest('button')) abrir(); });
    li.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); abrir(); } });
  });
  $$('[data-quitar]', main).forEach((b) => b.addEventListener('click', async () => {
    if (!(await confirmar({ titulo: '¿Borrar esta anotación?', accion: 'Borrar anotación', texto: `El saldo con ${p.nombre} se recalcula sin ella.` }))) return;
    aplicar((s) => quitarAnotacion(s, b.dataset.quitar));
    toast('Anotación borrada', icon('trash'));
  }));

  const fa = $('#fAnota', main);
  fa.onsubmit = (ev) => {
    ev.preventDefault();
    const d = new FormData(fa);
    const monto = Math.round(Number(d.get('monto')) * 100) / 100;
    if (!(monto > 0)) { fa.monto.focus(); return; }
    aplicar((s) => anotar(s, { id: nuevoId(), persona: id, pago: d.get('pago') === 'yo' ? 'yo' : 'persona', monto, fecha: d.get('fecha') || hoy, concepto: String(d.get('concepto') ?? '').trim() || undefined }));
    toast('Anotado', icon('check-circle'));
  };

  const fn = $('#fNombre', main);
  fn.onsubmit = (ev) => { ev.preventDefault(); aplicar((s) => renombrarPersona(s, id, fn.nombre.value)); toast('Nombre cambiado', icon('check-circle')); };

  $('#quitarPersona', main).addEventListener('click', async () => {
    if (personaEnUso(getEstado(), id)) { toast(`${p.nombre} aparece en gastos o pagos. Bórralos primero si quieres quitar a esta persona.`, icon('alert')); return; }
    if (!(await confirmar({ titulo: `¿Quitar a ${p.nombre}?`, accion: 'Quitar persona', texto: 'No tiene gastos ni pagos registrados.' }))) return;
    aplicar((s) => quitarPersona(s, id));
    location.hash = '#/compartidos';
  });
}
