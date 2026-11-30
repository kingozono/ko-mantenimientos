import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { aplazar, cargarLlamadas, marcar } from './llamadas'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { T1, tablasLlamadas } from '../pruebas/llamadasFicticias'

function bd(fallarEnUpdateDe?: number) {
  const tablas = tablasLlamadas() as Record<string, Record<string, unknown>[]>
  let fallar = fallarEnUpdateDe
  const cliente = {
    from: (t: string) => {
      const q = consultaFalsa(tablas[t] ?? [])
      const eq = q.eq.bind(q)
      const update = q.update.bind(q)
      let esUpdate = false
      q.update = ((v: Record<string, unknown>) => { esUpdate = true; return update(v) }) as typeof q.update
      q.eq = ((c: string, v: unknown) => {
        if (esUpdate && t === 'paradas' && c === 'id' && v === fallar) { fallar = undefined; return consultaFalsa([], 'TypeError: Failed to fetch', 0) }
        return eq(c, v)
      }) as typeof q.eq
      return q
    },
  } as unknown as SupabaseClient
  return { tablas, cliente }
}

describe('llamadas', () => {
  it('carga las paradas del día, sin salidas anuladas, con el teléfono corregido', async () => {
    const { cliente } = bd()
    const s = await cargarLlamadas(cliente, '2026-12-03')
    expect(s.map((x) => x.id)).toEqual([1])
    expect(s[0].paradas.map((p) => p.id)).toEqual([11, 12, 13])
    expect(s[0].paradas[0].telefono).toBe('000 000 099')
  })

  it('marcar solo cambia esa parada', async () => {
    const { tablas, cliente } = bd()
    await marcar(cliente, 11, 'CONFIRMADA')
    await marcar(cliente, 12, 'SIN_RESPUESTA')
    expect(tablas.paradas.map((p) => p.confirmacion)).toEqual(['CONFIRMADA', 'SIN_RESPUESTA', 'PENDIENTE', 'PENDIENTE'])
  })

  it('aplazar a un día con salida del mismo técnico: parada nueva enlazada al final; las demás conservan su cita', async () => {
    const { tablas, cliente } = bd()
    const antes = JSON.stringify(tablas.paradas.filter((p) => p.id !== 12))
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[1]
    const r = await aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: '10:30', notas: 'Cerrado ese día' })
    expect(r.salida_id).toBe(2)
    const nueva = tablas.paradas.find((p) => p.id === r.parada_id)!
    expect(nueva).toMatchObject({ salida_id: 2, orden: 2, plan_id: '9001-02-01', trabajo_id: 7, accion: 'ENTREGA',
      cita_hora: '10:30', notas: 'Cerrado ese día', confirmacion: 'PENDIENTE', parada_origen_id: 12 })
    expect(tablas.paradas.find((p) => p.id === 12)!.confirmacion).toBe('APLAZADA')
    expect(JSON.stringify(tablas.paradas.filter((p) => p.id !== 12 && p.id !== r.parada_id))).toBe(antes)
  })

  it('aplazar a un día sin salida: crea una salida preparada del mismo técnico', async () => {
    const { tablas, cliente } = bd()
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    const r = await aplazar(cliente, original, T1, { fecha: '2026-12-05', cita_hora: null, notas: null })
    expect(tablas.salidas.find((s) => s.id === r.salida_id)).toMatchObject({ fecha: '2026-12-05', tecnico_id: T1, estado: 'PREPARADA' })
    expect(tablas.paradas.find((p) => p.id === r.parada_id)).toMatchObject({ orden: 1, parada_origen_id: 11 })
  })

  it('si falla al marcar la original como aplazada, el reintento no duplica la parada nueva', async () => {
    const { tablas, cliente } = bd(13)
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[2]
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })).rejects.toThrow()
    const r = await aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 13)).toHaveLength(1)
    expect(r.salida_id).toBe(2)
    expect(tablas.paradas.find((p) => p.id === 13)!.confirmacion).toBe('APLAZADA')
  })

  it('si el reintento pide otra fecha, hora o notas, la parada enlazada queda con lo pedido ahora', async () => {
    const { tablas, cliente } = bd(13)
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[2]
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: '10:00', notas: 'Primera' })).rejects.toThrow()
    const enlazada = () => tablas.paradas.filter((p) => p.parada_origen_id === 13)
    expect(enlazada()).toHaveLength(1)
    expect(enlazada()[0]).toMatchObject({ salida_id: 2, cita_hora: '10:00' })

    const r = await aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '12:00', notas: ' Segunda ' })
    expect(enlazada()).toHaveLength(1)
    const salida11 = tablas.salidas.find((s) => s.fecha === '2026-12-11')!
    expect(r).toEqual({ salida_id: salida11.id, parada_id: enlazada()[0].id })
    expect(enlazada()[0]).toMatchObject({ salida_id: salida11.id, orden: 1, cita_hora: '12:00', notas: 'Segunda' })
    expect(tablas.paradas.find((p) => p.id === 13)!.confirmacion).toBe('APLAZADA')
    const dia11 = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[2]
    expect(dia11.aplazada_a).toEqual({ fecha: '2026-12-11', salida_id: salida11.id })
    // Mismo día, otra hora: se actualiza sin moverla.
    await aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '13:30', notas: null })
    expect(enlazada()[0]).toMatchObject({ salida_id: salida11.id, orden: 1, cita_hora: '13:30', notas: null })
  })

  it('al cargar, la aplazada muestra a dónde fue y la nueva de dónde viene', async () => {
    const { cliente } = bd()
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    await aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })
    const dia3 = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    expect(dia3).toMatchObject({ confirmacion: 'APLAZADA', aplazada_a: { fecha: '2026-12-10', salida_id: 2 } })
    const dia10 = (await cargarLlamadas(cliente, '2026-12-10'))[0].paradas.find((p) => p.parada_origen_id === 11)!
    expect(dia10.viene_de).toBe('2026-12-03')
  })
})
