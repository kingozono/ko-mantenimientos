// Datos ficticios para preparar salidas (cliente 9001). Sin datos reales.
export const T1 = '00000000-0000-4000-8000-0000000000a1'
export const T2 = '00000000-0000-4000-8000-0000000000a2'

const venc = (plan_id: string, centro_id: number, estado: string, prioridad: string | null, dias: number | null) => ({
  plan_id, centro_id, situacion: 'ACTIVO', reclama: false, vencimiento: null, dias, estado, prioridad, ultimo_servicio_vigente: null,
})

export function tablasSalida(opciones: { tecnicos?: number; salidas?: Record<string, unknown>[]; paradas?: Record<string, unknown>[] } = {}) {
  const tecnicos = [
    { id: T1, nombre: 'Técnico ficticio uno', rol: 'tecnico', activo: true },
    { id: T2, nombre: 'Técnico ficticio dos', rol: 'tecnico', activo: true },
    { id: 'baja', nombre: 'Técnico de baja', rol: 'tecnico', activo: false },
  ]
  return {
    usuarios: (opciones.tecnicos ?? 1) === 1 ? [tecnicos[0], tecnicos[2]] : tecnicos,
    v_vencimientos: [
      venc('9001-01-01', 1, 'VENCIDO', 'P1', -20),
      venc('9001-02-01', 2, 'PRÓXIMO', 'P2', 10),
      venc('9001-03-01', 3, 'AL DÍA', null, 200),
    ],
    centros: [1, 2, 3].map((id) => ({ id, nombre: `Centro ficticio 0${id}`, poblacion: 'Municipio ficticio', zona_codigo: null,
      clientes: { nombre: 'Cliente ficticio 9001' } })),
    zonas: [],
    planes: [
      { id: '9001-01-01', donde_se_hace: 'TALLER' },
      { id: '9001-02-01', donde_se_hace: 'CENTRO' },
      { id: '9001-03-01', donde_se_hace: 'TALLER' },
    ],
    v_trabajos_progreso: [
      { trabajo_id: 11, plan_id: '9001-03-01', estado: 'ABIERTO', pendientes_entrega: 2 },
      { trabajo_id: 12, plan_id: '9001-01-01', estado: 'ABIERTO', pendientes_entrega: 0 },
    ],
    trabajos: [{ id: 11, plan_id: '9001-03-01', estado: 'ABIERTO' }, { id: 12, plan_id: '9001-01-01', estado: 'ABIERTO' }],
    servicios: [] as Record<string, unknown>[],
    salidas: opciones.salidas ?? [],
    paradas: opciones.paradas ?? [],
  }
}
