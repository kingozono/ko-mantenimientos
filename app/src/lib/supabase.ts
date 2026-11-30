// Cliente de Supabase con la clave pública. Los permisos los deciden las reglas por fila (RLS).
import { createClient, type SupabaseClient } from '@supabase/supabase-js'
import { config } from './config'

export const supabase: SupabaseClient | null = config.ok
  ? createClient(config.url, config.clave, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
    })
  : null
