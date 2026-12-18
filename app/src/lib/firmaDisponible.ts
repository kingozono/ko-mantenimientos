// #322: la firma del cliente solo se ofrece si el servidor ya puede guardarla (migración de justificantes aplicada).
// Se pregunta con una función de solo lectura (fn_capacidad_justificantes). La respuesta buena se recuerda en este
// dispositivo para poder firmar sin cobertura; mientras no se sepa, NO se ofrece la firma y la recogida o la
// entrega se anotan como siempre (la firma nunca bloquea el trabajo).
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

const CLAVE = 'ko-mto-firma-disponible'
// F-17: la firma del servicio hecho en el centro es un tipo nuevo (SERVICIO). Un servidor con los
// justificantes de siempre NO la admite, así que se pregunta aparte y se recuerda aparte. (P1 del
// dictamen de #525: preguntar por la capacidad general encolaba firmas que el servidor anterior
// rechaza definitivamente, y la cola no reintenta un rechazo.)
const CLAVE_SERVICIO = 'ko-mto-firma-servicio-disponible'

function recordada(clave: string): boolean {
  try { return localStorage.getItem(clave) === '1' } catch { return false }
}

async function preguntar(cliente: SupabaseClient, funcion: string): Promise<boolean | null> {
  try {
    const { data, error } = await cliente.rpc(funcion, {}, { get: true })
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

export const admiteFirma = (cliente: SupabaseClient) => preguntar(cliente, 'fn_capacidad_justificantes')
/** F-17: ¿admite el servidor el justificante del servicio hecho en el centro? */
export const admiteFirmaServicio = (cliente: SupabaseClient) => preguntar(cliente, 'fn_capacidad_justificante_servicio')

function useCapacidad(cliente: SupabaseClient, clave: string, pedir: (c: SupabaseClient) => Promise<boolean | null>): boolean {
  const [si, setSi] = useState(() => recordada(clave))
  useEffect(() => {
    let vivo = true
    void pedir(cliente).then((r) => {
      if (!vivo || r === null) return
      try { if (r) localStorage.setItem(clave, '1'); else localStorage.removeItem(clave) } catch { /* nada */ }
      setSi(r)
    })
    return () => { vivo = false }
    // `pedir` es una función fija de este módulo: no entra en las dependencias.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, clave])
  return si
}

/** true: se puede ofrecer la firma. false: aún no (servidor sin justificantes, o no se sabe y nunca se supo). */
export function useFirmaDisponible(cliente: SupabaseClient): boolean {
  return useCapacidad(cliente, CLAVE, admiteFirma)
}

/** F-17: igual, pero para el justificante del servicio hecho en el centro (tipo SERVICIO). */
export function useFirmaServicioDisponible(cliente: SupabaseClient): boolean {
  return useCapacidad(cliente, CLAVE_SERVICIO, admiteFirmaServicio)
}
