// Detección de la clave de servicio de Supabase. Sin dependencias del navegador ni de Vite:
// la usan la web (config.ts) y la compilación (vite.config.ts). Repositorio público.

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

/** true si la clave es de servicio (salta los permisos por fila): nunca puede ir en la web. */
export function esClaveDeServicio(clave: string): boolean {
  const k = clave.trim()
  return k.startsWith('sb_secret_') || rolDeClaveJwt(k) === 'service_role'
}
