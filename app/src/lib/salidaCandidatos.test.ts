// Pospuestos, trabajos de mantenimiento abiertos y aviso «sin trabajo abierto» (21/12). Datos ficticios 9001.
import { describe, expect, it } from 'vitest'
import { calcularPospuestos, calcularTrabajosAbiertos, leerPospuestos, leerTrabajosAbiertos, sinTrabajoAbierto, textoSinTrabajo, trabajoEnSalida } from './salidaCandidatos'
import { clienteFalso } from '../pruebas/clienteFalso'
import { moverA } from './salidas'

const parada = (id: number, salida_id: number, plan_id: string, extra: Record<string, unknown> = {}) =>
  ({ id, salida_id, plan_id, trabajo_id: null, accion: 'RECOGIDA' as const, notas: null, ...extra })

describe('calcularPospuestos', () => {
  const salidas = [
    { id: 1, fecha: '2026-12-01', estado: 'CERRADA' },
    { id: 2, fecha: '2026-12-02', estado: 'CERRADA' },
    { id: 3, fecha: '2026-12-03', estado: 'ANULADA' },
    { id: 4, fecha: '2026-12-01', estado: 'CERRADA' },
  ]
  it('sin parada posterior del plan: es pospuesta; con su trabajo solo si sigue abierto', () => {
    const a = [parada(10, 1, '9001-01-01', { trabajo_id: 12 }), parada(11, 1, '9001-02-01', { trabajo_id: 99, accion: 'ENTREGA', notas: 'nota' })]
    expect(calcularPospuestos(a, a, salidas, new Set([12]))).toEqual([
      { parada_id: 10, salida_id: 1, fecha: '2026-12-01', plan_id: '9001-01-01', trabajo_id: 12, accion: 'RECOGIDA', notas: null, origen: 10 },
      { parada_id: 11, salida_id: 1, fecha: '2026-12-01', plan_id: '9001-02-01', trabajo_id: null, accion: 'ENTREGA', notas: 'nota', origen: 11 },
    ])
  })
  it('una parada del plan en una salida posterior (no anulada) la quita; una anterior o anulada, no', () => {
    const a = [parada(10, 2, '9001-01-01')]
    expect(calcularPospuestos(a, [...a, parada(20, 1, '9001-01-01')], salidas, new Set())).toHaveLength(1)   // anterior
    expect(calcularPospuestos(a, [...a, parada(21, 3, '9001-01-01')], salidas, new Set())).toHaveLength(1)   // anulada
    expect(calcularPospuestos([parada(10, 1, '9001-01-01')], [parada(22, 2, '9001-01-01')], salidas, new Set())).toHaveLength(0)
    // El mismo día, una salida de número mayor es posterior.
    expect(calcularPospuestos([parada(10, 1, '9001-01-01')], [parada(23, 4, '9001-01-01')], salidas, new Set())).toHaveLength(0)
  })
  it('una parada posterior cancelada no cuenta como vuelta; una aplazada cancelada no es pospuesta', () => {
    const a = [parada(10, 1, '9001-01-01')]
    expect(calcularPospuestos(a, [...a, parada(22, 2, '9001-01-01', { cancelada_en: '2026-12-02T10:00:00Z' })], salidas, new Set())).toHaveLength(1)
    expect(calcularPospuestos([parada(10, 1, '9001-01-01', { cancelada_en: '2026-12-01T10:00:00Z' })], [], salidas, new Set())).toEqual([])
  })
  it('se enlaza a la aplazada salvo que ya tenga una parada enlazada (la base admite una por origen)', () => {
    const a = [parada(10, 2, '9001-01-01')]
    expect(calcularPospuestos(a, a, salidas, new Set())[0].origen).toBe(10)
    // Su visita nueva quedó en una salida anulada: sigue pospuesta, pero sin volver a enlazarla.
    const hija = parada(30, 3, '9001-01-01', { parada_origen_id: 10 })
    expect(calcularPospuestos(a, [...a, hija], salidas, new Set())[0].origen).toBeNull()
  })
  it('aplazada en una salida anulada: no cuenta', () => {
    expect(calcularPospuestos([parada(10, 3, '9001-01-01')], [], salidas, new Set())).toEqual([])
  })
})

describe('calcularTrabajosAbiertos', () => {
  const trabajos = [
    { id: 1, plan_id: '9001-01-01', donde_se_hace: 'TALLER' },
    { id: 2, plan_id: '9001-02-01', donde_se_hace: 'CENTRO' },
    { id: 3, plan_id: '9001-03-01', donde_se_hace: 'TALLER' },
    { id: 4, plan_id: '9001-04-01', donde_se_hace: 'TALLER' },
  ]
  const equipos = [
    { trabajo_id: 1, situacion: 'EN_CLIENTE', cantidad: 2 },
    { trabajo_id: 3, situacion: 'EN_TALLER', cantidad: 1 },
    { trabajo_id: 3, situacion: 'EN_CLIENTE', cantidad: 1, anulado: true },
  ]
  it('taller con equipos en el cliente o sin equipos: Recogida; centro: en el centro; taller sin nada en el cliente: fuera', () => {
    expect(calcularTrabajosAbiertos(trabajos, equipos, [], null).map((t) => [t.trabajo_id, t.accion])).toEqual([
      [1, 'RECOGIDA'], [2, 'MANTENIMIENTO_CENTRO'], [4, 'RECOGIDA'],
    ])
  })
  it('fuera si ya está en una salida pendiente (por trabajo o por su plan sin trabajo); la aplazada y la salida actual no cuentan', () => {
    const enSalidas = [
      { salida_id: 7, plan_id: '9001-01-01', trabajo_id: 1 },
      { salida_id: 7, plan_id: '9001-02-01', trabajo_id: null },
      { salida_id: 7, plan_id: '9001-04-01', trabajo_id: 4, confirmacion: 'APLAZADA' },
    ]
    expect(calcularTrabajosAbiertos(trabajos, equipos, enSalidas, null).map((t) => t.trabajo_id)).toEqual([4])
    expect(calcularTrabajosAbiertos(trabajos, equipos, enSalidas, 7).map((t) => t.trabajo_id)).toEqual([1, 2, 4])
  })
  it('una parada cancelada no cuenta: el trabajo vuelve a poder añadirse', () => {
    const enSalidas = [{ salida_id: 7, plan_id: '9001-01-01', trabajo_id: 1, cancelada_en: '2026-12-20T09:00:00Z' }]
    expect(calcularTrabajosAbiertos(trabajos, equipos, enSalidas, null).map((t) => t.trabajo_id)).toEqual([1, 2, 4])
  })
  it('trabajoEnSalida: por trabajo enlazado o por el plan en una parada sin trabajo', () => {
    const t = { trabajo_id: 1, plan_id: '9001-01-01' }
    expect(trabajoEnSalida(t, [{ plan_id: '9001-01-01', trabajo_id: 1 }])).toBe(true)
    expect(trabajoEnSalida(t, [{ plan_id: '9001-01-01', trabajo_id: null }])).toBe(true)
    expect(trabajoEnSalida(t, [{ plan_id: '9001-01-01', trabajo_id: 5 }])).toBe(false)
  })
})

describe('sinTrabajoAbierto', () => {
  const trabajos = [{ id: 1, plan_id: '9001-01-01', estado: 'ABIERTO' }, { id: 2, plan_id: '9001-02-01', estado: 'CERRADO' }]
  const p = (plan_id: string, trabajo_id: number | null, accion: 'RECOGIDA' | 'ENTREGA' | 'MANTENIMIENTO_CENTRO' = 'RECOGIDA', confirmacion?: string) =>
    ({ plan_id, trabajo_id, accion, confirmacion })
  it('recogida o entrega sin trabajo abierto en su plan, o con su trabajo cerrado: avisa', () => {
    expect(sinTrabajoAbierto(p('9001-01-01', null), trabajos)).toBe(false)
    expect(sinTrabajoAbierto(p('9001-02-01', null), trabajos)).toBe(true)
    expect(sinTrabajoAbierto(p('9001-02-01', 2, 'ENTREGA'), trabajos)).toBe(true)
    expect(sinTrabajoAbierto(p('9001-03-01', null), trabajos)).toBe(true)
  })
  it('sin datos, aplazada o acción que no se registra contra un trabajo: no avisa', () => {
    expect(sinTrabajoAbierto(p('9001-03-01', null), null)).toBe(false)
    expect(sinTrabajoAbierto(p('9001-03-01', null, 'RECOGIDA', 'APLAZADA'), trabajos)).toBe(false)
    expect(sinTrabajoAbierto(p('9001-03-01', null, 'MANTENIMIENTO_CENTRO'), trabajos)).toBe(false)
  })
  it('texto', () => {
    expect(textoSinTrabajo('RECOGIDA')).toBe('Sin trabajo abierto: el técnico no podrá registrar la recogida')
    expect(textoSinTrabajo('ENTREGA')).toBe('Sin trabajo abierto: el técnico no podrá registrar la entrega')
  })
})

describe('moverA', () => {
  it('lleva un elemento a otra posición', () => {
    expect(moverA(['a', 'b', 'c', 'd'], 3, 0)).toEqual(['d', 'a', 'b', 'c'])
    expect(moverA(['a', 'b', 'c', 'd'], 0, 2)).toEqual(['b', 'c', 'a', 'd'])
    expect(moverA(['a', 'b'], 0, 5)).toEqual(['a', 'b'])
  })
})

describe('lecturas completas (más de una página de PostgREST, P1 de Codex)', () => {
  it('pospuestos: la visita posterior que queda más allá de las primeras 1.000 filas también cuenta', async () => {
    const paradas: Record<string, unknown>[] = [
      { id: 1, salida_id: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', notas: null, confirmacion: 'APLAZADA' },
      ...Array.from({ length: 1200 }, (_, i) => ({ id: 2 + i, salida_id: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', notas: null, confirmacion: 'PENDIENTE' })),
      { id: 5000, salida_id: 2, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA', notas: null, confirmacion: 'PENDIENTE' },
    ]
    const salidas = [{ id: 1, fecha: '2026-12-01', estado: 'CERRADA' }, { id: 2, fecha: '2026-12-10', estado: 'PREPARADA' }]
    const { cliente } = clienteFalso({ maxFilas: 1000, tablas: { paradas, salidas } })
    expect(await leerPospuestos(cliente)).toEqual([])
    const { cliente: c2 } = clienteFalso({ maxFilas: 1000, tablas: { paradas: paradas.slice(0, -1), salidas } })
    expect((await leerPospuestos(c2)).map((x) => x.parada_id)).toEqual([1])
  })
  it('trabajos abiertos: más de 150 trabajos (listas partidas) y más de 1.000 paradas en salidas pendientes', async () => {
    const trabajos = Array.from({ length: 400 }, (_, i) => ({ id: i + 1, plan_id: `9001-${String(i).padStart(4, '0')}`, tipo: 'MANTENIMIENTO', estado: 'ABIERTO', donde_se_hace: 'CENTRO' }))
    const paradas = Array.from({ length: 1100 }, (_, i) => ({ id: i + 1, salida_id: 1, plan_id: '9001-otro', trabajo_id: null, confirmacion: 'PENDIENTE' }))
    paradas.push({ id: 3000, salida_id: 1, plan_id: trabajos[399].plan_id, trabajo_id: 400 as never, confirmacion: 'PENDIENTE' })
    const { cliente } = clienteFalso({ maxFilas: 1000, tablas: { trabajos, paradas, salidas: [{ id: 1, estado: 'PREPARADA' }], trabajo_equipos: [] } })
    const r = await leerTrabajosAbiertos(cliente, null)
    expect(r).toHaveLength(399)
    expect(r.some((t) => t.trabajo_id === 400)).toBe(false)
  })
})
