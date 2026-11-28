import { describe, it, expect } from 'vitest';
import { leerRss, leerGobMx, leerFuente, limpiarTexto, sinRepetir, filasDesde, fechaMx, recortar, FUENTES_RSS, HERRAMIENTA_CLASIFICAR } from '../supabase/functions/_shared/rss.js';

const F = { id: 'x', nombre: 'El Medio', oficial: false };

const RSS = `<?xml version="1.0"?><rss><channel>
<item><title><![CDATA[Banxico baja la tasa a 6.75%]]></title><link>https://medio.mx/a</link>
<description><![CDATA[<p>La Junta de Gobierno &amp; el <b>consenso</b>&#8230;</p>]]></description><pubDate>Fri, 27 Nov 2026 14:19:14 -0600</pubDate></item>
<item><title>Nota sin enlace seguro</title><link>http://medio.mx/b</link></item>
<item><title>SAT amplía plazo - SAT</title><link>https://news.google.com/rss/articles/abc</link><source url="https://www.gob.mx">SAT</source><pubDate>Thu, 26 Nov 2026 10:00:00 GMT</pubDate></item>
</channel></rss>`;

describe('noticias automáticas: RSS', () => {
  it('lee título, enlace, extracto y fecha; descarta enlaces no https', () => {
    const n = leerRss(RSS, F);
    expect(n).toHaveLength(2);
    expect(n[0]).toMatchObject({ titulo: 'Banxico baja la tasa a 6.75%', enlace: 'https://medio.mx/a', fecha: '2026-11-27', fuente: 'El Medio', oficial: false });
    expect(n[0].extracto).toBe('La Junta de Gobierno & el consenso…');
    expect(n[1].titulo).toBe('SAT amplía plazo'); // sin el " - SAT" de Google Noticias
  });
  it('limpia HTML escapado dos veces y entidades', () => {
    expect(limpiarTexto('&lt;p&gt;Hola &amp;amp; adiós&lt;/p&gt;')).toBe('Hola & adiós');
    expect(limpiarTexto('<script>x</script>texto')).toBe('x texto');
  });
  it('fecha en hora de México y fechas inválidas', () => {
    expect(fechaMx('Sat, 28 Nov 2026 03:00:00 GMT')).toBe('2026-11-27');
    expect(fechaMx('no es fecha')).toBeNull();
  });
  it('recorta en palabra', () => {
    const r = recortar('uno dos tres cuatro cinco seis siete', 20);
    expect(r.length).toBeLessThanOrEqual(20);
    expect(r.endsWith('…')).toBe(true);
  });
  it('quita repetidas por enlace y por título casi igual', () => {
    const notas = [
      { titulo: 'Banxico recorta la tasa de interés a 6.75%', enlace: 'https://a.mx/1' },
      { titulo: 'Banxico recorta la tasa de interés a 6.75 %', enlace: 'https://b.mx/2' },
      { titulo: 'Otra nota distinta sobre el SAT', enlace: 'https://a.mx/3' },
    ];
    expect(sinRepetir(notas, new Set(['https://a.mx/3'])).map((n) => n.enlace)).toEqual(['https://a.mx/1']);
  });
  it('todas las fuentes son https', () => {
    expect(FUENTES_RSS.every((f) => f.url.startsWith('https://'))).toBe(true);
    expect(FUENTES_RSS.some((f) => f.oficial)).toBe(true);
    expect(HERRAMIENTA_CLASIFICAR.input_schema.properties.notas.items.required).toContain('resumen');
  });
});

describe('noticias automáticas: sala de prensa de gob.mx', () => {
  const pagina = String.raw`$("#prensa").append("<div class='row'>  <div class=\"col-md-4\">\n    <article>\n      <img alt=\"Comunicado SAT 064-2026\" />\n      <time datetime=\"2026-11-23 10:46:00\">23 de noviembre de 2026<\/time>\n      <h2>Oficina Móvil del SAT cierra noviembre con visitas a 42 municipios<\/h2>\n        <a class=\"small-link\" href=\"/sat/prensa/oficina-movil-del-sat?idiom=es\" target=\"_blank\">Continuar leyendo<\/a>\n    <\/article>\n  <\/div><article><h2>Sin enlace<\/h2><\/article>");`;
  it('saca título, fecha y enlace de cada comunicado', () => {
    const f = { id: 'sat', nombre: 'SAT', tipo: 'gobmx', oficial: true };
    const n = leerGobMx(pagina, f);
    expect(n).toEqual([{ titulo: 'Oficina Móvil del SAT cierra noviembre con visitas a 42 municipios', enlace: 'https://www.gob.mx/sat/prensa/oficina-movil-del-sat?idiom=es', extracto: '', fecha: '2026-11-23', fuente: 'SAT', oficial: true, imagen: null }]);
    expect(leerFuente(pagina, f)).toHaveLength(1);
    expect(leerFuente(pagina, { nombre: 'X' })).toHaveLength(0); // como RSS no hay items
  });
});

describe('noticias automáticas: lo que devuelve la IA', () => {
  const notas = [
    { titulo: 'Banxico baja la tasa', enlace: 'https://a.mx/1', fecha: '2026-11-27', fuente: 'Banxico', oficial: true },
    { titulo: 'Detienen a operador', enlace: 'https://a.mx/2', fecha: '2026-11-27', fuente: 'Medio', oficial: false },
  ];
  it('publica las relevantes y guarda ocultas las demás', () => {
    const f = filasDesde(notas, [
      { i: 0, relevante: true, temas: ['credito', 'inventado', 'credito'], regimenes: ['resico', 'x'], resumen: 'Los créditos podrían abaratarse en los próximos meses.' },
      { i: 1, relevante: false, temas: [], regimenes: [], resumen: '' },
      { i: 0, relevante: true, temas: ['ahorro'], regimenes: [], resumen: 'Repetida, se ignora.' },
      { i: 9, relevante: true, temas: ['ahorro'], regimenes: [], resumen: 'No existe esta nota.' },
    ]);
    expect(f).toHaveLength(2);
    expect(f[0]).toMatchObject({ publicada: true, automatica: true, oficial: true, temas: ['credito'], regimenes: ['resico'], enlace: 'https://a.mx/1' });
    expect(f[1].publicada).toBe(false);
    expect(f[1].resumen.length).toBeGreaterThanOrEqual(10);
  });
  it('no publica sin temas ni con resumen vacío; tolera basura', () => {
    expect(filasDesde(notas, [{ i: 0, relevante: true, temas: [], regimenes: [], resumen: 'Algo relevante pero sin tema.' }])[0].publicada).toBe(false);
    expect(filasDesde(notas, [{ i: 0, relevante: true, temas: ['ahorro'], regimenes: [], resumen: '<b></b>' }])[0].publicada).toBe(false);
    expect(filasDesde(notas, null)).toEqual([]);
    expect(filasDesde(notas, [null, 'x', { i: '0' }])).toEqual([]);
  });
  it('quita etiquetas del resumen', () => {
    expect(filasDesde(notas, [{ i: 0, relevante: true, temas: ['ahorro'], regimenes: [], resumen: '<img src=x onerror=alert(1)>Sube la tasa de los pagarés.' }])[0].resumen).toBe('Sube la tasa de los pagarés.');
  });
});

// Imagen de referencia: fragmentos reales de los RSS (28 nov 2026)
describe('Imagen de cada noticia', () => {
  const item = (extra) => `<item><title>Nota de prueba larga</title><link>https://medio.mx/nota</link><pubDate>Sat, 28 Nov 2026 13:57:34 -0600</pubDate>${extra}</item>`;
  const unaNota = (x) => leerRss(`<rss><channel>${item(x)}</channel></rss>`, { nombre: 'Medio' })[0].imagen;
  it('El Economista: enclosure con atributos en varias líneas', () => {
    expect(unaNota(`<enclosure type="image/png"\n               length="1469621"\n               url="https://imagenes.eleconomista.com.mx/files/og_thumbnail/uploads/2026/11/27/6b09be20d231a.png"/>`))
      .toBe('https://imagenes.eleconomista.com.mx/files/og_thumbnail/uploads/2026/11/27/6b09be20d231a.png');
  });
  it('El Financiero y Expansión: media:content', () => {
    expect(unaNota('<media:content url="https://elfinanciero-elfinanciero-prod.cdn.arcpublishing.com/resizer/jdCV=/x/ADZH.png" type="image/png" height="1000" width="1776"><media:description>x</media:description></media:content>'))
      .toBe('https://elfinanciero-elfinanciero-prod.cdn.arcpublishing.com/resizer/jdCV=/x/ADZH.png');
    expect(unaNota('<media:content url="https://cdn-3.expansion.mx/dims4/default/ec2ecb3/2147483647/resize/1280x/quality/90/?url=https%3A%2F%2Fcdn-3.expansion.mx%2Fc7%2F1.jpeg&amp;w=1">'))
      .toBe('https://cdn-3.expansion.mx/dims4/default/ec2ecb3/2147483647/resize/1280x/quality/90/?url=https%3A%2F%2Fcdn-3.expansion.mx%2Fc7%2F1.jpeg&w=1');
  });
  it('sin etiqueta de imagen usa la primera <img> del texto, también escapada', () => {
    expect(unaNota('<description>&lt;p&gt;Hola&lt;/p&gt;&lt;img src="https://medio.mx/foto.jpg" /&gt;</description>')).toBe('https://medio.mx/foto.jpg');
  });
  it('no acepta http, píxeles de rastreo ni video', () => {
    expect(unaNota('<enclosure url="http://medio.mx/a.jpg" type="image/jpeg"/>')).toBeNull();
    expect(unaNota('<media:content url="https://medio.mx/pixel.gif"/>')).toBeNull();
    expect(unaNota('<enclosure url="https://medio.mx/video.mp4" type="video/mp4"/>')).toBeNull();
    expect(unaNota('')).toBeNull();
  });
  it('gob.mx: la imagen del comunicado', () => {
    const html = `$("#prensa").append("<article>\\n<div class=\\"guard-of\\"><img alt=\\"Nota\\" class=\\"img_curve\\" src=\\"https://www.gob.mx/cms/uploads/press/main_image/325008/post_Notainformativa2026-1.jpeg\\" /><\\/div><time datetime=\\"2026-11-23 10:46:00\\">23<\\/time><h2>Oficina Móvil del SAT cierra noviembre<\\/h2><a href=\\"/sat/prensa/oficina-movil?idiom=es\\">Leer<\\/a><\\/article>")`;
    const [n] = leerGobMx(html, { nombre: 'SAT', oficial: true });
    expect(n.imagen).toBe('https://www.gob.mx/cms/uploads/press/main_image/325008/post_Notainformativa2026-1.jpeg');
  });
  it('la imagen llega a la fila que se guarda', () => {
    const notas = [{ titulo: 'Nota de prueba larga', enlace: 'https://medio.mx/n', fuente: 'Medio', fecha: '2026-11-28', imagen: 'https://medio.mx/f.jpg' },
      { titulo: 'Otra nota de prueba', enlace: 'https://medio.mx/m', fuente: 'Medio', fecha: '2026-11-28', imagen: 'javascript:alert(1)' }];
    const filas = filasDesde(notas, [{ i: 0, relevante: true, temas: ['economia'], regimenes: [], resumen: 'Resumen de prueba suficiente.' }, { i: 1, relevante: true, temas: ['economia'], regimenes: [], resumen: 'Resumen de prueba suficiente.' }]);
    expect(filas.map((f) => f.imagen)).toEqual(['https://medio.mx/f.jpg', null]);
  });
});

describe('Imagen desde la página de la nota', () => {
  it('toma og:image o twitter:image, con comillas dobles o simples', async () => {
    const { imagenDePagina } = await import('../supabase/functions/_shared/rss.js');
    expect(imagenDePagina('<head><meta property="og:title" content="x"><meta property="og:image" content="https://imagenes.eleconomista.com.mx/files/og_thumbnail/a.jpg"></head>')).toBe('https://imagenes.eleconomista.com.mx/files/og_thumbnail/a.jpg');
    expect(imagenDePagina("<meta content='https://medio.mx/t.png' name='twitter:image'>")).toBe('https://medio.mx/t.png');
    expect(imagenDePagina('<meta property="og:image" content="http://medio.mx/a.jpg">')).toBeNull();
    expect(imagenDePagina('<html>sin meta</html>')).toBeNull();
  });
});
