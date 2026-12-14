// Justificantes en la cola (#320): esperan a su recogida o entrega, firma al depósito «firmas» y registro
// idempotente con la misma clave. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { AlmacenMemoria } from './almacen'
import { enviarConSupabase, enviarPendientes } from './envio'
import { rutaFirma } from './firmas'
import type { Anotacion } from './tipos'
import { clienteFalso } from '../../pruebas/clienteFalso'

const U = '00000000-0000-4000-8000-000000000001'
const OP = '00000000-0000-4000-8000-0000000000a1'
const J = '00000000-0000-4000-8000-0000000000b1'
const png = () => ({ datos: new Uint8Array([0x89, 0x50, 0x4e, 0x47]).buffer, tipo: 'image/png' })
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
const ok = (data: unknown) => ({ data, error: null, status: 200 })

const base = { hecho_en: '2026-12-11T09:00:00.000Z', usuario_id: U, intentos: 0, estado: 'PENDIENTE' as const }
const entrega = (extra: Partial<Anotacion> = {}): Anotacion => ({ ...base, clave: OP, operacion: 'trabajo_entregar', orden: 1,
  args: { trabajo_id: 71, fecha: '2026-12-11', filas: [1] }, descripcion: 'Entrega · 9001-07-01', ...extra })
const justificante = (firmado: boolean, extra: Partial<Anotacion> = {}): Anotacion => ({ ...base, clave: J, operacion: 'justificante_registrar', orden: 2,
  args: { operacion: OP, trabajo_id: 71, tipo: 'ENTREGA', filas: [1], cantidad: 1, motivo: firmado ? null : 'El cliente no está',
    firmado, depende: { $resultado: OP } }, descripcion: 'Justificante de entrega · 9001-07-01', ...extra })

async function preparar(anots: Anotacion[], opciones: Parameters<typeof clienteFalso>[0] = {}) {
  const almacen = new AlmacenMemoria()
  for (const a of anots) {
    if (a.operacion === 'justificante_registrar' && a.args.firmado) await almacen.guardarFoto(a.clave, png())
    await almacen.guardar(a)
  }
  const f = clienteFalso({ sesionInicial: true, ...opciones })
  return { almacen, f, enviar: enviarConSupabase(f.cliente, almacen) }
}

describe('justificantes en la cola (#320)', () => {
  it('ruta de la firma: <trabajo>/<clave>.png', () => {
    expect(rutaFirma(71, J)).toBe(`71/${J}.png`)
    expect(rutaFirma('x', J)).toBeNull()
  })

  it('con firma: después de la entrega, sube el PNG a «firmas» y lo registra; el fichero sale del móvil', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    const { almacen, f, enviar } = await preparar([entrega(), justificante(true)], {
      rpc: async (fn, args) => { llamadas.push([fn, args]); return fn === 'fn_movil_enviar' ? ok({ estado: 'APLICADA', resultado: 1, conflicto_id: null }) : ok(5) },
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 2, pendientes: 0 })
    expect(llamadas.map((l) => l[0])).toEqual(['fn_movil_enviar', 'fn_justificante_registrar'])
    expect(f.subidas).toEqual([{ bucket: 'firmas', ruta: `71/${J}.png`, opciones: expect.objectContaining({ upsert: false, contentType: 'image/png' }) }])
    expect(llamadas[1][1]).toEqual({ p_clave: J, p_operacion: OP, p_filas: [1], p_cantidad: 1, p_ruta: `71/${J}.png`, p_motivo: null })
    expect(await almacen.leerFoto(J)).toBeNull()
    expect((await almacen.todas()).map((a) => a.estado)).toEqual(['REGISTRADA', 'REGISTRADA'])
  })

  it('manda tal cual lo que vio el cliente (p_vistos), aunque la ficha haya cambiado desde la firma', async () => {
    const llamadas: Record<string, unknown>[] = []
    const vistos = [{ texto: 'Generador ficticio A · nº FIC-0001', cantidad: 1 }, { texto: 'Sin identificar', cantidad: 2 }]
    const { almacen, enviar } = await preparar([entrega({ estado: 'REGISTRADA', resultado: 1 }),
      justificante(false, { args: { ...justificante(false).args, vistos } })], {
      rpc: async (_fn, args) => { llamadas.push(args); return ok(7) },
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 1 })
    expect(llamadas[0]).toMatchObject({ p_clave: J, p_vistos: vistos })
  })

  it('sin firma: no sube nada y manda el motivo', async () => {
    const llamadas: Record<string, unknown>[] = []
    const { almacen, f, enviar } = await preparar([entrega({ estado: 'REGISTRADA', resultado: 1 }), justificante(false)], {
      rpc: async (_fn, args) => { llamadas.push(args); return ok(6) },
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 1 })
    expect(f.subidas).toEqual([])
    expect(llamadas).toEqual([{ p_clave: J, p_operacion: OP, p_filas: [1], p_cantidad: 1, p_ruta: null, p_motivo: 'El cliente no está' }])
  })

  it('sin cobertura: la entrega y el justificante siguen pendientes; al volver, cada uno una vez y con la misma clave', async () => {
    let red = false
    const llamadas: [string, Record<string, unknown>][] = []
    const { almacen, f, enviar } = await preparar([entrega(), justificante(true)], {
      rpc: async (fn, args) => {
        if (!red) return sinRed
        llamadas.push([fn, args])
        return fn === 'fn_movil_enviar' ? ok({ estado: 'APLICADA', resultado: 1, conflicto_id: null }) : ok(5)
      },
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 0, parada: 'SIN_RED' })
    expect(f.subidas).toEqual([])                                        // el justificante espera a la entrega
    expect((await almacen.todas()).map((a) => a.estado)).toEqual(['PENDIENTE', 'PENDIENTE'])
    red = true
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 2 })
    expect(llamadas.map((l) => [l[0], l[1].p_clave])).toEqual([['fn_movil_enviar', OP], ['fn_justificante_registrar', J]])
    expect(f.deposito.size).toBe(1)
  })

  it('reintento tras subir la firma sin registrarla: «ya existe» es correcto y se registra con la misma clave', async () => {
    let n = 0
    const { almacen, f, enviar } = await preparar([entrega({ estado: 'REGISTRADA', resultado: 1 }), justificante(true)], {
      rpc: async () => (++n === 1 ? sinRed : ok(5)),
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ parada: 'SIN_RED' })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 1 })
    expect(f.subidas.map((s) => s.ruta)).toEqual([`71/${J}.png`, `71/${J}.png`])
    expect(f.deposito.size).toBe(1)
  })

  it('«todavía no está registrada» en el servidor: se reintenta más tarde, sin rechazo', async () => {
    const { almacen, enviar } = await preparar([entrega({ estado: 'REGISTRADA', resultado: 1 }), justificante(false)], {
      rpc: async () => ({ data: null, error: { message: 'La recogida o entrega todavía no está registrada: vuelve a intentarlo', code: 'P0001' }, status: 400 }),
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 0, rechazadas: 0, parada: 'SIN_RED' })
    expect((await almacen.todas())[1].estado).toBe('PENDIENTE')
  })

  it('si la entrega no se aplica, el justificante no se envía y queda visible como no enviado', async () => {
    const llamadas: string[] = []
    const { almacen, enviar } = await preparar([entrega({ estado: 'RECHAZADA', ultimo_error: 'No hay equipos terminados que entregar' }), justificante(false)], {
      rpc: async (fn) => { llamadas.push(fn); return ok(1) },
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ rechazadas: 1 })
    expect(llamadas).toEqual([])
    expect((await almacen.todas())[1]).toMatchObject({ estado: 'RECHAZADA', ultimo_error: expect.stringContaining('no se aplicó') })
  })
})

describe('#381 · intercambio con la firma de la visita', () => {
  const intercambio = (extra: Partial<Anotacion> = {}): Anotacion => ({ ...base, clave: OP, operacion: 'trabajo_equipo_intercambiar', orden: 1,
    args: { trabajo_id: 71, trabajo_equipo_id: 7, equipo_retirado_id: 904, modelo: 'Generador ficticio B', numero_serie: 'FIC-0099',
      fecha: '2026-12-11', firma_clave: J }, descripcion: 'Intercambio · 9001-07-01', ...extra })
  const justif = (): Anotacion => ({ ...base, clave: J, operacion: 'justificante_registrar', orden: 2,
    args: { operacion: OP, trabajo_id: 71, tipo: 'INTERCAMBIO', filas: [7], cantidad: 1, motivo: null, firmado: true,
      depende: { $resultado: OP } }, descripcion: 'Justificante de intercambio · 9001-07-01' })

  it('sube la firma ANTES del intercambio y manda su ruta; el justificante reutiliza el mismo fichero', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    const { almacen, f, enviar } = await preparar([intercambio(), justif()], {
      rpc: async (fn, args) => { llamadas.push([fn, args]); return fn === 'fn_movil_enviar' ? ok({ estado: 'APLICADA', resultado: 7, conflicto_id: null }) : ok(9) },
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 2, pendientes: 0 })
    expect(f.subidas[0]).toEqual({ bucket: 'firmas', ruta: `71/${J}.png`, opciones: expect.objectContaining({ upsert: false }) })
    expect(llamadas[0][0]).toBe('fn_movil_enviar')
    expect((llamadas[0][1].p_args as Record<string, unknown>).firma_ruta).toBe(`71/${J}.png`)
    expect(llamadas[1][1]).toMatchObject({ p_clave: J, p_ruta: `71/${J}.png` })
  })

  it('sin red al subir la firma: no pide el intercambio y queda pendiente (se reintentará con la misma clave)', async () => {
    const llamadas: string[] = []
    const { almacen, enviar } = await preparar([intercambio(), justif()], {
      rpc: async (fn) => { llamadas.push(fn); return ok(null) },
      subida: async () => ({ data: null, error: { name: 'StorageUnknownError', message: 'Failed to fetch' } }),
    })
    await enviarPendientes(almacen, enviar, U)
    expect(llamadas).not.toContain('fn_movil_enviar')
    expect((await almacen.todas())[0].estado).not.toBe('REGISTRADA')
  })
})
