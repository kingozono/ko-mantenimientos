// Sesión: quién ha entrado y con qué perfil (tabla `usuarios`: nombre, rol, activo).
// Sin perfil activo no se entra: se cierra la sesión (las altas las da administración).
import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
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

async function leerPerfil(cliente: SupabaseClient, sesion: Session): Promise<Perfil | null> {
  const { data, error } = await cliente
    .from('usuarios')
    .select('nombre, rol, activo')
    .eq('id', sesion.user.id)
    .maybeSingle()
  if (error || !data || data.activo !== true) return null
  if (data.rol !== 'administracion' && data.rol !== 'oficina' && data.rol !== 'tecnico') return null
  return { id: sesion.user.id, email: sesion.user.email ?? '', nombre: data.nombre, rol: data.rol }
}

export function ProveedorSesion({ cliente, children }: { cliente: SupabaseClient; children: ReactNode }) {
  const [estado, setEstado] = useState<EstadoSesion>({ tipo: 'cargando' })
  const [sesion, setSesion] = useState<Session | null | undefined>(undefined)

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
    let vivo = true
    leerPerfil(cliente, sesion).then(async (perfil) => {
      if (!vivo) return
      if (perfil) {
        setEstado({ tipo: 'dentro', perfil })
      } else {
        await cliente.auth.signOut({ scope: 'local' })
        if (vivo) setEstado({ tipo: 'fuera', aviso: MENSAJES.sinPerfil })
      }
    })
    return () => { vivo = false }
    // Solo cuando cambia el usuario (no en cada renovación del token).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, usuarioId, sesion === null])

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
    setEstado({ tipo: 'fuera' })
    return null
  }, [cliente])

  return <Contexto.Provider value={{ estado, entrar, salir }}>{children}</Contexto.Provider>
}
