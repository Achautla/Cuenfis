// Genera todos los íconos y pantallas de entrada de Cuenfis a partir del mismo dibujo: la ligadura «cf»
// (la c y la f comparten trazo; el travesaño azul de la f sale de la boca de la c).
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
// El logo, en un dibujo de 64 × 64: mide ~37 de ancho por 33.5 de alto alrededor de su centro (31.3, 33).
// Se escala por el ancho (37), que es su lado mayor. Mismo dibujo en public/icons/icon.svg y en
// android/app/src/main/res/drawable/ic_stat_cuenfis.xml (notificaciones).
const LOGO = '<path d="M31 24.6A9.5 9.5 0 1 0 31 39.4" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/>'
  + '<path d="M38 47V25.5a6.5 6.5 0 0 1 6.5-6.5H47" fill="none" stroke="#fff" stroke-width="5.5" stroke-linecap="round"/>'
  + '<path d="M31 32H47" fill="none" stroke="#5fb3ff" stroke-width="5.5" stroke-linecap="round"/>';
const ALTO_LOGO = 37, CX = 31.3, CY = 33;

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
