// Lector propio: entender tickets y estados de cuenta en PDF a partir de su texto, sin IA.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import { leerTicket, filasDeEstadoPdf } from '../src/core/ticket.js';
import { renglones } from '../src/lector/leer.js';
import { propuestas, detectarColumnas } from '../src/core/importar.js';

const OXXO = `OXXO
CADENA COMERCIAL OXXO S.A. DE C.V.
RFC: CCO8605231N4
SUC. CENTRO 1234
FECHA: 14/03/2026 HORA: 18:22
COCA COLA 600ML    1   18.50
SABRITAS            1   21.00
SUBTOTAL               34.05
IVA 16%                 5.45
TOTAL                  $39.50
EFECTIVO               50.00
CAMBIO                 10.50
GRACIAS POR SU COMPRA`;

const SUPER = `Walmart Supercenter
NUEVA WAL MART DE MEXICO S DE RL DE CV
NWM9709244W4
TOTAL DE ARTICULOS 12
SUBTOTAL 1,034.48
IVA 165.52
TOTAL
1,200.00
TARJETA 1,200.00
31-ENE-2026 10:15
Folio fiscal: 6c8a1f0e-1234-4abc-9def-0123456789ab`;

describe('Leer un ticket', () => {
  it('toma el TOTAL, no el subtotal, el efectivo ni el cambio', () => {
    const t = leerTicket(OXXO, '2026-03-20');
    expect([t.monto, t.fecha, t.rfc, t.iva, t.comercio]).toEqual([39.5, '2026-03-14', 'CCO8605231N4', 5.45, 'OXXO']);
    expect(t.confianza).toEqual({ monto: true, fecha: true, comercio: true });
  });
  it('TOTAL con el monto en la línea siguiente, miles con coma, fecha con mes en letras y folio fiscal', () => {
    const t = leerTicket(SUPER, '2026-03-20');
    expect([t.monto, t.fecha, t.rfc, t.uuid, t.comercio]).toEqual([1200, '2026-01-31', 'NWM9709244W4', '6C8A1F0E-1234-4ABC-9DEF-0123456789AB', 'Walmart Supercenter']);
  });
  it('sin la palabra TOTAL usa el monto más alto y lo marca como dudoso', () => {
    const t = leerTicket('Taquería El Güero\n3 tacos 45.00\n2 refrescos 40.00\n85.00', '2026-03-20');
    expect([t.monto, t.confianza.monto, t.fecha]).toEqual([85, false, null]);
  });
  it('no acepta fechas futuras ni RFC genérico', () => {
    const t = leerTicket('Tienda\nRFC XAXX010101000\nVigencia 01/01/2030\nTOTAL 10.00', '2026-03-20');
    expect([t.fecha, t.rfc]).toEqual([null, null]);
  });
  it('texto vacío no truena', () => expect(leerTicket('').monto).toBeNull());
});

describe('Estado de cuenta en PDF', () => {
  it('lee el PDF, arma renglones y decide cargo o abono por el saldo', async () => {
    const pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs');
    const tarea = pdfjs.getDocument({ data: new Uint8Array(fs.readFileSync(new URL('./fixtures-estado.pdf', import.meta.url))), isEvalSupported: false, verbosity: 0 });
    const doc = await tarea.promise;
    const texto = renglones((await (await doc.getPage(1)).getTextContent()).items);
    await tarea.destroy();
    expect(texto.split('\n')[0]).toBe('BANCO EJEMPLO ESTADO DE CUENTA');
    const filas = filasDeEstadoPdf(texto, 2026);
    expect(filas).toEqual([
      ['2026-03-05', 'OXXO SUCURSAL 44', '-85.5'],
      ['2026-03-06', 'DEPOSITO NOMINA', '12000'],
      ['2026-03-07', 'UBER TRIP', '-120']]);
    // Pasan por la misma revisión que el CSV
    const todas = [['Fecha', 'Descripción', 'Monto'], ...filas];
    const ps = propuestas(todas, detectarColumnas(todas), { cuenta: 'deb' }).propuestas;
    expect(ps.map((p) => [p.tipo, p.monto])).toEqual([['salida', 85.5], ['entrada', 12000], ['salida', 120]]);
  });
  it('renglones: junta pedazos en la misma altura, de izquierda a derecha', () => {
    const items = [
      { str: '85.50', transform: [10, 0, 0, 10, 300, 700] },
      { str: '05/03 OXXO', transform: [10, 0, 0, 10, 40, 701] },
      { str: 'Encabezado', transform: [10, 0, 0, 10, 40, 750] },
      { str: '  ', transform: [10, 0, 0, 10, 90, 750] }];
    expect(renglones(items)).toBe('Encabezado\n05/03 OXXO 85.50');
  });
  it('fechas con año, sin año y con mes en letras', () => {
    expect(filasDeEstadoPdf('2026-02-10 PAGO TARJETA 500.00\n11 FEB COMPRA AMAZON 299.00\nTexto sin fecha 10.00', 2026)).toEqual([
      ['2026-02-10', 'PAGO TARJETA', '-500'], ['2026-02-11', 'COMPRA AMAZON', '-299']]);
  });
});
