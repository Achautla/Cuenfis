// Genera todos los íconos y pantallas de entrada de Cuenfis a partir del mismo dibujo (la "C" con la palomita).
// Uso: node scripts/iconos.cjs   (necesita Playwright con Chromium instalado; los PNG resultantes se guardan en el repo)
//
// Tamaño del logo, como fracción del lienzo. Si se quiere más grande o más chico, solo se cambia aquí:
//  - adaptativo: el ícono de Android se recorta en círculo, gota o cuadro redondeado según el teléfono; la zona
//    segura es el círculo central de 66/108 y el teléfono solo muestra el centro de 72/108. Con 0.42 el logo ocupa
//    cerca del 63 % del ícono visible: grande, sin quedar pegado a los bordes con ninguna forma.
//  - Android 12+ usa este mismo dibujo en la pantalla de entrada, así que también sale grande ahí.
const TAM = { adaptativo: 0.42, cuadrado: 0.56, redondo: 0.54, maskable: 0.5, splash: 0.3 };

const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');

const AZUL = '#0a2540';
const RAIZ = path.join(__dirname, '..');
const RES = path.join(RAIZ, 'android/app/src/main/res');
// El logo mide 36 × 36 unidades alrededor de su centro visual (33.3, 32) en el dibujo original de 64.
const LOGO = '<path d="M44 21.5A15 15 0 1 0 44 42.5" fill="none" stroke="#fff" stroke-width="6" stroke-linecap="round"/>'
  + '<path d="M27 32.5l4.5 4.5L40 27" fill="none" stroke="#5fb3ff" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>';
const ALTO_LOGO = 36, CX = 32.3, CY = 32;

/** SVG de w × h con el logo de alto `frac` × min(w, h), centrado, sobre un fondo opcional. */
function svg(w, h, frac, fondo = '') {
  const s = (Math.min(w, h) * frac) / ALTO_LOGO;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">${fondo}`
    + `<g transform="translate(${w / 2} ${h / 2}) scale(${s}) translate(${-CX} ${-CY})">${LOGO}</g></svg>`;
}
const lleno = (w, h) => `<rect width="${w}" height="${h}" fill="${AZUL}"/>`;
const redondeado = (n) => `<rect x="${n * 0.04}" y="${n * 0.04}" width="${n * 0.92}" height="${n * 0.92}" rx="${n * 0.2}" fill="${AZUL}"/>`;
const circulo = (n) => `<circle cx="${n / 2}" cy="${n / 2}" r="${n * 0.46}" fill="${AZUL}"/>`;

const DPI = { ldpi: 0.75, mdpi: 1, hdpi: 1.5, xhdpi: 2, xxhdpi: 3, xxxhdpi: 4 };

(async () => {
  const b = await chromium.launch();
  const p = await b.newPage();
  async function png(destino, w, h, contenido) {
    await p.setViewportSize({ width: w, height: h });
    await p.setContent(`<html><body style="margin:0;background:transparent">${contenido}</body></html>`);
    await p.screenshot({ path: destino, omitBackground: true, clip: { x: 0, y: 0, width: w, height: h } });
  }

  for (const [d, k] of Object.entries(DPI)) {
    const dir = path.join(RES, `mipmap-${d}`);
    const n = Math.round(48 * k), a = Math.round(108 * k);
    await png(path.join(dir, 'ic_launcher.png'), n, n, svg(n, n, TAM.cuadrado, redondeado(n)));
    await png(path.join(dir, 'ic_launcher_round.png'), n, n, svg(n, n, TAM.redondo, circulo(n)));
    await png(path.join(dir, 'ic_launcher_foreground.png'), a, a, svg(a, a, TAM.adaptativo));
    await png(path.join(dir, 'ic_launcher_background.png'), a, a, svg(a, a, 0, lleno(a, a)).replace(/<g .*<\/g>/, ''));
  }

  // Pantalla de entrada para Android 11 o anterior (en 12+ el sistema usa el ícono adaptativo)
  for (const dir of fs.readdirSync(RES).filter((x) => x.startsWith('drawable'))) {
    const f = path.join(RES, dir, 'splash.png');
    if (!fs.existsSync(f)) continue;
    const buf = fs.readFileSync(f);
    const w = buf.readUInt32BE(16), h = buf.readUInt32BE(20);
    await png(f, w, h, svg(w, h, TAM.splash, lleno(w, h)));
  }

  // Web (PWA) y fuentes de Capacitor
  const icons = path.join(RAIZ, 'public/icons');
  for (const n of [192, 512]) {
    await png(path.join(icons, `icon-${n}.png`), n, n, svg(n, n, TAM.cuadrado, redondeado(n)));
    await png(path.join(icons, `maskable-${n}.png`), n, n, svg(n, n, TAM.maskable, lleno(n, n)));
  }
  const assets = path.join(RAIZ, 'assets');
  await png(path.join(assets, 'icon-only.png'), 1024, 1024, svg(1024, 1024, TAM.cuadrado, lleno(1024, 1024)));
  await png(path.join(assets, 'icon-foreground.png'), 1024, 1024, svg(1024, 1024, TAM.adaptativo));
  await png(path.join(assets, 'icon-background.png'), 1024, 1024, svg(1024, 1024, 0, lleno(1024, 1024)).replace(/<g .*<\/g>/, ''));
  for (const f of ['splash.png', 'splash-dark.png']) await png(path.join(assets, f), 2732, 2732, svg(2732, 2732, TAM.splash * 0.75, lleno(2732, 2732)));
  // El SVG de la web (pestaña del navegador, encabezado y precarga)
  fs.writeFileSync(path.join(icons, 'icon.svg'), svg(64, 64, TAM.cuadrado, '<rect width="64" height="64" rx="14" fill="#0a2540"/>')
    .replace(' width="64" height="64" viewBox', ' viewBox') + '\n');
  await b.close();
  console.log('Íconos generados');
})();
