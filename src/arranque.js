// Punto de entrada: espera a que tus datos estén listos (IndexedDB) antes de pintar y sincronizar,
// para que la app nunca arranque ni suba a la nube un estado vacío. Normalmente tarda milisegundos.
import { listo } from './data/store.js';

const limite = new Promise((res) => setTimeout(res, 4000)); // si IndexedDB no responde, se sigue con lo de localStorage
Promise.race([listo, limite]).finally(() => import('./main.js'));
