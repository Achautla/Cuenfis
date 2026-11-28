// Funciones de la app que antes eran opcionales (meses sin intereses, cuadrar saldo, rendimientos, calendario,
// patrimonio, plan para salir de deudas, cierre de año, categoría automática e importar). Desde la entrega 4 están
// siempre activas, sin casillas. Se deja `moduloActivo` como punto único por si alguna vez se vuelve a necesitar
// apagar una; `estado.modulos` se conserva en los datos pero ya no se lee.

export const MODULOS = ['msi', 'cuadrar', 'rendimientos', 'calendario', 'patrimonio', 'salirDeudas', 'cierre', 'autocategoria', 'importar'];

/** Todas las funciones están activas. */
export const moduloActivo = () => true;
