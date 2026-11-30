// Cola sin conexión (#32): reglas de envío. Solo datos ficticios.
import { describe, expect, it, vi } from 'vitest'
import { AlmacenMemoria } from './almacen'
import { clasificar, enviarConSupabase, enviarPendientes, limpiarAntiguas, type EnviarRpc } from './envio'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Anotacion } from './tipos'

const YO = 'usuario-tecnico'
let n = 0
function anotacion(p: Partial<Anotacion> = {}): Anotacion {
  n++
  return {
    clave: `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`,
    operacion: 'trabajo_recoger', args: { trabajo_id: 1, fecha: '2026-12-02' },
    hecho_en: '2026-12-02T09:00:00.000Z', usuario_id: YO, descripcion: `Anotación ${n}`,
    orden: n, estado: 'PENDIENTE', intentos: 0, ...p,
  }
}
const aplicada = (resultado: unknown = null) => ({ data: { estado: 'APLICADA', resultado, conflicto_id: null }, error: null, status: 200 })
const conflicto = { data: { estado: 'CONFLICTO', resultado: null, conflicto_id: 7 }, error: null, status: 200 }
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch', code: '' }, status: 0 }

async function con(...as: Anotacion[]) {
  const al = new AlmacenMemoria()
  for (const a of as) await al.guardar(a)
  return al
}

describe('enviarPendientes', () => {
  it('APLICADA → registrada, con su resultado', async () => {
    const a = anotacion()
    const al = await con(a)
    const enviar: EnviarRpc = vi.fn(async () => aplicada(3))
    const r = await enviarPendientes(al, enviar, YO)
    expect(r).toEqual({ enviadas: 1, rechazadas: 0, pendientes: 0, parada: null })
    expect((await al.todas())[0]).toMatchObject({ estado: 'REGISTRADA', resultado: 3, intentos: 1 })
  })

  it('CONFLICTO cuenta como enviada y no se reintenta', async () => {
    const al = await con(anotacion())
    const enviar = vi.fn<EnviarRpc>(async () => conflicto)
    await enviarPendientes(al, enviar, YO)
    await enviarPendientes(al, enviar, YO)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect((await al.todas())[0]).toMatchObject({ estado: 'CONFLICTO', conflicto_id: 7 })
  })

  it('error de red: sigue pendiente y se reintenta con la MISMA clave y la misma hora', async () => {
    const a = anotacion()
    const al = await con(a)
    const enviar = vi.fn<EnviarRpc>().mockResolvedValueOnce(sinRed).mockResolvedValueOnce(aplicada())
    const r1 = await enviarPendientes(al, enviar, YO)
    expect(r1).toMatchObject({ enviadas: 0, pendientes: 1, parada: 'SIN_RED' })
    expect((await al.todas())[0].estado).toBe('PENDIENTE')
    await enviarPendientes(al, enviar, YO)
    expect(enviar.mock.calls.map(([x]) => [x.clave, x.hecho_en])).toEqual([[a.clave, a.hecho_en], [a.clave, a.hecho_en]])
    expect((await al.todas())[0]).toMatchObject({ estado: 'REGISTRADA', intentos: 2 })
  })

  it('respuesta perdida (aplicada en el servidor pero sin respuesta): el reintento con la misma clave no duplica', async () => {
    // El servidor es idempotente por clave: aquí se simula que la segunda llamada devuelve lo mismo.
    const servidor = new Map<string, number>()
    const enviar: EnviarRpc = vi.fn(async (a) => {
      servidor.set(a.clave, (servidor.get(a.clave) ?? 0) + 1)
      return servidor.get(a.clave) === 1 ? sinRed : aplicada()
    })
    const al = await con(anotacion())
    await enviarPendientes(al, enviar, YO)
    await enviarPendientes(al, enviar, YO)
    expect(servidor.size).toBe(1)   // una sola clave para la misma anotación
  })

  it('sin red se para: no adelanta las anotaciones posteriores', async () => {
    const al = await con(anotacion(), anotacion())
    const enviar = vi.fn<EnviarRpc>(async () => sinRed)
    await enviarPendientes(al, enviar, YO)
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('se envían en el orden en que se hicieron', async () => {
    const b = anotacion({ orden: 20 })
    const a = anotacion({ orden: 10 })
    const al = await con(b, a)
    const enviar = vi.fn<EnviarRpc>(async () => aplicada())
    await enviarPendientes(al, enviar, YO)
    expect(enviar.mock.calls.map(([x]) => x.clave)).toEqual([a.clave, b.clave])
  })

  it('sesión caducada (401): sigue pendiente y se para', async () => {
    const al = await con(anotacion(), anotacion())
    const enviar = vi.fn<EnviarRpc>(async () => ({ data: null, error: { message: 'JWT expired', code: 'PGRST301' }, status: 401 }))
    const r = await enviarPendientes(al, enviar, YO)
    expect(r).toMatchObject({ parada: 'SESION', pendientes: 2 })
    expect(enviar).toHaveBeenCalledTimes(1)
  })

  it('rechazo del servidor: queda RECHAZADA con el motivo y las demás siguen', async () => {
    const al = await con(anotacion(), anotacion())
    const enviar = vi.fn<EnviarRpc>()
      .mockResolvedValueOnce({ data: null, error: { message: 'El trabajo 1 está cerrado', code: 'P0001' }, status: 400 })
      .mockResolvedValueOnce(aplicada())
    const r = await enviarPendientes(al, enviar, YO)
    expect(r).toMatchObject({ enviadas: 1, rechazadas: 1, pendientes: 0 })
    expect((await al.todas()).map((x) => [x.estado, x.ultimo_error ?? null])).toEqual([
      ['RECHAZADA', 'El trabajo 1 está cerrado'], ['REGISTRADA', null],
    ])
  })

  it('una anotación puede usar el resultado de otra anterior (trabajo abierto sin cobertura)', async () => {
    const abrir = anotacion({ operacion: 'trabajo_abrir', args: { plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', nivel_detalle: 'CANTIDAD', cantidad: 2 } })
    const recoger = anotacion({ args: { trabajo_id: { $resultado: abrir.clave }, fecha: '2026-12-02' } })
    const al = await con(abrir, recoger)
    const enviar = vi.fn<EnviarRpc>().mockResolvedValueOnce(aplicada(55)).mockResolvedValueOnce(aplicada(2))
    await enviarPendientes(al, enviar, YO)
    expect(enviar.mock.calls[1][1]).toEqual({ trabajo_id: 55, fecha: '2026-12-02' })
  })

  it('si la anotación de la que depende no se aplicó, la dependiente queda RECHAZADA sin enviarse', async () => {
    const abrir = anotacion({ operacion: 'trabajo_abrir', estado: 'CONFLICTO' })
    const recoger = anotacion({ args: { trabajo_id: { $resultado: abrir.clave } } })
    const al = await con(abrir, recoger)
    const enviar = vi.fn<EnviarRpc>()
    await enviarPendientes(al, enviar, YO)
    expect(enviar).not.toHaveBeenCalled()
    expect((await al.todas())[1]).toMatchObject({ estado: 'RECHAZADA' })
  })

  it('las anotaciones de otra cuenta en el mismo móvil no se envían', async () => {
    const al = await con(anotacion({ usuario_id: 'otra-cuenta' }))
    const enviar = vi.fn<EnviarRpc>()
    await enviarPendientes(al, enviar, YO)
    expect(enviar).not.toHaveBeenCalled()
    expect((await al.todas())[0].estado).toBe('PENDIENTE')
  })

  it('si la cuenta cambia a mitad del lote, se para y lo demás sigue pendiente', async () => {
    const al = await con(anotacion(), anotacion(), anotacion())
    let cuenta = YO
    const enviar = vi.fn<EnviarRpc>(async () => { cuenta = 'otra-cuenta'; return aplicada() })
    const r = await enviarPendientes(al, enviar, YO, () => cuenta === YO)
    expect(enviar).toHaveBeenCalledTimes(1)
    expect(r).toMatchObject({ enviadas: 1, pendientes: 2, parada: 'CUENTA' })
  })

  it('enviarConSupabase no llama a fn_movil_enviar si la sesión del cliente es de otra cuenta', async () => {
    const rpc = vi.fn()
    const cliente = {
      auth: { getSession: async () => ({ data: { session: { user: { id: 'otra-cuenta' } } } }) },
      rpc,
    } as unknown as SupabaseClient
    const al = await con(anotacion(), anotacion())
    const r = await enviarPendientes(al, enviarConSupabase(cliente), YO)
    expect(rpc).not.toHaveBeenCalled()
    expect(r).toMatchObject({ enviadas: 0, pendientes: 2, parada: 'CUENTA' })
    expect((await al.todas()).every((x) => x.intentos === 0)).toBe(true)
  })

  it('enviarConSupabase llama con clave, operación, args y hora del dispositivo si la sesión es la suya', async () => {
    const rpc = vi.fn(async () => ({ ...aplicada(), status: 200 }))
    const cliente = {
      auth: { getSession: async () => ({ data: { session: { user: { id: YO } } } }) },
      rpc,
    } as unknown as SupabaseClient
    const a = anotacion()
    await enviarPendientes(await con(a), enviarConSupabase(cliente), YO)
    expect(rpc).toHaveBeenCalledWith('fn_movil_enviar',
      { p_clave: a.clave, p_operacion: a.operacion, p_args: a.args, p_hecho_en: a.hecho_en })
  })

  it('respuesta sin la forma esperada: no se da por enviada', async () => {
    const al = await con(anotacion())
    await enviarPendientes(al, vi.fn<EnviarRpc>(async () => ({ data: null, error: null, status: 200 })), YO)
    expect((await al.todas())[0].estado).toBe('PENDIENTE')
  })
})

describe('clasificar', () => {
  it.each([
    [{ status: 0, error: { message: 'TypeError: Failed to fetch' } }, 'SIN_RED'],
    [{ status: 503, error: { message: 'x' } }, 'SIN_RED'],
    [{ status: 429, error: { message: 'x' } }, 'SIN_RED'],
    [{ status: 401, error: { message: 'JWT expired', code: 'PGRST301' } }, 'SESION'],
    [{ status: 400, error: { message: 'x', code: 'P0001' } }, 'RECHAZO'],
    [{ status: 403, error: { message: 'permission denied', code: '42501' } }, 'RECHAZO'],
    [{ status: 200, error: null }, 'OK'],
  ])('%j → %s', (r, clase) => {
    expect(clasificar({ data: null, ...r })).toBe(clase)
  })
})

describe('limpiarAntiguas', () => {
  it('borra solo las registradas hace más de 30 días que nadie necesita', async () => {
    const vieja = anotacion({ estado: 'REGISTRADA', enviada_en: '2026-10-01T00:00:00Z' })
    const viejaUsada = anotacion({ estado: 'REGISTRADA', enviada_en: '2026-10-01T00:00:00Z' })
    const pendienteQueLaUsa = anotacion({ args: { trabajo_id: { $resultado: viejaUsada.clave } } })
    const reciente = anotacion({ estado: 'REGISTRADA', enviada_en: '2026-11-30T00:00:00Z' })
    const rechazadaVieja = anotacion({ estado: 'RECHAZADA', hecho_en: '2026-09-01T00:00:00Z' })
    const al = await con(vieja, viejaUsada, pendienteQueLaUsa, reciente, rechazadaVieja)
    expect(await limpiarAntiguas(al, Date.parse('2026-12-02T00:00:00Z'))).toBe(1)
    expect((await al.todas()).map((x) => x.clave)).not.toContain(vieja.clave)
  })
})
