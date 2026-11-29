// Punto de entrada: espera a que tus datos estén listos (IndexedDB) antes de pintar y sincronizar,
// para que la app nunca arranque ni suba a la nube un estado vacío. Normalmente tarda milisegundos.
// Mientras tanto se ve la precarga de index.html; los estilos se piden ya para que la primera pantalla salga completa.
import './estilos.js';
import { listo } from './data/store.js';

const limite = new Promise((res) => setTimeout(res, 4000)); // si IndexedDB no responde, se sigue con lo de localStorage

function fallo() {
  const pc = document.getElementById('precarga');
  if (!pc) return;
  pc.innerHTML = '<img src="icons/icon.svg" alt="" /><p>No pudimos abrir Cuenfis. Revisa tu conexión e inténtalo de nuevo. Tus datos siguen guardados en este dispositivo.</p><button type="button">Reintentar</button>';
  pc.querySelector('img').src = new URL('icons/icon.svg', document.baseURI).href;
  pc.querySelector('button').onclick = () => location.reload();
}

Promise.race([listo, limite]).finally(() => import('./main.js').catch(fallo));
