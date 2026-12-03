// Cifras y equipos ficticios (cliente 9001) para los paneles (#49 y #36). Sin datos reales.
export const PANEL = {
  p1: 3, p2: 5, p3: 1, p4: 0, vencidos: 4, proximos: 6, falta_fecha: 2, por_resolver: 1, reclaman: 2, planes_activos: 20,
  trabajos_abiertos: 7, mantenimientos_abiertos: 5, reparaciones_abiertas: 2, trabajos_sin_tecnico: 1,
  equipos_recogidos: 2, equipos_en_taller: 4, equipos_parciales: 1, equipos_por_entregar: 3,
  avisos_abiertos: 2, ficheros_sin_importar: 1, pedidos_afectados: 0, conflictos_abiertos: 1, centros_revisar: 3,
}

const base = {
  fila_id: null, cantidad: 1, terminado_en: null, entregado_en: null, trabajos_abiertos: 1, cliente_codigo: '9001',
  cliente: 'Cliente ficticio 9001', poblacion: 'Municipio ficticio', zona_codigo: '99.01', alcance_vigente: 3,
  trabajo_terminados: 1, trabajo_pendientes: 2, trabajo_pendientes_entrega: 1, vencimiento: '2026-12-20', dias_vencimiento: 19,
  estado_plan: 'PRÓXIMO', prioridad: 'P2', tecnico_id: '00000000-0000-4000-8000-000000000001', situacion_desde: '2026-11-28T09:00:00Z',
}
const e = (equipo_id: number, modelo: string, situacion: string, extra: Record<string, unknown> = {}) => ({
  ...base, equipo_id, modelo, numero_serie: `FIC-${equipo_id}`, situacion, dias_en_situacion: 3, trabajo_id: 81,
  trabajo_visible: true, trabajo_tipo: 'MANTENIMIENTO', donde_se_hace: 'TALLER', plan_id: '9001-01-01', centro_id: 1,
  centro_numero: '01', centro: 'Centro ficticio 01', ...extra,
})

export function tablasPaneles() {
  return {
    v_panel_oficina: [PANEL] as Record<string, unknown>[],
    v_conflictos_abiertos: [
      { id: 1, plan_id: '9001-02-01' }, { id: 2, plan_id: '9001-02-01' },
    ] as Record<string, unknown>[],
    v_equipos_situacion: [
      e(901, 'Generador ficticio A', 'EN_TALLER'),
      e(902, 'Generador ficticio A', 'TERMINADO'),
      e(903, 'Generador ficticio B', 'RECOGIDO', { trabajo_id: 82, trabajo_tipo: 'REPARACION', tecnico_id: null }),
      e(904, 'Generador ficticio C', 'TERMINADO', { donde_se_hace: 'CENTRO', plan_id: '9001-02-01', centro: 'Centro ficticio 02', centro_numero: '02' }),
      // De un trabajo que este perfil no puede ver: solo dónde está, sin trabajo.
      e(905, 'Generador ficticio D', 'EN_TALLER', { trabajo_id: null, trabajo_visible: false, trabajo_tipo: null, donde_se_hace: null,
        tecnico_id: null, alcance_vigente: null, trabajo_pendientes: null, trabajo_pendientes_entrega: null, situacion_desde: null,
        dias_en_situacion: null, plan_id: '9001-03-01', centro: 'Centro ficticio 03', centro_numero: '03' }),
      e(906, 'Generador ficticio E', 'EN_CLIENTE', { trabajo_id: null, trabajo_tipo: null, trabajos_abiertos: 0, plan_id: '9001-03-01',
        alcance_vigente: null, trabajo_pendientes: null, trabajo_pendientes_entrega: null, centro: 'Centro ficticio 03', centro_numero: '03' }),
      { ...e(0, '', 'EN_TALLER'), equipo_id: null, modelo: null, numero_serie: null, fila_id: 77, cantidad: 2 },
    ] as Record<string, unknown>[],
    // Trabajos abiertos: el 83 no tiene equipos (sin cantidad) y no sale en la vista de equipos.
    trabajos: [
      t(81, '9001-01-01', 'MANTENIMIENTO', '00000000-0000-4000-8000-000000000001', '2026-11-20T09:00:00Z'),
      t(82, '9001-01-01', 'REPARACION', null, '2026-11-25T09:00:00Z'),
      t(83, '9001-02-01', 'MANTENIMIENTO', null, '2026-11-28T09:00:00Z', 'CENTRO'),
      { ...t(84, '9001-03-01', 'MANTENIMIENTO', null, '2026-10-01T09:00:00Z'), estado: 'CERRADO' },
    ] as Record<string, unknown>[],
    v_trabajos_progreso: [
      { trabajo_id: 81, estado: 'ABIERTO', alcance_vigente: 3, pendientes: 2, pendientes_entrega: 1 },
      { trabajo_id: 82, estado: 'ABIERTO', alcance_vigente: 1, pendientes: 1, pendientes_entrega: 0 },
      { trabajo_id: 83, estado: 'ABIERTO', alcance_vigente: null, pendientes: 0, pendientes_entrega: 0 },
    ] as Record<string, unknown>[],
    usuarios: [{ id: '00000000-0000-4000-8000-000000000001', nombre: 'Técnico ficticio', rol: 'tecnico', activo: true }] as Record<string, unknown>[],
  }
}

function t(id: number, plan_id: string, tipo: string, tecnico_id: string | null, abierto_en: string, donde_se_hace = 'TALLER') {
  return { id, plan_id, tipo, estado: 'ABIERTO', donde_se_hace, tecnico_id, abierto_en,
    planes: { centros: { nombre: `Centro ficticio ${plan_id.slice(5, 7)}`, clientes: { nombre: 'Cliente ficticio 9001' } } } }
}
