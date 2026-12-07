// Trabajos ficticios (cliente 9001) para la entrega (#31). Sin datos reales.
const plan = (n: number) => ({ id: `9001-0${n}-01`, centros: { nombre: `Centro ficticio 0${n}`, clientes: { nombre: 'Cliente ficticio 9001' } } })
const progreso = (id: number, n: number, nivel: string, alcance: number | null, p: {
  identificados?: number; sin?: number; terminados?: number; entregados?: number; estado?: string
} = {}) => {
  const terminados = p.terminados ?? 0
  const entregados = p.entregados ?? 0
  return {
    trabajo_id: id, plan_id: `9001-0${n}-01`, estado: p.estado ?? 'ABIERTO', nivel_detalle: nivel, alcance_vigente: alcance,
    identificados: p.identificados ?? 0, sin_identificar: p.sin ?? 0, terminados, entregados,
    pendientes_entrega: terminados - entregados, pendientes: Math.max((alcance ?? 0) - terminados, 0),
    completo: alcance != null && alcance > 0 && terminados >= alcance,
    fecha_ultimo_terminado: terminados > 0 ? '2026-12-04' : null,
  }
}
const fila = (id: number, trabajo: number, equipo: number | null, cantidad: number, situacion: string,
  modelo: string | null = null, serie: string | null = null) => ({
  id, trabajo_id: trabajo, equipo_id: equipo, cantidad, situacion, anulado: false,
  equipos: equipo == null ? null : { modelo, numero_serie: serie },
})

export function tablasEntrega() {
  return {
    v_trabajos_progreso: [
      // 71: tres identificados; dos terminados y uno aún en el taller.
      progreso(71, 1, 'IDENTIFICADOS', 3, { identificados: 3, terminados: 2 }),
      // 72: por cantidad, todo terminado (un bloque de 4).
      progreso(72, 2, 'CANTIDAD', 4, { sin: 4, terminados: 4 }),
      // 73: sin cantidad, terminado.
      progreso(73, 3, 'SIN_CANTIDAD', null, { identificados: 1, terminados: 1 }),
      // 74: ya entregado y con servicio realizado.
      progreso(74, 4, 'IDENTIFICADOS', 1, { identificados: 1, terminados: 1, entregados: 1 }),
    ] as Record<string, unknown>[],
    trabajo_equipos: [
      fila(1, 71, 901, 1, 'TERMINADO', 'Generador ficticio A', 'FIC-0001'),
      fila(2, 71, 902, 1, 'TERMINADO', 'Generador ficticio A', 'FIC-0002'),
      fila(3, 71, 903, 1, 'EN_TALLER', 'Generador ficticio A', 'FIC-0003'),
      fila(4, 72, null, 4, 'TERMINADO'),
      fila(5, 73, 904, 1, 'TERMINADO', 'Generador ficticio C', null),
      fila(6, 74, 905, 1, 'ENTREGADO', 'Generador ficticio D', 'FIC-0005'),
    ] as Record<string, unknown>[],
    servicios: [
      { id: 801, trabajo_id: 74, resultado: 'REALIZADO', anulado: false },
    ] as Record<string, unknown>[],
    planes: [1, 2, 3, 4].map(plan) as Record<string, unknown>[],
  }
}
