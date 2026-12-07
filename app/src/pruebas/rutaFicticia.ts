// Ruta ficticia del técnico (cliente 9001). Sin datos reales.
export const TECNICO = '00000000-0000-4000-8000-000000000001'

const centro = (id: number, extra: Record<string, unknown> = {}) => ({
  id, nombre: `Centro ficticio 0${id}`, direccion: `Calle Ficticia ${id}`, codigo_postal: `0000${id}`,
  poblacion: 'Municipio ficticio', provincia: 'Bizkaia', telefono: `000 000 00${id}`, contacto: 'Persona ficticia',
  clientes: { nombre: 'Cliente ficticio 9001' }, ...extra,
})

export function tablasRuta(fecha = '2026-12-02') {
  return {
    salidas: [
      { id: 5, fecha, tecnico_id: TECNICO, estado: 'CONFIRMADA', notas: null },
      { id: 6, fecha, tecnico_id: TECNICO, estado: 'ANULADA', notas: null },
      { id: 7, fecha: '2026-12-03', tecnico_id: TECNICO, estado: 'PREPARADA', notas: null },
      { id: 8, fecha, tecnico_id: 'otro-tecnico', estado: 'CONFIRMADA', notas: null },
    ],
    paradas: [
      { id: 52, salida_id: 5, orden: 2, plan_id: '9001-02-01', trabajo_id: 11, accion: 'ENTREGA', confirmacion: 'CONFIRMADA',
        cita_hora: '12:30:00', notas: 'Dejar en recepción', planes: { descripcion_equipos: '2 generadores', centros: centro(2) } },
      { id: 51, salida_id: 5, orden: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE',
        cita_hora: '09:00:00', notas: null, planes: { descripcion_equipos: null, centros: centro(1, { telefono: null }) } },
      { id: 53, salida_id: 5, orden: 3, plan_id: '9001-03-01', trabajo_id: null, accion: 'MANTENIMIENTO_CENTRO', confirmacion: 'APLAZADA',
        cita_hora: null, notas: null, planes: { descripcion_equipos: null, centros: centro(3) } },
      { id: 61, salida_id: 6, orden: 1, plan_id: '9001-04-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE',
        cita_hora: null, notas: null, planes: { descripcion_equipos: null, centros: centro(4) } },
    ],
    // Trabajos de los planes de la ruta (#236). La consulta real pasa por RLS; aquí solo se filtra por estado.
    trabajos: [
      { id: 11, plan_id: '9001-02-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO' },
      { id: 21, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'ABIERTO' },
      { id: 19, plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', estado: 'CERRADO' },
    ] as { id: number; plan_id: string; tipo: string; estado: string }[],
    correcciones_centro: [
      { centro_id: 1, campo: 'direccion', valor: 'Calle Corregida 1', estado: 'VIGENTE' },
      { centro_id: 1, campo: 'codigo_postal', valor: '99999', estado: 'SUSTITUIDA' },
    ],
  }
}
