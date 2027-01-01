// Envío de la cola: de una en una, en el orden en que se hicieron, por `fn_movil_enviar`.
//  - APLICADA o CONFLICTO → enviada (no se reintenta).
//  - Error de red (o el servidor no responde) → sigue pendiente, con la MISMA clave; se para el envío
//    para no adelantar anotaciones posteriores.
//  - Sesión caducada → sigue pendiente; se para hasta que el usuario vuelva a entrar (#33).
//  - Clave repetida (23505/409: dos envíos de la misma anotación cruzados) → sigue pendiente; el
//    siguiente intento recibe el resultado ya confirmado.
//  - Rechazo del servidor (dato no válido) → RECHAZADA, visible; las demás siguen.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Almacen } from './almacen'
import type { Anotacion, MotivoParada, Referencia, RespuestaMovil, ResumenEnvio } from './tipos'
import { enviarFoto } from './fotos'
import { enviarJustificante } from './firmas'

type ErrorRpc = { message?: string; code?: string; details?: string; hint?: string } | null
export type RespuestaRpc = { data: unknown; error: ErrorRpc; status?: number }

export type EnviarRpc = (a: Anotacion, args: Record<string, unknown>) => Promise<RespuestaRpc>

/** Código propio: la sesión del cliente no es la de quien hizo la anotación. */
export const CODIGO_OTRA_CUENTA = 'KO_OTRA_CUENTA'

/** Usuario (`sub`) que lleva dentro un token de acceso, o null si no se puede leer. */
export function usuarioDelToken(token: string): string | null {
  const partes = token.split('.')
  if (partes.length !== 3) return null
  try {
    const json = atob(partes[1].replace(/-/g, '+').replace(/_/g, '/'))
    const sub = (JSON.parse(json) as { sub?: unknown }).sub
    return typeof sub === 'string' ? sub : null
  } catch {
    return null
  }
}

/**
 * Llamada real a la puerta única del móvil. `fn_movil_enviar` toma el autor de auth.uid() y no
 * sabe de quién era la anotación en el móvil; por eso:
 *  1. se lee la sesión y se comprueba que su usuario (y el `sub` de su token) es el de la anotación;
 *  2. la petición va con ESE token en la cabecera Authorization. supabase-js no la sustituye si ya
 *     viene puesta, así que aunque la cuenta del cliente cambie entre comprobar y enviar, el
 *     servidor ve la cuenta comprobada (y, si ese token ya no vale, responde 401: no se escribe nada).
 */
export function enviarConSupabase(cliente: SupabaseClient, almacen?: Almacen): EnviarRpc {
  return async (a, args) => {
    try {
      const { data: s } = await cliente.auth.getSession()
      const token = s.session?.access_token
      if (!token || s.session?.user.id !== a.usuario_id || usuarioDelToken(token) !== a.usuario_id) {
        return { data: null, error: { message: 'La sesión es de otra cuenta', code: CODIGO_OTRA_CUENTA }, status: -1 }
      }
      // Fotos (#41): depósito + fn_foto_registrar, con el mismo token comprobado.
      if (a.operacion === 'foto_registrar') return await enviarFoto(cliente, almacen, a, args, token)
      // Justificante (#320): firma al depósito «firmas» (si la hay) + fn_justificante_registrar.
      if (a.operacion === 'justificante_registrar') return await enviarJustificante(cliente, almacen, a, args, token)
      const r = await cliente
        .rpc('fn_movil_enviar', {
          p_clave: a.clave,
          p_operacion: a.operacion,
          p_args: args,
          p_hecho_en: a.hecho_en,
        })
        .setHeader('Authorization', `Bearer ${token}`)
      return { data: r.data, error: r.error as ErrorRpc, status: r.status }
    } catch (e) {
      return { data: null, error: { message: String((e as Error)?.message ?? e) }, status: 0 }
    }
  }
}

/**
 * Llamada directa (fuera de la cola), con la misma protección que la cola: solo si la sesión del
 * móvil es la de `usuarioId` (usuario y `sub` del token), y con ESE token fijado en Authorization
 * para que un cambio de cuenta entre comprobar y enviar no la haga con la otra cuenta.
 */
export async function rpcComoUsuario(cliente: SupabaseClient, usuarioId: string, fn: string,
  args: Record<string, unknown>): Promise<RespuestaRpc> {
  try {
    const { data: s } = await cliente.auth.getSession()
    const token = s.session?.access_token
    if (!token || s.session?.user.id !== usuarioId || usuarioDelToken(token) !== usuarioId) {
      return { data: null, error: { message: 'La sesión es de otra cuenta', code: CODIGO_OTRA_CUENTA }, status: -1 }
    }
    const r = await cliente.rpc(fn, args).setHeader('Authorization', `Bearer ${token}`)
    return { data: r.data, error: r.error as ErrorRpc, status: r.status }
  } catch (e) {
    return { data: null, error: { message: String((e as Error)?.message ?? e) }, status: 0 }
  }
}

export type Clase = 'OK' | 'SIN_RED' | 'SESION' | 'CUENTA' | 'DUPLICADO' | 'RECHAZO'

/**
 * Clave repetida en el servidor (23505 / 409): dos envíos de la MISMA anotación se cruzaron (p. ej.
 * se perdió la respuesta y el reintento llegó mientras el primero aún se guardaba). El primero se
 * confirmó, así que no es un rechazo: se deja pendiente y el siguiente intento recibe el resultado
 * ya confirmado (el servidor encuentra la clave). Solo tras varios seguidos se da por rechazada.
 */
export const MAX_DUPLICADOS = 5

/** Clasifica la respuesta del servidor. */
export function clasificar(r: RespuestaRpc): Clase {
  if (!r.error) return 'OK'
  const status = r.status ?? 0
  const code = r.error.code ?? ''
  const msg = (r.error.message ?? '').toLowerCase()
  if (code === CODIGO_OTRA_CUENTA) return 'CUENTA'
  // Sin respuesta, cortes, tiempo agotado, servidor caído o saturado: transitorio.
  if (status === 0 || status === 408 || status === 429 || status >= 500 || msg.includes('failed to fetch')) {
    return 'SIN_RED'
  }
  if (code === '23505' || status === 409) return 'DUPLICADO'
  // Token caducado o sin sesión.
  if (status === 401 || code === 'PGRST301' || code === 'PGRST302' || code === 'PGRST303' || msg.includes('jwt expired')) {
    return 'SESION'
  }
  return 'RECHAZO'
}

function esReferencia(v: unknown): v is Referencia {
  return typeof v === 'object' && v !== null && typeof (v as Referencia).$resultado === 'string'
}

type Resuelto = { tipo: 'ok'; args: Record<string, unknown> } | { tipo: 'esperar' } | { tipo: 'imposible'; motivo: string }

/** Sustituye las referencias {$resultado: clave} por el resultado de esa anotación, si ya se registró. */
export function resolverArgs(a: Anotacion, porClave: Map<string, Anotacion>): Resuelto {
  const args: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(a.args)) {
    const lista = Array.isArray(v) ? v : null
    const valores = lista ?? [v]
    const salida: unknown[] = []
    for (const x of valores) {
      if (!esReferencia(x)) { salida.push(x); continue }
      const d = porClave.get(x.$resultado)
      if (!d) return { tipo: 'imposible', motivo: 'Depende de una anotación que ya no está en el móvil' }
      if (d.estado === 'PENDIENTE') return { tipo: 'esperar' }
      if (d.estado !== 'REGISTRADA') return { tipo: 'imposible', motivo: `Depende de «${d.descripcion}», que no se aplicó` }
      salida.push(d.resultado)
    }
    args[k] = lista ? salida : salida[0]
  }
  return { tipo: 'ok', args }
}

function esRespuestaMovil(d: unknown): d is RespuestaMovil {
  return typeof d === 'object' && d !== null && ['APLICADA', 'CONFLICTO'].includes((d as RespuestaMovil).estado)
}

/**
 * Envía las anotaciones pendientes del usuario, en orden. Devuelve un resumen.
 * Las de otros usuarios (mismo móvil, otra cuenta) no se tocan.
 * `sigueSiendo` se consulta antes de cada envío: si la sesión ya no es de `usuarioId` (cerró sesión
 * o entró otra cuenta a mitad del lote), se para y lo que queda sigue pendiente.
 */
export async function enviarPendientes(
  almacen: Almacen, enviar: EnviarRpc, usuarioId: string, sigueSiendo: () => boolean = () => true,
): Promise<ResumenEnvio> {
  const todas = await almacen.todas()
  const porClave = new Map(todas.map((a) => [a.clave, a]))
  let enviadas = 0
  let rechazadas = 0
  let parada: MotivoParada = null

  for (const a of todas) {
    if (a.estado !== 'PENDIENTE' || a.usuario_id !== usuarioId) continue

    const r = resolverArgs(a, porClave)
    if (r.tipo === 'esperar') continue          // su anterior sigue pendiente: va después
    if (r.tipo === 'imposible') {
      a.estado = 'RECHAZADA'
      a.ultimo_error = r.motivo
      await almacen.guardar(a)
      rechazadas++
      continue
    }

    if (!sigueSiendo()) { parada = 'CUENTA'; break }
    const resp = await enviar(a, r.args)
    const clase = clasificar(resp)
    if (clase === 'CUENTA') { parada = 'CUENTA'; break }   // no se llegó a enviar: nada cambia
    a.intentos += 1

    if (clase === 'OK' && esRespuestaMovil(resp.data)) {
      a.duplicados = undefined
      a.estado = resp.data.estado === 'APLICADA' ? 'REGISTRADA' : 'CONFLICTO'
      a.resultado = resp.data.resultado
      a.conflicto_id = resp.data.conflicto_id
      a.enviada_en = new Date().toISOString()
      a.ultimo_error = undefined
      await almacen.guardar(a)
      // AUD-03 (#557): primero queda anotado que llegó y solo entonces se borra la copia. Si el móvil se corta antes, el reintento (misma
      // clave) encuentra la foto o la firma; si se corta después, la copia suelta la quita limpiarAntiguas.
      if (CON_FICHERO.includes(a.operacion)) await almacen.borrarFoto(a.clave).catch(() => undefined)
      enviadas++
      continue
    }
    if (clase === 'OK') {
      // Respuesta sin la forma esperada: no se da por enviada; se reintenta con la misma clave.
      a.ultimo_error = 'Respuesta inesperada del servidor'
      await almacen.guardar(a)
      parada = 'SIN_RED'
      break
    }
    if (clase === 'DUPLICADO' && (a.duplicados ?? 0) + 1 < MAX_DUPLICADOS) {
      a.duplicados = (a.duplicados ?? 0) + 1
      a.ultimo_error = 'Se cruzó con otro envío de esta misma anotación: se comprueba en el siguiente intento'
      await almacen.guardar(a)
      parada = 'SIN_RED'
      break                                     // las dependientes esperan al resultado confirmado
    }
    if (clase === 'SIN_RED' || clase === 'SESION') {
      a.ultimo_error = clase === 'SIN_RED' ? 'Sin conexión: se reintentará' : 'Sesión caducada: entra de nuevo'
      await almacen.guardar(a)
      parada = clase
      break                                     // no adelantar a las siguientes
    }
    a.estado = 'RECHAZADA'
    a.ultimo_error = resp.error?.message || 'El servidor no la aceptó'
    await almacen.guardar(a)
    rechazadas++
  }

  const pendientes = (await almacen.todas()).filter((a) => a.estado === 'PENDIENTE' && a.usuario_id === usuarioId).length
  return { enviadas, rechazadas, pendientes, parada }
}

/** Operaciones que llevan un fichero guardado en el móvil (foto o firma). */
const CON_FICHERO: readonly string[] = ['foto_registrar', 'justificante_registrar']

const TREINTA_DIAS = 30 * 24 * 3600 * 1000

/** Limpia del móvil las anotaciones ya registradas hace más de 30 días que nadie referencia. */
export async function limpiarAntiguas(almacen: Almacen, ahora = Date.now()): Promise<number> {
  const todas = await almacen.todas()
  const referenciadas = new Set<string>()
  for (const a of todas) {
    if (a.estado !== 'PENDIENTE') continue
    for (const v of Object.values(a.args)) {
      for (const x of Array.isArray(v) ? v : [v]) if (esReferencia(x)) referenciadas.add(x.$resultado)
    }
  }
  let n = 0
  for (const a of todas) {
    // La copia que pudo quedar si el móvil se cortó entre anotar que llegó y borrarla.
    if (CON_FICHERO.includes(a.operacion) && (a.estado === 'REGISTRADA' || a.estado === 'CONFLICTO')) await almacen.borrarFoto(a.clave).catch(() => undefined)
    if (a.estado === 'REGISTRADA' && a.enviada_en && ahora - Date.parse(a.enviada_en) > TREINTA_DIAS && !referenciadas.has(a.clave)) {
      await almacen.borrar(a.clave)
      await almacen.borrarFoto(a.clave).catch(() => undefined)
      n++
    }
  }
  return n
}
