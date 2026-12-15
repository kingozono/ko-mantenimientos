// F1 (#310): ¿la parada desde la que se entra a Recogida o Entrega (?parada=) la canceló la oficina? [C-MÓVIL]
// Entrar por un enlace directo (o con la pantalla ya abierta) no debe dejar registrar una visita que ya no existe.
// Primero se mira la ruta guardada en el móvil (sirve sin cobertura) y después la base. Si no se puede saber
// (sin cobertura y sin copia, o una base sin la columna de #310), no se bloquea: el servidor sigue siendo quien decide.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana, leerCopia } from './ruta'

export const TEXTO_PARADA_CANCELADA = 'La oficina ha cancelado esta parada: ya no se hace. No se puede registrar desde aquí. Si ya habías anotado algo, mira «Anotaciones»; ante la duda, avisa a la oficina.'

export function useParadaCancelada(cliente: SupabaseClient, usuarioId: string, paradaId: number | null): boolean {
  const local = paradaId == null ? false
    : leerCopia(usuarioId, hoyEnEspana())?.paradas.some((p) => p.id === paradaId && p.cancelada_en != null) ?? false
  const [enBase, setEnBase] = useState(false)
  useEffect(() => {
    if (paradaId == null) { setEnBase(false); return }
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
