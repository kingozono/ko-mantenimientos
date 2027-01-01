// Cola sin conexión (#32): reglas de envío. Solo datos ficticios.
import { describe, expect, it, vi } from 'vitest'
import { AlmacenMemoria } from './almacen'
import { MAX_DUPLICADOS, clasificar, enviarConSupabase, enviarPendientes, limpiarAntiguas, type EnviarRpc } from './envio'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import type { Anotacion } from './tipos'

const YO = 'usuario-tecnico'
/** Token de mentira con el usuario dentro (sub). */
const jwt = (sub: string) => `x.${btoa(JSON.stringify({ sub }))}.y`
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
      auth: { getSession: async () => ({ data: { session: { user: { id: 'otra-cuenta' }, access_token: jwt('otra-cuenta') } } }) },
      rpc,
    } as unknown as SupabaseClient
    const al = await con(anotacion(), anotacion())
    const r = await enviarPendientes(al, enviarConSupabase(cliente), YO)
    expect(rpc).not.toHaveBeenCalled()
    expect(r).toMatchObject({ enviadas: 0, pendientes: 2, parada: 'CUENTA' })
    expect((await al.todas()).every((x) => x.intentos === 0)).toBe(true)
  })

  it('enviarConSupabase llama con clave, operación, args y hora, y con el token de la sesión comprobada', async () => {
    const puestas: Record<string, string> = {}
    const b = { setHeader: (k: string, v: string) => { puestas[k] = v; return b },
      then: (ok: (r: unknown) => unknown) => Promise.resolve({ ...aplicada(), status: 200 }).then(ok) }
    const rpc = vi.fn(() => b)
    const token = jwt(YO)
    const cliente = {
      auth: { getSession: async () => ({ data: { session: { user: { id: YO }, access_token: token } } }) },
      rpc,
    } as unknown as SupabaseClient
    const a = anotacion()
    await enviarPendientes(await con(a), enviarConSupabase(cliente), YO)
    expect(rpc).toHaveBeenCalledWith('fn_movil_enviar',
      { p_clave: a.clave, p_operacion: a.operacion, p_args: a.args, p_hecho_en: a.hecho_en })
    expect(puestas.Authorization).toBe(`Bearer ${token}`)
  })

  it('si el token no es del usuario de la sesión, no se envía', async () => {
    const rpc = vi.fn()
    const cliente = {
      auth: { getSession: async () => ({ data: { session: { user: { id: YO }, access_token: jwt('otra-cuenta') } } }) },
      rpc,
    } as unknown as SupabaseClient
    const r = await enviarPendientes(await con(anotacion()), enviarConSupabase(cliente), YO)
    expect(rpc).not.toHaveBeenCalled()
    expect(r.parada).toBe('CUENTA')
  })

  it('con supabase-js real: si la cuenta cambia entre comprobar y enviar, la petición sale con el token comprobado', async () => {
    // Cliente de verdad, con un almacén de sesión en memoria y un fetch que apunta las cabeceras.
    const almacen = new Map<string, string>()
    const sesionDe = (id: string) => JSON.stringify({
      access_token: jwt(id), refresh_token: 'r', token_type: 'bearer', expires_in: 3600,
      expires_at: Math.floor(Date.now() / 1000) + 3600, user: { id, aud: 'authenticated', role: 'authenticated' },
    })
    almacen.set('prueba-sesion', sesionDe(YO))
    const vistas: string[] = []
    const cliente = createClient('https://ejemplo.supabase.co', 'sb_publishable_ficticia', {
      auth: { storageKey: 'prueba-sesion', persistSession: true, autoRefreshToken: false, detectSessionInUrl: false,
        storage: { getItem: (k) => almacen.get(k) ?? null, setItem: (k, v) => { almacen.set(k, v) }, removeItem: (k) => { almacen.delete(k) } } },
      global: {
        fetch: async (_url, init) => {
          vistas.push(new Headers(init?.headers).get('Authorization') ?? '')
          return new Response(JSON.stringify({ estado: 'APLICADA', resultado: 1, conflicto_id: null }),
            { status: 200, headers: { 'Content-Type': 'application/json' } })
        },
      },
    })
    // Justo después de comprobar la sesión (YO), el móvil pasa a tener la de otra cuenta.
    const leer = cliente.auth.getSession.bind(cliente.auth)
    let primera = true
    cliente.auth.getSession = (async () => {
      const r = await leer()
      if (primera) { primera = false; almacen.set('prueba-sesion', sesionDe('otra-cuenta')) }
      return r
    }) as typeof cliente.auth.getSession
    const al = await con(anotacion())
    await enviarPendientes(al, enviarConSupabase(cliente), YO)
    expect(vistas).toEqual([`Bearer ${jwt(YO)}`])
  })

  it('apertura confirmada pero el reintento se cruza (clave repetida, 409): sigue pendiente y la dependiente recibe el id', async () => {
    const abrir = anotacion({ operacion: 'trabajo_abrir', args: { plan_id: '9001-01-01', tipo: 'MANTENIMIENTO', nivel_detalle: 'CANTIDAD', cantidad: 1 } })
    const recoger = anotacion({ args: { trabajo_id: { $resultado: abrir.clave }, fecha: '2026-12-02' } })
    const al = await con(abrir, recoger)
    const duplicada = { data: null, error: { message: 'duplicate key value violates unique constraint', code: '23505' }, status: 409 }
    const enviar = vi.fn<EnviarRpc>()
      .mockResolvedValueOnce(duplicada)                 // el reenvío choca con el primero, que se confirmó
      .mockResolvedValueOnce(aplicada(55))              // el siguiente intento recibe el resultado confirmado
      .mockResolvedValueOnce(aplicada(2))
    const r1 = await enviarPendientes(al, enviar, YO)
    expect(r1).toMatchObject({ rechazadas: 0, pendientes: 2 })
    expect((await al.todas()).map((x) => x.estado)).toEqual(['PENDIENTE', 'PENDIENTE'])
    await enviarPendientes(al, enviar, YO)
    expect(enviar.mock.calls.map(([x]) => x.clave)).toEqual([abrir.clave, abrir.clave, recoger.clave])
    expect(enviar.mock.calls[2][1]).toEqual({ trabajo_id: 55, fecha: '2026-12-02' })
    expect((await al.todas()).map((x) => x.estado)).toEqual(['REGISTRADA', 'REGISTRADA'])
  })

  it('si la clave repetida persiste muchas veces seguidas, se da por no aplicada', async () => {
    const al = await con(anotacion())
    const enviar = vi.fn<EnviarRpc>(async () => ({ data: null, error: { message: 'duplicate key', code: '23505' }, status: 409 }))
    for (let i = 0; i < MAX_DUPLICADOS; i++) await enviarPendientes(al, enviar, YO)
    expect((await al.todas())[0].estado).toBe('RECHAZADA')
    expect(enviar).toHaveBeenCalledTimes(MAX_DUPLICADOS)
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
    [{ status: 409, error: { message: 'duplicate key', code: '23505' } }, 'DUPLICADO'],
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

// AUD-03 (#557): la foto o la firma solo se borra del móvil cuando ya consta que llegó.
describe('copia local de fotos y firmas', () => {
  const foto = { datos: new Uint8Array([1, 2, 3]).buffer, tipo: 'image/jpeg' }
  for (const operacion of ['foto_registrar', 'justificante_registrar'] as const) {
    it(`${operacion}: si el móvil se corta al anotar el acuse, la copia sigue y el reintento la encuentra`, async () => {
      const a = anotacion({ operacion, args: { tabla: 'trabajos', registro_id: 1 } })
      const al = await con(a)
      await al.guardarFoto(a.clave, foto as never)
      const guardar = al.guardar.bind(al)
      al.guardar = async () => { throw new Error('se cortó') }
      await expect(enviarPendientes(al, async () => aplicada(5), YO)).rejects.toThrow('se cortó')
      expect(await al.leerFoto(a.clave)).not.toBeNull()
      al.guardar = guardar
      const vista: unknown[] = []
      await enviarPendientes(al, async (x) => { vista.push(await al.leerFoto(x.clave)); return aplicada(5) }, YO)
      expect(vista[0]).not.toBeNull()
      expect((await al.todas())[0].estado).toBe('REGISTRADA')
      expect(await al.leerFoto(a.clave)).toBeNull()
    })
  }

  it('si se corta entre anotar y borrar, la copia suelta se quita después, y la de una pendiente no se toca', async () => {
    const hecha = anotacion({ operacion: 'foto_registrar', estado: 'REGISTRADA', enviada_en: '2026-12-01T00:00:00Z' })
    const pendiente = anotacion({ operacion: 'foto_registrar' })
    const al = await con(hecha, pendiente)
    await al.guardarFoto(hecha.clave, foto as never)
    await al.guardarFoto(pendiente.clave, foto as never)
    await limpiarAntiguas(al, Date.parse('2026-12-02T00:00:00Z'))
    expect(await al.leerFoto(hecha.clave)).toBeNull()
    expect(await al.leerFoto(pendiente.clave)).not.toBeNull()
  })
})
