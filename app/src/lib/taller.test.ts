// Taller con trabajos sin plan (#403, D09). Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { cargarTaller, resumenTaller, type TrabajoTaller } from './taller'
import { clienteFalso } from '../pruebas/clienteFalso'
import { tablasTaller } from '../pruebas/tallerFicticio'

const fila = (id: number, trabajo_id: number, situacion: string, cantidad = 1) =>
  ({ id, trabajo_id, equipo_id: null, cantidad, situacion, actualizado_por: null, anulado: false, equipos: null })

/** Las de siempre más dos trabajos de taller sin plan: el 66 con equipos por terminar y el 67 con todo terminado. */
function conSinPlan() {
  const t = tablasTaller()
  t.trabajo_equipos.push(fila(21, 66, 'EN_TALLER', 2), fila(22, 67, 'TERMINADO'))
  t.v_trabajos_progreso.push(
    { trabajo_id: 66, plan_id: null, estado: 'ABIERTO', nivel_detalle: 'CANTIDAD' },
    { trabajo_id: 67, plan_id: null, estado: 'ABIERTO', nivel_detalle: 'CANTIDAD' })
  t.trabajos.push({ id: 66, donde_se_hace: 'TALLER' }, { id: 67, donde_se_hace: 'TALLER' })
  return t
}

/** Cliente falso que apunta qué se pide a `planes`. */
function espiando(tablas: Record<string, unknown[]>) {
  const f = clienteFalso({ tablas })
  const pedidos: unknown[][] = []
  const original = f.cliente.from.bind(f.cliente)
  ;(f.cliente as unknown as { from: unknown }).from = (tabla: string) => {
    const q = original(tabla) as unknown as { in: (c: string, v: unknown[]) => unknown }
    if (tabla !== 'planes') return q
    const en = q.in.bind(q)
    q.in = (c: string, v: unknown[]) => { pedidos.push(v); return en(c, v) }
    return q
  }
  return { cliente: f.cliente, pedidos }
}

describe('cargarTaller · trabajos sin plan', () => {
  it('con plan, lo de siempre (sin regresión): mismos trabajos, mismo orden, cliente y centro', async () => {
    const t = await cargarTaller(clienteFalso({ tablas: tablasTaller() }).cliente)
    expect(t.map((x) => [x.trabajo_id, x.plan_id, x.porHacer, x.terminados])).toEqual([
      [61, '9001-01-01', 2, 0], [62, '9001-02-01', 3, 2], [63, '9001-03-01', 0, 1],
    ])
    expect(t[1]).toMatchObject({ cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 02' })
  })

  it('un trabajo sin plan sale (no rompe ni desaparece), con sus equipos y sin plan, cliente ni centro inventados', async () => {
    const t = await cargarTaller(clienteFalso({ tablas: conSinPlan() }).cliente)
    const t66 = t.find((x) => x.trabajo_id === 66)!
    expect(t66).toMatchObject({ plan_id: null, cliente: '', centro: '', porHacer: 2, terminados: 0, nivel_detalle: 'CANTIDAD' })
    expect(t66.filas.map((f) => [f.id, f.cantidad, f.situacion])).toEqual([[21, 2, 'EN_TALLER']])
    expect(t.find((x) => x.trabajo_id === 67)).toMatchObject({ plan_id: null, porHacer: 0, terminados: 1 })
  })

  it('orden: lo que queda por hacer primero; dentro, por plan, y los que no tienen plan al final de su grupo', async () => {
    const t = await cargarTaller(clienteFalso({ tablas: conSinPlan() }).cliente)
    expect(t.map((x) => x.trabajo_id)).toEqual([61, 62, 66, 63, 67])
  })

  it('a `planes` solo se piden planes que existen: nunca un vacío', async () => {
    const { cliente, pedidos } = espiando(conSinPlan())
    await cargarTaller(cliente)
    expect(pedidos).toEqual([['9001-01-01', '9001-02-01', '9001-03-01']])
  })

  it('si ningún trabajo tiene plan, no se consulta `planes` y la lista sale igual', async () => {
    const t = conSinPlan()
    t.v_trabajos_progreso = t.v_trabajos_progreso.filter((p) => p.plan_id === null)
    const { cliente, pedidos } = espiando(t)
    const r = await cargarTaller(cliente)
    expect(r.map((x) => [x.trabajo_id, x.plan_id])).toEqual([[66, null], [67, null]])
    expect(pedidos).toEqual([])
  })

  it('un plan vacío (cadena vacía) se trata como sin plan', async () => {
    const t = conSinPlan()
    t.v_trabajos_progreso.find((p) => p.trabajo_id === 66)!.plan_id = ''
    const r = await cargarTaller(clienteFalso({ tablas: t }).cliente)
    expect(r.find((x) => x.trabajo_id === 66)!.plan_id).toBeNull()
  })
})

describe('resumenTaller · clientes y centros por identificador (P2-3)', () => {
  const t = (trabajo_id: number, extra: Partial<TrabajoTaller>): TrabajoTaller => ({ trabajo_id, plan_id: '9001-01-01', cliente_id: 1, centro_id: 10,
    cliente: 'Cliente ficticio 9001', centro: 'Centro ficticio 01', nivel_detalle: 'CANTIDAD', filas: [], porHacer: 0, terminados: 0, ...extra } as TrabajoTaller)

  it('dos clientes con el mismo nombre son dos; el mismo cliente con el nombre escrito distinto es uno', () => {
    const r = resumenTaller([
      t(1, { cliente_id: 1, centro_id: 10 }), t(2, { cliente_id: 2, centro_id: 20 }),                      // mismo nombre, otro cliente
      t(3, { cliente_id: 1, centro_id: 10, cliente: 'CLIENTE FICTICIO 9001 S.L.', centro: 'Centro 01' }),   // mismo cliente y centro, otro texto
    ])
    expect([r.clientes, r.centros, r.trabajos]).toEqual([2, 2, 3])
  })

  it('dos centros con el mismo nombre en clientes distintos, o en el mismo cliente, son dos', () => {
    const r = resumenTaller([t(1, { cliente_id: 1, centro_id: 10 }), t(2, { cliente_id: 1, centro_id: 11 }), t(3, { cliente_id: 2, centro_id: 20 })])
    expect([r.clientes, r.centros]).toEqual([2, 3])
  })

  it('un trabajo sin cliente ni centro (sin plan) no suma a clientes ni a centros, pero sí a trabajos y a equipos', () => {
    const fila = { id: 1, cantidad: 2, situacion: 'EN_TALLER' } as TrabajoTaller['filas'][number]
    const r = resumenTaller([t(1, {}), t(66, { plan_id: null, cliente_id: null, centro_id: null, cliente: '', centro: '', filas: [fila], porHacer: 2 })])
    expect(r).toMatchObject({ clientes: 1, centros: 1, trabajos: 2, enTaller: 2, porTerminar: 2 })
    expect(resumenTaller([t(66, { plan_id: null, cliente_id: null, centro_id: null, cliente: '', centro: '' })])).toMatchObject({ clientes: 0, centros: 0, trabajos: 1 })
  })

  it('cargarTaller trae los identificadores del plan; sin plan, vacíos', async () => {
    const r = await cargarTaller(clienteFalso({ tablas: conSinPlan() }).cliente)
    expect(r.find((x) => x.trabajo_id === 62)).toMatchObject({ cliente_id: 9001, centro_id: 2 })
    expect(r.find((x) => x.trabajo_id === 66)).toMatchObject({ cliente_id: null, centro_id: null })
    expect(resumenTaller(r)).toMatchObject({ clientes: 1, centros: 3, trabajos: 5 })     // los dos sin plan no suman cliente ni centro
  })
})

describe('cargarTaller · equipos dados de baja sin reparar (auditoría I04)', () => {
  it('no salen ni cuentan; si eran los únicos, el trabajo sale del taller', async () => {
    const t = tablasTaller()
    const de61 = (t.trabajo_equipos as { trabajo_id: number; baja_sin_reparar_en?: string }[]).filter((f) => f.trabajo_id === 61)
    de61.forEach((f) => { f.baja_sin_reparar_en = '2026-12-30T10:00:00Z' })
    t.trabajo_equipos.push({ ...fila(31, 62, 'EN_TALLER'), baja_sin_reparar_en: '2026-12-30T10:00:00Z' } as never)
    const r = await cargarTaller(clienteFalso({ tablas: t }).cliente)
    expect(r.map((x) => [x.trabajo_id, x.porHacer])).toEqual([[62, 3], [63, 0]])
    expect(r[0].filas.map((f) => f.id)).not.toContain(31)
  })
})
