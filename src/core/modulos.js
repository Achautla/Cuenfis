// Funciones opcionales: empiezan apagadas y cada quien las activa en Ajustes.
// Apagar una no borra nada: sus datos se quedan guardados y vuelven a usarse al activarla.

export const MODULOS = {
  msi: {
    nombre: 'Compras a meses sin intereses',
    texto: 'Al pagar con tarjeta de crédito puedes marcar la compra a meses. El pago para no generar intereses suma solo la mensualidad que toca.',
    ruta: 'deudas',
  },
  cuadrar: {
    nombre: 'Cuadrar saldo con el banco',
    texto: 'En Balance, escribe el saldo que te muestra tu banco y la app registra la diferencia como un ajuste, que no cuenta como gasto ni como ingreso.',
    ruta: 'balance',
  },
  rendimientos: {
    nombre: 'Rendimientos e inversiones',
    texto: 'En Tarjetas y deudas aparece la pestaña Rendimientos: cuánto te rinden tus cuentas, la retención de ISR estimada y el aviso de tus constancias de intereses para la anual.',
    ruta: 'deudas',
  },
};

/** ¿Está activa la función `id`? Acepta el estado o la foto (que lleva una copia de los módulos). */
export const moduloActivo = (fuente, id) => !!fuente?.modulos?.[id];
