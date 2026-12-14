import { describe, expect, it } from 'vitest'
import type { SupabaseClient } from '@supabase/supabase-js'
import { accionPropuesta, avisosTecnicoParada, guardarSalida, faltaEnParada, motivoTecnicoPorDefecto, mover, paradasSinRegistrar, tecnicoPorDefecto, type SalidaEdicion } from './salidas'
import { textoFechaSalida } from './fechas'
import { consultaFalsa } from '../pruebas/consultaFalsa'

describe('tecnicoPorDefecto', () => {
  const t = (id: string) => ({ id, nombre: id })
  it('si solo hay uno, ese', () => expect(tecnicoPorDefecto([t('a')], null)).toBe('a'))
  it('si hay varios, el de la última salida', () => expect(tecnicoPorDefecto([t('a'), t('b')], 'b')).toBe('b'))
  it('si la última era de alguien que ya no está activo, el primero', () => expect(tecnicoPorDefecto([t('a'), t('b')], 'x')).toBe('a'))
  it('sin técnicos, ninguno', () => expect(tecnicoPorDefecto([], 'x')).toBeNull())
  it('#306: el predeterminado activo manda sobre la última salida', () => expect(tecnicoPorDefecto([t('a'), t('b')], 'b', 'a')).toBe('a'))
  it('#306: un predeterminado que ya no está activo no cuenta', () => expect(tecnicoPorDefecto([t('a'), t('b')], 'b', 'x')).toBe('b'))
  it('#306: dice por qué se propone (P1 sobre 4ce045f)', () => {
    expect(motivoTecnicoPorDefecto([t('a'), t('b')], 'b', 'a')).toBe('Propuesto: técnico predeterminado de la empresa.')
    expect(motivoTecnicoPorDefecto([t('a'), t('b')], 'b', 'x')).toBe('El técnico predeterminado de la empresa no está activo: se propone el técnico de la última salida. Puedes cambiarlo.')
    expect(motivoTecnicoPorDefecto([t('a'), t('b')], 'b', null)).toBe('Sin técnico predeterminado configurado: se propone el técnico de la última salida. Puedes cambiarlo.')
    expect(motivoTecnicoPorDefecto([t('a'), t('b')], null, null)).toBe('Sin técnico predeterminado configurado: se propone el primer técnico activo por nombre. Puedes cambiarlo.')
    expect(motivoTecnicoPorDefecto([t('a')], null, null)).toBe('Sin técnico predeterminado configurado: se propone el único técnico activo. Puedes cambiarlo.')
    expect(motivoTecnicoPorDefecto([t('a'), t('b')], 'b', undefined)).toBe('Se propone el técnico de la última salida. Puedes cambiarlo.')
  })
})

describe('accionPropuesta', () => {
  it('entrega si hay equipos por entregar', () => expect(accionPropuesta('TALLER', 11)).toBe('ENTREGA'))
  it('en el centro si se mantiene allí', () => expect(accionPropuesta('CENTRO', null)).toBe('MANTENIMIENTO_CENTRO'))
  it('si no, recogida', () => expect(accionPropuesta('TALLER', null)).toBe('RECOGIDA'))
})

describe('mover', () => {
  it('sube y baja sin salirse', () => {
    expect(mover(['a', 'b', 'c'], 2, -1)).toEqual(['a', 'c', 'b'])
    expect(mover(['a', 'b', 'c'], 0, -1)).toEqual(['a', 'b', 'c'])
  })
})

describe('guardarSalida', () => {
  // Base de datos de mentira que, como la real, rechaza dos paradas con el mismo orden en una salida.
  function bd() {
    const tablas: Record<string, Record<string, unknown>[]> = {
      salidas: [{ id: 1, fecha: '2026-12-03', tecnico_id: 'a', estado: 'PREPARADA', notas: null }],
      paradas: [1, 2, 3].map((n) => ({ id: n, salida_id: 1, orden: n, plan_id: `9001-0${n}-01`, trabajo_id: null, accion: 'RECOGIDA' })),
    }
    let choques = 0
    const cliente = {
      from: (t: string) => {
        const q = consultaFalsa(tablas[t])
        const then = q.then.bind(q)
        q.then = ((ok, mal) => then((r) => {
          const vistos = new Set(tablas.paradas.map((p) => `${p.salida_id}|${p.orden}`))
          if (vistos.size !== tablas.paradas.length) choques++
          return ok(r)
        }, mal)) as typeof q.then
        return q
      },
    } as unknown as SupabaseClient
    return { tablas, cliente, choques: () => choques }
  }

  it('reordena sin chocar nunca con el orden único y añade las nuevas al final', async () => {
    const { tablas, cliente, choques } = bd()
    const s: SalidaEdicion = {
      id: 1, fecha: '2026-12-03', tecnico_id: 'a', estado: 'PREPARADA', notas: null,
      paradas: [3, 1, 2].map((id) => ({ id, plan_id: `9001-0${id}-01`, trabajo_id: null, accion: 'RECOGIDA' as const, cita_hora: null, notas: null, etiqueta: '' }))
        .concat([{ plan_id: '9001-09-01', trabajo_id: null, accion: 'RECOGIDA', cita_hora: '10:00', notas: ' ', etiqueta: '' } as never]),
    }
    expect(await guardarSalida(cliente, s)).toBe(1)
    expect(choques()).toBe(0)
    expect(tablas.paradas.map((p) => [p.plan_id, p.orden])).toEqual([
      ['9001-01-01', 2], ['9001-02-01', 3], ['9001-03-01', 1], ['9001-09-01', 4],
    ])
    expect(tablas.paradas[3]).toMatchObject({ salida_id: 1, cita_hora: '10:00', notas: null })
  })

  it('si falla a mitad, lo ya guardado conserva su id y el reintento no duplica salida ni paradas', async () => {
    const tablas: Record<string, Record<string, unknown>[]> = { salidas: [], paradas: [] }
    let insercionesParadas = 0
    let fallar = true
    const cliente = {
      from: (t: string) => {
        const q = consultaFalsa(tablas[t])
        const insert = q.insert.bind(q)
        q.insert = ((filas: Record<string, unknown>) => {
          if (t === 'paradas' && fallar && ++insercionesParadas === 2) {
            const roto = consultaFalsa([], 'TypeError: Failed to fetch', 0)
            return roto.insert(filas)
          }
          return insert(filas)
        }) as typeof q.insert
        return q
      },
    } as unknown as SupabaseClient
    const p = (plan: string) => ({ plan_id: plan, trabajo_id: null, accion: 'RECOGIDA' as const, cita_hora: null, notas: null, etiqueta: '' })
    let pantalla: SalidaEdicion = { id: null, fecha: '2026-12-03', tecnico_id: 'a', estado: 'PREPARADA', notas: null,
      paradas: [p('9001-01-01'), p('9001-02-01'), p('9001-03-01')] }

    await expect(guardarSalida(cliente, pantalla, (x) => { pantalla = x })).rejects.toThrow('Failed to fetch')
    expect(pantalla.id).toBe(1)                                  // la salida ya creada queda con su id
    expect(pantalla.paradas.map((x) => x.id)).toEqual([1, undefined, undefined])

    fallar = false
    await guardarSalida(cliente, pantalla, (x) => { pantalla = x })
    expect(tablas.salidas).toHaveLength(1)
    expect(tablas.paradas.map((x) => [x.plan_id, x.orden])).toEqual([['9001-01-01', 1], ['9001-02-01', 2], ['9001-03-01', 3]])
  })

  it('subir una nueva por delante, fallar a mitad y reintentar: nunca choca con el orden único', async () => {
    // Base de datos que rechaza (como la real) dos paradas con el mismo orden y que falla una vez.
    const tablas: Record<string, Record<string, unknown>[]> = {
      salidas: [{ id: 1, fecha: '2026-12-03', tecnico_id: 'a', estado: 'PREPARADA', notas: null }],
      paradas: [1, 2].map((n) => ({ id: n, salida_id: 1, orden: n, plan_id: `9001-0${n}-01`, trabajo_id: null, accion: 'RECOGIDA' })),
    }
    let llamadasUpdate = 0
    let fallarEn = 4                       // 2 apartados + inserción de la nueva + ¡falla al colocar la siguiente!
    const cliente = {
      from: (t: string) => {
        const q = consultaFalsa(tablas[t])
        const update = q.update.bind(q)
        const insert = q.insert.bind(q)
        const choca = (orden: unknown, id?: unknown) =>
          t === 'paradas' && tablas.paradas.some((p) => p.orden === orden && p.id !== id && p.salida_id === 1)
        q.insert = ((f: Record<string, unknown>) => (choca(f.orden) ? consultaFalsa([], 'duplicate key', 409).insert(f) : insert(f))) as typeof q.insert
        q.update = ((v: Record<string, unknown>) => {
          llamadasUpdate++
          if (t === 'paradas' && llamadasUpdate === fallarEn) { fallarEn = -1; return consultaFalsa([], 'TypeError: Failed to fetch', 0).update(v) }
          const eq = q.eq.bind(q)
          q.eq = ((c: string, x: unknown) => (t === 'paradas' && 'orden' in v && choca(v.orden, x)
            ? consultaFalsa([], 'duplicate key', 409) : eq(c, x))) as typeof q.eq
          return update(v)
        }) as typeof q.update
        return q
      },
    } as unknown as SupabaseClient
    const g = (id: number) => ({ id, plan_id: `9001-0${id}-01`, trabajo_id: null, accion: 'RECOGIDA' as const, cita_hora: null, notas: null, etiqueta: '' })
    let pantalla: SalidaEdicion = { id: 1, fecha: '2026-12-03', tecnico_id: 'a', estado: 'PREPARADA', notas: null,
      paradas: [{ plan_id: '9001-09-01', trabajo_id: null, accion: 'RECOGIDA', cita_hora: null, notas: null, etiqueta: '' }, g(1), g(2)] }
    await expect(guardarSalida(cliente, pantalla, (x) => { pantalla = x })).rejects.toThrow('Failed to fetch')
    expect(pantalla.paradas[0].id).toBe(3)                     // la nueva quedó guardada con su id
    await guardarSalida(cliente, pantalla, (x) => { pantalla = x })
    expect(tablas.paradas.map((p) => [p.plan_id, p.orden]).sort((a, b) => Number(a[1]) - Number(b[1]))).toEqual([
      ['9001-09-01', 1], ['9001-01-01', 2], ['9001-02-01', 3],
    ])
  })

  it('una salida en curso o cerrada no se cambia', async () => {
    const { cliente } = bd()
    await expect(guardarSalida(cliente, { id: 1, fecha: '2026-12-03', tecnico_id: 'a', estado: 'CERRADA', notas: null, paradas: [] }))
      .rejects.toThrow('Esta salida ya no se puede cambiar')
  })
})

describe('paradasSinRegistrar (#279)', () => {
  type A = 'RECOGIDA' | 'ENTREGA' | 'MANTENIMIENTO_CENTRO' | 'REPARACION' | 'PRESUPUESTO'
  const p = (id: number, accion: A, trabajo_id: number | null, confirmacion = 'PENDIENTE') =>
    ({ id, plan_id: `9001-01-0${id}`, trabajo_id, accion, cita_hora: null, notas: null, confirmacion, etiqueta: '' })
  const equipos = [
    { trabajo_id: 2, situacion: 'RECOGIDO' }, { trabajo_id: 3, situacion: 'EN_CLIENTE' }, { trabajo_id: 3, situacion: 'RECOGIDO' },
    { trabajo_id: 4, situacion: 'TERMINADO' }, { trabajo_id: 5, situacion: 'ENTREGADO' }, { trabajo_id: 6, situacion: 'EN_CLIENTE', anulado: true },
  ]
  const servicios = [{ trabajo_id: 21 }, { trabajo_id: 22, anulado: true }, { trabajo_id: 24 }]

  it('recogidas y entregas según la situación de sus equipos', () => {
    const r = paradasSinRegistrar([p(1, 'RECOGIDA', 1), p(2, 'RECOGIDA', 2), p(3, 'RECOGIDA', 3), p(4, 'ENTREGA', 4), p(5, 'ENTREGA', 5),
      p(6, 'RECOGIDA', 6)], equipos, servicios)
    expect(r.map((x) => x.id)).toEqual([1, 3, 4, 6])
  })

  it('mantenimiento en el centro, reparación y presupuesto: pendientes sin servicio vigente; registrado no cuenta', () => {
    const r = paradasSinRegistrar([p(1, 'MANTENIMIENTO_CENTRO', 21), p(2, 'MANTENIMIENTO_CENTRO', 22), p(3, 'REPARACION', 23),
      p(4, 'PRESUPUESTO', 24), p(5, 'PRESUPUESTO', 25)], equipos, servicios)
    expect(r.map((x) => x.id)).toEqual([2, 3, 5])
  })

  it('una parada aplazada nunca cuenta; sin trabajo enlazado sí; una sin guardar no', () => {
    const r = paradasSinRegistrar([p(1, 'MANTENIMIENTO_CENTRO', 23, 'APLAZADA'), p(2, 'RECOGIDA', 3, 'APLAZADA'),
      p(3, 'RECOGIDA', null), { ...p(4, 'ENTREGA', 4), id: undefined }], equipos, servicios)
    expect(r.map((x) => x.id)).toEqual([3])
    expect(faltaEnParada(r[0])).toBe('sin trabajo enlazado: no consta nada registrado de esta visita')
    expect(faltaEnParada(p(9, 'REPARACION', 23))).toBe('resultado sin registrar')
  })
})

describe('textoFechaSalida (#281)', () => {
  it('hoy, mañana, otra fecha y pasada, con día de la semana', () => {
    expect(textoFechaSalida('2026-12-10', '2026-12-10')).toBe('Salida para hoy jue 10/12')
    expect(textoFechaSalida('2026-12-11', '2026-12-10')).toBe('Salida para mañana vie 11/12')
    expect(textoFechaSalida('2027-01-04', '2026-12-10')).toBe('Salida para el lun 04/01')
    expect(textoFechaSalida('2026-12-09', '2026-12-10')).toBe('Salida para el mié 09/12 (ya pasada)')
  })
})

describe('avisosTecnicoParada (#306)', () => {
  const datos = { habitual: { A: 'h', B: 's' }, delTrabajo: { 'A:1': 'otro', 'B:': null } }
  const nombre = (id: string) => `[${id}]`
  it('trabajo de otro técnico y habitual distinto; nada si coinciden o no hay técnico en la salida', () => {
    expect(avisosTecnicoParada({ plan_id: 'A', trabajo_id: 1 }, 's', datos, nombre)).toEqual(['Trabajo asignado a otro técnico: [otro]', 'Técnico habitual del plan: [h]'])
    expect(avisosTecnicoParada({ plan_id: 'B', trabajo_id: null }, 's', datos, nombre)).toEqual([])
    expect(avisosTecnicoParada({ plan_id: 'A', trabajo_id: 1 }, null, datos, nombre)).toEqual([])
  })
})
