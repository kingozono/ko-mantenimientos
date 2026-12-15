// F1 (#310): ¿la parada desde la que se entra a Recogida, Entrega o Mantenimiento en el centro (?parada=) la canceló la oficina? [C-MÓVIL]
// Es SOLO un bloqueo de la app: el servidor NO rechaza registrar desde una parada cancelada (fn_movil_enviar la aplica).
// Entrar por un enlace directo a una parada cancelada no deja confirmar nada desde la pantalla.
// Se mira al abrir la pantalla (y si cambia la parada): la ruta guardada en el móvil (sirve sin cobertura) y después la base.
// No se vuelve a consultar con la pantalla ya abierta: si la oficina cancela mientras el técnico la tiene abierta, no se entera
// hasta que la reabra. Si no se puede saber (sin cobertura y sin copia, o una base sin la columna de #310), no se bloquea.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana, leerCopia } from './ruta'

/** `frase`: lo que la pantalla deja de permitir DE VERDAD, ya conjugado (p. ej. «no se puede registrar la recogida»); el aviso no promete más que eso. */
export const textoParadaCancelada = (frase: string) =>
  `La oficina ha cancelado esta parada: ya no se hace. Desde aquí ${frase}. Si ya habías anotado algo, mira «Anotaciones»; ante la duda, avisa a la oficina.`

export function useParadaCancelada(cliente: SupabaseClient, usuarioId: string, paradaId: number | null): boolean {
  const local = paradaId == null ? false
    : leerCopia(usuarioId, hoyEnEspana())?.paradas.some((p) => p.id === paradaId && p.cancelada_en != null) ?? false
  const [enBase, setEnBase] = useState(false)
  useEffect(() => {
    setEnBase(false)   // al cambiar de parada se parte de «no cancelada»: lo de la parada anterior no vale para esta
    if (paradaId == null) return
    let vivo = true
    void (async () => {
      try {
        const r = await cliente.from('paradas').select('id, cancelada_en').eq('id', paradaId).maybeSingle()
        if (vivo && !r.error) setEnBase(Boolean((r.data as { cancelada_en?: string | null } | null)?.cancelada_en))
      } catch { /* sin cobertura: se queda con lo que diga la copia */ }
    })()
    return () => { vivo = false }
  }, [cliente, paradaId])
  return local || enBase
}
