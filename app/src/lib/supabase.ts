// Cliente de Supabase con la clave pública. Los permisos los deciden las reglas por fila (RLS).
// Entrar con Google (#23): flujo PKCE. La vuelta de Google trae un `code` que solo vale con el
// verificador guardado en ESTE navegador; lo canjea la app a mano (lib/sesion.tsx), no Supabase al
// leer la URL (detectSessionInUrl sigue desactivado).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { config } from './config'

export const supabase: SupabaseClient | null = config.ok
  ? createClient(config.url, config.clave, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, flowType: 'pkce' },
    })
  : null
