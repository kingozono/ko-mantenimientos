// Datos ficticios (cliente 9001) para el Panel del PC: hoy es el 14/12/2026 en las pruebas. Sin datos reales.
import { tablasPaneles } from './panelesFicticios'
import { CENTROS, VISTA, ZONAS } from './vencimientosFicticios'

export const HOY_PANEL = '2026-12-14T11:30:00+01:00'
const T1 = '00000000-0000-4000-8000-0000000000a1'
const T2 = '00000000-0000-4000-8000-0000000000a2'

const par = (id: number, salida_id: number, orden: number, plan: string, accion: string, confirmacion: string, extra: Record<string, unknown> = {}) => ({
  id, salida_id, orden, plan_id: plan, trabajo_id: id * 10, accion, confirmacion, cita_hora: null, parada_origen_id: null, cancelada_en: null,
  planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } }, ...extra,
})
const trab = (id: number, tipo: string, tecnico_id: string | null, abierto_en: string, plan_id: string | null = '9001-01-01') => ({
  id, plan_id, tipo, estado: 'ABIERTO', donde_se_hace: 'TALLER', tecnico_id, abierto_en,
  planes: { centros: { nombre: 'Centro ficticio 01', clientes: { nombre: 'Cliente ficticio 9001' } } },
})

/** Las tablas de siempre del panel más salidas de hoy y mañana, avisos de presupuesto y trabajos antiguos. */
export function tablasPanelPc(): Record<string, Record<string, unknown>[]> {
  const t = tablasPaneles() as Record<string, Record<string, unknown>[]>
  return {
    ...t,
    v_vencimientos: VISTA as unknown as Record<string, unknown>[], centros: CENTROS, zonas: ZONAS,
    usuarios: [...t.usuarios, { id: T1, nombre: 'Técnico A ficticio', rol: 'tecnico', activo: true },
      { id: T2, nombre: 'Técnico B ficticio', rol: 'tecnico', activo: true }],
    salidas: [
      { id: 1, fecha: '2026-12-14', estado: 'EN_CURSO', tecnico_id: T1 },
      { id: 2, fecha: '2026-12-14', estado: 'CONFIRMADA', tecnico_id: T2 },
      { id: 3, fecha: '2026-12-15', estado: 'CONFIRMADA', tecnico_id: T1 },
      { id: 4, fecha: '2026-12-15', estado: 'ANULADA', tecnico_id: T2 },
      { id: 5, fecha: '2026-12-10', estado: 'CERRADA', tecnico_id: T1 },
    ],
    paradas: [
      par(1, 1, 1, '9001-01-01', 'ENTREGA', 'CONFIRMADA', { trabajo_id: 81 }),
      par(2, 1, 2, '9001-02-01', 'RECOGIDA', 'CONFIRMADA'),
      par(3, 1, 3, '9001-03-01', 'ENTREGA', 'PENDIENTE'),
      par(4, 2, 1, '9001-02-01', 'ENTREGA', 'APLAZADA'),                                     // aplazada: no cuenta
      par(5, 2, 2, '9001-03-01', 'MANTENIMIENTO_CENTRO', 'CONFIRMADA'),
      par(6, 3, 1, '9001-01-01', 'RECOGIDA', 'PENDIENTE'),
      par(7, 3, 2, '9001-02-01', 'MANTENIMIENTO_CENTRO', 'SIN_RESPUESTA'),
      par(8, 3, 3, '9001-03-01', 'ENTREGA', 'CONFIRMADA'),
      par(9, 3, 4, '9001-03-01', 'RECOGIDA', 'PENDIENTE', { cancelada_en: '2026-12-13T10:00:00+01:00' }),   // cancelada
      par(10, 4, 1, '9001-01-01', 'RECOGIDA', 'PENDIENTE'),                                  // salida anulada
      par(11, 5, 1, '9001-01-01', 'ENTREGA', 'CONFIRMADA', { trabajo_id: 82 }),             // salida pasada
    ],
    eventos: [],
    trabajos: [
      ...t.trabajos,
      trab(85, 'MANTENIMIENTO', T1, '2026-11-30T09:00:00Z'),
      trab(86, 'FAB', T2, '2026-11-20T09:00:00Z', null),
      trab(87, 'FAB', null, '2026-12-10T09:00:00Z', null),
      trab(88, 'PRE', null, '2026-12-11T09:00:00Z'),
    ],
    // Listo para entregar: el 81 (tiene entrega hoy) y el 82 (solo en una salida pasada: sin entrega asignada).
    v_trabajos_progreso: [
      { trabajo_id: 81, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', completo: true, terminados: 3, alcance_vigente: 3, pendientes: 0, pendientes_entrega: 3 },
      { trabajo_id: 82, plan_id: '9001-01-01', tipo: 'REPARACION', estado: 'ABIERTO', completo: true, terminados: 2, alcance_vigente: 2, pendientes: 0, pendientes_entrega: 2 },
      { trabajo_id: 83, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO', completo: false, terminados: 0, alcance_vigente: null, pendientes: 0, pendientes_entrega: 0 },
    ],
    v_avisos: [
      { id: 1, tipo: 'PRESUPUESTO', estado: 'ABIERTO', presupuesto_enviado_en: '2026-12-01', recibido_en: '2026-11-28T09:00:00Z' },
      { id: 2, tipo: 'PRESUPUESTO', estado: 'ABIERTO', presupuesto_enviado_en: '2026-12-02', recibido_en: '2026-11-29T09:00:00Z' },
      { id: 3, tipo: 'PRESUPUESTO', estado: 'ABIERTO', presupuesto_enviado_en: '2026-12-12', recibido_en: '2026-12-10T09:00:00Z' },   // reciente
      { id: 4, tipo: 'PRESUPUESTO', estado: 'ABIERTO', presupuesto_enviado_en: null, recibido_en: '2026-12-01T09:00:00Z' },             // sin enviar
      { id: 5, tipo: 'PRESUPUESTO', estado: 'CERRADO', presupuesto_enviado_en: '2026-11-01', recibido_en: '2026-10-28T09:00:00Z' },
      { id: 6, tipo: 'INCIDENCIA', estado: 'ABIERTO', presupuesto_enviado_en: null, recibido_en: '2026-12-01T09:00:00Z' },
    ],
  }
}
