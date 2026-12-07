// Trabajos ficticios (cliente 9001) con las cuatro formas de detalle, para la recogida (#29).
// Sin datos reales.
const plan = (n: number) => ({ id: `9001-0${n}-01`, centros: { nombre: `Centro ficticio 0${n}`, clientes: { nombre: 'Cliente ficticio 9001' } } })
const progreso = (id: number, n: number, nivel: string, alcance: number | null, identificados: number, sin: number, estado = 'ABIERTO',
  tipo = 'MANTENIMIENTO') => ({
  trabajo_id: id, plan_id: `9001-0${n}-01`, tipo, estado, nivel_detalle: nivel, alcance_vigente: alcance,
  identificados, sin_identificar: sin,
})
const fila = (id: number, trabajo: number, equipo: number | null, cantidad: number, situacion = 'EN_CLIENTE',
  modelo: string | null = null, serie: string | null = null,
  retirado: { id: number; modelo: string; serie: string } | null = null) => ({
  id, trabajo_id: trabajo, equipo_id: equipo, cantidad, situacion, anulado: false,
  equipos: equipo == null ? null : { modelo, numero_serie: serie },
  retirado_equipo_id: retirado?.id ?? null,
  retirado: retirado ? { modelo: retirado.modelo, numero_serie: retirado.serie } : null,
})

export function tablasRecogida() {
  return {
    v_trabajos_progreso: [
      progreso(51, 1, 'IDENTIFICADOS', 2, 2, 0),
      progreso(52, 2, 'CANTIDAD', 3, 0, 3),
      progreso(53, 3, 'MIXTO', 3, 1, 2),
      progreso(54, 4, 'SIN_CANTIDAD', null, 0, 0),
      progreso(55, 5, 'CANTIDAD', 1, 0, 1),
      progreso(56, 6, 'IDENTIFICADOS', 2, 2, 0),                       // mantenimiento: intercambio (#177)
      progreso(57, 7, 'IDENTIFICADOS', 1, 1, 0, 'ABIERTO', 'REPARACION'), // incidencia: sustitución (#177)
      progreso(58, 8, 'IDENTIFICADOS', 1, 1, 0),                       // intercambio ya hecho (#177)
    ] as Record<string, unknown>[],
    trabajo_equipos: [
      fila(1, 51, 901, 1, 'EN_CLIENTE', 'Generador ficticio A', 'FIC-0001'),
      fila(2, 51, 902, 1, 'EN_CLIENTE', 'Generador ficticio A', null),
      fila(3, 52, null, 3),
      fila(4, 53, 903, 1, 'EN_CLIENTE', 'Generador ficticio B', 'FIC-0003'),
      fila(5, 53, null, 2),
      fila(6, 55, null, 1, 'RECOGIDO'),
      fila(7, 56, 904, 1, 'EN_CLIENTE', 'Generador ficticio A', 'FIC-0004'),
      fila(8, 56, 905, 1, 'EN_CLIENTE', 'Generador ficticio A', 'FIC-0005'),
      fila(9, 57, 906, 1, 'EN_CLIENTE', 'Generador ficticio B', 'FIC-0006'),
      fila(10, 58, 908, 1, 'ENTREGADO', 'Generador ficticio A', 'FIC-0008', { id: 907, modelo: 'Generador ficticio A', serie: 'FIC-0007' }),
    ] as Record<string, unknown>[],
    planes: [1, 2, 3, 4, 5, 6, 7, 8].map(plan) as Record<string, unknown>[],
    // Dónde se hace cada trabajo (#238): todos en el taller salvo el 54.
    trabajos: [51, 52, 53, 54, 55, 56, 57, 58].map((id) => ({ id, donde_se_hace: id === 54 ? 'CENTRO' : 'TALLER' })) as Record<string, unknown>[],
  }
}
