// Entrega 4 del plan de módulos: categoría automática, leer XML de CFDI e importar CSV. Resultados a mano.
import { describe, it, expect } from 'vitest';
import { normalizar, aprendizaje, sugerirCategoria, sugerenciaDe } from '../src/core/autocategoria.js';
import { leerXmlCfdi, movimientoDeCfdi } from '../src/core/xml-cfdi.js';
import { leerCsv, leerFecha, leerMonto, detectarColumnas, propuestas } from '../src/core/importar.js';
import { problemaRespaldo, estadoVacio } from '../src/data/acciones.js';
import { moduloActivo } from '../src/core/modulos.js';

describe('Funciones siempre activas', () => {
  it('no hay casillas: todas están activas aunque los datos digan lo contrario', () => {
    for (const id of ['msi', 'rendimientos', 'calendario', 'cierre']) expect(moduloActivo({ modulos: { [id]: false } }, id)).toBe(true);
  });
});

describe('Categoría automática', () => {
  const movs = [
    { tipo: 'salida', categoria: 'comida', contraparte: 'OXXO Sucursal 123', fecha: '2026-01-02' },
    { tipo: 'salida', categoria: 'comida', contraparte: 'Oxxo sucursal', fecha: '2026-01-05' },
    { tipo: 'salida', categoria: 'transporte', contraparte: 'oxxo sucursal', fecha: '2026-01-06' },
    { tipo: 'salida', categoria: 'salud', nota: 'Farmacia Guadalajara', fecha: '2026-02-01' },
    { tipo: 'transferencia', contraparte: 'Oxxo', fecha: '2026-02-01' },
  ];
  it('normaliza acentos, signos y números sueltos', () => {
    expect(normalizar('  OXXO Sucursal #123 ')).toBe('oxxo sucursal');
    expect(normalizar('Café Ñandú, S.A.')).toBe('cafe nandu s a');
  });
  it('aprende la categoría más usada por texto', () => {
    const a = aprendizaje(movs);
    expect(a['salida|oxxo sucursal']).toBe('comida');
    expect(a['salida|farmacia guadalajara']).toBe('salud');
    expect(Object.keys(a).some((k) => k.startsWith('transferencia'))).toBe(false);
  });
  it('las reglas del usuario van primero; luego el historial, exacto o por las dos primeras palabras', () => {
    const aprendido = aprendizaje(movs);
    const reglas = [{ texto: 'oxxo', categoria: 'otro_gasto', tipo: 'salida' }];
    expect(sugerirCategoria({ tipo: 'salida', contraparte: 'OXXO SUCURSAL' }, { reglas, aprendido })).toEqual({ categoria: 'otro_gasto', origen: 'regla', texto: 'oxxo' });
    expect(sugerirCategoria({ tipo: 'salida', contraparte: 'OXXO SUCURSAL' }, { aprendido })?.categoria).toBe('comida');
    expect(sugerirCategoria({ tipo: 'salida', nota: 'Farmacia Guadalajara Centro' }, { aprendido })?.categoria).toBe('salud');
    expect(sugerirCategoria({ tipo: 'entrada', contraparte: 'Oxxo sucursal' }, { aprendido })).toBeNull();
    expect(sugerirCategoria({ tipo: 'salida', contraparte: 'Liverpool' }, { aprendido })).toBeNull();
  });
  it('una regla solo aplica a palabras completas', () => {
    expect(sugerirCategoria({ tipo: 'salida', contraparte: 'Superoxxon' }, { reglas: [{ texto: 'oxxo', categoria: 'comida' }] })).toBeNull();
  });
  it('con el estado completo', () => {
    const e = { movimientos: movs, reglasCategoria: [{ texto: 'Uber', categoria: 'transporte' }] };
    expect(sugerenciaDe(e, { tipo: 'salida', contraparte: 'UBER *TRIP' })?.categoria).toBe('transporte');
  });
  it('un respaldo con reglas dañadas se rechaza', () => {
    expect(problemaRespaldo({ ...estadoVacio(), perfil: {}, movimientos: [], reglasCategoria: [{ texto: 1 }] })).toMatch(/reglas/);
  });
});

const FACTURA = `<?xml version="1.0" encoding="UTF-8"?>
<cfdi:Comprobante xmlns:cfdi="http://www.sat.gob.mx/cfd/4" Version="4.0" Fecha="2026-03-14T10:22:05" SubTotal="1000.00" Moneda="MXN" Total="1160.00" TipoDeComprobante="I">
  <cfdi:Emisor Rfc="AAA010101AAA" Nombre="FARMACIAS DEL CENTRO" RegimenFiscal="601"/>
  <cfdi:Receptor Rfc="PEGJ800101AB1" Nombre="JUAN PEREZ" UsoCFDI="D01"/>
  <cfdi:Conceptos><cfdi:Concepto Importe="1000.00" Descripcion="Consulta"><cfdi:Impuestos><cfdi:Traslados>
    <cfdi:Traslado Base="1000.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="160.00"/>
  </cfdi:Traslados></cfdi:Impuestos></cfdi:Concepto></cfdi:Conceptos>
  <cfdi:Impuestos TotalImpuestosTrasladados="160.00"><cfdi:Traslados>
    <cfdi:Traslado Base="1000.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="160.00"/>
  </cfdi:Traslados></cfdi:Impuestos>
  <cfdi:Complemento><tfd:TimbreFiscalDigital xmlns:tfd="http://www.sat.gob.mx/TimbreFiscalDigital" Version="1.1" UUID="6c8a1f0e-1234-4abc-9def-0123456789ab"/></cfdi:Complemento>
</cfdi:Comprobante>`;

const EMITIDA = `<cfdi:Comprobante Version="4.0" Fecha="2026-04-02T09:00:00" SubTotal="10000.00" Moneda="MXN" Total="10308.33" TipoDeComprobante="I">
  <cfdi:Emisor Rfc="PEGJ800101AB1" Nombre="JUAN PEREZ"/><cfdi:Receptor Rfc="EMP010101AB1" Nombre="EMPRESA SA DE CV"/>
  <cfdi:Impuestos TotalImpuestosRetenidos="1191.67" TotalImpuestosTrasladados="1600.00">
    <cfdi:Retenciones><cfdi:Retencion Impuesto="001" Importe="125.00"/><cfdi:Retencion Impuesto="002" Importe="1066.67"/></cfdi:Retenciones>
    <cfdi:Traslados><cfdi:Traslado Base="10000.00" Impuesto="002" TipoFactor="Tasa" TasaOCuota="0.160000" Importe="1600.00"/></cfdi:Traslados>
  </cfdi:Impuestos>
  <cfdi:Complemento><tfd:TimbreFiscalDigital UUID="11111111-2222-3333-4444-555555555555"/></cfdi:Complemento>
</cfdi:Comprobante>`;

const NOMINA = `<cfdi:Comprobante Version="4.0" Fecha="2026-05-15T12:00:00" SubTotal="15000.00" Descuento="2100.00" Moneda="MXN" Total="12900.00" TipoDeComprobante="N">
  <cfdi:Emisor Rfc="EMP010101AB1" Nombre="PATRON SA"/><cfdi:Receptor Rfc="PEGJ800101AB1" Nombre="JUAN PEREZ"/>
  <cfdi:Complemento>
    <nomina12:Nomina Version="1.2" FechaPago="2026-05-15" TotalPercepciones="15000.00" TotalDeducciones="2100.00">
      <nomina12:Deducciones TotalOtrasDeducciones="400.00" TotalImpuestosRetenidos="1700.00">
        <nomina12:Deduccion TipoDeduccion="001" Importe="400.00"/><nomina12:Deduccion TipoDeduccion="002" Importe="1700.00"/>
      </nomina12:Deducciones>
    </nomina12:Nomina>
    <tfd:TimbreFiscalDigital UUID="aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee"/>
  </cfdi:Complemento>
</cfdi:Comprobante>`;

describe('Leer XML de CFDI', () => {
  it('factura recibida: total, IVA 16%, emisor y folio', () => {
    const c = leerXmlCfdi(FACTURA);
    expect([c.tipo, c.fecha, c.total, c.subtotal, c.iva.tasa, c.iva.importe, c.uuid]).toEqual(['I', '2026-03-14', 1160, 1000, 0.16, 160, '6C8A1F0E-1234-4ABC-9DEF-0123456789AB']);
    expect(c.emisor).toEqual({ rfc: 'AAA010101AAA', nombre: 'FARMACIAS DEL CENTRO' });
    const r = movimientoDeCfdi(c, 'pegj800101ab1');
    expect(r.rol).toBe('recibida');
    expect(r.campos).toMatchObject({ tipo: 'salida', monto: 1160, fecha: '2026-03-14', tasaIva: 0.16, cfdi: true, contraparte: 'FARMACIAS DEL CENTRO' });
  });
  it('factura emitida a una empresa: lo que llega es el total con retenciones restadas', () => {
    const c = leerXmlCfdi(EMITIDA);
    expect(c.retenciones).toEqual({ isr: 125, iva: 1066.67 });
    const r = movimientoDeCfdi(c, 'PEGJ800101AB1');
    expect(r.rol).toBe('emitida');
    expect(r.campos).toMatchObject({ tipo: 'entrada', monto: 10308.33, pagador: 'pm', contraparte: 'EMPRESA SA DE CV' });
  });
  it('recibo de nómina: neto, bruto e ISR retenido', () => {
    const r = movimientoDeCfdi(leerXmlCfdi(NOMINA), '');
    expect(r.rol).toBe('nomina');
    expect(r.campos).toMatchObject({ tipo: 'entrada', categoria: 'sueldo', fecha: '2026-05-15', monto: 12900, sueldoBruto: 15000, isrRetenidoNomina: 1700 });
  });
  it('rechaza lo que no puede registrar bien', () => {
    expect(movimientoDeCfdi(leerXmlCfdi('<hola/>')).ok).toBe(false);
    expect(movimientoDeCfdi(leerXmlCfdi(FACTURA), 'XYZ010101AAA').motivo).toMatch(/no es de tu RFC/);
    expect(movimientoDeCfdi(leerXmlCfdi(FACTURA.replace('TipoDeComprobante="I"', 'TipoDeComprobante="P"'))).motivo).toMatch(/complemento de pago/);
    expect(movimientoDeCfdi(leerXmlCfdi(FACTURA.replace('Moneda="MXN"', 'Moneda="USD"'))).motivo).toMatch(/USD/);
  });
  it('sin RFC en el perfil, una factura se toma como recibida', () => {
    expect(movimientoDeCfdi(leerXmlCfdi(FACTURA), '').rol).toBe('recibida');
  });
});

describe('Importar CSV', () => {
  it('separa con comillas y detecta el separador', () => {
    expect(leerCsv('a;b;c\n1;"x;y";3\n')).toEqual([['a', 'b', 'c'], ['1', 'x;y', '3']]);
    expect(leerCsv('﻿fecha,monto\r\n"01/02/2026","1,200.50"\r\n')).toEqual([['fecha', 'monto'], ['01/02/2026', '1,200.50']]);
  });
  it('fechas en los formatos de los bancos', () => {
    expect(['31/01/2026', '2026-01-31', '31-ENE-2026', '31 ene 26', '01/31/2026', '31/02/2026', 'hola'].map(leerFecha))
      .toEqual(['2026-01-31', '2026-01-31', '2026-01-31', '2026-01-31', '2026-01-31', null, null]);
  });
  it('montos con signo, paréntesis y separadores', () => {
    expect(['$1,234.56', '-1234.56', '(1,234.56)', '1.234,56', '500.00 CR', '', 'N/A'].map(leerMonto))
      .toEqual([1234.56, -1234.56, -1234.56, 1234.56, 500, null, null]);
  });
  const csv = leerCsv(`Fecha,Descripción,Cargo,Abono,Saldo
05/03/2026,OXXO SUCURSAL 44,"85.50",,1000
06/03/2026,DEPOSITO NOMINA,,"12,000.00",13000
xx,renglón roto,,,
07/03/2026,UBER TRIP,120.00,,12880`);
  it('detecta columnas por el encabezado', () => {
    expect(detectarColumnas(csv)).toMatchObject({ encabezado: true, fecha: 0, descripcion: 1, cargo: 2, abono: 3, monto: -1 });
  });
  it('propone movimientos, sugiere categoría y marca los ya registrados', () => {
    const estado = { reglasCategoria: [{ texto: 'uber', categoria: 'transporte' }], movimientos: [
      { id: 'ya', tipo: 'entrada', categoria: 'sueldo', fecha: '2026-03-07', monto: 12000, cuenta: 'deb' },
      { id: 'o', tipo: 'salida', categoria: 'comida', contraparte: 'Oxxo sucursal', fecha: '2026-01-01', monto: 10, cuenta: 'otra' }] };
    const { propuestas: ps, errores } = propuestas(csv, detectarColumnas(csv), { cuenta: 'deb', estado });
    expect(errores).toEqual([{ fila: 4, motivo: 'sin fecha válida' }]);
    expect(ps.map((p) => [p.tipo, p.fecha, p.monto, p.categoria, p.duplicado, p.incluir])).toEqual([
      ['salida', '2026-03-05', 85.5, 'comida', null, true],
      ['entrada', '2026-03-06', 12000, null, 'ya', false],
      ['salida', '2026-03-07', 120, 'transporte', null, true]]);
  });
  it('una sola columna de monto; en tarjeta de crédito los cargos vienen en positivo', () => {
    const f = leerCsv('2026-03-01,Amazon,499.00\n2026-03-02,Pago gracias,-1000.00\n');
    const m = detectarColumnas(f);
    expect(m).toMatchObject({ encabezado: false, fecha: 0, descripcion: 1, monto: 2 });
    expect(propuestas(f, m, { cuenta: 'tdc', invertir: true }).propuestas.map((p) => [p.tipo, p.monto])).toEqual([['salida', 499], ['entrada', 1000]]);
  });
});
