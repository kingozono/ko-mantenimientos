// Sesión: quién ha entrado y con qué perfil (tabla `usuarios`: nombre, rol, activo).
// Sin perfil activo no se entra: se cierra la sesión (las altas las da administración).
import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react'
import type { Session, SupabaseClient } from '@supabase/supabase-js'
import { MENSAJES, mensajeDeError } from './errores'

export type Rol = 'administracion' | 'oficina' | 'tecnico'
export type Perfil = { id: string; email: string; nombre: string; rol: Rol }

/** Administración y oficina usan las pantallas de la oficina. */
export function esOficina(rol: Rol): boolean {
  return rol === 'administracion' || rol === 'oficina'
}

export type EstadoSesion =
  | { tipo: 'cargando' }
  | { tipo: 'fuera'; aviso?: string }
  | { tipo: 'dentro'; perfil: Perfil }

type ValorSesion = {
  estado: EstadoSesion
  entrar: (email: string, contrasena: string) => Promise<string | null>
  /** null si la sesión quedó cerrada en este dispositivo; si no, el motivo. */
  salir: () => Promise<string | null>
}

const Contexto = createContext<ValorSesion | null>(null)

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
function borrarPerfilGuardado() {
  try { localStorage.removeItem(CLAVE_PERFIL) } catch { /* nada */ }
}

export function ProveedorSesion({ cliente, children }: { cliente: SupabaseClient; children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion>({ tipo: 'cargando' })
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)
  // Se sube al volver la cobertura si el perfil no se pudo comprobar: vuelve a leerlo.
  const [reintento, setReintento] = useState(0)
  const pendienteDeComprobar = useRef(false)

  useEffect(() => {
    const alVolver = () => { if (pendienteDeComprobar.current) setReintento((n) => n + 1) }
    window.addEventListener('online', alVolver)
    return () => window.removeEventListener('online', alVolver)
  }, [])

  // Supabase avisa de entradas, salidas y renovaciones del token.
  // (No se llama a Supabase dentro del aviso: se hace en el efecto de abajo.)
  useEffect(() => {
    let vivo = true
    cliente.auth.getSession().then(({ data }) => { if (vivo) setSesion(data.session) })
    const { data } = cliente.auth.onAuthStateChange((_evento, s) => { if (vivo) setSesion(s) })
    return () => { vivo = false; data.subscription.unsubscribe() }
  }, [cliente])

  const usuarioId = sesion?.user.id
  useEffect(() => {
    if (sesion === undefined) return
    if (!sesion) {
      setEstado((e) => (e.tipo === 'fuera' ? e : { tipo: 'fuera' }))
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
        await cliente.auth.signOut({ scope: 'local' })
        if (vivo) setEstado({ tipo: 'fuera', aviso: MENSAJES.sinPerfil })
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
      return error ? mensajeDeError(error) : null
    } catch (err) {
      return mensajeDeError(err as Error)
    }
  }, [cliente])

  const salir = useCallback(async () => {
    // Solo este dispositivo: cerrar en el PC no saca al técnico de su móvil.
    // Supabase puede devolver un error (o fallar) sin borrar la sesión guardada: solo se da por
    // cerrada si de verdad ya no queda sesión en este dispositivo; si no, se dice y se sigue dentro.
    try {
      await cliente.auth.signOut({ scope: 'local' })
    } catch {
      // se comprueba abajo
    }
    const { data } = await cliente.auth.getSession().catch(() => ({ data: { session: 'desconocida' } }))
    if (data.session) return MENSAJES.noSeCerro
    borrarPerfilGuardado()
    setEstado({ tipo: 'fuera' })
    return null
  }, [cliente])

  // Un perfil solo se expone si es el del usuario de la sesión ACTUAL. Cubre también el instante
  // entre el aviso de Supabase y el efecto de arriba (ningún render con el perfil de la otra cuenta).
  const visible: EstadoSesion =
    estado.tipo === 'dentro' && sesion !== undefined && sesion?.user.id !== estado.perfil.id
      ? (sesion ? { tipo: 'cargando' } : { tipo: 'fuera' })
      : estado
  return <Contexto.Provider value={{ estado: visible, entrar, salir }}>{children}</Contexto.Provider>
}
