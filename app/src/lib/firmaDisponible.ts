// #322: la firma del cliente solo se ofrece si el servidor ya puede guardarla (migración de justificantes aplicada).
// Se pregunta con una función de solo lectura (fn_capacidad_justificantes). La respuesta buena se recuerda en este
// dispositivo para poder firmar sin cobertura; mientras no se sepa, NO se ofrece la firma y la recogida o la
// entrega se anotan como siempre (la firma nunca bloquea el trabajo).
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

const CLAVE = 'ko-mto-firma-disponible'

function recordada(): boolean {
  try { return localStorage.getItem(CLAVE) === '1' } catch { return false }
}

export async function admiteFirma(cliente: SupabaseClient): Promise<boolean | null> {
  try {
    const { data, error } = await cliente.rpc('fn_capacidad_justificantes', {}, { get: true })
    if (error) {
      // Sin la función (servidor anterior): no. Sin red u otro fallo: no se sabe.
      const codigo = (error as { code?: string }).code
      return codigo === 'PGRST202' || codigo === '42883' ? false : null
    }
    return data === true
  } catch {
    return null
  }
}

/** true: se puede ofrecer la firma. false: aún no (servidor sin justificantes, o no se sabe y nunca se supo). */
export function useFirmaDisponible(cliente: SupabaseClient): boolean {
  const [si, setSi] = useState(recordada)
  useEffect(() => {
    let vivo = true
    void admiteFirma(cliente).then((r) => {
      if (!vivo || r === null) return
      try { if (r) localStorage.setItem(CLAVE, '1'); else localStorage.removeItem(CLAVE) } catch { /* nada */ }
      setSi(r)
    })
    return () => { vivo = false }
  }, [cliente])
  return si
}
