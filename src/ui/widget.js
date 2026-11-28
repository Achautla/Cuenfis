// Widgets y atajos de Android: la app manda su resumen al widget y abre el registro rápido cuando
// tocas "Gasto", "Ingreso" o "Ticket" en el widget o al mantener presionado el ícono.
// En el navegador no hace nada.
import { registerPlugin } from '@capacitor/core';
import { nativo } from '../native.js';
import { getEstado, getFoto } from '../data/store.js';
import { resumenWidget, ACCIONES } from '../core/widget.js';
import * as huella from './huella.js';
import * as nube from '../data/nube.js';

const Widget = nativo ? registerPlugin('Widget') : null;

let espera = null;
let ultimo = '';

function enviar() {
  espera = null;
  if (!Widget) return;
  let datos;
  try {
    const e = getEstado();
    datos = resumenWidget(e, e.perfil ? getFoto() : null, { oculto: huella.activa(), sinNube: !nube.getUsuario() });
  } catch { return; }
  const { actualizado, ...sinHora } = datos;
  const clave = JSON.stringify(sinHora);
  if (clave === ultimo) return;
  ultimo = clave;
  // No se espera ni se devuelve el plugin: solo se llama a su método
  Widget.actualizar(datos).catch(() => { ultimo = ''; });
}

/** Pide redibujar el widget (se agrupan los cambios seguidos). */
export function actualizarWidget() {
  if (!Widget) return;
  clearTimeout(espera);
  espera = setTimeout(enviar, 700);
}

/**
 * Escucha las acciones del widget y los atajos. `abrir({tipo, ticket})` abre el formulario.
 * Si la app está bloqueada con huella, espera a que la desbloquees.
 */
export function escucharAcciones(abrir) {
  if (!Widget) return;
  const ejecutar = (accion) => {
    const a = ACCIONES[accion];
    if (!a || !getEstado().perfil) return;
    // Al volver a la app, el candado aparece un instante después: se espera para no abrir el formulario debajo
    setTimeout(() => (huella.bloqueadaAhora() ? huella.alDesbloquear(() => abrir(a)) : abrir(a)), 450);
  };
  Widget.addListener('accion', (ev) => ejecutar(ev?.accion)).catch?.(() => {});
  Widget.pendiente().then((r) => ejecutar(r?.accion)).catch(() => {});
  // Al salir de la app se manda el resumen al momento (por si cambió algo en los últimos segundos)
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden') { clearTimeout(espera); ultimo = ''; enviar(); } });
}
