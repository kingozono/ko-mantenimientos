// Salidas y paradas ficticias para las llamadas (cliente 9001). Sin datos reales.
export const T1 = '00000000-0000-4000-8000-0000000000a1'

const plan = (n: number, telefono: string | null = `000 000 00${n}`) => ({
  centros: { id: n, nombre: `Centro ficticio 0${n}`, telefono, contacto: 'Persona ficticia', clientes: { nombre: 'Cliente ficticio 9001' } },
})

export function tablasLlamadas() {
  return {
    usuarios: [{ id: T1, nombre: 'Técnico ficticio uno', rol: 'tecnico', activo: true }],
    salidas: [
      { id: 1, fecha: '2026-12-03', tecnico_id: T1, estado: 'CONFIRMADA', notas: null },
      { id: 2, fecha: '2026-12-10', tecnico_id: T1, estado: 'PREPARADA', notas: null },
      { id: 3, fecha: '2026-12-03', tecnico_id: T1, estado: 'ANULADA', notas: null },
    ] as Record<string, unknown>[],
    paradas: [
      { id: 11, salida_id: 1, orden: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE',
        cita_hora: '09:00:00', notas: null, parada_origen_id: null, planes: plan(1) },
      { id: 12, salida_id: 1, orden: 2, plan_id: '9001-02-01', trabajo_id: 7, accion: 'ENTREGA', confirmacion: 'PENDIENTE',
        cita_hora: '11:00:00', notas: null, parada_origen_id: null, planes: plan(2) },
      { id: 13, salida_id: 1, orden: 3, plan_id: '9001-03-01', trabajo_id: null, accion: 'MANTENIMIENTO_CENTRO', confirmacion: 'PENDIENTE',
        cita_hora: null, notas: null, parada_origen_id: null, planes: plan(3, null) },
      { id: 21, salida_id: 2, orden: 1, plan_id: '9001-04-01', trabajo_id: null, accion: 'RECOGIDA', confirmacion: 'PENDIENTE',
        cita_hora: null, notas: null, parada_origen_id: null, planes: plan(4) },
    ] as Record<string, unknown>[],
    correcciones_centro: [{ centro_id: 1, campo: 'telefono', valor: '000 000 099', estado: 'VIGENTE' }],
  }
}
