// Una pantalla que depende de una tabla recién añadida a la base: mientras la migración no esté aplicada no se ofrece nada que el
// servidor no conoce. La respuesta buena se recuerda en este dispositivo, para seguir sin cobertura. Sin datos.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

type ErrorPg = { code?: string; message?: string } | null
/** La tabla (o su columna) aún no existe en esta base. */
export const faltaTabla = (e: ErrorPg) => !!e && (e.code === '42P01' || e.code === '42703' || e.code === 'PGRST205'
  || /does not exist|Could not find the table/i.test(e.message ?? ''))

/** true: está; false: no está; null: no se sabe (sin cobertura u otro fallo). */
export async function hayTabla(cliente: SupabaseClient, tabla: string, columna: string): Promise<boolean | null> {
  try {
    const { error } = await cliente.from(tabla).select(columna).limit(1)
    return !error ? true : faltaTabla(error) ? false : null
  } catch { return null }
}

/** null mientras se pregunta la primera vez en este dispositivo. */
export function useHayTabla(cliente: SupabaseClient, tabla: string, columna: string): boolean | null {
  const clave = `ko-mto-tabla-${tabla}`
  const [si, setSi] = useState<boolean | null>(() => { try { return localStorage.getItem(clave) === '1' ? true : null } catch { return null } })
  useEffect(() => {
    let vivo = true
    void hayTabla(cliente, tabla, columna).then((r) => {
      if (!vivo) return
      if (r === null) { setSi((x) => x ?? false); return }
      try { if (r) localStorage.setItem(clave, '1'); else localStorage.removeItem(clave) } catch { /* nada */ }
      setSi(r)
    })
    return () => { vivo = false }
  }, [cliente, tabla, columna, clave])
  return si
}
