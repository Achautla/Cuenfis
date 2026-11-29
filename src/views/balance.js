import { getFoto, getEstado, aplicar } from '../data/store.js';
import { moduloActivo } from '../core/modulos.js';
import { saldoAlMoneda } from '../core/deudas.js';
import { enMoneda, MONEDAS } from '../core/monedas.js';
import { patrimonioMensual } from '../core/patrimonio.js';
import { cuadrarSaldo } from '../data/acciones.js';
import { confirmar } from '../ui/confirmar.js';
import { TIPOS_CUENTA } from '../data/catalogo.js';
import { vigenteEnRango } from '../core/regimen.js';
import { icon } from '../ui/icons.js';
import { esc, money, nombreMes, countTo, $, toast, fechaLarga, Mes } from '../ui/dom.js';
import { leyenda } from '../ui/fuente.js';
import '../styles/views/balance.css';

/** Gráfica de líneas sencilla en SVG: Tengo, Debo y Patrimonio por mes. */
function graficaPatrimonio(pm) {
  const xs = pm.meses;
  const W = 320, H = 150, P = 6;
  const vals = xs.flatMap((x) => [x.tengo, x.debo, x.neto]);
  const min = Math.min(0, ...vals), max = Math.max(1, ...vals);
  const X = (i) => P + (xs.length === 1 ? (W - 2 * P) / 2 : i * (W - 2 * P) / (xs.length - 1));
  const Y = (v) => P + (H - 2 * P) * (1 - (v - min) / (max - min || 1));
  const linea = (k, cls) => `<polyline class="${cls}" points="${xs.map((x, i) => `${X(i).toFixed(1)},${Y(x[k]).toFixed(1)}`).join(' ')}" />${xs.map((x, i) => `<circle class="${cls}" cx="${X(i).toFixed(1)}" cy="${Y(x[k]).toFixed(1)}" r="2.5"><title>${esc(nombreMes(x.clave))}: ${money(x[k])}</title></circle>`).join('')}`;
  const cero = min < 0 ? `<line class="pt-cero" x1="0" x2="${W}" y1="${Y(0).toFixed(1)}" y2="${Y(0).toFixed(1)}" />` : '';
  return `<svg class="pt-svg" viewBox="0 0 ${W} ${H}" role="img" aria-label="Tengo, debo y patrimonio por mes">${cero}${linea('tengo', 'pt-tengo')}${linea('debo', 'pt-debo')}${linea('neto', 'pt-neto')}</svg>
    <div class="pt-ejes small muted">${xs.map((x) => `<span>${esc(Mes(+x.clave.slice(5) - 1).slice(0, 3))}</span>`).join('')}</div>`;
}

const MESES_LARGO = (k) => `${Mes(+k.slice(5) - 1).toLowerCase()}${k.slice(0, 4) !== getFoto().hoy.slice(0, 4) ? ` de ${k.slice(0, 4)}` : ''}`;

function patrimonioHTML(foto) {
  const pm = patrimonioMensual(foto, 12);
  const ult = pm.meses.at(-1);
  const signo = (n) => (n > 0 ? '+' : n < 0 ? '−' : '') + money(Math.abs(n));
  return `<div class="card patrimonio">
    <div class="card-head"><h2>${icon('trending')} Patrimonio en el tiempo</h2></div>
    <p class="small muted" style="margin-bottom:10px">Lo que tienes menos lo que debes en tarjetas y préstamos, al cierre de cada mes.</p>
    <div class="pt-res">
      <div><span>Patrimonio hoy</span><b class="num">${money(ult.neto)}</b></div>
      ${pm.cambioMes != null ? `<div><span>Contra el mes pasado</span><b class="num ${pm.cambioMes >= 0 ? 'pos' : 'neg'}">${signo(pm.cambioMes)}</b></div>` : ''}
      ${pm.meses.length > 2 ? `<div><span>Desde ${esc(MESES_LARGO(pm.meses[0].clave))}</span><b class="num ${pm.cambioPeriodo >= 0 ? 'pos' : 'neg'}">${signo(pm.cambioPeriodo)}</b><small>Mejoraste en ${pm.mejoresMeses} de ${pm.meses.length - 1} meses</small></div>` : ''}
    </div>
    ${graficaPatrimonio(pm)}
    <div class="legend pt-ley"><span><i class="pt-tengo"></i>Tengo</span><span><i class="pt-debo"></i>Debo</span><span><i class="pt-neto"></i>Patrimonio</span></div>
    <p class="small muted" style="margin-top:8px">No incluye impuestos por pagar: esos solo se conocen al día de hoy y ya se restan en tu Disponible real.</p>
  </div>`;
}

export function render(main) {
  const foto = getFoto();
  const b = foto.balance;
  const activos = foto.cuentas.filter((c) => !c.esDeuda);
  const deudas = foto.cuentas.filter((c) => c.esDeuda);
  const extraPagada = (m) => Math.max(0, Math.round((m.totalPagar - (Number(m.declaracion?.monto) || 0)) * 100) / 100);
  const pendientes = Object.values(foto.meses).filter((m) => !m.futuro && (m.estado !== 'pagada' ? m.totalPagar > 0 : extraPagada(m) > 1)).sort((x, y) => x.clave.localeCompare(y.clave));
  const tuvoResico = Object.keys(foto.meses).length > 0;
  const y = +foto.hoy.slice(0, 4);
  // Anual de sueldos: el ejercicio que se presenta en el próximo abril
  const anioAnual = +foto.hoy.slice(5, 7) <= 4 ? y - 1 : y;
  const an = vigenteEnRango(foto.perfil, 'sueldos', `${anioAnual}-01-01`, `${anioAnual}-12-31`) ? foto.anual(anioAnual) : null;
  const total = Math.max(1, b.tengo + b.debo);

  const fila = (ico, nombre, sub, monto, cls = '') => `<li><span class="b-ico">${icon(ico)}</span><span><b>${esc(nombre)}</b>${sub ? `<span class="small muted" style="display:block">${sub}</span>` : ''}</span><span class="num ${cls}">${money(monto)}</span></li>`;

  main.innerHTML = `<section class="view balance">
    <div class="page-head"><div><h1>Balance</h1><p class="sub">Lo que tienes, lo que debes y lo que de verdad puedes gastar.</p></div></div>

    <div class="card bal-sum">
      <div class="bal-eq">
        <div><span>Tengo</span><b class="num">${money(b.tengo)}</b></div><span class="op">−</span>
        <div><span>Debo</span><b class="num">${money(b.debo)}</b></div><span class="op">=</span>
        <div class="res"><span>Disponible real</span><b class="num ${b.disponible < 0 ? 'neg' : ''}" id="balDisp">${money(b.disponible)}</b></div>
      </div>
      <div class="bal-bar" role="img" aria-label="Proporción de lo que tienes contra lo que debes"><i class="t" style="--w:${b.tengo / total * 100}%"></i><i class="d" style="--w:${Math.max(0, b.debo) / total * 100}%"></i></div>
    </div>

    <div class="grid-2">
      <div class="card">
        <div class="card-head"><h2>Lo que tengo</h2><span class="spacer"></span><b class="num">${money(b.tengo)}</b></div>
        <ul class="b-list">${activos.map((c) => fila(TIPOS_CUENTA[c.tipo]?.icono ?? 'wallet', c.nombre, esc(TIPOS_CUENTA[c.tipo]?.nombre ?? '') + (c.moneda && c.moneda !== 'MXN' ? ` · ${enMoneda(c.saldoMoneda, c.moneda)} a ${money(c.tipoCambioHoy)}` : ''), c.saldo, c.saldo < 0 ? 'neg' : '')).join('') || '<li class="muted">Sin cuentas.</li>'}</ul>
      </div>
      <div class="card">
        <div class="card-head"><h2>Lo que debo</h2><span class="spacer"></span><b class="num">${money(b.debo)}</b></div>
        <ul class="b-list">
          ${deudas.map((c) => fila(TIPOS_CUENTA[c.tipo]?.icono ?? 'credit-card', c.nombre, esc(TIPOS_CUENTA[c.tipo]?.nombre ?? ''), c.saldo)).join('')}
          ${pendientes.map((m) => fila('landmark', `SAT · ${nombreMes(m.clave)}`, m.estado === 'pagada' ? 'Cambió después de pagarla: quizá debas presentar una complementaria' : `ISR ${money(m.isrCargo)} · IVA ${money(m.ivaCargo)}${m.estado === 'presentada' ? ' · presentada, falta pagar' : ''}${m.futuro ? '' : m.cerrado ? '' : ' · mes en curso'}`, m.estado === 'pagada' ? extraPagada(m) : m.totalPagar)).join('')}
          ${!deudas.length && !pendientes.length ? '<li class="muted">No debes nada. Muy bien.</li>' : ''}
          ${b.favorIva ? fila('check-circle', 'Saldo a favor de IVA (aparte)', 'No es dinero disponible: se descuenta de tu IVA de los próximos meses o puedes pedir su devolución.', b.favorIva, 'pos') : ''}
        </ul>
        ${pendientes.length ? `<a class="btn sm" href="#/declaracion" style="margin-top:12px">${icon('file')}Ir a Mi declaración</a>` : ''}
      </div>
    </div>

    ${divisasHTML(foto)}

    ${moduloActivo(getEstado(), 'cuadrar') && foto.cuentas.length ? `<form class="card" id="fCuadrar">
      <div class="card-head"><h2>${icon('scale')} Cuadrar saldo con el banco</h2></div>
      <p class="small muted" style="margin-bottom:12px">Escribe el saldo que te muestra tu banco. La diferencia se registra como un ajuste, que no cuenta como gasto ni como ingreso. En una tarjeta o préstamo, escribe lo que debes.</p>
      <div class="cuadrar-grid">
        <label class="field"><span>Cuenta</span><select name="cuenta">${foto.cuentas.map((c) => `<option value="${esc(c.id)}">${esc(c.nombre)}</option>`).join('')}</select></label>
        <label class="field"><span>Fecha del saldo</span><input name="fecha" type="date" required value="${foto.hoy}" max="${foto.hoy}" /></label>
        <label class="field"><span>Saldo en tu banco</span><input name="saldo" type="number" step="0.01" inputmode="decimal" required /></label>
      </div>
      <p class="small" id="cuadrarInfo" aria-live="polite"></p>
      <button class="btn primary">${icon('check')}Cuadrar saldo</button>
    </form>` : ''}

    ${moduloActivo(getEstado(), 'patrimonio') ? patrimonioHTML(foto) : ''}

    ${tuvoResico ? `<div class="card">
      <div class="card-head"><h2>${icon('landmark')} Bolsa SAT</h2></div>
      <p class="small muted" style="margin-bottom:12px">Cada cobro aparta solo su ISR y su IVA en esta bolsa. Se vacía cuando marcas la declaración del mes como pagada.</p>
      <div class="table-wrap"><table><thead><tr><th>Mes</th><th class="n">Cobrado sin IVA</th><th class="n">ISR</th><th class="n">IVA</th><th class="n">Total</th><th>Estado</th></tr></thead><tbody>
        ${Object.values(foto.meses).filter((m) => !m.futuro).sort((x, y) => y.clave.localeCompare(x.clave)).slice(0, 12).map((m) => `<tr><td>${esc(nombreMes(m.clave))}</td><td class="n num">${money(m.total)}</td><td class="n num">${money(m.isrCargo)}</td><td class="n num">${money(m.ivaCargo)}</td><td class="n num"><b>${money(m.totalPagar)}</b></td>
          <td>${{ pendiente: '<span class="chip warn">Por pagar</span>', presentada: '<span class="chip info">Presentada</span>', pagada: '<span class="chip ok">Pagada</span>' }[m.estado]}</td></tr>`).join('')}
      </tbody></table></div></div>` : ''}

    ${an && (an.aCargo || an.aFavor) ? `<div class="notice ${an.aCargo ? 'warn' : ''}">${icon(an.aCargo ? 'alert' : 'info')}<span><b>Anual ${an.anio} de sueldos: ${an.aCargo ? `a cargo estimado ${money(an.aCargo)}` : `saldo a favor estimado ${money(an.aFavor)}`}.</b>No se suma a "Debo" hasta que presentes la anual en abril. Revísala en Mi declaración.</span></div>` : ''}
    <p class="disclaimer">Cálculos estimados con ${esc(leyenda(+getFoto().hoy.slice(0, 4)))}. No sustituyen la asesoría de un contador.</p>
  </section>`;
  const el = $('#balDisp', main); el.dataset.v = 0; countTo(el, b.disponible);

  const fc = $('#fCuadrar', main);
  if (fc) {
    const leer = () => {
      const c = foto.cuentas.find((x) => x.id === fc.cuenta.value);
      const fecha = fc.fecha.value || foto.hoy;
      const app = saldoAlMoneda(foto, c, fecha); // en la moneda de la cuenta
      const real = fc.saldo.value === '' ? null : Number(fc.saldo.value);
      const dif = real == null ? null : Math.round((real - app) * 100) / 100;
      return { c, fecha, app, real, dif };
    };
    const info = () => {
      const { c, fecha, app, real, dif } = leer();
      const f = (n) => enMoneda(n, c.moneda ?? 'MXN');
      $('#cuadrarInfo', fc).innerHTML = `La app calcula <b class="num">${f(app)}</b>${c.esDeuda ? ' de deuda' : ''} al ${esc(fechaLarga(fecha))}.${real == null ? '' : dif === 0 ? ' Ya cuadra: no hace falta ajuste.' : ` Diferencia: <b class="num">${dif > 0 ? '+' : '−'}${f(Math.abs(dif))}</b>.`}${c.moneda && c.moneda !== 'MXN' ? ` Escribe el saldo en ${esc(MONEDAS[c.moneda].nombre.toLowerCase())}.` : ''}`;
    };
    info();
    fc.addEventListener('input', info);
    fc.onsubmit = async (ev) => {
      ev.preventDefault();
      const { c, fecha, app, real, dif } = leer();
      if (real == null || !Number.isFinite(real)) { toast('Escribe el saldo que muestra tu banco', icon('alert')); return; }
      if (dif === 0) { toast('Ya cuadra: no hace falta ajuste', icon('check-circle')); return; }
      const ok = await confirmar({ titulo: `¿Cuadrar ${c.nombre}?`, accion: 'Registrar ajuste', peligro: false,
        efectos: [`Se registra un ajuste de ${dif > 0 ? '+' : '−'}${enMoneda(Math.abs(dif), c.moneda ?? 'MXN')} el ${fechaLarga(fecha)}.`,
          `El saldo de ${c.nombre} quedará en ${enMoneda(real, c.moneda ?? 'MXN')}${c.esDeuda ? ' de deuda' : ''} a esa fecha.`,
          'No cuenta como gasto ni como ingreso, ni cambia tus impuestos. Puedes borrarlo desde Movimientos.'] });
      if (!ok) return;
      aplicar((s) => cuadrarSaldo(s, { cuenta: c.id, saldoReal: real, saldoApp: app, fecha, esDeuda: c.esDeuda }));
      toast('Saldo cuadrado', icon('check-circle'));
    };
  }
}

/** Cuentas en dólares o euros: cuánto te costaron, cuánto valen hoy y la ganancia o pérdida por tipo de cambio. */
function divisasHTML(foto) {
  const cs = foto.cuentas.filter((c) => c.moneda && c.moneda !== 'MXN' && c.cambio);
  if (!cs.length) return '';
  const y = foto.hoy.slice(0, 4);
  const signo = (n) => `<b class="num ${n > 0 ? 'pos' : n < 0 ? 'neg' : ''}">${n > 0 ? '+' : n < 0 ? '−' : ''}${money(Math.abs(n))}</b>`;
  return `<div class="card">
    <div class="card-head"><h2>${icon('swap')} Cuentas en otra moneda</h2></div>
    <div class="table-wrap"><table><thead><tr><th>Cuenta</th><th class="n">Saldo</th><th class="n">Te costó</th><th class="n">Vale hoy</th><th class="n">Por tipo de cambio</th><th class="n">Realizada en ${y}</th></tr></thead><tbody>
      ${cs.map((c) => `<tr><td>${esc(c.nombre)}</td><td class="n num">${enMoneda(c.saldoMoneda, c.moneda)}</td><td class="n num">${money(c.cambio.costo)}</td><td class="n num">${money(c.cambio.valorHoy)}</td><td class="n">${signo(c.cambio.noRealizada)}</td><td class="n">${signo(c.cambio.realizadaAnio)}</td></tr>`).join('')}
    </tbody></table></div>
    <p class="small muted">«Vale hoy» usa el tipo de cambio FIX más reciente de Banxico. «Por tipo de cambio» es lo que ganarías o perderías si cambiaras hoy todo a pesos; «Realizada» es lo que ya ganaste o perdiste al gastar o cambiar en ${y}, con el costo promedio de tus dólares.</p>
    <div class="notice">${icon('info')}<span>La ganancia por tipo de cambio de una persona física puede ser ingreso acumulable en la anual. Por ahora Cuenfis solo te la informa y no la suma a tus impuestos: revísala con un contador.</span></div>
  </div>`;
}
