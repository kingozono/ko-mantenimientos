// Marcas por parada (#204): «visita confirmada / sin confirmar» y «pedido hecho / sin pedido».
// El pedido se puede hacer antes o después de llamar (decisión 06/12/2026): ninguna marca bloquea nada.
// Solo lectura: «pedido hecho» = el trabajo de la parada (o el trabajo abierto del plan) tiene líneas de pedido sin
// anular Y va en un fichero vigente (GENERADO o IMPORTADO_LIDER): un fichero retirado (ANULADO) no cuenta.
import { useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'

export type ParadaPedido = { plan_id: string; trabajo_id: number | null }

/** Texto de la marca de la llamada. */
export function textoVisita(confirmacion: string | undefined): { texto: string; clase: string } {
  switch (confirmacion) {
    case 'CONFIRMADA': return { texto: 'Visita confirmada', clase: 'estado-verde' }
    case 'SIN_RESPUESTA': return { texto: 'Visita sin respuesta', clase: 'estado-ambar' }
    case 'APLAZADA': return { texto: 'Visita aplazada', clase: 'estado-azul' }
    default: return { texto: 'Visita sin confirmar', clase: 'estado-gris' }
  }
}

export type PedidosHechos = { trabajos: Set<number>; planes: Set<string> }
export const SIN_PEDIDOS: PedidosHechos = { trabajos: new Set(), planes: new Set() }

/** ¿Tiene pedido esta parada? */
export function tienePedido(h: PedidosHechos, p: ParadaPedido): boolean {
  return p.trabajo_id != null ? h.trabajos.has(p.trabajo_id) : h.planes.has(p.plan_id)
}

export async function leerPedidosHechos(cliente: SupabaseClient, paradas: ParadaPedido[]): Promise<PedidosHechos> {
  const planes = [...new Set(paradas.filter((p) => p.trabajo_id == null).map((p) => p.plan_id))]
  const directos = [...new Set(paradas.map((p) => p.trabajo_id).filter((x): x is number => x != null))]
  const abiertos = planes.length
    ? await cliente.from('trabajos').select('id, plan_id').in('plan_id', planes).eq('estado', 'ABIERTO')
    : { data: [] as { id: number; plan_id: string }[], error: null }
  if (abiertos.error) throw new Error(abiertos.error.message)
  const trabajoDePlan = new Map(((abiertos.data ?? []) as { id: number; plan_id: string }[]).map((t) => [t.id, t.plan_id]))
  const ids = [...new Set([...directos, ...trabajoDePlan.keys()])]
  if (ids.length === 0) return SIN_PEDIDOS
  const lineas = await cliente.from('pedido_lineas').select('trabajo_id').in('trabajo_id', ids).eq('anulada', false)
  if (lineas.error) throw new Error(lineas.error.message)
  const conLineas = [...new Set(((lineas.data ?? []) as { trabajo_id: number }[]).map((l) => Number(l.trabajo_id)))]
  if (conLineas.length === 0) return SIN_PEDIDOS
  const ficheros = await cliente.from('v_pedidos_ficheros_importables').select('trabajo_ids')
    .in('estado', ['GENERADO', 'IMPORTADO_LIDER']).overlaps('trabajo_ids', conLineas)
  if (ficheros.error) throw new Error(ficheros.error.message)
  const enFichero = new Set(((ficheros.data ?? []) as { trabajo_ids: number[] }[]).flatMap((f) => f.trabajo_ids.map(Number)))
  const con = new Set(conLineas.filter((id) => enFichero.has(id)))
  return {
    trabajos: new Set(directos.filter((id) => con.has(id))),
    planes: new Set([...trabajoDePlan].filter(([id]) => con.has(Number(id))).map(([, plan]) => plan)),
  }
}

/** Marcas de pedido de una lista de paradas. null = aún no se sabe (cargando o no se pudo leer): no se muestra nada. */
export function usePedidosHechos(cliente: SupabaseClient, paradas: ParadaPedido[], recargar = 0): PedidosHechos | null {
  const clave = useMemo(() => paradas.map((p) => `${p.plan_id}|${p.trabajo_id ?? ''}`).sort().join(','), [paradas])
  const [hechos, setHechos] = useState<PedidosHechos | null>(null)
  useEffect(() => {
    let vivo = true
    if (!clave) { setHechos(SIN_PEDIDOS); return }
    setHechos(null) // al cambiar las paradas, hasta leer no se sabe: sin marca (no un «Sin pedido» falso)
    leerPedidosHechos(cliente, clave.split(',').map((k) => { const [plan_id, t] = k.split('|'); return { plan_id, trabajo_id: t ? Number(t) : null } }))
      .then((h) => vivo && setHechos(h)).catch(() => vivo && setHechos(null))
    return () => { vivo = false }
  }, [cliente, clave, recargar])
  return hechos
}

/** Marca «Pedido hecho» / «Sin pedido» (nada si aún no se sabe). */
export function textoPedido(h: PedidosHechos | null, p: ParadaPedido): { texto: string; clase: string } | null {
  if (!h) return null
  return tienePedido(h, p) ? { texto: 'Pedido hecho', clase: 'estado-verde' } : { texto: 'Sin pedido', clase: 'estado-gris' }
}
