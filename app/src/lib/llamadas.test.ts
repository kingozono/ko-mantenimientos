import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { YA_REAPLAZADA, aplazar, cargarLlamadas, marcar, yaExisteEnlazada } from './llamadas'
import { consultaFalsa } from '../pruebas/consultaFalsa'
import { T1, tablasLlamadas } from '../pruebas/llamadasFicticias'

type Opciones = {
  /** Falla (sin red) el primer update de paradas sobre este id. */
  fallarUpdateDe?: number
  /** Alta de una parada: «perder» = se guarda pero la respuesta no llega; «fallar» = no se guarda;
   *  una función = antes del alta pasa algo (p. ej. otra petición crea la visita) y responde con su error. */
  altaParada?: 'perder' | 'fallar' | ((tablas: Record<string, Record<string, unknown>[]>) => { code: string; message: string })
}

function bd(o: Opciones | number = {}) {
  const op: Opciones = typeof o === 'number' ? { fallarUpdateDe: o } : o
  const tablas = tablasLlamadas() as Record<string, Record<string, unknown>[]>
  let fallar = op.fallarUpdateDe
  let alta = op.altaParada
  const cliente = {
    from: (t: string) => {
      const q = consultaFalsa(tablas[t] ?? [])
      const eq = q.eq.bind(q)
      const update = q.update.bind(q)
      const insert = q.insert.bind(q)
      let esUpdate = false
      q.update = ((v: Record<string, unknown>) => { esUpdate = true; return update(v) }) as typeof q.update
      q.eq = ((c: string, v: unknown) => {
        if (esUpdate && t === 'paradas' && c === 'id' && v === fallar) { fallar = undefined; return consultaFalsa([], 'TypeError: Failed to fetch', 0) }
        return eq(c, v)
      }) as typeof q.eq
      q.insert = ((v: Record<string, unknown>) => {
        if (t === 'paradas' && alta) {
          const modo = alta; alta = undefined
          if (typeof modo === 'function') {
            const error = modo(tablas)
            const r = { data: null, error, status: 409 }
            const choque = { select: () => choque, single: () => choque,
              then: <T,>(ok: (x: unknown) => T, mal?: (e: unknown) => T) => Promise.resolve(r).then(ok, mal) }
            return choque
          }
          const sinRed = consultaFalsa([], 'TypeError: Failed to fetch', 0)
          if (modo === 'fallar') return sinRed
          // Se guarda de verdad, pero la respuesta no llega.
          const perdida = { select: () => perdida, single: () => perdida,
            then: <T,>(ok: (r: unknown) => T, mal?: (e: unknown) => T) => insert(v).then(() => sinRed.then(ok, mal)) }
          return perdida
        }
        return insert(v)
      }) as typeof q.insert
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
    // El alta se guarda pero la respuesta se pierde: la original queda aplazada con su parada enlazada.
    const { tablas, cliente } = bd({ altaParada: 'perder' })
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[2]
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: '10:00', notas: 'Primera' })).rejects.toThrow()
    const enlazada = () => tablas.paradas.filter((p) => p.parada_origen_id === 13)
    expect(enlazada()).toHaveLength(1)
    expect(enlazada()[0]).toMatchObject({ salida_id: 2, cita_hora: '10:00' })
    expect(tablas.paradas.find((p) => p.id === 13)!.confirmacion).toBe('APLAZADA')

    // Reintento desde el mismo formulario (la parada tal como se cargó) con otra fecha, hora y notas.
    const r = await aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '12:00', notas: ' Segunda ' })
    expect(enlazada()).toHaveLength(1)
    const salida11 = tablas.salidas.find((s) => s.fecha === '2026-12-11')!
    expect(r).toEqual({ salida_id: salida11.id, parada_id: enlazada()[0].id })
    expect(enlazada()[0]).toMatchObject({ salida_id: salida11.id, orden: 1, cita_hora: '12:00', notas: 'Segunda' })
    expect(tablas.paradas.find((p) => p.id === 13)!.confirmacion).toBe('APLAZADA')
    const dia3 = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[2]
    expect(dia3.aplazada_a).toEqual({ fecha: '2026-12-11', salida_id: salida11.id })
    // Mismo día, otra hora: se actualiza sin moverla.
    await aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '13:30', notas: null })
    expect(enlazada()[0]).toMatchObject({ salida_id: salida11.id, orden: 1, cita_hora: '13:30', notas: null })
  })

  it('dos aplazamientos a la vez de la misma parada: una sola visita nueva', async () => {
    const { tablas, cliente } = bd()
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[1]
    const res = await Promise.allSettled([
      aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: '10:00', notas: null }),
      aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '12:00', notas: null }),
    ])
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 12)).toHaveLength(1)
    expect(res.map((x) => x.status)).toEqual(['fulfilled', 'rejected'])
    expect((res[1] as PromiseRejectedResult).reason.message).toMatch(/Otra persona está aplazando/)
    expect(tablas.salidas.some((s) => s.fecha === '2026-12-11')).toBe(false)
    expect(tablas.paradas.find((p) => p.id === 12)!.confirmacion).toBe('APLAZADA')
  })

  it('si el alta falla sin guardarse, la original vuelve a su estado y se puede repetir', async () => {
    const { tablas, cliente } = bd({ altaParada: 'fallar' })
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })).rejects.toThrow()
    expect(tablas.paradas.find((p) => p.id === 11)!.confirmacion).toBe('PENDIENTE')
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 11)).toHaveLength(0)
    await aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 11)).toHaveLength(1)
    expect(tablas.paradas.find((p) => p.id === 11)!.confirmacion).toBe('APLAZADA')
  })

  it('aplazada sin visita nueva (intento anterior sin deshacer): se completa', async () => {
    const { tablas, cliente } = bd()
    tablas.paradas.find((p) => p.id === 11)!.confirmacion = 'APLAZADA'
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    expect(original).toMatchObject({ confirmacion: 'APLAZADA', aplazada_a: null })
    await aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 11)).toHaveLength(1)
  })

  it('si hubiera dos visitas enlazadas, se muestran las dos (no se oculta ninguna)', async () => {
    const { tablas, cliente } = bd()
    tablas.paradas.find((p) => p.id === 11)!.confirmacion = 'APLAZADA'
    tablas.paradas.push({ id: 31, salida_id: 2, orden: 2, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA',
      confirmacion: 'PENDIENTE', cita_hora: null, notas: null, parada_origen_id: 11 })
    tablas.salidas.push({ id: 4, fecha: '2026-12-11', tecnico_id: T1, estado: 'PREPARADA', notas: null })
    tablas.paradas.push({ id: 32, salida_id: 4, orden: 1, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA',
      confirmacion: 'PENDIENTE', cita_hora: null, notas: null, parada_origen_id: 11 })
    const p = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    expect(p.aplazada_a).toEqual({ fecha: '2026-12-10', salida_id: 2 })
    expect(p.otras_aplazadas).toEqual([{ fecha: '2026-12-11', salida_id: 4 }])
  })

  it('si el alta choca con el índice de una sola visita por origen (23505), reutiliza la que ya existe con lo pedido ahora', async () => {
    // Dos personas completan a la vez una «aplazada sin visita nueva»: la otra crea la visita justo
    // antes de nuestra alta, y la base de datos rechaza la nuestra por el índice único (#94).
    const { tablas, cliente } = bd({
      altaParada: (t) => {
        t.paradas.push({ id: 40, salida_id: 2, orden: 5, plan_id: '9001-01-01', trabajo_id: null, accion: 'RECOGIDA',
          confirmacion: 'PENDIENTE', cita_hora: '10:00', notas: 'De la otra persona', parada_origen_id: 11 })
        return { code: '23505', message: 'duplicate key value violates unique constraint "paradas_parada_origen_unica_idx"' }
      },
    })
    tablas.paradas.find((p) => p.id === 11)!.confirmacion = 'APLAZADA'
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    expect(original.aplazada_a).toBeNull()
    const r = await aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '12:00', notas: ' Lo pedido ahora ' })
    const enlazadas = tablas.paradas.filter((p) => p.parada_origen_id === 11)
    expect(enlazadas).toHaveLength(1)
    const salida11 = tablas.salidas.find((x) => x.fecha === '2026-12-11')!
    expect(r).toEqual({ salida_id: salida11.id, parada_id: 40 })
    expect(enlazadas[0]).toMatchObject({ id: 40, salida_id: salida11.id, orden: 1, cita_hora: '12:00', notas: 'Lo pedido ahora' })
    expect(tablas.paradas.find((p) => p.id === 11)!.confirmacion).toBe('APLAZADA')
  })

  it('un 23505 de otra restricción (el orden en la salida) no se toma por «ya existe»: es un error', async () => {
    const { tablas, cliente } = bd({
      altaParada: () => ({ code: '23505', message: 'duplicate key value violates unique constraint "paradas_salida_id_orden_key"' }),
    })
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })).rejects.toThrow(/salida_id_orden/)
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 11)).toHaveLength(0)
    expect(tablas.paradas.find((p) => p.id === 11)!.confirmacion).toBe('PENDIENTE')   // reserva deshecha
    expect(yaExisteEnlazada({ code: '23505', message: 'x "paradas_parada_origen_unica_idx"' })).toBe(true)
    expect(yaExisteEnlazada({ code: '23503', message: 'x "paradas_parada_origen_unica_idx"' })).toBe(false)
    expect(yaExisteEnlazada(null)).toBe(false)
  })

  // Primer intento con la respuesta perdida: la visita nueva existe (10/12, 10:00) y alguien la confirma.
  async function enlazadaConfirmada() {
    const { tablas, cliente } = bd({ altaParada: 'perder' })
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[2]
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: '10:00', notas: 'Nota' })).rejects.toThrow()
    const enlazada = () => tablas.paradas.find((p) => p.parada_origen_id === 13)!
    Object.assign(enlazada(), { confirmacion: 'CONFIRMADA', cita_hora: '10:00:00' })   // como la devuelve la base de datos
    return { tablas, cliente, original, enlazada }
  }

  it('reintento con los mismos datos sobre una visita enlazada ya confirmada: sigue CONFIRMADA', async () => {
    const { cliente, original, enlazada } = await enlazadaConfirmada()
    await aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: '10:00', notas: 'Nota' })
    expect(enlazada()).toMatchObject({ salida_id: 2, confirmacion: 'CONFIRMADA' })
  })

  it('reintento con otra fecha u hora sobre una visita enlazada ya confirmada: vuelve a PENDIENTE', async () => {
    const { tablas, cliente, original, enlazada } = await enlazadaConfirmada()
    await aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '10:00', notas: 'Nota' })
    const salida11 = tablas.salidas.find((x) => x.fecha === '2026-12-11')!
    expect(enlazada()).toMatchObject({ salida_id: salida11.id, confirmacion: 'PENDIENTE' })
    expect(tablas.paradas.filter((p) => p.parada_origen_id === 13)).toHaveLength(1)

    enlazada().confirmacion = 'CONFIRMADA'                                   // misma fecha, otra hora
    await aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '12:30', notas: 'Nota' })
    expect(enlazada()).toMatchObject({ salida_id: salida11.id, cita_hora: '12:30', confirmacion: 'PENDIENTE' })
  })

  it('formulario obsoleto: si la visita nueva ya se volvió a aplazar, no se reactiva ni se crea otra', async () => {
    const { tablas, cliente } = bd()
    const obsoleta = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[0]     // formulario abierto con esto
    // Otra persona aplaza la original al 10/12 y después esa visita nueva al 11/12.
    await aplazar(cliente, obsoleta, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })
    const del10 = (await cargarLlamadas(cliente, '2026-12-10'))[0].paradas.find((p) => p.parada_origen_id === 11)!
    await aplazar(cliente, del10, T1, { fecha: '2026-12-11', cita_hora: null, notas: null })
    const antes = JSON.stringify(tablas.paradas)

    await expect(aplazar(cliente, obsoleta, T1, { fecha: '2026-12-12', cita_hora: '09:00', notas: null })).rejects.toThrow(YA_REAPLAZADA)
    expect(JSON.stringify(tablas.paradas)).toBe(antes)                               // nada cambia
    expect(tablas.salidas.some((x) => x.fecha === '2026-12-12')).toBe(false)
    const pendientes = tablas.paradas.filter((p) => p.parada_origen_id != null && p.confirmacion === 'PENDIENTE')
    expect(pendientes.map((p) => p.parada_origen_id)).toEqual([del10.id])           // una sola visita viva
  })

  it('si la visita enlazada se aplaza justo antes de escribir, no se toca (escritura condicionada)', async () => {
    const { tablas, cliente } = bd({ altaParada: 'perder' })
    const original = (await cargarLlamadas(cliente, '2026-12-03'))[0].paradas[2]
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-10', cita_hora: null, notas: null })).rejects.toThrow()
    const enlazada = tablas.paradas.find((p) => p.parada_origen_id === 13)!
    // Entre la lectura y la escritura, otra persona la aplaza: se simula marcándola al leer las salidas.
    const from = cliente.from.bind(cliente)
    ;(cliente as unknown as { from: typeof from }).from = (t: string) => {
      if (t === 'salidas') enlazada.confirmacion = 'APLAZADA'
      return from(t)
    }
    await expect(aplazar(cliente, original, T1, { fecha: '2026-12-11', cita_hora: '12:00', notas: null })).rejects.toThrow(YA_REAPLAZADA)
    expect(enlazada).toMatchObject({ salida_id: 2, confirmacion: 'APLAZADA', cita_hora: null })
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
