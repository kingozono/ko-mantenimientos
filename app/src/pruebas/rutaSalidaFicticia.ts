// Salida ficticia para la ruta con Google (#47): plan 9001, direcciones inventadas. Sin datos reales.
const centro = (id: number, nombre: string, direccion: string | null, cp = `0000${id}`) => ({
  id, nombre, direccion, codigo_postal: cp, poblacion: 'Municipio ficticio', provincia: 'Provincia ficticia',
  clientes: { nombre: 'Cliente ficticio 9001' },
})
export const parada = (id: number, orden: number, extra: Record<string, unknown> = {}) => ({
  id, salida_id: 7, orden, plan_id: `9001-0${id}-01`, trabajo_id: null, accion: 'RECOGIDA', cita_hora: null, confirmacion: 'PENDIENTE',
  notas: 'Nota interna ficticia', planes: { centros: centro(id, `Centro ficticio 0${id}`, `Calle Ficticia ${id}`) }, ...extra,
})

export function tablasRutaSalida(n = 3) {
  return {
    salidas: [{ id: 7, fecha: '2026-12-03', tecnico_id: null, estado: 'PREPARADA', notas: null }] as Record<string, unknown>[],
    paradas: Array.from({ length: n }, (_, i) => parada(i + 1, i + 1)) as Record<string, unknown>[],
    correcciones_centro: [] as Record<string, unknown>[],
  }
}
