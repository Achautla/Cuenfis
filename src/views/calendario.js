// Calendario financiero (función opcional): el mes a la vista con todo lo que tiene fecha.
// Se puede ver el mes actual y los anteriores.
import { getEstado, getFoto } from '../data/store.js';
import { calendarioMes, semanasDelMes } from '../core/calendario.js';
import { icon } from '../ui/icons.js';
import { esc, money, nombreMes, fechaLarga } from '../ui/dom.js';
import '../styles/views/calendario.css';

const TIPOS = {
  pago: { ico: 'credit-card', cls: 'out', nombre: 'Pago' },
  corte: { ico: 'scale', cls: 'neutro', nombre: 'Corte' },
  declaracion: { ico: 'file', cls: 'sat', nombre: 'Declaración' },
  anual: { ico: 'file', cls: 'sat', nombre: 'Anual' },
  'recurrente-salida': { ico: 'clock', cls: 'out', nombre: 'Recurrente' },
  'recurrente-entrada': { ico: 'clock', cls: 'in', nombre: 'Recurrente' },
  plazo: { ico: 'trending', cls: 'in', nombre: 'Vencimiento' },
  cobro: { ico: 'receipt', cls: 'in', nombre: 'Cobro esperado' },
  meta: { ico: 'target', cls: 'neutro', nombre: 'Meta' },
};
const DIAS = ['L', 'M', 'M', 'J', 'V', 'S', 'D'];
const pad = (n) => String(n).padStart(2, '0');
const mover = (clave, n) => { const [y, m] = clave.split('-').map(Number); const d = new Date(Date.UTC(y, m - 1 + n, 1)); return `${d.getUTCFullYear()}-${pad(d.getUTCMonth() + 1)}`; };
const params = () => new URLSearchParams(location.hash.split('?')[1] ?? '');

let diaSel = null;

function evento(e, hoy) {
  const t = TIPOS[e.tipo] ?? TIPOS.meta;
  const vencido = !e.hecho && e.fecha < hoy && ['pago', 'declaracion', 'recurrente-salida', 'recurrente-entrada'].includes(e.tipo);
  return `<li class="cal-ev ${t.cls} ${e.hecho ? 'hecho' : ''}"><a href="#/${esc(e.ruta)}">
    <span class="cal-ev-ico">${icon(e.hecho ? 'check' : t.ico)}</span>
    <span class="cal-ev-main"><b>${esc(e.titulo)}</b><span class="small muted">${esc(fechaLarga(e.fecha))} · ${esc(t.nombre)}${e.texto ? ` · ${esc(e.texto)}` : ''}${e.hecho ? ' · listo' : vencido ? ' · pendiente' : ''}</span></span>
    ${e.monto ? `<span class="num">${money(e.monto)}</span>` : ''}</a></li>`;
}

export function render(main) {
  const estado = getEstado(), foto = getFoto();
  const actual = foto.hoy.slice(0, 7);
  let clave = params().get('m');
  if (!/^\d{4}-\d{2}$/.test(clave ?? '') || clave > actual) clave = actual;
  const cal = calendarioMes(estado, foto, clave);
  if (diaSel && !diaSel.startsWith(clave)) diaSel = null;
  const porDia = {};
  for (const e of cal.eventos) (porDia[e.fecha] ??= []).push(e);
  const lista = diaSel ? cal.eventos.filter((e) => e.fecha === diaSel) : cal.eventos;
  const mov = diaSel ? cal.dias[diaSel] : null;
  const tot = Object.values(cal.dias).reduce((s, d) => ({ e: s.e + d.entradas, s: s.s + d.salidas }), { e: 0, s: 0 });

  main.innerHTML = `<section class="view calendario">
    <div class="page-head"><div><h1>Calendario</h1><p class="sub">Pagos, cortes, declaraciones y cobros del mes, junto con lo que entró y salió.</p></div></div>
    <div class="card cal-card">
      <div class="cal-nav">
        <a class="btn ghost icon" href="#/calendario?m=${mover(clave, -1)}" aria-label="Mes anterior">${icon('chevron-left')}</a>
        <h2>${esc(nombreMes(clave))}</h2>
        ${clave < actual ? `<a class="btn ghost icon" href="#/calendario?m=${mover(clave, 1)}" aria-label="Mes siguiente">${icon('chevron-right')}</a>` : '<span class="cal-nav-hueco"></span>'}
      </div>
      <div class="cal-grid" role="grid" aria-label="${esc(nombreMes(clave))}">
        ${DIAS.map((d) => `<span class="cal-dow" role="columnheader">${d}</span>`).join('')}
        ${semanasDelMes(clave).flat().map((f) => {
          if (!f) return '<span class="cal-dia vacio"></span>';
          const evs = porDia[f] ?? [], d = cal.dias[f];
          const clases = ['cal-dia', f === foto.hoy ? 'hoy' : '', f === diaSel ? 'sel' : '', f > foto.hoy ? 'futuro' : ''].join(' ');
          const puntos = [...new Set(evs.map((e) => TIPOS[e.tipo]?.cls ?? 'neutro'))].slice(0, 3);
          return `<button type="button" class="${clases}" data-dia="${f}" aria-pressed="${f === diaSel}" aria-label="${esc(fechaLarga(f))}: ${evs.length} evento(s)${d ? `, ${d.n} movimiento(s)` : ''}">
            <span class="cal-n">${+f.slice(8)}</span>
            ${puntos.length ? `<span class="cal-pts">${puntos.map((c) => `<i class="${c}"></i>`).join('')}</span>` : ''}
            ${d?.salidas ? `<span class="cal-mv out">−${Math.round(d.salidas).toLocaleString('es-MX')}</span>` : ''}
            ${d?.entradas ? `<span class="cal-mv in">+${Math.round(d.entradas).toLocaleString('es-MX')}</span>` : ''}
          </button>`;
        }).join('')}
      </div>
      <div class="cal-ley small muted"><span><i class="out"></i>Pagos</span><span><i class="in"></i>Cobros y entradas</span><span><i class="sat"></i>Impuestos</span><span><i class="neutro"></i>Cortes y metas</span></div>
      <p class="small muted cal-tot">En el mes: entró <b class="num pos">${money(tot.e)}</b> y salió <b class="num neg">${money(tot.s)}</b> (sin transferencias).</p>
    </div>
    <div class="card">
      <div class="card-head"><h2>${diaSel ? esc(fechaLarga(diaSel)) : 'Todo el mes'}</h2><span class="spacer"></span>${diaSel ? `<button type="button" class="btn sm ghost" id="calTodo">Ver todo el mes</button>` : ''}</div>
      ${mov ? `<p class="small muted">Ese día: ${mov.n} movimiento(s), entró ${money(mov.entradas)} y salió ${money(mov.salidas)}. <a href="#/movimientos">Ver movimientos</a></p>` : ''}
      ${lista.length ? `<ul class="cal-lista">${lista.map((e) => evento(e, foto.hoy)).join('')}</ul>`
        : `<div class="empty">${icon('calendar')}<p>${diaSel ? 'Nada con fecha ese día.' : 'Nada con fecha este mes. Configura el corte de tus tarjetas o agrega recurrentes.'}</p></div>`}
    </div>
  </section>`;

  main.querySelectorAll('[data-dia]').forEach((b) => (b.onclick = () => { diaSel = diaSel === b.dataset.dia ? null : b.dataset.dia; render(main); }));
  main.querySelector('#calTodo')?.addEventListener('click', () => { diaSel = null; render(main); });
}
