// Lector propio de Cuenfis: saca el texto de una foto (ML Kit dentro del teléfono) o de un PDF (pdf.js en el
// dispositivo). No usa internet ni IA; el archivo no sale del dispositivo.
import { registerPlugin } from '@capacitor/core';
import { nativo } from '../native.js';

const LectorTexto = nativo ? registerPlugin('LectorTexto') : null;

/** ¿Hay lector de fotos en este dispositivo? (en la app de Android sí; en el navegador no) */
export const puedeLeerFotos = () => !!LectorTexto;

const aBase64 = (blob) => new Promise((ok, mal) => { const r = new FileReader(); r.onload = () => ok(String(r.result)); r.onerror = () => mal(r.error); r.readAsDataURL(blob); });

/**
 * Texto de la foto de un ticket o factura, y el QR del CFDI si lo trae.
 * @returns {Promise<{texto:string, qr:string|null, blob:Blob}>}
 */
export async function textoDeFoto(file) {
  const { prepararFoto } = await import('../ia/imagen.js');
  const f = await prepararFoto(file);
  if (!LectorTexto) return { texto: '', qr: f.qr, blob: f.blob };
  // No se resuelve una promesa con el plugin (es un Proxy de Capacitor): se llama directo a su método
  const r = await LectorTexto.leer({ imagen: await aBase64(f.blob) });
  return { texto: String(r?.texto ?? ''), qr: f.qr, blob: f.blob };
}

let pdfjs = null;
async function cargarPdfjs() {
  if (pdfjs) return pdfjs;
  const [mod, worker] = await Promise.all([
    import('pdfjs-dist/legacy/build/pdf.min.mjs'),
    import('pdfjs-dist/legacy/build/pdf.worker.min.mjs?url'),
  ]);
  mod.GlobalWorkerOptions.workerSrc = worker.default;
  pdfjs = mod;
  return pdfjs;
}

/** Junta los pedazos de texto de una página en renglones, de arriba abajo y de izquierda a derecha. */
export function renglones(items) {
  const filas = [];
  for (const it of items) {
    const s = String(it.str ?? '');
    if (!s.trim()) continue;
    const x = it.transform?.[4] ?? 0, y = it.transform?.[5] ?? 0, alto = Math.abs(it.transform?.[3] ?? it.height ?? 10) || 10;
    let f = filas.find((r) => Math.abs(r.y - y) <= alto * 0.5);
    if (!f) filas.push((f = { y, partes: [] }));
    f.partes.push({ x, s });
  }
  return filas.sort((a, b) => b.y - a.y).map((f) => f.partes.sort((a, b) => a.x - b.x).map((p) => p.s.trim()).join(' ')).join('\n');
}

/** Texto de un PDF (hasta 30 páginas). Si el PDF es una imagen escaneada, regresa texto vacío. */
export async function textoDePdf(file, maxPaginas = 30) {
  const { getDocument } = await cargarPdfjs();
  const tarea = getDocument({ data: new Uint8Array(await file.arrayBuffer()), isEvalSupported: false });
  const doc = await tarea.promise;
  const partes = [];
  try {
    for (let i = 1; i <= Math.min(doc.numPages, maxPaginas); i++) {
      const pag = await doc.getPage(i);
      partes.push(renglones((await pag.getTextContent()).items));
    }
  } finally { await tarea.destroy(); }
  return partes.join('\n');
}
