// Bóveda fiscal: los documentos que pide la anual, por año. El archivo se guarda en este dispositivo
// y, con sesión iniciada, también en tu nube privada para verlo desde otro teléfono.
import { getEstado, getFoto, aplicar } from '../data/store.js';
import { nuevoId } from '../data/acciones.js';
import * as nube from '../data/nube.js';
import { guardarArchivo, leerArchivo, borrarArchivo, idsArchivos } from '../data/boveda-archivos.js';
import { TIPOS_DOC, MAX_NUBE, MAX_LOCAL, delAnio, aniosBoveda, pendientesAnio, acusesMensuales, tipoArchivo,
  agregarDocumento, cambiarDocumento, quitarDocumento } from '../core/boveda.js';
import { institucionesConIntereses } from '../core/rendimientos.js';
import { icon } from '../ui/icons.js';
import { $, $$, esc, toast, descargar } from '../ui/dom.js';
import { confirmar } from '../ui/confirmar.js';
import { nativo } from '../native.js';
import '../styles/views/boveda.css';

const params = () => new URLSearchParams(location.hash.split('?')[1] ?? '');
const peso = (b) => (b >= 1048576 ? `${(b / 1048576).toFixed(1).replace(/\.0$/, "")} MB` : `${Math.max(1, Math.round(b / 1024))} KB`);
let elegido = null; // { tipo, cuenta } al tocar "Agregar" en un pendiente
const subiendo = new Set();
// Qué archivos están en ESTE dispositivo. `d.local` viaja con la nube a tus otros teléfonos, así que no sirve para saberlo.
let aqui = null;
const estaAqui = (d) => (aqui ? aqui.has(d.id) : !!d.local);

function anioActual(foto, anios) {
  const a = +params().get('a');
  return anios.includes(a) ? a : +foto.hoy.slice(0, 4);
}

function dondeVive(d) {
  if (d.ruta && estaAqui(d)) return `${icon('cloud')}En tu nube y en este dispositivo`;
  if (d.ruta) return `${icon('cloud')}En tu nube`;
  if (estaAqui(d)) return `${icon('smartphone')}Solo en este dispositivo`;
  return `${icon('smartphone')}En otro dispositivo, sin copia en la nube`;
}

function docHTML(d, estado) {
  const t = TIPOS_DOC[d.tipo] ?? TIPOS_DOC.otro;
  const cta = d.cuenta ? (estado.cuentas ?? []).find((c) => c.id === d.cuenta) : null;
  return `<li class="bv-doc" data-id="${esc(d.id)}">
    <span class="bv-ico">${icon(t.ico)}</span>
    <span class="bv-main"><b>${esc(d.titulo || t.nombre)}</b>
      <span class="small muted">${esc(d.nombre ?? '')}${d.tam ? ` · ${peso(d.tam)}` : ''}${cta ? ` · ${esc(cta.nombre)}` : ''}</span>
      ${d.nota ? `<span class="small">${esc(d.nota)}</span>` : ''}
      <span class="small muted bv-donde">${dondeVive(d)}${subiendo.has(d.id) ? ' · subiendo…' : ''}</span></span>
    <span class="bv-acc"><button class="btn sm" data-ver>${icon('eye')}Ver</button><button class="btn ghost icon sm" data-del aria-label="Borrar ${esc(d.titulo || t.nombre)}">${icon('trash')}</button></span>
  </li>`;
}

function pendienteHTML(p) {
  return `<li class="bv-pend ${p.hecho ? 'hecho' : ''}">
    <span class="bv-check">${icon(p.hecho ? 'check-circle' : 'file')}</span>
    <span class="bv-main"><b>${esc(p.titulo)}</b><span class="small muted">${esc(p.porque)}${p.extra ? ` · ${esc(p.extra)}` : ''}${p.opcional ? ' · opcional' : ''}</span></span>
    ${p.hecho ? '<span class="chip ok">Guardado</span>' : `<button class="btn sm" data-agregar="${esc(p.tipo)}" data-cuenta="${esc(p.cuenta ?? '')}">${icon('plus')}Agregar</button>`}
  </li>`;
}

export function render(main) {
  const estado = getEstado(), foto = getFoto();
  const anios = aniosBoveda(estado, foto.hoy);
  const y = anioActual(foto, anios);
  const i = anios.indexOf(y);
  const docs = delAnio(estado, y);
  const pend = pendientesAnio(estado, foto, y);
  const ac = acusesMensuales(estado, y);
  const listos = pend.filter((p) => p.hecho && !p.opcional).length, total = pend.filter((p) => !p.opcional).length;
  const cuentas = institucionesConIntereses(estado, foto, y);
  const todas = (estado.cuentas ?? []).filter((c) => ['debito', 'ahorro', 'inversion'].includes(c.tipo));
  const sel = elegido ?? { tipo: pend.find((p) => !p.hecho)?.tipo ?? 'csf', cuenta: '' };
  const conSesion = !!nube.getUsuario();

  main.innerHTML = `<section class="view boveda">
    <div class="page-head"><div><h1>Bóveda fiscal</h1><p class="sub">Tus constancias, recibos y acuses de cada año en un solo lugar, listos para la anual o para tu contador.</p></div></div>

    <div class="card bv-anio">
      <div class="bv-nav">
        ${anios[i + 1] ? `<a class="btn ghost icon" href="#/boveda?a=${anios[i + 1]}" aria-label="Año anterior">${icon('chevron-left')}</a>` : '<span class="bv-hueco"></span>'}
        <h2>${y}</h2>
        ${i > 0 ? `<a class="btn ghost icon" href="#/boveda?a=${anios[i - 1]}" aria-label="Año siguiente">${icon('chevron-right')}</a>` : '<span class="bv-hueco"></span>'}
      </div>
      <p class="small muted bv-cuenta">${total ? `${listos} de ${total} documentos que pide tu anual` : 'Sin documentos obligatorios con lo que registraste'} · ${docs.length} guardado${docs.length === 1 ? '' : 's'} en total</p>
    </div>

    <div class="card">
      <div class="card-head"><h2>Lo que pide tu anual ${y}</h2></div>
      <ul class="bv-lista">${pend.map(pendienteHTML).join('')}
        <li class="bv-pend ${ac.presentadas && ac.conArchivo === ac.presentadas ? 'hecho' : ''}">
          <span class="bv-check">${icon(ac.presentadas && ac.conArchivo === ac.presentadas ? 'check-circle' : 'file')}</span>
          <span class="bv-main"><b>Acuses de tus declaraciones mensuales</b><span class="small muted">${ac.presentadas ? `${ac.conArchivo} de ${ac.presentadas} con archivo. Se guardan en Mi declaración.` : `No marcaste declaraciones mensuales en ${y}.`}</span></span>
          ${ac.presentadas ? `<a class="btn sm ghost" href="#/declaracion">${icon('file')}Ver</a>` : ''}
        </li>
      </ul>
      <p class="small muted">Lo calculamos con tus regímenes, tus sueldos y las cuentas que generan intereses. Si te falta algo, también puedes guardarlo como «Otro documento».</p>
    </div>

    <div class="card">
      <div class="card-head"><h2>Tus documentos de ${y}</h2></div>
      ${docs.length ? `<ul class="bv-lista">${docs.map((d) => docHTML(d, estado)).join('')}</ul>`
        : `<div class="empty">${icon('lock')}<p>Aún no guardas documentos de ${y}. Empieza por tu constancia de situación fiscal.</p></div>`}
    </div>

    <form class="card" id="fDoc">
      <div class="card-head"><h2>Guardar un documento</h2></div>
      <div class="bv-form">
        <label class="field"><span>Qué es</span><select name="tipo">${Object.entries(TIPOS_DOC).map(([k, t]) => `<option value="${k}" ${sel.tipo === k ? 'selected' : ''}>${esc(t.nombre)}</option>`).join('')}</select>
          <span class="hint" id="hintTipo">${esc((TIPOS_DOC[sel.tipo] ?? TIPOS_DOC.otro).texto)}</span></label>
        <label class="field"><span>Año al que corresponde</span><select name="anio">${anios.map((a) => `<option value="${a}" ${a === y ? 'selected' : ''}>${a}</option>`).join('')}</select></label>
        <label class="field" id="campoCuenta" ${sel.tipo === 'intereses' ? '' : 'hidden'}><span>De qué cuenta</span><select name="cuenta"><option value="">Otra institución</option>${(cuentas.length ? cuentas : todas).map((c) => `<option value="${esc(c.id)}" ${sel.cuenta === c.id ? 'selected' : ''}>${esc(c.rendimiento?.institucion ? `${c.rendimiento.institucion} · ${c.nombre}` : c.nombre)}</option>`).join('')}</select></label>
        <label class="field"><span>Nota (opcional)</span><input name="nota" maxlength="80" placeholder="Ej. patrón anterior, enero a junio" /></label>
      </div>
      <label class="btn primary bv-subir">${icon('upload')}Elegir archivo y guardar<input type="file" name="archivo" accept="application/pdf,image/*,.xml,text/xml" hidden /></label>
      <p class="small muted">PDF, foto o XML. ${conSesion ? `Hasta ${peso(MAX_NUBE)} se guarda también en tu nube privada; los más pesados quedan solo en este dispositivo.` : `Se guarda en este dispositivo (hasta ${peso(MAX_LOCAL)}). Inicia sesión para tenerlo también en tu nube.`}</p>
    </form>

    <div class="notice">${icon('info')}<span>Los archivos no van dentro del respaldo que descargas en Ajustes. Si no usas la nube, guarda también una copia en tu computadora o en tu correo.</span></div>
  </section>`;

  const f = $('#fDoc', main);
  f.tipo.addEventListener('change', () => {
    $('#hintTipo', main).textContent = (TIPOS_DOC[f.tipo.value] ?? TIPOS_DOC.otro).texto;
    $('#campoCuenta', main).hidden = f.tipo.value !== 'intereses';
  });
  f.onsubmit = (ev) => ev.preventDefault();
  f.archivo.addEventListener('change', async () => {
    const file = f.archivo.files?.[0];
    if (!file) return;
    const datos = new FormData(f);
    f.archivo.value = '';
    await guardarNuevo(file, { tipo: datos.get('tipo'), anio: Number(datos.get('anio')), cuenta: datos.get('tipo') === 'intereses' ? datos.get('cuenta') || undefined : undefined, nota: String(datos.get('nota') ?? '').trim() || undefined });
  });

  $$('[data-agregar]', main).forEach((b) => b.addEventListener('click', () => {
    elegido = { tipo: b.dataset.agregar, cuenta: b.dataset.cuenta };
    render(main);
    const form = $('#fDoc', main);
    form.scrollIntoView({ behavior: 'smooth', block: 'center' });
    form.tipo.focus({ preventScroll: true });
  }));

  $$('.bv-doc', main).forEach((li) => {
    const d = docs.find((x) => x.id === li.dataset.id);
    $('[data-ver]', li).addEventListener('click', () => abrir(d));
    $('[data-del]', li).addEventListener('click', () => borrar(d));
  });

  subirPendientes(main);
  // Lee qué archivos hay aquí (es una consulta rápida de llaves) y corrige las etiquetas de dónde vive cada uno
  idsArchivos().then((ids) => {
    if (!main.isConnected) return;
    aqui = new Set(ids);
    $$('.bv-doc', main).forEach((li) => {
      const d = docs.find((x) => x.id === li.dataset.id), el = $('.bv-donde', li);
      if (d && el) el.innerHTML = dondeVive(d) + (subiendo.has(d.id) ? ' · subiendo…' : '');
    });
  });
}

function tituloPara(tipo, cuenta) {
  const t = TIPOS_DOC[tipo] ?? TIPOS_DOC.otro;
  const c = cuenta ? (getEstado().cuentas ?? []).find((x) => x.id === cuenta) : null;
  return c ? `${t.nombre} · ${c.rendimiento?.institucion || c.nombre}` : t.nombre;
}

async function guardarNuevo(file, { tipo, anio, cuenta, nota }) {
  const mime = tipoArchivo(file);
  if (!mime) { toast('Ese tipo de archivo no se puede guardar. Usa PDF, foto o XML.', icon('alert')); return; }
  if (file.size > MAX_LOCAL) { toast(`El archivo pesa más de ${peso(MAX_LOCAL)}. Prueba con el PDF del SAT o una foto más ligera.`, icon('alert')); return; }
  const id = nuevoId();
  let local = false, ruta;
  try { await guardarArchivo(id, file); local = true; aqui?.add(id); } catch { /* sin espacio o sin IndexedDB: queda solo en la nube */ }
  if (nube.getUsuario() && file.size <= MAX_NUBE) {
    toast('Guardando en tu nube…', icon('cloud'));
    try { ruta = await nube.subirDocumento(id, file, mime); } catch { /* se sube después */ }
  }
  if (!local && !ruta) { toast('No se pudo guardar el archivo. Libera espacio o inicia sesión e inténtalo de nuevo.', icon('alert')); return; }
  elegido = null;
  aplicar((s) => agregarDocumento(s, { id, anio, tipo, cuenta, nota, titulo: tituloPara(tipo, cuenta), nombre: file.name || 'documento', mime, tam: file.size, ruta, local, en: new Date().toISOString() }));
  toast(ruta ? 'Documento guardado en tu nube' : 'Documento guardado en este dispositivo', icon('check-circle'));
}

/** Con sesión, sube los que quedaron solo en este dispositivo (se guardaron sin conexión o antes de entrar). */
async function subirPendientes(main) {
  if (!nube.getUsuario()) return;
  const faltan = (getEstado().boveda ?? []).filter((d) => !d.ruta && d.local && (d.tam ?? 0) <= MAX_NUBE && !subiendo.has(d.id));
  for (const d of faltan) {
    const blob = await leerArchivo(d.id);
    if (!blob) continue; // el archivo está en otro dispositivo
    subiendo.add(d.id);
    try {
      const ruta = await nube.subirDocumento(d.id, new File([blob], d.nombre ?? 'documento', { type: d.mime }), d.mime);
      subiendo.delete(d.id);
      aplicar((s) => cambiarDocumento(s, d.id, { ruta }));
    } catch {
      subiendo.delete(d.id);
      if (main.isConnected) return; // sin conexión: se intenta la próxima vez
    }
  }
}

async function abrir(d) {
  let blob = await leerArchivo(d.id);
  if (!blob && d.ruta) {
    if (!nube.getUsuario()) { toast('Inicia sesión para ver este documento de tu nube', icon('cloud')); return; }
    toast('Bajando de tu nube…', icon('cloud'));
    try {
      blob = await nube.bajarDocumento(d.ruta);
      guardarArchivo(d.id, blob).then(() => { aqui?.add(d.id); }).catch(() => {});
    } catch { toast('No se pudo bajar el documento. Revisa tu conexión.', icon('alert')); return; }
  }
  if (!blob) { toast('Este archivo se guardó en otro dispositivo sin la nube. Ábrelo desde ese teléfono.', icon('smartphone')); return; }
  if (nativo || /xml/.test(d.mime)) { descargar(d.nombre ?? 'documento', blob, d.mime); return; }
  const url = URL.createObjectURL(new Blob([blob], { type: d.mime }));
  const w = window.open(url, '_blank');
  if (!w) descargar(d.nombre ?? 'documento', blob, d.mime);
  setTimeout(() => URL.revokeObjectURL(url), 60000);
}

async function borrar(d) {
  const t = d.titulo || TIPOS_DOC[d.tipo]?.nombre || 'documento';
  const ok = await confirmar({ titulo: '¿Borrar este documento?', accion: 'Borrar documento',
    texto: `Se borra «${t}» de ${d.ruta ? 'tu nube y de ' : ''}este dispositivo. Si no tienes otra copia, la puedes volver a pedir a quien te la dio o al SAT.` });
  if (!ok) return;
  await borrarArchivo(d.id);
  aqui?.delete(d.id);
  if (d.ruta && nube.getUsuario()) { try { await nube.borrarDocumento(d.ruta); } catch { /* se limpia la referencia de todos modos */ } }
  aplicar((s) => quitarDocumento(s, d.id));
  toast('Documento borrado', icon('trash'));
}
