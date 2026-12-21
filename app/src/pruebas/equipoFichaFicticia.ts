// Equipos en el PC y ficha del equipo con su historial (Encargo 2, 2.2-2.4): datos ficticios 9001, sin datos reales.
export const TEC = '00000000-0000-4000-8000-0000000000a1'
const base = { fila_id: null, cantidad: 1, terminado_en: null, entregado_en: null, trabajos_abiertos: 1, cliente_codigo: '9001',
  cliente: 'Cliente ficticio 9001', poblacion: 'Municipio ficticio', zona_codigo: '99.01', alcance_vigente: 3, trabajo_terminados: 1,
  trabajo_pendientes: 2, trabajo_pendientes_entrega: 1, vencimiento: '2027-06-20', dias_vencimiento: 180, estado_plan: 'AL DÍA', prioridad: 'P3',
  tecnico_id: TEC, situacion_desde: '2026-12-18T15:40:00Z', dias_en_situacion: 2, trabajo_visible: true, trabajo_tipo: 'MANTENIMIENTO',
  donde_se_hace: 'TALLER', plan_id: '9001-01-01', centro_id: 1, centro_numero: '01', centro: 'Centro ficticio 01' }
const e = (equipo_id: number | null, modelo: string | null, situacion: string, x: Record<string, unknown> = {}) =>
  ({ ...base, equipo_id, modelo, numero_serie: equipo_id ? `FIC-${equipo_id}` : null, situacion, trabajo_id: 13, ...x })
export const VISTA_EQUIPOS = [
  e(907, 'Generador ficticio F', 'RECOGIDO', { numero_serie: 'KO-00007' }),
  e(901, 'Generador ficticio A', 'EN_TALLER', { trabajo_id: 12, situacion_desde: '2026-12-15T09:00:00Z', dias_en_situacion: 5 }),
  e(902, 'Generador ficticio A', 'TERMINADO', { trabajo_id: 12, terminado_en: '2026-12-19' }),
  e(903, 'Generador ficticio B', 'RECOGIDO', { trabajo_id: 14, trabajo_tipo: 'REPARACION', plan_id: null, centro: 'Centro ficticio 02' }),
  e(null, null, 'EN_TALLER', { fila_id: 70, cantidad: 2, trabajo_id: 12 }),
  e(null, null, 'EN_TALLER', { fila_id: 71, cantidad: 3, trabajo_id: 12 }),
  e(null, null, 'RECOGIDO', { fila_id: 72, cantidad: 1, trabajo_id: 12 }),
  e(904, 'Generador ficticio C', 'EN_CLIENTE', { trabajo_id: null, trabajo_tipo: null, trabajos_abiertos: 0, situacion_desde: '2026-06-14T10:00:00Z', centro: 'Centro ficticio 03' }),
  e(905, 'Generador ficticio D', 'ENTREGADO', { trabajo_id: 11, entregado_en: '2026-12-10', terminado_en: '2026-12-05' }),
  e(906, 'Generador ficticio E', 'EN_TALLER', { trabajo_id: null, trabajo_visible: false, trabajo_tipo: null, plan_id: '9001-03-01' }),
]
const trabajo = (id: number, tipo: string, plan: string | null, estado = 'ABIERTO', abierto = '2026-12-01T09:00:00Z') =>
  ({ id, tipo, estado, plan_id: plan, donde_se_hace: 'TALLER', abierto_en: abierto, cerrado_en: estado === 'CERRADO' ? abierto : null })
export function tablasEquipoFicha(): Record<string, Record<string, unknown>[]> {
  return JSON.parse(JSON.stringify(TABLAS)) as Record<string, Record<string, unknown>[]>
}
const TABLAS = {
  v_equipos_situacion: VISTA_EQUIPOS,
  usuarios: [{ id: TEC, nombre: 'Técnico A ficticio', rol: 'tecnico', activo: true }],
  equipos: [
    { id: 907, modelo: 'Generador ficticio F', numero_serie: 'KO-00007', centro_id: 1, activo: true, creado_en: '2025-12-10T09:00:00Z', alta_desde: 'MIGRACION',
      centros: { numero: '01', nombre: 'Centro ficticio 01', poblacion: 'Municipio ficticio', clientes: { codigo_erp: '9001', nombre: 'Cliente ficticio 9001' } } },
    { id: 921, modelo: 'Generador ficticio S', numero_serie: 'KO-00021', centro_id: 1, activo: true, creado_en: '2025-12-10T09:00:00Z', alta_desde: 'MIGRACION', centros: null },
  ],
  trabajo_equipos: [
    { id: 501, trabajo_id: 2, equipo_id: 907, cantidad: 1, situacion: 'ENTREGADO', terminado_en: '2026-03-12', entregado_en: '2026-03-14', anulado: false, trabajos: trabajo(2, 'REPARACION', '9001-01-01', 'CERRADO', '2026-03-02T09:00:00Z') },
    { id: 502, trabajo_id: 4, equipo_id: 907, cantidad: 1, situacion: 'ENTREGADO', terminado_en: '2026-06-05', entregado_en: '2026-06-14', anulado: false, trabajos: trabajo(4, 'MANTENIMIENTO', '9001-01-01', 'CERRADO', '2026-06-01T09:00:00Z') },
    { id: 72, trabajo_id: 12, equipo_id: null, cantidad: 1, situacion: 'RECOGIDO', terminado_en: null, entregado_en: null, anulado: false, trabajos: trabajo(12, 'MANTENIMIENTO', '9001-01-01') },
    { id: 70, trabajo_id: 12, equipo_id: null, cantidad: 2, situacion: 'EN_TALLER', terminado_en: null, entregado_en: null, anulado: false, trabajos: trabajo(12, 'MANTENIMIENTO', '9001-01-01') },
    { id: 503, trabajo_id: 13, equipo_id: 907, cantidad: 1, situacion: 'RECOGIDO', terminado_en: null, entregado_en: null, anulado: false, trabajos: trabajo(13, 'MANTENIMIENTO', '9001-01-01', 'ABIERTO', '2026-12-15T09:00:00Z') },
  ],
  trabajos: [trabajo(2, 'REPARACION', '9001-01-01', 'CERRADO'), trabajo(4, 'MANTENIMIENTO', '9001-01-01', 'CERRADO'), trabajo(13, 'MANTENIMIENTO', '9001-01-01')],
  eventos: [
    { id: 1, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '13', datos: { fecha: '2026-12-19', filas: 1 }, autor: TEC, ocurrido_en: '2026-12-19T15:40:00Z', registrado_en: '2026-12-19T15:40:00Z' },
    { id: 2, tipo: 'trabajo_entregar', tabla: 'trabajos', registro_id: '1', datos: { trabajo_id: 4, fecha: '2026-06-14', filas: 1, ids: [502] }, autor: TEC, ocurrido_en: '2026-06-14T10:00:00Z', registrado_en: '2026-06-14T10:00:00Z' },
    { id: 3, tipo: 'trabajo_equipo_terminar', tabla: 'trabajo_equipos', registro_id: '502', datos: { trabajo_id: 4, fecha: '2026-06-05', cantidad: 1 }, autor: TEC, ocurrido_en: '2026-06-05T12:00:00Z', registrado_en: '2026-06-05T12:00:00Z' },
    { id: 4, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '4', datos: { fecha: '2026-06-05', filas: 1 }, autor: TEC, ocurrido_en: '2026-06-05T08:00:00Z', registrado_en: '2026-06-05T08:00:00Z' },
    { id: 5, tipo: 'trabajo_equipo_sustituir', tabla: 'trabajo_equipos', registro_id: '501', datos: { trabajo_id: 2, equipo_averiado_id: 907, equipo_dejado_id: 921 }, autor: TEC, ocurrido_en: '2026-03-02T10:00:00Z', registrado_en: '2026-03-02T10:00:00Z' },
    { id: 6, tipo: 'trabajo_recoger', tabla: 'trabajos', registro_id: '2', datos: { fecha: '2026-03-02', filas: 1 }, autor: TEC, ocurrido_en: '2026-03-02T10:05:00Z', registrado_en: '2026-03-02T10:05:00Z' },
    { id: 7, tipo: 'trabajo_abrir', tabla: 'trabajos', registro_id: '13', datos: {}, autor: null, ocurrido_en: '2026-12-15T09:00:00Z', registrado_en: '2026-12-15T09:00:00Z' },
  ],
  trabajo_tipos: [{ tipo_valor: 'MANTENIMIENTO', nombre: 'Mantenimiento' }, { tipo_valor: 'REPARACION', nombre: 'Reparación' }],
}

