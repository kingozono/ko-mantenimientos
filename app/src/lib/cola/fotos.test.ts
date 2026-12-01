// Fotos en la cola (#41): subida al depósito + fn_foto_registrar, con la misma clave en cada
// reintento. Solo datos ficticios.
import { describe, expect, it } from 'vitest'
import { AlmacenIndexedDB, AlmacenMemoria } from './almacen'
import { enviarConSupabase, enviarPendientes } from './envio'
import { rutaFoto, yaSubida } from './fotos'
import type { Anotacion } from './tipos'
import { clienteFalso } from '../../pruebas/clienteFalso'

const U = '00000000-0000-4000-8000-000000000001'          // usuario de la sesión del cliente falso
const CLAVE = '00000000-0000-4000-8000-0000000000f1'
const foto = () => ({ datos: new Uint8Array([0xff, 0xd8, 0xff, 0xd9]).buffer, tipo: 'image/jpeg' })
const sinRed = { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }

function anotacion(extra: Partial<Anotacion> = {}): Anotacion {
  return { clave: CLAVE, operacion: 'foto_registrar', args: { tabla: 'trabajo_equipos', registro_id: 12 },
    hecho_en: '2026-12-02T09:00:00.000Z', usuario_id: U, descripcion: 'Foto · trabajo 52', orden: 1,
    estado: 'PENDIENTE', intentos: 0, ...extra }
}

async function preparar(opciones: Parameters<typeof clienteFalso>[0] = {}, a = anotacion()) {
  const almacen = new AlmacenMemoria()
  await almacen.guardarFoto(a.clave, foto())
  await almacen.guardar(a)
  const f = clienteFalso({ sesionInicial: true, ...opciones })
  const enviar = enviarConSupabase(f.cliente, almacen)
  return { almacen, f, enviar }
}

describe('fotos en la cola', () => {
  it('sube al depósito «fotos» en tabla/registro/<clave>.jpg, la registra y queda ENVIADA; el fichero sale del móvil', async () => {
    const llamadas: [string, Record<string, unknown>][] = []
    const { almacen, f, enviar } = await preparar({ rpc: async (fn, args) => { llamadas.push([fn, args]); return { data: 7, error: null, status: 200 } } })
    const r = await enviarPendientes(almacen, enviar, U)
    expect(r).toMatchObject({ enviadas: 1, pendientes: 0 })
    const ruta = `trabajo_equipos/12/${CLAVE}.jpg`
    expect(f.subidas).toEqual([{ bucket: 'fotos', ruta, opciones: expect.objectContaining({ upsert: false, contentType: 'image/jpeg' }) }])
    expect(llamadas).toEqual([['fn_foto_registrar', { p_clave: CLAVE, p_ruta: ruta }]])
    // Con el token comprobado, en la subida y en el registro.
    expect((f.subidas[0].opciones.headers as Record<string, string>).Authorization).toMatch(/^Bearer x\./)
    expect(f.cabeceras[0].Authorization).toMatch(/^Bearer x\./)
    const [a] = await almacen.todas()
    expect(a).toMatchObject({ estado: 'REGISTRADA', resultado: 7 })
    expect(await almacen.leerFoto(CLAVE)).toBeNull()
  })

  it('sin red al subir: sigue pendiente, con su foto, y no se registra nada', async () => {
    const llamadas: string[] = []
    const { almacen, enviar } = await preparar({
      subida: async () => ({ data: null, error: { name: 'StorageUnknownError', message: 'Failed to fetch' } }),
      rpc: async (fn) => { llamadas.push(fn); return { data: 1, error: null, status: 200 } },
    })
    const r = await enviarPendientes(almacen, enviar, U)
    expect(r).toMatchObject({ enviadas: 0, pendientes: 1, parada: 'SIN_RED' })
    expect(llamadas).toEqual([])
    expect((await almacen.todas())[0].estado).toBe('PENDIENTE')
    expect(await almacen.leerFoto(CLAVE)).not.toBeNull()
  })

  it('reintento tras subir pero sin registrar: la subida dice «ya existe» (409), es correcto y se registra con la misma clave', async () => {
    let n = 0
    const llamadas: Record<string, unknown>[] = []
    const { almacen, f, enviar } = await preparar({
      rpc: async (_fn, args) => { llamadas.push(args); return ++n === 1 ? sinRed : { data: 9, error: null, status: 200 } },
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 0, parada: 'SIN_RED' })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 1, pendientes: 0 })
    expect(f.subidas.map((s) => s.ruta)).toEqual([`trabajo_equipos/12/${CLAVE}.jpg`, `trabajo_equipos/12/${CLAVE}.jpg`])
    expect(f.deposito.size).toBe(1)                                   // un solo fichero
    expect(llamadas).toEqual([llamadas[0], llamadas[0]])              // misma clave y ruta
    expect((await almacen.todas())[0]).toMatchObject({ estado: 'REGISTRADA', resultado: 9 })
  })

  it('«La foto todavía no está subida» al registrar: se vuelve a intentar más tarde', async () => {
    const { almacen, enviar } = await preparar({
      rpc: async () => ({ data: null, error: { message: 'La foto todavía no está subida: vuelve a intentarlo', code: 'P0001' }, status: 400 }),
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ enviadas: 0, rechazadas: 0, parada: 'SIN_RED' })
    expect((await almacen.todas())[0].estado).toBe('PENDIENTE')
  })

  it('rechazo del servidor (clave usada con otros datos): queda «No enviada», visible', async () => {
    const { almacen, enviar } = await preparar({
      rpc: async () => ({ data: null, error: { message: `La clave ${CLAVE} ya se usó con otros datos`, code: 'P0001' }, status: 400 }),
    })
    expect(await enviarPendientes(almacen, enviar, U)).toMatchObject({ rechazadas: 1 })
    expect((await almacen.todas())[0]).toMatchObject({ estado: 'RECHAZADA', ultimo_error: expect.stringContaining('ya se usó') })
  })

  it('una foto de un equipo que se identificó sin cobertura espera a su identificación y usa su id', async () => {
    const ident: Anotacion = { ...anotacion(), clave: '00000000-0000-4000-8000-0000000000e1', operacion: 'trabajo_identificar',
      args: { trabajo_id: 52, modelo: 'Generador ficticio', numero_serie: null }, orden: 1 }
    const laFoto = anotacion({ args: { tabla: 'trabajo_equipos', registro_id: { $resultado: ident.clave } }, orden: 2 })
    const almacen = new AlmacenMemoria()
    await almacen.guardar(ident)
    await almacen.guardarFoto(laFoto.clave, foto())
    await almacen.guardar(laFoto)
    const f = clienteFalso({ sesionInicial: true, rpc: async (fn) => fn === 'fn_movil_enviar'
      ? { data: { estado: 'APLICADA', resultado: 77, conflicto_id: null }, error: null, status: 200 }
      : { data: 3, error: null, status: 200 } })
    expect(await enviarPendientes(almacen, enviarConSupabase(f.cliente, almacen), U)).toMatchObject({ enviadas: 2 })
    expect(f.subidas[0].ruta).toBe(`trabajo_equipos/77/${CLAVE}.jpg`)
  })

  it('ruta válida solo para las tablas permitidas y un registro numérico', () => {
    expect(rutaFoto('paradas', 5, CLAVE, 'image/png')).toBe(`paradas/5/${CLAVE}.png`)
    expect(rutaFoto('planes', 5, CLAVE, 'image/jpeg')).toBeNull()
    expect(rutaFoto('servicios', 'x', CLAVE, 'image/jpeg')).toBeNull()
    expect(rutaFoto('equipos', 5, CLAVE, 'image/gif')).toBeNull()
    expect(yaSubida({ statusCode: '409', message: 'The resource already exists' })).toBe(true)
    expect(yaSubida({ status: 403, message: 'new row violates row-level security policy' })).toBe(false)
  })

  it('el almacén del móvil (IndexedDB) guarda y borra la foto aparte de su anotación', async () => {
    const almacen = new AlmacenIndexedDB()
    await almacen.guardarFoto(CLAVE, foto())
    const leida = await almacen.leerFoto(CLAVE)
    expect(leida?.tipo).toBe('image/jpeg')
    expect(new Uint8Array(leida!.datos)).toEqual(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]))
    await almacen.borrarFoto(CLAVE)
    expect(await almacen.leerFoto(CLAVE)).toBeNull()
  })
})
