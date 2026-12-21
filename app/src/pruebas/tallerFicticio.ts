// Trabajos ficticios (cliente 9001) con equipos en el taller (#30). Sin datos reales.
export const YO = '00000000-0000-4000-8000-000000000001'       // el técnico de la sesión del cliente falso
const haceDias = (n: number) => new Date(Date.now() - n * 86400000).toISOString()
export const OTRO = '00000000-0000-4000-8000-000000000009'      // otro técnico ficticio

const fila = (id: number, trabajo_id: number, situacion: string, extra: Record<string, unknown> = {}) => ({
  id, trabajo_id, equipo_id: null, cantidad: 1, situacion, actualizado_por: YO, anulado: false, equipos: null, ...extra,
})
const equipo = (equipo_id: number, modelo: string, serie: string | null) => ({ equipo_id, equipos: { modelo, numero_serie: serie } })

export function tablasTaller() {
  return {
    trabajo_equipos: [
      fila(1, 61, 'EN_TALLER', equipo(901, 'Generador ficticio A', 'FIC-0001')),
      fila(2, 61, 'RECOGIDO', equipo(902, 'Generador ficticio A', 'FIC-0002')),
      fila(3, 62, 'EN_TALLER', { cantidad: 3 }),
      fila(4, 62, 'TERMINADO', { ...equipo(903, 'Generador ficticio B', null) }),
      fila(5, 62, 'TERMINADO', { ...equipo(904, 'Generador ficticio B', null), actualizado_por: OTRO }),
      fila(6, 63, 'TERMINADO', equipo(905, 'Generador ficticio C', 'FIC-0005')),
      fila(7, 61, 'EN_CLIENTE', equipo(906, 'Generador ficticio A', 'FIC-0006')),   // aún en el cliente: no
      fila(8, 61, 'EN_TALLER', { anulado: true }),                                  // anulada: no
      fila(9, 64, 'EN_TALLER', equipo(907, 'Generador ficticio D', null)),          // trabajo cerrado: no
      fila(10, 62, 'ENTREGADO', equipo(908, 'Generador ficticio B', null)),        // ya entregado: no
      fila(11, 65, 'TERMINADO', equipo(909, 'Matainsectos ficticio E', null)),     // trabajo en el centro: terminado allí, no
      fila(12, 65, 'EN_CLIENTE', equipo(910, 'Matainsectos ficticio E', null)),    // (en el cliente, tampoco; D-T2 = C: si
                                                                                    // viniera al taller sí saldría, ver Taller.test)
    ] as Record<string, unknown>[],
    v_trabajos_progreso: [
      { trabajo_id: 61, plan_id: '9001-01-01', estado: 'ABIERTO', nivel_detalle: 'IDENTIFICADOS' },
      { trabajo_id: 62, plan_id: '9001-02-01', estado: 'ABIERTO', nivel_detalle: 'MIXTO' },
      { trabajo_id: 63, plan_id: '9001-03-01', estado: 'ABIERTO', nivel_detalle: 'IDENTIFICADOS' },
      { trabajo_id: 64, plan_id: '9001-04-01', estado: 'CERRADO', nivel_detalle: 'IDENTIFICADOS' },
      { trabajo_id: 65, plan_id: '9001-05-01', estado: 'ABIERTO', nivel_detalle: 'IDENTIFICADOS' },
    ] as Record<string, unknown>[],
    trabajos: [
      // Encargo 2 · Taller PC: técnico y días abierto ficticios (61: 3 días, 62: 14 días, 63: 1 día, de otro técnico).
      ...[61, 62, 63, 64].map((id) => ({ id, donde_se_hace: 'TALLER', tipo: id === 63 ? 'REPARACION' : 'MANTENIMIENTO',
        tecnico_id: id === 63 ? OTRO : YO, abierto_en: haceDias(({ 61: 3, 62: 14, 63: 1, 64: 2 } as Record<number, number>)[id]) })),
      { id: 65, donde_se_hace: 'CENTRO', tipo: 'MANTENIMIENTO' },                                          // mantenimiento en el centro
    ] as Record<string, unknown>[],
    usuarios: [{ id: YO, nombre: 'Técnico ficticio' }, { id: OTRO, nombre: 'Técnico ficticio B' }] as Record<string, unknown>[],
    planes: [1, 2, 3, 4, 5].map((n) => ({ id: `9001-0${n}-01`,
      centros: { id: n, nombre: `Centro ficticio 0${n}`, clientes: { id: 9001, nombre: 'Cliente ficticio 9001' } } })) as Record<string, unknown>[],
  }
}
