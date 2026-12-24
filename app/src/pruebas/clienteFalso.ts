// Cliente de Supabase de mentira para las pruebas: sin red, sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'
import { consultaFalsa } from './consultaFalsa'

type Perfil = { nombre: string; rol: string; activo: boolean } | null
type Oyente = (evento: string, sesion: unknown) => void

export function clienteFalso(opciones: {
  contrasenaBuena?: string
  perfil?: Perfil
  errorEntrar?: { name?: string; status?: number; code?: string; message?: string }
  /** Cómo falla signOut: 'conserva' devuelve error y deja la sesión; 'borra' devuelve error pero la borra; 'lanza' lanza. */
  falloSalir?: 'conserva' | 'borra' | 'lanza'
  sesionInicial?: boolean
  tablas?: Record<string, unknown[]>
  errorTabla?: string
  paradasSinMotivo?: boolean
  /** Base sin esa columna todavía (migración sin aplicar): leerla da el error 42703. */
  sinColumna?: { tabla: string; columna: string }
  /** Límite de filas por respuesta, como PostgREST (1.000 en Supabase). Por defecto, sin límite. */
  maxFilas?: number
  /** Sin cobertura: toda lectura falla como sin red (status 0). */
  sinRed?: boolean
  /** Subida al depósito (Storage). Por defecto, guarda la ruta y responde bien; «ya existe» si se repite. */
  subida?: (ruta: string, opciones: Record<string, unknown>) => Promise<{ data: unknown; error: unknown }>
  /** Vuelta de Google: cómo responde exchangeCodeForSession. Por defecto, entra con la sesión de prueba. */
  canje?: 'ok' | { name?: string; code?: string; status?: number; message: string }
  /** Respuesta de signInWithOAuth (por defecto, sin error: «se va a Google»). */
  errorOAuth?: { name?: string; code?: string; status?: number; message: string }
  /** Recuperación de contraseña (#206): la vuelta del enlace es de recuperación; errores de pedirla y de guardarla. */
  recuperacion?: { vuelta?: boolean; errorPedir?: { name?: string; code?: string; status?: number; message: string }; errorGuardar?: { name?: string; code?: string; status?: number; message: string } }
  /** Cómo responde la renovación del token (refreshSession). Por defecto, renueva. */
  renovar?: 'ok' | 'caducada' | 'sin_red'
  /** Se llama al empezar la renovación (p. ej. para que «otra pestaña» cambie de cuenta mientras tanto). */
  alRenovar?: () => void
  /** #322: si el servidor admite la firma (fn_capacidad_justificantes). Por defecto, sí. */
  firma?: boolean
  /** Respuesta de las funciones (rpc). Por defecto, fn_movil_enviar responde APLICADA. */
  rpc?: (fn: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: unknown; status: number }>
  /** Funciones del servidor (functions.invoke): devuelve { data, error } como supabase-js. */
  funciones?: (nombre: string, opciones: { body?: unknown }) => Promise<{ data: unknown; error: unknown }>
} = {}) {
  const { contrasenaBuena = 'buena', perfil = { nombre: 'Persona ficticia', rol: 'administracion', activo: true } } = opciones
  const sesion = {
    user: { id: '00000000-0000-4000-8000-000000000001', email: 'oficina@example.com' },
    // Token de mentira con el usuario dentro (sub), como el de Supabase.
    access_token: `x.${btoa(JSON.stringify({ sub: '00000000-0000-4000-8000-000000000001' }))}.y`,
  }
  let actual: unknown = opciones.sesionInicial ? sesion : null
  const oyentes: Oyente[] = []
  const avisar = (ev: string) => oyentes.forEach((o) => o(ev, actual))

  const auth = {
    refreshSession: vi.fn(async () => {
      opciones.alRenovar?.()
      const modo = opciones.renovar ?? 'ok'
      if (modo === 'sin_red') return { data: { session: null }, error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } }
      if (modo === 'caducada' || !actual) return { data: { session: null }, error: { name: 'AuthApiError', status: 400, code: 'refresh_token_not_found', message: 'Invalid Refresh Token' } }
      setTimeout(() => avisar('TOKEN_REFRESHED'), 0)
      return { data: { session: actual }, error: null }
    }),
    getSession: vi.fn(async () => ({ data: { session: actual }, error: null })),
    onAuthStateChange: vi.fn((o: Oyente) => {
      oyentes.push(o)
      return { data: { subscription: { unsubscribe: () => oyentes.splice(oyentes.indexOf(o), 1) } } }
    }),
    signInWithOAuth: vi.fn(async (_o: unknown) => ({ data: { provider: 'google', url: 'https://ejemplo.supabase.co/auth/v1/authorize' }, error: opciones.errorOAuth ?? null })),
    exchangeCodeForSession: vi.fn(async (_code: string) => {
      const c = opciones.canje ?? 'ok'
      if (c !== 'ok') return { data: { session: null, user: null }, error: c }
      actual = sesion
      setTimeout(() => avisar(opciones.recuperacion?.vuelta ? 'PASSWORD_RECOVERY' : 'SIGNED_IN'), 0)
      return { data: { session: sesion, user: sesion.user }, error: null }
    }),
    resetPasswordForEmail: vi.fn(async (_email: string, _o?: unknown) => ({ data: {}, error: opciones.recuperacion?.errorPedir ?? null })),
    updateUser: vi.fn(async (_a: { password: string }) => ({ data: { user: actual ? sesion.user : null }, error: opciones.recuperacion?.errorGuardar ?? null })),
    signInWithPassword: vi.fn(async ({ password }: { email: string; password: string }) => {
      if (opciones.errorEntrar) return { data: {}, error: opciones.errorEntrar }
      if (password !== contrasenaBuena) {
        return { data: {}, error: { name: 'AuthApiError', status: 400, code: 'invalid_credentials', message: 'Invalid login credentials' } }
      }
      actual = sesion
      setTimeout(() => avisar('SIGNED_IN'), 0)
      return { data: { session: sesion }, error: null }
    }),
    signOut: vi.fn(async () => {
      if (opciones.falloSalir === 'lanza') throw new TypeError('Failed to fetch')
      if (opciones.falloSalir === 'conserva') return { error: { name: 'AuthApiError', status: 500, message: 'error' } }
      actual = null
      if (opciones.falloSalir === 'borra') {
        setTimeout(() => avisar('SIGNED_OUT'), 0)
        return { error: { name: 'AuthRetryableFetchError', status: 0, message: 'Failed to fetch' } }
      }
      setTimeout(() => avisar('SIGNED_OUT'), 0)
      return { error: null }
    }),
  }
  // Cambio de cuenta (como si se entrara con otra en otra pestaña): nueva sesión guardada y aviso.
  const cambiarCuenta = (id: string, email = 'otra@example.com') => {
    actual = { user: { id, email }, access_token: `x.${btoa(JSON.stringify({ sub: id }))}.y` }
    avisar('SIGNED_IN')
  }
  // Supabase no pudo renovar la sesión por su cuenta (caducada o revocada): la borra y avisa.
  const perderSesion = () => { actual = null; avisar('SIGNED_OUT') }
  // Lectura de perfiles en espera hasta que la prueba la suelte (consulta lenta).
  let espera: Promise<void> | null = null
  const retenerPerfiles = () => { let soltar!: () => void; espera = new Promise((r) => { soltar = r }); return () => { espera = null; soltar() } }
  const perfiles = () => consultaFalsa([...(perfil ? [{ id: sesion.user.id, ...perfil }] : []),
    ...((opciones.tablas?.usuarios ?? []) as Record<string, unknown>[])])
  // usuarios: el perfil de quien entra. Resto: tablas en memoria (ver consultaFalsa.ts).
  const from = vi.fn((tabla: string) => {
    if (opciones.sinRed) return consultaFalsa([], 'TypeError: Failed to fetch', 0)
    // Borrador de fechas (20261223190000): si la prueba no pone la vista, la base es una sin esa migración.
    // Y lo mismo con las familias y grupos de artículos (20261224110000).
    if (['v_planes_borradores', 'v_familias_articulos', 'v_grupos_articulos'].includes(tabla) && !opciones.tablas?.[tabla]) {
      return consultaFalsa([], { code: 'PGRST205', message: `Could not find the table 'public.${tabla}' in the schema cache` }, 404)
    }
    if (tabla !== 'usuarios') {
      const filas = (opciones.tablas?.[tabla] ?? []) as Record<string, unknown>[]
      const q = consultaFalsa(filas, opciones.errorTabla ?? null, 400, opciones.maxFilas)
      if (tabla === 'paradas' && opciones.paradasSinMotivo) {
        const select = q.select
        q.select = (columnas) => columnas?.includes('aplazada_motivo')
          ? consultaFalsa([], { code: '42703', message: 'column paradas.aplazada_motivo does not exist' }) : select(columnas)
      }
      const sin = opciones.sinColumna
      if (sin && tabla === sin.tabla) {
        const select = q.select
        q.select = (columnas) => columnas?.includes(sin.columna)
          ? consultaFalsa([], { code: '42703', message: `column ${sin.tabla}.${sin.columna} does not exist` }) : select(columnas)
      }
      return q
    }
    const q = perfiles()
    const esperar = espera
    if (!esperar) return q
    const then = q.then.bind(q)
    q.then = ((ok, mal) => esperar.then(() => then(ok, mal))) as typeof q.then
    return q
  })
  // Funciones (rpc): cada prueba pone su respuesta; por defecto, fn_movil_enviar responde APLICADA.
  // Como en supabase-js, devuelve algo que se puede esperar y admite setHeader (se apunta la cabecera).
  const cabeceras: Record<string, string>[] = []
  const rpc = vi.fn((fn: string, args: Record<string, unknown>) => {
    const puestas: Record<string, string> = {}
    cabeceras.push(puestas)
    const respuesta = () => Promise.resolve(fn === 'fn_capacidad_justificantes'
      ? (opciones.sinRed ? { data: null, error: { message: 'TypeError: Failed to fetch' }, status: 0 }
        : { data: opciones.firma ?? true, error: null, status: 200 })
      : opciones.rpc
      ? opciones.rpc(fn, args)
      : { data: { estado: 'APLICADA', resultado: null, conflicto_id: null }, error: null, status: 200 })
    const b = {
      setHeader: (k: string, v: string) => { puestas[k] = v; return b },
      then: <T,>(ok: (r: unknown) => T, mal?: (e: unknown) => T) => respuesta().then(ok, mal),
    }
    return b
  })
  // Depósito (Storage): como el real, no sobrescribe (upsert false) y dice «ya existe» (409).
  const deposito = new Map<string, Blob>()
  const subidas: { bucket: string; ruta: string; opciones: Record<string, unknown> }[] = []
  const storage = {
    from: (bucket: string) => ({
      upload: vi.fn(async (ruta: string, cuerpo: Blob, opc: Record<string, unknown> = {}) => {
        subidas.push({ bucket, ruta, opciones: opc })
        if (opciones.subida) return opciones.subida(ruta, opc)
        if (deposito.has(ruta)) return { data: null, error: { name: 'StorageApiError', message: 'The resource already exists', status: 400, statusCode: '409' } }
        deposito.set(ruta, cuerpo)
        return { data: { path: ruta }, error: null }
      }),
      createSignedUrl: vi.fn(async (ruta: string) => ({ data: { signedUrl: `https://firmado.invalid/${bucket}/${ruta}` }, error: null })),
      download: vi.fn(async (ruta: string) => deposito.has(ruta) ? { data: deposito.get(ruta) as Blob, error: null }
        : { data: null, error: { name: 'StorageApiError', message: 'Object not found' } }),
    }),
  }
  const functions = {
    invoke: vi.fn(async (nombre: string, o: { body?: unknown } = {}) =>
      opciones.funciones ? opciones.funciones(nombre, o) : { data: null, error: { name: 'FunctionsFetchError', message: 'sin función' } }),
  }
  return { cliente: { auth, from, rpc, storage, functions } as unknown as SupabaseClient, functions, auth, from, rpc, cabeceras, cambiarCuenta, perderSesion, retenerPerfiles, deposito, subidas }
}
