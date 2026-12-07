// Sesión: quién ha entrado y con qué perfil (tabla `usuarios`: nombre, rol, activo).
// Sin perfil activo no se entra: se cierra la sesión (las altas las da administración).
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { MENSAJES, mensajeDeCambioContrasena, mensajeDeError, mensajeDeRecuperacion, mensajeDeVueltaOAuth } from './errores'

export type Rol = 'administracion' | 'oficina' | 'tecnico'
export type Perfil = {
  id: string; email: string; nombre: string; rol: Rol
  /** Solo con una vista prestada (#252): el rol real es administración y `rol` es la vista elegida. */
  rolReal?: Rol
}

/** Administración y oficina usan las pantallas de la oficina. */
export function esOficina(rol: Rol): boolean {
  return rol === 'administracion' || rol === 'oficina'
}

/**
 * Quien puede hacer el trabajo de campo (recogida, taller, entrega y resultado): el técnico y, mientras
 * administración lo hace todo, también administración. La base de datos ya lo permite a cualquier perfil
 * activo (fn_movil_enviar solo limita al técnico a sus trabajos); esto solo abre las pantallas.
 */
export function haceDeTecnico(rol: Rol): boolean {
  return rol === 'tecnico' || rol === 'administracion'
}

export type EstadoSesion =
  | { tipo: 'cargando' }
  | { tipo: 'fuera'; aviso?: string }
  | { tipo: 'dentro'; perfil: Perfil }

type ValorSesion = {
  estado: EstadoSesion
  entrar: (email: string, contrasena: string) => Promise<string | null>
  /** Entrar con la cuenta de Google Workspace (@kingozono.com). null si se va a Google; si no, el motivo. */
  entrarConGoogle: () => Promise<string | null>
  /** Se ha abierto el enlace de «He olvidado mi contraseña»: toca elegir la contraseña nueva (#206). */
  recuperando: boolean
  /** Pide el correo con el enlace. null si se envió (el mismo mensaje exista o no la cuenta); si no, el motivo. */
  pedirRecuperacion: (email: string) => Promise<string | null>
  /** Guarda la contraseña nueva. null si quedó guardada y se sigue dentro; si no, el motivo. */
  cambiarContrasena: (nueva: string) => Promise<string | null>
  /** null si la sesión quedó cerrada en este dispositivo; si no, el motivo. */
  salir: () => Promise<string | null>
  /**
   * El servidor ha dicho que la sesión de `usuarioId` ya no vale (#33). Si se permite, primero se
   * intenta renovar: 'renovada' → se sigue dentro y se reenvía; 'sin_red' → no se pudo ni preguntar,
   * se sigue dentro y se reintenta. Si no, se sale SOLO de este dispositivo y la pantalla de entrar
   * avisa de que caducó ('fuera'). Nada de lo anotado se pierde: está en la cola del móvil.
   */
  caducar: (usuarioId: string, permitirRenovar: boolean) => Promise<ResultadoCaducar>
  /**
   * Vista por perfil (#252, opción A): administración ve el menú y las pantallas de oficina o técnico.
   * Solo cambia lo que se muestra: la sesión y los permisos de la base de datos siguen siendo los de
   * administración y todo lo que se haga queda con su autor real. Fuera de administración no hace nada.
   */
  cambiarVista: (vista: Rol) => void
}

export type ResultadoCaducar = 'renovada' | 'sin_red' | 'fuera'

const Contexto = createContext<ValorSesion | null>(null)

const CLAVE_VISTA = 'ko-mto-vista'
function leerVista(usuarioId: string): Rol | null {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE_VISTA) ?? 'null') as { usuarioId: string; vista: Rol } | null
    return x && x.usuarioId === usuarioId && (x.vista === 'oficina' || x.vista === 'tecnico') ? x.vista : null
  } catch { return null }
}
function guardarVista(usuarioId: string, vista: Rol) {
  try {
    if (vista === 'administracion') localStorage.removeItem(CLAVE_VISTA)
    else localStorage.setItem(CLAVE_VISTA, JSON.stringify({ usuarioId, vista }))
  } catch { /* nada */ }
}

/** Perfil que ven las pantallas: con una vista prestada, el rol de la vista y el real aparte. */
export function perfilConVista(p: Perfil, vista: Rol | null): Perfil {
  if (p.rol !== 'administracion' || !vista || vista === 'administracion') return p
  return { ...p, rol: vista, rolReal: 'administracion' }
}

export function useSesion(): ValorSesion {
  const v = useContext(Contexto)
  if (!v) throw new Error('useSesion fuera de <ProveedorSesion>')
  return v
}

type LecturaPerfil = { tipo: 'ok'; perfil: Perfil } | { tipo: 'no' } | { tipo: 'sin_red' }

async function leerPerfil(cliente: SupabaseClient, sesion: Session): Promise<LecturaPerfil> {
  let r: { data: { nombre: string; rol: string; activo: boolean } | null; error: { message?: string } | null; status: number }
  try {
    r = await cliente.from('usuarios').select('nombre, rol, activo').eq('id', sesion.user.id).maybeSingle()
  } catch {
    return { tipo: 'sin_red' }
  }
  const { data, error, status } = r
  // Sin cobertura (o servidor caído) no es «no tienes cuenta»: no se cierra la sesión por eso.
  if (error && (status === 0 || status >= 500 || (error.message ?? '').toLowerCase().includes('fetch'))) return { tipo: 'sin_red' }
  if (error || !data || data.activo !== true) return { tipo: 'no' }
  if (data.rol !== 'administracion' && data.rol !== 'oficina' && data.rol !== 'tecnico') return { tipo: 'no' }
  return { tipo: 'ok', perfil: { id: sesion.user.id, email: sesion.user.email ?? '', nombre: data.nombre, rol: data.rol } }
}

// Último perfil comprobado en este dispositivo: permite abrir la app sin cobertura (p. ej. la ruta
// del día guardada) con la MISMA sesión guardada por Supabase. Solo vale si el usuario de esa sesión
// es el del perfil; al haber red se vuelve a comprobar y, si ya no tiene acceso, se sale.
const CLAVE_PERFIL = 'ko-mto-perfil'

function guardarPerfil(p: Perfil) {
  try { localStorage.setItem(CLAVE_PERFIL, JSON.stringify({ id: p.id, nombre: p.nombre, rol: p.rol })) } catch { /* nada */ }
}
function leerPerfilGuardado(sesion: Session): Perfil | null {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE_PERFIL) ?? 'null') as { id: string; nombre: string; rol: Rol } | null
    return x && x.id === sesion.user.id ? { ...x, email: sesion.user.email ?? '' } : null
  } catch {
    return null
  }
}
/** Dominio de Google Workspace que se propone a Google (solo es una pista: lo que manda es el cliente
 *  OAuth «Interno» y que la cuenta esté dada de alta en Supabase, con el registro libre desactivado). */
export const DOMINIO_GOOGLE = 'kingozono.com'
const PARAMETROS_VUELTA = ['code', 'state', 'error', 'error_code', 'error_description']

/**
 * Vuelta de Google: si la URL trae `?code=…`, se canjea por la sesión (PKCE: solo vale en el navegador
 * que empezó la entrada); si trae `?error=…`, se traduce. En los dos casos se limpia la URL para que
 * recargar no repita nada. Devuelve el aviso para la pantalla de entrar, o null.
 */
async function recogerVueltaOAuth(cliente: SupabaseClient): Promise<string | null> {
  if (typeof window === 'undefined') return null
  const url = new URL(window.location.href)
  const q = url.searchParams
  // Supabase puede devolver el error en la query o en el fragmento (#error=…).
  const h = new URLSearchParams(url.hash.startsWith('#') ? url.hash.slice(1) : '')
  const code = q.get('code')
  const error = q.get('error') ?? h.get('error')
  const codigoError = q.get('error_code') ?? h.get('error_code') ?? ''
  const descripcion = q.get('error_description') ?? h.get('error_description') ?? ''
  if (!code && !error) return null
  for (const k of PARAMETROS_VUELTA) q.delete(k)
  if (h.get('error')) url.hash = ''
  window.history.replaceState(window.history.state, '', url.pathname + (q.toString() ? `?${q}` : '') + url.hash)
  if (error) return mensajeDeVueltaOAuth(error, codigoError, descripcion)
  try {
    const { error: e } = await cliente.auth.exchangeCodeForSession(code!)
    if (!e) return null
    const d = (e.message ?? '').toLowerCase()
    if (e.code === 'signup_disabled' || d.includes('signup') || e.code === 'user_banned') return MENSAJES.sinPerfil
    if (e.name === 'AuthRetryableFetchError' || d.includes('fetch')) return MENSAJES.sinConexion
    return MENSAJES.googleSinTerminar
  } catch {
    return MENSAJES.googleSinTerminar
  }
}

function borrarPerfilGuardado() {
  try { localStorage.removeItem(CLAVE_PERFIL) } catch { /* nada */ }
}

export function ProveedorSesion({ cliente, children }: { cliente: SupabaseClient; children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion>({ tipo: 'cargando' })
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)
  // Se sube al volver la cobertura si el perfil no se pudo comprobar: vuelve a leerlo.
  const [reintento, setReintento] = useState(0)
  const pendienteDeComprobar = useRef(false)
  // Para distinguir «he cerrado sesión» (o la app la ha cerrado con su motivo) de «la sesión se ha
  // perdido sola» (Supabase no pudo renovarla: caducada o revocada).
  const saliendo = useRef(false)
  const dentro = useRef(false)
  // Enlace de recuperación abierto y contraseña nueva aún sin guardar (#206).
  const [recuperando, setRecuperando] = useState(false)
  dentro.current = estado.tipo === 'dentro'

  useEffect(() => {
    const alVolver = () => { if (pendienteDeComprobar.current) setReintento((n) => n + 1) }
    window.addEventListener('online', alVolver)
    return () => window.removeEventListener('online', alVolver)
  }, [])

  // Supabase avisa de entradas, salidas y renovaciones del token.
  // (No se llama a Supabase dentro del aviso: se hace en el efecto de abajo.)
  useEffect(() => {
    let vivo = true
    const { data } = cliente.auth.onAuthStateChange((evento, s) => {
      if (!vivo) return
      if (evento === 'PASSWORD_RECOVERY') setRecuperando(true)
      if (evento === 'SIGNED_OUT') setRecuperando(false)
      setSesion(s)
    })
    // Primero se recoge la vuelta de Google (si la hay); después, la sesión guardada.
    void (async () => {
      const aviso = await recogerVueltaOAuth(cliente)
      if (!vivo) return
      if (aviso) setEstado({ tipo: 'fuera', aviso })
      const { data: d } = await cliente.auth.getSession()
      if (vivo) setSesion(d.session)
    })()
    return () => { vivo = false; data.subscription.unsubscribe() }
  }, [cliente])

  const usuarioId = sesion?.user.id
  useEffect(() => {
    if (sesion === undefined) return
    if (!sesion) {
      const perdida = dentro.current && !saliendo.current
      saliendo.current = false
      setEstado((e) => (e.tipo === 'fuera' ? e : perdida ? { tipo: 'fuera', aviso: MENSAJES.caducada } : { tipo: 'fuera' }))
      return
    }
    // Cambio de cuenta (p. ej. desde otra pestaña): el perfil anterior deja de valer YA, antes de leer
    // el nuevo; mientras tanto no hay perfil (ni cola, ni pantallas con datos de la otra cuenta).
    setEstado((e) => (e.tipo === 'dentro' && e.perfil.id !== sesion.user.id ? { tipo: 'cargando' } : e))
    let vivo = true
    leerPerfil(cliente, sesion).then(async (r) => {
      if (!vivo) return
      if (r.tipo === 'ok') {
        pendienteDeComprobar.current = false
        guardarPerfil(r.perfil)
        setEstado({ tipo: 'dentro', perfil: r.perfil })
      } else if (r.tipo === 'sin_red') {
        // Sin cobertura: se sigue con el último perfil comprobado de ESTE usuario, si lo hay; se
        // vuelve a comprobar en cuanto haya red. Sin él, se espera (sin cerrar la sesión).
        pendienteDeComprobar.current = true
        const guardado = leerPerfilGuardado(sesion)
        setEstado(guardado ? { tipo: 'dentro', perfil: guardado } : { tipo: 'fuera', aviso: MENSAJES.sinConexion })
      } else {
        pendienteDeComprobar.current = false
        borrarPerfilGuardado()
        // El motivo, antes de cerrar: al cerrarse la sesión no se confunde con «caducada».
        saliendo.current = true
        setEstado({ tipo: 'fuera', aviso: MENSAJES.sinPerfil })
        await cliente.auth.signOut({ scope: 'local' })
      }
    })
    return () => { vivo = false }
    // Solo cuando cambia el usuario (no en cada renovación del token) o vuelve la red sin comprobar.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, usuarioId, sesion === null, reintento])

  const entrar = useCallback(async (email: string, contrasena: string) => {
    const e = email.trim()
    if (!e || !contrasena) return MENSAJES.faltanDatos
    try {
      const { error } = await cliente.auth.signInWithPassword({ email: e, password: contrasena })
      if (error) return mensajeDeError(error)
      // Se vuelve a comprobar el perfil aunque la cuenta sea la misma de la sesión que ya había (p. ej.
      // tras una sesión caducada cuyo cierre local falló): sin esto, el efecto no se repetiría y se
      // quedaría en la pantalla de entrar con la cola sin enviar.
      setReintento((n) => n + 1)
      return null
    } catch (err) {
      return mensajeDeError(err as Error)
    }
  }, [cliente])

  const entrarConGoogle = useCallback(async (): Promise<string | null> => {
    try {
      const { error } = await cliente.auth.signInWithOAuth({
        provider: 'google',
        options: { redirectTo: window.location.origin, queryParams: { hd: DOMINIO_GOOGLE, prompt: 'select_account' } },
      })
      return error ? mensajeDeError(error) : null
    } catch (e) {
      return mensajeDeError(e as Error)
    }
  }, [cliente])

  const pedirRecuperacion = useCallback(async (email: string): Promise<string | null> => {
    const e = email.trim()
    if (!e) return MENSAJES.faltaEmail
    try {
      const { error } = await cliente.auth.resetPasswordForEmail(e, { redirectTo: window.location.origin })
      return error ? mensajeDeRecuperacion(error) : null
    } catch (err) {
      return mensajeDeRecuperacion(err as Error)
    }
  }, [cliente])

  const cambiarContrasena = useCallback(async (nueva: string): Promise<string | null> => {
    try {
      const { error } = await cliente.auth.updateUser({ password: nueva })
      if (error) return mensajeDeCambioContrasena(error)
      setRecuperando(false)
      return null
    } catch (err) {
      return mensajeDeCambioContrasena(err as Error)
    }
  }, [cliente])

  const salir = useCallback(async () => {
    // Solo este dispositivo: cerrar en el PC no saca al técnico de su móvil.
    // Supabase puede devolver un error (o fallar) sin borrar la sesión guardada: solo se da por
    // cerrada si de verdad ya no queda sesión en este dispositivo; si no, se dice y se sigue dentro.
    saliendo.current = true
    try { localStorage.removeItem(CLAVE_VISTA) } catch { /* nada */ }
    try {
      await cliente.auth.signOut({ scope: 'local' })
    } catch {
      // se comprueba abajo
    }
    const { data } = await cliente.auth.getSession().catch(() => ({ data: { session: 'desconocida' } }))
    if (data.session) { saliendo.current = false; return MENSAJES.noSeCerro }
    borrarPerfilGuardado()
    setRecuperando(false)
    setEstado({ tipo: 'fuera' })
    return null
  }, [cliente])

  const caducar = useCallback(async (usuarioId: string, permitirRenovar: boolean): Promise<ResultadoCaducar> => {
    // Solo se toca la sesión si la guardada en el dispositivo sigue siendo la de la cuenta que caducó:
    // si otra pestaña ya entró con otra cuenta (antes o DURANTE la renovación), no se la cierra y lo
    // pendiente de la primera espera a que vuelva a entrar.
    const sesionActual = () => cliente.auth.getSession().then((r) => r.data.session).catch(() => null)
    const actual = await sesionActual()
    if (actual && actual.user.id !== usuarioId) return 'fuera'
    if (actual && permitirRenovar) {
      try {
        const { data, error } = await cliente.auth.refreshSession()
        if (!error && data.session?.user.id === usuarioId) return 'renovada'
        // La renovación trae la sesión de OTRA cuenta: esta recuperación ya no tiene nada que hacer.
        if (!error && data.session && data.session.user.id !== usuarioId) return 'fuera'
        if (error && (error.name === 'AuthRetryableFetchError' || (error.status ?? 0) === 0 || (error.status ?? 0) >= 500)) return 'sin_red'
      } catch {
        return 'sin_red'
      }
    }
    // Justo antes de cerrar, se vuelve a comprobar de quién es la sesión guardada.
    const antes = await sesionActual()
    if (antes && antes.user.id !== usuarioId) return 'fuera'
    saliendo.current = true
    setEstado({ tipo: 'fuera', aviso: MENSAJES.caducada })
    try {
      await cliente.auth.signOut({ scope: 'local' })
    } catch {
      // se comprueba abajo
    }
    // Si el cierre local falló y la sesión sigue guardada, la pantalla pide entrar igual; al volver a
    // entrar se comprueba el perfil de nuevo (ver `entrar`). La marca se quita para no confundir una
    // pérdida posterior con un cierre a mano.
    const sigue = await sesionActual()
    if (sigue) saliendo.current = false
    return 'fuera'
  }, [cliente])

  // Un perfil solo se expone si es el del usuario de la sesión ACTUAL. Cubre también el instante
  // entre el aviso de Supabase y el efecto de arriba (ningún render con el perfil de la otra cuenta).
  const visible: EstadoSesion =
    estado.tipo === 'dentro' && sesion !== undefined && sesion?.user.id !== estado.perfil.id
      ? (sesion ? { tipo: 'cargando' } : { tipo: 'fuera' })
      : estado
  // Vista prestada (#252): se recuerda por usuario en este navegador; al cerrar sesión se borra.
  const idDentro = visible.tipo === 'dentro' ? visible.perfil.id : null
  const [vista, setVista] = useState<Rol | null>(null)
  useEffect(() => { setVista(idDentro ? leerVista(idDentro) : null) }, [idDentro])
  const cambiarVista = useCallback((v: Rol) => {
    if (estado.tipo !== 'dentro' || estado.perfil.rol !== 'administracion') return
    guardarVista(estado.perfil.id, v)
    setVista(v === 'administracion' ? null : v)
  }, [estado])
  const expuesto: EstadoSesion = visible.tipo === 'dentro' ? { tipo: 'dentro', perfil: perfilConVista(visible.perfil, vista) } : visible
  return <Contexto.Provider value={{ estado: expuesto, entrar, entrarConGoogle, recuperando, pedirRecuperacion, cambiarContrasena, salir, caducar, cambiarVista }}>{children}</Contexto.Provider>
}
