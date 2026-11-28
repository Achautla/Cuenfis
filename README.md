# Cuenfis

Finanzas personales y fiscales para cualquier persona física en México. Registras **solo lo que entró o salió de tu cuenta** y Cuenfis separa el subtotal, el IVA y las retenciones, te dice qué es tuyo y qué es del SAT, y deja los números en el orden del portal del SAT (RESICO mensual ISR/IVA y anual de sueldos).

> Cálculos estimados con reglas fiscales 2026. No sustituyen la asesoría de un contador.

## Correr en tu computadora

```bash
npm install
npm run dev        # http://localhost:5173
npm test           # pruebas del motor y auditoría
npm run auditoria  # regenera docs/auditoria-fase1.md
npm run build      # versión para publicar (carpeta dist/), instalable como PWA
```

## Cómo está organizado

```
src/
  core/            Motor de cálculo puro (sin pantallas): una sola "foto" que leen todos los módulos
    params/2026.js   Parámetros del año: UMA, tabla RESICO, tarifas art. 96 y 152, subsidio, topes
    fiscal.js        Tarifas, tasas y subsidio
    regimen.js       Vigencia de regímenes y qué categorías ve cada usuario
    desglose.js      Lo recibido o pagado → subtotal, IVA, retenciones, IVA acreditable, deducible
    motor.js         Meses RESICO (ISR/IVA, saldo a favor), saldos, Tengo/Debo/Disponible real, anual
    simulador.js     "Si cobro X" y comparación RESICO / actividad empresarial / sueldo
    presupuestos.js  Límites por categoría con avisos al 80% y 100%
    deudas.js        Tarjetas (corte, pago para no generar intereses, mínimo, interés) y préstamos
    agenda.js        Recurrentes, metas con ahorro mensual necesario y cuentas por cobrar
    recordatorios.js Avisos según el régimen: declaraciones, tarjetas, recurrentes, facturas, anual, límite RESICO
    reporte.js       Datos del reporte para contador (PDF por impresión y Excel)
  data/            Catálogo, acciones puras, almacenamiento local, nube.js (Supabase) y sync.js (sincronización)
  ui/confirmar.js  Candado "¿Estás seguro?" para acciones importantes
  views/           Una pantalla por archivo (Inicio, Movimientos, Balance, Tarjetas y deudas, Recurrentes, Presupuestos, Metas, Indicadores, Declaración, Clientes y cobros, Simulador, Aprende, Ajustes)
  styles/          tokens, base, layout, componentes y un CSS por pantalla (styles/views)
public/            manifest, service worker e íconos (PWA)
supabase/          Migraciones (tablas con seguridad por usuario, RLS)
tests/             Escenarios de auditoría con resultados calculados a mano
```

## Reglas clave

- **Disponible real** = Tengo (efectivo, débito, ahorro, inversión) − Debo (tarjetas, préstamos y la bolsa SAT pendiente).
- **Lo tuyo** de un cobro RESICO = subtotal − ISR (retenido + por pagar). El IVA nunca es tuyo.
- **Gasto real** = lo pagado − IVA acreditable. Los pagos al SAT y las transferencias no son gasto.
- Cada movimiento usa el **régimen vigente en su fecha**: quien no tiene RESICO no ve nada de RESICO.
- RESICO: tasa del mes sobre todo lo cobrado sin IVA (art. 113-E); persona moral retiene 1.25% de ISR y 2/3 del IVA; el saldo a favor de IVA pasa al mes siguiente.
- Deducciones personales: CFDI y pago bancario; tope general = menor entre 5 UMA anuales y 15% de los ingresos.
- Gasto de la actividad pagado en efectivo por más de $2,000: su IVA no se acredita.
- Tarjeta: pago para no generar intereses = saldo al último corte − pagos desde el corte. Pago mínimo estimado = mayor entre 1.5% del saldo y 1.25% del límite (Banxico). El interés lleva IVA.
- Recurrentes: nunca se registran solos; cada ocurrencia se confirma (con el monto real) u omite.
- Recurrentes: semanal, quincenal, mensual, cada 2, 3 o 6 meses, anual o personalizado (cada N días, semanas o meses).
- Funciones (MSI, cuadrar saldo, rendimientos, calendario, patrimonio, salir de deudas, cierre de año, categoría automática, importar): siempre activas, sin casillas (decisión 2026-11-28). `estado.modulos` se conserva en los datos pero no se lee.
- Meses sin intereses (opcional): la compra completa es deuda, pero el pago para no generar intereses suma solo las mensualidades ya cobradas en cortes.
- Cuadrar saldo (opcional): registra un "Ajuste de saldo" por la diferencia con el banco; no es gasto, ingreso ni impuesto.
- Rendimientos (opcional): pestaña en Tarjetas y deudas para cuentas de débito, ahorro o inversión con tasa. Interés estimado = saldo que rinde (con tope) × tasa × días / 365; retención de ISR estimada con `intereses.retencionAnual` de la LIF del año (0.50% 2025, 0.90% 2026) sobre el capital. Los intereses se registran como Otro ingreso, origen "Intereses o rendimientos", con el ISR retenido opcional. En la anual solo informan (`anual.intereses`); la constancia de la institución es el dato final.
- Indicadores (CETES 28 días e inflación anual): la función `indicadores-banxico` los lee una vez al día de la API SIE de Banxico (secreto `BANXICO_TOKEN`) y los guarda en la tabla `indicadores`. Sin datos, nada depende de ellos.
- Calendario (opcional, `#/calendario`): reúne cortes y fechas límite de tarjetas, pagos de préstamos con día, declaración RESICO del mes anterior, anual en abril, recurrentes, plazos que vencen, cobros esperados y metas, más lo que entró y salió cada día. Se ve el mes actual y los anteriores.
- Patrimonio (opcional, en Balance): tengo − debo al cierre de cada mes con `saldoAl`. No incluye impuestos por pagar (solo se conocen al día de hoy).
- Plan para salir de deudas (opcional): presupuesto fijo = mínimos + extra; avalancha (mayor tasa) contra bola de nieve (menor saldo) contra solo mínimos. Interés de tarjeta con IVA; mínimo de tarjeta fijo al de hoy. Se guarda `estado.planDeudas.extra`.
- Cierre de año (opcional): falta para el tope de deducciones y de aportaciones al retiro, ISR que ahorraría, y movimientos sin CFDI. Aviso en noviembre y diciembre.
- Respaldo: sin sesión en la nube, aviso mensual para descargar el respaldo (`preferencias.respaldo.ultimo`); se apaga en Ajustes.
- Textos de ayuda con `{umaN}` se convierten en pesos con la UMA del año (`conUma` en fiscal.js); no se escriben montos de UMA a mano.
- Categoría automática (`core/autocategoria.js`): reglas del usuario (`estado.reglasCategoria`, en Ajustes) primero, luego lo ya registrado con el mismo comercio o nota. Solo sugiere; no pisa una categoría que el usuario eligió.
- XML de CFDI (`core/xml-cfdi.js`): factura recibida → salida; emitida (emisor = RFC del perfil) → entrada con el total; nómina → sueldo con bruto e ISR retenido. Notas de crédito, pagos, traslados y monedas distintas a MXN se rechazan con explicación.
- Importar CSV (`#/importar`, `core/importar.js`): detecta separador, columnas, fechas y montos; los ya registrados (misma cuenta, tipo, monto y fecha ±2 días) vienen sin palomita. Se guardan con `importado: true`.
- Lector propio (`src/lector/leer.js`, sin IA ni internet): fotos con ML Kit dentro del teléfono (plugin nativo `LectorTexto`, modelo latino incluido en el APK; en el navegador no hay lector de fotos) y PDF con pdf.js en el dispositivo (carga diferida). `core/ticket.js` entiende total, fecha, comercio, RFC, IVA y folio de un ticket, y los renglones de un estado de cuenta en PDF (cargo o abono según el saldo).
- Widgets y atajos de Android: "Mi dinero" (disponible real, gastos del mes, lo más próximo) y "Registro rápido" (solo botones), más atajos al mantener presionado el ícono (gasto, ingreso, ticket). El widget no calcula: `core/widget.js` arma el texto y `ui/widget.js` lo manda al plugin nativo `Widget` cuando cambian los datos. Con huella activa no se muestran cifras. Funcionan con el APK instalado a mano; no requieren Google Play.
- Datos en IndexedDB (`src/data/bd.js`): copia principal sin el límite de 5 MB; localStorage queda como copia rápida mientras quepa. Al abrir se usa la más nueva (marca `cuenfis:v1:en`). `src/arranque.js` espera a que carguen antes de pintar y sincronizar, para no subir nunca un estado vacío.
- Validar CFDI ante el SAT: función `validar-cfdi` (exige sesión; reenvía la consulta a ConsultaCFDIService, que no permite CORS). Los RFC y el total se guardan en `mov.cfdiDatos` al leer el XML o el QR; el resultado en `mov.satEstado`. Una factura cancelada solo avisa: no cambia cálculos.
- Bóveda fiscal (`#/boveda`, `src/core/boveda.js`): documentos de la anual por año en `estado.boveda` (solo datos, sin archivos). El archivo vive en IndexedDB `cuenfis-boveda` y, con sesión, en el bucket privado `acuses` como `<uid>/boveda-<id>.<ext>`. `pendientesAnio` arma la lista de lo que pide la anual (constancia fiscal, sueldos, intereses por cuenta, acuse de la anual).
- Migraciones: `src/data/migraciones.js` sube los datos viejos al esquema actual al abrirlos; `tests/regresion.test.js` falla si cambia cualquier cifra de los datos de ejemplo.
- Facturas emitidas: no cuentan para impuestos hasta registrar el cobro, que usa la categoría del régimen con actividad vigente en la fecha del cobro. "Clientes y cobros" solo aparece a quien tiene (o tuvo en el último año) un régimen con actividad.

## Datos

La app es **primero local**: todo funciona sin conexión y sin cuenta (localStorage, con respaldo JSON en Ajustes).
Con sesión iniciada (Supabase Auth, correo y contraseña):

- El estado completo se guarda en `public.espacios` como un documento con número de versión. Si otro dispositivo guardó
  una versión más nueva, no se sobrescribe: la app pregunta cuál conservar.
- Cada versión anterior queda en `public.espacios_historial` (últimas 30) y se puede restaurar desde *Cuenta y nube*.
- Los acuses del SAT van a un bucket privado `acuses`, en la carpeta del usuario.
- Todo con RLS: cada usuario solo puede leer y escribir lo suyo. Migraciones en `supabase/migrations`.

Variables en `.env` (ver `.env.example`): la URL del proyecto y la llave **publicable**. Nunca la service_role.
Para que los enlaces de confirmación y de recuperación de contraseña funcionen, agrega la URL donde publiques la app en
Supabase → Authentication → URL Configuration (Site URL y Redirect URLs).

Las tablas relacionales de la migración inicial (`movimientos`, `cuentas`…) quedan reservadas para reportes del lado
del servidor en una fase posterior; hoy la fuente de verdad es el documento sincronizado.

## Lanzamiento (Fase 5)

- **Legal**: `src/legal/textos.js` tiene el aviso de privacidad (LFPDPPP, DOF 20-03-2025) y los términos. Antes de publicar,
  completa los datos del responsable marcados con `[ ]` y pide revisión a un abogado. Al crear cuenta se registra el
  consentimiento expreso en `public.consentimientos` con la versión.
- **Derechos ARCO en la app**: descargar mis datos, borrar la copia en la nube y eliminar mi cuenta (`eliminar_mi_cuenta()`).
- **Seguridad**: Content-Security-Policy en el build (`vite.config.js`), RLS en todas las tablas, bucket privado.
- **Accesibilidad**: revisión WCAG 2 AA con axe en las 18 pantallas, sin hallazgos.
- **Publicación**: build con rutas relativas (`base: './'`), funciona en dominio propio, Vercel o GitHub Pages.

## Publicación (GitHub Pages)

El flujo `.github/workflows/publicar.yml` prueba, construye y publica la app en GitHub Pages cada vez que algo llega a `main`. Una sola vez: en el repositorio, Settings → Pages → Source: **GitHub Actions**. La dirección será `https://achautla.github.io/Cuenfis/`; agrégala en Supabase → Authentication → URL Configuration (Site URL y Redirect URLs).

## App Android (Capacitor)

La APK se compila sola en GitHub Actions (flujo **APK Android**) y queda descargable como artefacto `cuenfis-apk` en cada ejecución. Para compilarla en tu computadora necesitas Android Studio: `npm run android` y luego abre la carpeta `android/`.

Diferencias con la versión web: los archivos (respaldos, Excel, acuses) se guardan con el menú Compartir; el reporte PDF usa la impresión de Android ("Guardar como PDF"); los avisos se programan en el teléfono y llegan aunque la app esté cerrada; los enlaces de correo (confirmar cuenta, cambiar contraseña) abren la versión web.

Páginas públicas para la ficha de Google Play: `privacidad.html` (política de privacidad) y `eliminar-cuenta.html` (eliminación de cuenta), publicadas junto con la app web.
