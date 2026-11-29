// Motor único: a partir del estado (perfil, cuentas, movimientos, declaraciones) produce
// una sola "foto" que leen todas las pantallas. Así Inicio, Movimientos, Indicadores,
// Declaración y Reportes nunca se contradicen.
import { categoria, TIPOS_CUENTA, REGIMENES, ORIGENES_LIBRE } from '../data/catalogo.js';
import { desglosar } from './desglose.js';
import { params, r2, tasaResicoMensual, isrTarifa, umaAnual, estimarBrutoDesdeNeto } from './fiscal.js';
import { vigente, vigenteEnRango, regimenesEnRango } from './regimen.js';
import { partesDeOtros, fraccionPropia } from './compartidos.js';
import { monedaDe, esExtranjera, tipoDeMovimiento, montoEnDestino, tipoReferencia, valuar } from './monedas.js';

export const ym = (fecha) => fecha.slice(0, 7);
export function rangoMes(clave) {
  const [y, m] = clave.split('-').map(Number);
  const fin = new Date(Date.UTC(y, m, 0)).getUTCDate();
  return [`${clave}-01`, `${clave}-${String(fin).padStart(2, '0')}`];
}
function sigMes(clave) {
  let [y, m] = clave.split('-').map(Number);
  m += 1; if (m > 12) { m = 1; y += 1; }
  return `${y}-${String(m).padStart(2, '0')}`;
}
const suma = (xs, f) => r2(xs.reduce((s, x) => s + (f(x) || 0), 0));

/** Cuánto movió `m` en la cuenta `id`, en la moneda de esa cuenta (+ entra, − sale). */
export function enCuenta(m, id) {
  const propio = m.montoMoneda ?? m.monto;
  if (m.cuenta === id && m.tipo === 'entrada') return propio;
  if (m.cuenta === id && (m.tipo === 'salida' || m.tipo === 'transferencia')) return -propio;
  if (m.tipo === 'transferencia' && m.cuentaDestino === id) return m.enDestino ?? m.monto;
  return 0;
}
/** Pesos por unidad que de verdad se usaron en `m` para la cuenta `id` (en un cambio de divisas, el que te dio el banco). */
function tipoEfectivo(m, id) {
  if (m.tipo === 'transferencia' && m.cuentaDestino === id && m.enDestino > 0) return m.monto / m.enDestino;
  // Vender dólares a pesos: lo que te dieron en pesos entre los dólares que salieron
  if (m.tipo === 'transferencia' && m.cuenta === id && m.monedaDestino === 'MXN' && m.montoMoneda > 0 && m.enDestino > 0) return m.enDestino / m.montoMoneda;
  return m.tc ?? 1;
}

/**
 * @param {object} estado { perfil, cuentas, movimientos, declaraciones }
 * @param {string} hoy YYYY-MM-DD
 */
export function calcular(estado, hoy) {
  const perfil = estado.perfil ?? { regimenes: [] };
  const cuentas = estado.cuentas ?? [];
  const decls = estado.declaraciones ?? {};
  const avisos = [];

  // 1. Desglose de cada movimiento. Los de cuentas en otra moneda se pasan a pesos con su tipo de cambio:
  // desde aquí todo el cálculo (gastos, impuestos, reportes) es en pesos.
  const porId = new Map(cuentas.map((c) => [c.id, c]));
  const movs = (estado.movimientos ?? [])
    .map((m) => {
      const monto = Number(m.monto) || 0;
      const c = porId.get(m.cuenta);
      const x = { ...m, monto };
      if (esExtranjera(c)) {
        x.moneda = monedaDe(c); x.montoMoneda = monto; x.tc = tipoDeMovimiento(m, c);
        x.monto = r2(monto * x.tc);
      }
      if (m.tipo === 'transferencia') {
        const dest = porId.get(m.cuentaDestino);
        x.enDestino = montoEnDestino({ ...m, monto }, c, dest);
        if (monedaDe(c) !== monedaDe(dest)) x.monedaDestino = monedaDe(dest);
      }
      return { ...x, d: desglosar(x, perfil) };
    })
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || String(a.id).localeCompare(String(b.id)));

  // 1b. Sueldo sin recibo cobrado por quincena o semana: el ISR se estima con lo de todo el mes.
  // Estimar cada depósito con la tarifa mensual daría un ISR más bajo y una anual "a cargo" falsa.
  const sueldoEst = {};
  for (const m of movs) if (m.d.regimen === 'sueldos' && m.d.estimado && m.d.fiscal) (sueldoEst[ym(m.fecha)] ??= []).push(m);
  for (const [k, ms] of Object.entries(sueldoEst)) {
    if (ms.length < 2) continue;
    const neto = suma(ms, (m) => m.monto);
    const bruto = estimarBrutoDesdeNeto(neto, params(+k.slice(0, 4)));
    for (const m of ms) {
      const b = r2(bruto * m.monto / neto);
      m.d = { ...m.d, subtotal: b, bruto: b, isrRet: r2(b - m.monto) };
    }
  }

  // 2. Meses RESICO: ISR e IVA (pagos mensuales definitivos)
  const meses = {};
  const fechasRes = (perfil.regimenes ?? []).filter((r) => r.reg === 'resico').map((r) => r.desde);
  const inicio = [...fechasRes, ...movs.map((m) => m.fecha)].sort()[0];
  const ultimo = [hoy, ...movs.map((m) => m.fecha)].sort().at(-1);
  let favorIva = 0;
  if (inicio) {
    for (let k = ym(inicio); k <= ym(ultimo); k = sigMes(k)) {
      const [a, b] = rangoMes(k);
      const activo = vigenteEnRango(perfil, 'resico', a, b);
      const delMes = movs.filter((m) => m.fecha >= a && m.fecha <= b);
      const cobros = delMes.filter((m) => m.d.fiscal && m.d.regimen === 'resico');
      const p = params(+k.slice(0, 4));
      const total = suma(cobros, (m) => m.d.subtotal);
      const tasa = tasaResicoMensual(total, p);
      const isrDet = r2(total * tasa);
      const isrRet = suma(cobros, (m) => m.d.isrRet);
      const isrCargo = r2(Math.max(0, isrDet - isrRet));
      const porTasa = (t) => suma(cobros.filter((m) => r2(m.d.iva / (m.d.subtotal || 1)) === t), (m) => m.d.subtotal);
      const g16 = porTasa(0.16), g8 = porTasa(0.08);
      const g0 = r2(total - g16 - g8);
      const ivaTrasladado = suma(cobros, (m) => m.d.iva);
      const ivaRet = suma(cobros, (m) => m.d.ivaRet);
      // Entradas del mes que NO se suman a la declaración: "Otro ingreso" o cobros con fecha fuera del régimen
      const explicada = (m) => m.d.clase === 'libre' && m.origen && !['actividad', 'otro'].includes(m.origen) && ORIGENES_LIBRE[m.origen];
      const noSumadas = activo ? delMes.filter((m) => m.tipo === 'entrada' && !(m.d.fiscal && m.d.regimen === 'resico')
        && ((m.d.clase === 'libre' && !explicada(m)) || (m.d.clase === 'ingreso' && !m.d.fiscal))) : [];
      const gastosAct = delMes.filter((m) => m.tipo === 'salida' && m.d.clase === 'actividad');
      // Arts. 4 y 5 LIVA: con ingresos exentos, solo se acredita la parte del IVA que corresponde a lo gravado
      const exentos = suma(cobros.filter((m) => m.d.exento), (m) => m.d.subtotal);
      const proporcion = total > 0 ? r2((total - exentos) / total * 10000) / 10000 : 1;
      const ivaAcredTotal = activo ? suma(gastosAct, (m) => m.d.ivaAcreditable) : 0;
      const ivaAcred = r2(ivaAcredTotal * proporcion);
      const ivaNeto = r2(ivaTrasladado - ivaRet - ivaAcred);
      const favorAnterior = favorIva;
      let ivaCargo = 0, favorAplicado = 0;
      if (ivaNeto >= 0) { favorAplicado = Math.min(favorAnterior, ivaNeto); ivaCargo = r2(ivaNeto - favorAplicado); favorIva = r2(favorAnterior - favorAplicado); }
      else favorIva = r2(favorAnterior - ivaNeto);

      // Reparto del ISR del mes entre sus cobros, para el desglose de cada uno
      const extra = r2(Math.max(isrDet, isrRet) - isrRet);
      for (const m of cobros) {
        m.isrPend = total ? r2(extra * m.d.subtotal / total) : 0;
        m.tasaMes = tasa;
      }

      const dec = decls[k];
      const totalPagar = r2(isrCargo + ivaCargo);
      if ((dec?.estado === 'pagada' || dec?.estado === 'presentada') && Math.abs((dec.monto ?? 0) - totalPagar) > 1) {
        avisos.push({ nivel: 'alerta', mes: k, texto: `Cambiaste movimientos de ${k} después de marcar su declaración como ${dec.estado}. Tal vez debas presentar una complementaria.` });
      }
      if (activo || cobros.length) {
        meses[k] = { clave: k, activo, cobros: cobros.map((m) => m.id), total, tasa, isrDet, isrRet, isrCargo,
          isrFavor: r2(Math.max(0, isrRet - isrDet)), g16, g8, g0, ivaTrasladado, ivaRet, ivaAcred,
          ivaNeto, favorAnterior, favorAplicado, ivaCargo, favorSiguiente: favorIva, totalPagar,
          exentos, proporcionAcreditable: proporcion, ivaAcredNoProporcional: r2(ivaAcredTotal - ivaAcred),
          noSumadas: noSumadas.map((m) => m.id), noSumadasTotal: suma(noSumadas, (m) => m.monto),
          acredNo: gastosAct.filter((m) => !m.d.ivaAcreditable).map((m) => m.id),
          estado: dec?.estado ?? 'pendiente', declaracion: dec ?? null, cerrado: k < ym(hoy), futuro: k > ym(hoy) };
      }
    }
  }

  // 3. Qué es tuyo y qué es del SAT en cada movimiento
  for (const m of movs) {
    const d = m.d;
    m.isrPend ??= 0;
    if (m.tipo === 'entrada') {
      if (d.fiscal && d.regimen === 'resico') {
        m.ivaPend = r2(d.iva - d.ivaRet);
        m.delSat = r2(m.isrPend + m.ivaPend);
        m.retenido = r2(d.isrRet + d.ivaRet);
        m.propio = r2(d.subtotal - d.isrRet - m.isrPend);
      } else if (d.clase === 'ajuste') {
        m.ivaPend = 0; m.delSat = 0; m.retenido = 0; m.propio = 0; // un ajuste de saldo no es dinero tuyo nuevo
      } else {
        m.ivaPend = 0; m.delSat = 0; m.retenido = d.regimen === 'sueldos' ? d.isrRet : 0;
        // sueldo neto, otros ingresos, o régimen aún sin cálculo. Si es alguien pagándote su parte de un gasto
        // compartido, no es dinero tuyo nuevo: ese gasto ya solo contaba tu parte.
        m.propio = m.liquida ? 0 : m.monto;
      }
      m.gastoReal = 0;
    } else if (m.tipo === 'salida') {
      m.propio = 0; m.delSat = 0;
      // Gasto compartido: solo tu parte es gasto tuyo; lo demás te lo deben
      m.porCobrar = partesDeOtros(m);
      m.gastoReal = d.neutral ? 0 : r2((m.monto - d.ivaAcreditable) * fraccionPropia(m));
    } else { m.propio = 0; m.gastoReal = 0; m.delSat = 0; }
  }

  // 4. Saldos de cuentas
  // En una cuenta en otra moneda el saldo se lleva en esa moneda y se valúa en pesos con el tipo de cambio de hoy.
  const saldoCuentas = cuentas.map((c) => {
    const esDeuda = !(TIPOS_CUENTA[c.tipo]?.activo ?? true);
    let s = Number(c.saldoInicial) || 0;
    const sign = esDeuda ? -1 : 1; // en una tarjeta, una salida AUMENTA la deuda
    for (const m of movs) s += sign * enCuenta(m, c.id);
    if (!esExtranjera(c)) return { ...c, esDeuda, saldo: r2(s) };
    const tcHoy = tipoReferencia(c);
    const flujos = movs.map((m) => ({ m, cantidad: enCuenta(m, c.id) })).filter((f) => f.cantidad)
      .map(({ m, cantidad }) => ({ fecha: m.fecha, cantidad, tc: tipoEfectivo(m, c.id) }));
    return { ...c, esDeuda, moneda: monedaDe(c), saldoMoneda: r2(s), tipoCambioHoy: tcHoy, saldo: r2(s * tcHoy),
      cambio: esDeuda ? null : valuar(c.saldoInicial, Number(c.tipoCambio) || tcHoy, flujos, tcHoy, +hoy.slice(0, 4)) };
  });

  // 5. Balance: Tengo, Debo, Disponible real
  const mesesPend = Object.values(meses).filter((x) => !x.futuro);
  // De un mes pagado solo queda pendiente lo que subió después de pagarlo (complementaria)
  const faltante = (x, campo, total) => {
    if (x.estado !== 'pagada') return x[campo];
    const pagado = Number(x.declaracion?.[campo === 'isrCargo' ? 'isr' : 'iva']);
    if (Number.isFinite(pagado)) return Math.max(0, r2(x[campo] - pagado));
    const extra = Math.max(0, r2(x.totalPagar - (Number(x.declaracion?.monto) || 0)));
    return total ? r2(extra * x[campo] / total) : 0;
  };
  const bolsaIsr = suma(mesesPend, (x) => faltante(x, 'isrCargo', x.totalPagar));
  const bolsaIva = suma(mesesPend, (x) => faltante(x, 'ivaCargo', x.totalPagar));
  const tengo = suma(saldoCuentas.filter((c) => !c.esDeuda), (c) => c.saldo);
  const deudas = suma(saldoCuentas.filter((c) => c.esDeuda), (c) => c.saldo);
  const bolsa = r2(bolsaIsr + bolsaIva);
  // El IVA a favor no es dinero disponible: se recupera solo al acreditarlo o pedir devolución. Se muestra aparte.
  const debo = r2(deudas + bolsa);
  const balance = { tengo, deudas, bolsa, bolsaIsr, bolsaIva, favorIva, debo, disponible: r2(tengo - debo),
    inicial: r2(suma(cuentas.filter((c) => TIPOS_CUENTA[c.tipo]?.activo ?? true), (c) => +c.saldoInicial) - suma(cuentas.filter((c) => !(TIPOS_CUENTA[c.tipo]?.activo ?? true)), (c) => +c.saldoInicial)) };

  // 6. Validaciones generales
  for (const m of movs) for (const t of m.d.motivos) if (/no tenías|no estabas/.test(t)) avisos.push({ nivel: 'alerta', movId: m.id, texto: t });
  for (const c of saldoCuentas) if (!c.esDeuda && c.saldo < 0) avisos.push({ nivel: 'alerta', texto: `La cuenta ${c.nombre} quedó en negativo (${c.saldo}). Revisa si falta una entrada.` });
  const pendientesCfdi = movs.filter((m) => !m.cfdi && ((m.tipo === 'salida' && ['deduccion', 'actividad'].includes(m.d.clase)) || (m.tipo === 'entrada' && m.d.fiscal && m.d.regimen !== 'sueldos')));
  const anios = [...new Set(movs.map((m) => +m.fecha.slice(0, 4)))];
  for (const y of anios) {
    const delAnio = movs.filter((m) => m.fecha.startsWith(String(y)) && m.d.fiscal);
    if (!delAnio.some((m) => m.d.regimen === 'resico')) continue;
    // Art. 113-E LISR: el tope de 3.5 millones considera todos los ingresos del año (también sueldos)
    const res = suma(delAnio.filter((m) => m.d.regimen === 'resico' || m.d.regimen === 'sueldos'), (m) => (m.d.regimen === 'sueldos' ? m.d.bruto : m.d.subtotal));
    const lim = params(y).resico.limiteAnual;
    if (res > lim) avisos.push({ nivel: 'alerta', texto: `Tus ingresos de ${y} (RESICO más sueldos) pasan de $${lim.toLocaleString('es-MX')}. Debes salir de RESICO.` });
    else if (res > lim * 0.8) avisos.push({ nivel: 'info', texto: `Llevas el ${Math.round(res / lim * 100)}% del límite anual de RESICO en ${y} (cuentan también tus sueldos).` });
  }

  const foto = { hoy, perfil, movs, meses, cuentas: saldoCuentas, balance, avisos, pendientesCfdi, modulos: estado.modulos ?? {} };
  foto.periodo = (a, b) => periodo(foto, a, b);
  foto.anual = (y) => anual(foto, y);
  return foto;
}

/** Indicadores de un periodo (todas las pantallas usan esto). */
export function periodo(foto, a, b) {
  const ms = foto.movs.filter((m) => m.fecha >= a && m.fecha <= b);
  // Los ajustes de saldo (cuadrar con el banco) no son entradas ni salidas de dinero
  const entradas = suma(ms.filter((m) => m.tipo === 'entrada' && m.d.clase !== 'ajuste'), (m) => m.monto);
  const salidas = suma(ms.filter((m) => m.tipo === 'salida' && m.d.clase !== 'ajuste'), (m) => m.monto);
  const propios = suma(ms, (m) => m.propio);
  const gastos = suma(ms, (m) => m.gastoReal);
  const delSat = suma(ms, (m) => m.delSat);
  const retenido = suma(ms, (m) => m.retenido);
  const porCategoria = {};
  for (const m of ms) if (m.gastoReal) porCategoria[m.categoria] = r2((porCategoria[m.categoria] ?? 0) + m.gastoReal);
  const porMes = {};
  for (const m of ms) {
    const k = ym(m.fecha);
    porMes[k] ??= { propios: 0, gastos: 0 };
    porMes[k].propios = r2(porMes[k].propios + m.propio);
    porMes[k].gastos = r2(porMes[k].gastos + m.gastoReal);
  }
  const ahorro = r2(propios - gastos);
  const conCfdi = ms.filter((m) => m.tipo === 'salida' && m.gastoReal).length;
  return { movs: ms, entradas, salidas, propios, gastos, ahorro, delSat, retenido,
    tasaAhorro: propios > 0 ? ahorro / propios : 0, porCategoria, porMes,
    facturados: conCfdi ? ms.filter((m) => m.tipo === 'salida' && m.gastoReal && m.cfdi).length / conCfdi : null };
}

/** Colchón: disponible real ÷ promedio de gasto real de los últimos 3 meses cerrados o en curso. */
export function colchon(foto) {
  const k = ym(foto.hoy);
  const ks = [k];
  for (let i = 0; i < 2; i++) { const [y, m] = ks.at(-1).split('-').map(Number); const d = new Date(Date.UTC(y, m - 2, 1)); ks.push(d.toISOString().slice(0, 7)); }
  const conGasto = ks.map((c) => { const [a, b] = rangoMes(c); return periodo(foto, a, b).gastos; }).filter((g) => g > 0);
  if (!conGasto.length) return null;
  const prom = conGasto.reduce((s, g) => s + g, 0) / conGasto.length;
  return foto.balance.disponible / prom;
}

/** Declaración anual: ISR de sueldos (art. 152) con deducciones personales; RESICO informativo. */
export function anual(foto, y) {
  const p = params(y);
  const a = `${y}-01-01`, b = `${y}-12-31`;
  const ms = foto.movs.filter((m) => m.fecha >= a && m.fecha <= b);
  const regs = regimenesEnRango(foto.perfil, a, b);
  const sueldos = ms.filter((m) => m.d.fiscal && m.d.regimen === 'sueldos');
  const ingresosSueldos = suma(sueldos, (m) => m.d.bruto);
  const isrRetenido = suma(sueldos, (m) => m.d.isrRet);
  const estimado = sueldos.some((m) => m.d.estimado);

  const ded = ms.filter((m) => m.tipo === 'salida' && m.d.clase === 'deduccion');
  const ok = ded.filter((m) => m.d.deducible);
  const grupo = (ids) => suma(ok.filter((m) => ids.includes(m.categoria)), (m) => m.monto);
  const general = grupo(['salud', 'seguro_medico']);
  const afore = grupo(['afore']);
  const donativos = grupo(['donativos']);
  const colegiaturas = grupo(['colegiaturas']);
  // Estímulo de colegiaturas: tope anual por alumno según su nivel. Sin nivel se usa el de bachillerato (el más alto).
  const topes = p.deducciones.colegiaturas;
  const porAlumno = {};
  for (const m of ok.filter((x) => x.categoria === 'colegiaturas')) {
    const nivel = topes[m.nivel] ? m.nivel : null;
    const k = `${(m.alumno ?? '').trim().toLowerCase()}|${nivel ?? ''}`;
    porAlumno[k] ??= { alumno: (m.alumno ?? '').trim(), nivel, pagado: 0 };
    porAlumno[k].pagado = r2(porAlumno[k].pagado + m.monto);
  }
  const alumnos = Object.values(porAlumno).map((a) => {
    const tope = topes[a.nivel ?? 'bachillerato'];
    return { ...a, tope, aplicable: r2(Math.min(a.pagado, tope)) };
  });
  const colegiaturasAplicables = r2(alumnos.reduce((s, a) => s + a.aplicable, 0));
  const ingresos = ingresosSueldos; // ingresos que se acumulan en la anual que calculamos
  const limGeneral = r2(Math.min(umaAnual(p) * p.deducciones.umasAnuales, ingresos * p.deducciones.porcentajeIngresos));
  const limAfore = r2(Math.min(ingresos * p.deducciones.afore.porcentajeIngresos, umaAnual(p) * p.deducciones.afore.umasAnuales));
  const limDonativos = r2(ingresos * p.deducciones.donativos.porcentajeIngresos);
  const topeColegiatura = topes.bachillerato;
  const aplicables = {
    general: Math.min(general, limGeneral),
    afore: Math.min(afore, limAfore),
    donativos: Math.min(donativos, limDonativos),
    colegiaturas: colegiaturasAplicables,
  };
  const totalDeducible = r2(Object.values(aplicables).reduce((s, x) => s + x, 0));
  const base = r2(Math.max(0, ingresos - totalDeducible));
  const isrAnual = isrTarifa(base, p.tarifaAnual);
  const diferencia = r2(isrAnual - isrRetenido);

  // Mismo cálculo sin deducciones: cuánto te ahorran
  const isrSinDed = isrTarifa(ingresos, p.tarifaAnual);

  const mesesRes = Object.values(foto.meses).filter((x) => x.clave.startsWith(String(y)));

  // Otros ingresos explicados por el usuario: qué se informa o se declara en la anual (estimado)
  const libres = ms.filter((m) => m.tipo === 'entrada' && m.d.clase === 'libre');
  const deGrupo = (gs) => suma(libres.filter((m) => gs.includes(ORIGENES_LIBRE[m.origen]?.grupo)), (m) => m.monto);
  const inf = { prestamosDonativosPremios: 600_000, exentos: 500_000, umasDonativos: 3, ...(p.informativos ?? {}) };
  const art90 = deGrupo(['prestamos', 'donativos', 'premios']);
  const exentosInf = deGrupo(['exentos', 'donativos']);
  const regaloOtro = suma(libres.filter((m) => m.origen === 'regalo_otro'), (m) => m.monto);
  const topeRegalo = r2(umaAnual(p) * inf.umasDonativos);
  const otrosIngresos = {
    total: suma(libres, (m) => m.monto),
    sinExplicar: libres.filter((m) => !ORIGENES_LIBRE[m.origen] || m.origen === 'otro').length,
    comoActividad: libres.filter((m) => m.origen === 'actividad').length,
    art90, limiteArt90: inf.prestamosDonativosPremios, informarArt90: art90 > inf.prestamosDonativosPremios,
    exentos: exentosInf, limiteExentos: inf.exentos, informarExentos: exentosInf > inf.exentos,
    regaloOtro, topeRegalo, regaloGravado: r2(Math.max(0, regaloOtro - topeRegalo)),
    intereses: libres.some((m) => m.origen === 'intereses'),
  };
  const tieneSueldos = regs.includes('sueldos');
  const tieneResico = regs.includes('resico');
  const otros = regs.filter((r) => r !== 'sueldos');
  const obligado = tieneSueldos && (ingresosSueldos > p.obligacionAnualSueldos || otros.length > 0);

  return {
    anio: y, regs, tieneSueldos, tieneResico,
    sueldos: { ingresos: ingresosSueldos, isrRetenido, estimado, recibos: sueldos.length },
    deducciones: { lista: ded, deducibles: ok, general, afore, donativos, colegiaturas, alumnos,
      limGeneral, limAfore, limDonativos, topeColegiatura, aplicables, total: totalDeducible },
    base, isrAnual, isrSinDed, ahorroPorDeducciones: r2(isrSinDed - isrAnual), diferencia,
    aCargo: Math.max(0, diferencia), aFavor: Math.max(0, -diferencia), obligado,
    resico: { ingresos: suma(mesesRes, (x) => x.total), isrPagos: suma(mesesRes, (x) => x.isrDet), meses: mesesRes.length,
      limite: p.resico.limiteAnual },
    soloResico: tieneResico && !tieneSueldos && otros.every((r) => r === 'resico'),
    otrosIngresos,
    // Intereses registrados en el año (solo informativo por ahora: no cambia el ISR anual)
    intereses: (() => { const xs = libres.filter((m) => m.origen === 'intereses'); const dep = suma(xs, (m) => m.monto), ret = suma(xs, (m) => Number(m.isrRetenido) || 0);
      return { movimientos: xs.length, depositado: dep, retenido: ret, nominal: r2(dep + ret) }; })(),
    regimenesSinCalculo: regs.filter((r) => !REGIMENES[r]?.calculo),
  };
}

export { vigente };
