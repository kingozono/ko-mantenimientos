// Trabajos ficticios (cliente 9001) con las cuatro formas de detalle, para la recogida (#29).
// Sin datos reales.
const plan = (n: number) => ({ id: `9001-0${n}-01`, centros: { nombre: `Centro ficticio 0${n}`, clientes: { nombre: 'Cliente ficticio 9001' } } })
const progreso = (id: number, n: number, nivel: string, alcance: number | null, identificados: number, sin: number, estado = 'ABIERTO') => ({
  trabajo_id: id, plan_id: `9001-0${n}-01`, estado, nivel_detalle: nivel, alcance_vigente: alcance,
  identificados, sin_identificar: sin,
})
const fila = (id: number, trabajo: number, equipo: number | null, cantidad: number, situacion = 'EN_CLIENTE',
  modelo: string | null = null, serie: string | null = null) => ({
  id, trabajo_id: trabajo, equipo_id: equipo, cantidad, situacion, anulado: false,
  equipos: equipo == null ? null : { modelo, numero_serie: serie },
})

export function tablasRecogida() {
  return {
    v_trabajos_progreso: [
      progreso(51, 1, 'IDENTIFICADOS', 2, 2, 0),
      progreso(52, 2, 'CANTIDAD', 3, 0, 3),
      progreso(53, 3, 'MIXTO', 3, 1, 2),
      progreso(54, 4, 'SIN_CANTIDAD', null, 0, 0),
      progreso(55, 5, 'CANTIDAD', 1, 0, 1),
    ] as Record<string, unknown>[],
    trabajo_equipos: [
      fila(1, 51, 901, 1, 'EN_CLIENTE', 'Generador ficticio A', 'FIC-0001'),
      fila(2, 51, 902, 1, 'EN_CLIENTE', 'Generador ficticio A', null),
      fila(3, 52, null, 3),
      fila(4, 53, 903, 1, 'EN_CLIENTE', 'Generador ficticio B', 'FIC-0003'),
      fila(5, 53, null, 2),
      fila(6, 55, null, 1, 'RECOGIDO'),
    ] as Record<string, unknown>[],
    planes: [1, 2, 3, 4, 5].map(plan) as Record<string, unknown>[],
  }
}
