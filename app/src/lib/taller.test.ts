// Taller con trabajos sin plan (#403, D09). Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { cargarTaller } from './taller'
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
