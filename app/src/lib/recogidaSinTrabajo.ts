// Recogidas sin trabajo abierto (16/12/2026, encargo del administrador). Una parada de recogida cuyo plan no tiene
// ningún trabajo ABIERTO (o enlazada a un trabajo que ya no está abierto) es una parada imposible: el técnico llega al
// cliente y no puede registrar nada (`trabajoDeParada` da 'ninguno' o 'enlazado_no_valido'). Dos reglas, solo pantalla:
//   1. En Preparar salida, insignia ámbar «Sin trabajo abierto» junto a la de pedido.
//   2. La salida se puede guardar, pero no decidir mientras tenga alguna. Si no se puede comprobar, tampoco se decide.
// Las aplazadas no cuentan: no le llegan al técnico como pendientes. Solo lectura (las mismas tablas que ya se leen).
// Repositorio público: sin datos. [C-PC]
import { useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

export type ParadaComprobable = { plan_id: string; trabajo_id: number | null; accion: string; confirmacion?: string }

/** Clave de una parada para estas marcas: el plan y, si lo lleva, el trabajo enlazado. */
export const claveRecogida = (p: { plan_id: string; trabajo_id: number | null }) => `${p.plan_id}|${p.trabajo_id ?? ''}`

/** ¿Se comprueba esta parada? Solo las recogidas que siguen vigentes (no aplazadas). */
export const seComprueba = (p: ParadaComprobable) => p.accion === 'RECOGIDA' && p.confirmacion !== 'APLAZADA'

/** Claves de las recogidas sin trabajo abierto. Lanza si no se puede leer: quien llama decide (no se inventa un «sí»). */
export async function leerRecogidasSinTrabajo(cliente: SupabaseClient, paradas: ParadaComprobable[]): Promise<Set<string>> {
  const recogidas = paradas.filter(seComprueba)
  if (recogidas.length === 0) return new Set()
  const planes = [...new Set(recogidas.filter((p) => p.trabajo_id == null).map((p) => p.plan_id))]
  const enlazados = [...new Set(recogidas.map((p) => p.trabajo_id).filter((x): x is number => x != null))]
  const [porPlan, porId] = await Promise.all([
    planes.length ? cliente.from('trabajos').select('id, plan_id').in('plan_id', planes).eq('estado', 'ABIERTO')
      : Promise.resolve({ data: [], error: null }),
    enlazados.length ? cliente.from('trabajos').select('id, estado').in('id', enlazados)
      : Promise.resolve({ data: [], error: null }),
  ])
  if (porPlan.error) throw new Error(porPlan.error.message)
  if (porId.error) throw new Error(porId.error.message)
  const planesConAbierto = new Set(((porPlan.data ?? []) as { plan_id: string }[]).map((t) => t.plan_id))
  const abiertos = new Set(((porId.data ?? []) as { id: number; estado: string }[])
    .filter((t) => t.estado === 'ABIERTO').map((t) => Number(t.id)))
  return new Set(recogidas
    .filter((p) => (p.trabajo_id == null ? !planesConAbierto.has(p.plan_id) : !abiertos.has(p.trabajo_id)))
    .map(claveRecogida))
}

export type EstadoRecogidas = { sinTrabajo: Set<string> } | { error: string } | null

/** Lectura en pantalla. null = leyendo; `error` = no se pudo comprobar (no se decide la salida). */
export function useRecogidasSinTrabajo(cliente: SupabaseClient, paradas: ParadaComprobable[], recargar = 0): EstadoRecogidas {
  const clave = useMemo(() => paradas.filter(seComprueba).map(claveRecogida).sort().join(','), [paradas])
  const [estado, setEstado] = useState<EstadoRecogidas>(null)
  useEffect(() => {
    let vivo = true
    if (!clave) { setEstado({ sinTrabajo: new Set() }); return }
    setEstado(null)
    const lista = clave.split(',').map((k) => {
      const [plan_id, t] = k.split('|')
      return { plan_id, trabajo_id: t ? Number(t) : null, accion: 'RECOGIDA' }
    })
    leerRecogidasSinTrabajo(cliente, lista)
      .then((s) => vivo && setEstado({ sinTrabajo: s }))
      .catch((e: Error) => vivo && setEstado({ error: e.message }))
    return () => { vivo = false }
  }, [cliente, clave, recargar])
  return estado
}

/** ¿Esta parada está bloqueada? (solo con la comprobación hecha). */
export function sinTrabajoAbierto(e: EstadoRecogidas, p: ParadaComprobable): boolean {
  return e !== null && 'sinTrabajo' in e && seComprueba(p) && e.sinTrabajo.has(claveRecogida(p))
}

/** Por qué no se puede decidir la salida, o null si se puede. */
export function motivoNoDecidir(e: EstadoRecogidas, paradas: ParadaComprobable[]): string | null {
  if (!paradas.some(seComprueba)) return null
  if (e === null) return 'Comprobando que las recogidas tienen trabajo abierto…'
  if ('error' in e) return 'No se ha podido comprobar si las recogidas tienen trabajo abierto: no se puede decidir la salida. Vuelve a intentarlo.'
  const n = paradas.filter((p) => sinTrabajoAbierto(e, p)).length
  if (n === 0) return null
  return `${n === 1 ? 'Hay 1 recogida' : `Hay ${n} recogidas`} sin trabajo abierto: el técnico no podría registrarla${n === 1 ? '' : 's'}. ` +
    'Quita o aplaza esa parada (o abre el trabajo del plan) y después decide la salida. Guardar sí se puede.'
}
