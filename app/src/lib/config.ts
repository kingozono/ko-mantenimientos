// Configuración de Supabase desde variables de entorno (fichero .env.local o panel de Cloudflare).
// Nunca se escribe una clave en el código. Repositorio público.

export type Config =
  | { ok: true; url: string; clave: string }
  | { ok: false; motivo: string }

/** Devuelve el rol que lleva una clave JWT antigua (anon / service_role), o null. */
function rolDeClaveJwt(clave: string): string | null {
  const partes = clave.split('.')
  if (partes.length !== 3) return null
  try {
    const json = atob(partes[1].replace(/-/g, '+').replace(/_/g, '/'))
    const rol = (JSON.parse(json) as { role?: unknown }).role
    return typeof rol === 'string' ? rol : null
  } catch {
    return null
  }
}

export function leerConfig(env: Record<string, string | undefined>): Config {
  const url = (env.VITE_SUPABASE_URL ?? '').trim()
  const clave = (env.VITE_SUPABASE_ANON_KEY ?? '').trim()
  if (!url || !clave) {
    return { ok: false, motivo: 'Faltan VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY (ver app/.env.example).' }
  }
  // La clave de servicio salta los permisos por fila: jamás en una web.
  if (clave.startsWith('sb_secret_') || rolDeClaveJwt(clave) === 'service_role') {
    return { ok: false, motivo: 'La clave configurada es la de servicio (service_role). Usa la clave pública (anon).' }
  }
  let u: URL
  try {
    u = new URL(url)
  } catch {
    return { ok: false, motivo: 'VITE_SUPABASE_URL no es una dirección válida.' }
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1'
  if (u.protocol !== 'https:' && !local) {
    return { ok: false, motivo: 'VITE_SUPABASE_URL tiene que empezar por https://.' }
  }
  return { ok: true, url: u.origin, clave }
}

export const config: Config = leerConfig(import.meta.env as Record<string, string | undefined>)
