// Cliente de Supabase de mentira para las pruebas: sin red, sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { vi } from 'vitest'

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
} = {}) {
  const { contrasenaBuena = 'buena', perfil = { nombre: 'Persona ficticia', rol: 'administracion', activo: true } } = opciones
  const sesion = { user: { id: '00000000-0000-4000-8000-000000000001', email: 'oficina@example.com' } }
  let actual: unknown = opciones.sesionInicial ? sesion : null
  const oyentes: Oyente[] = []
  const avisar = (ev: string) => oyentes.forEach((o) => o(ev, actual))

  const auth = {
    getSession: vi.fn(async () => ({ data: { session: actual }, error: null })),
    onAuthStateChange: vi.fn((o: Oyente) => {
      oyentes.push(o)
      return { data: { subscription: { unsubscribe: () => oyentes.splice(oyentes.indexOf(o), 1) } } }
    }),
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
  // usuarios: select().eq().maybeSingle(). Resto: select().order().range(desde, hasta), por páginas.
  const from = vi.fn((tabla: string) => ({
    select: () => ({
      eq: () => ({ maybeSingle: async () => ({ data: perfil, error: null }) }),
      order: () => ({
        range: async (desde: number, hasta: number) =>
          opciones.errorTabla
            ? { data: null, error: { message: opciones.errorTabla } }
            : { data: (opciones.tablas?.[tabla] ?? []).slice(desde, hasta + 1), error: null },
      }),
    }),
  }))
  return { cliente: { auth, from } as unknown as SupabaseClient, auth, from }
}
