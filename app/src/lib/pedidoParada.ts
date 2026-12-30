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

export type TrabajoDelPlan = { id: number; tipo: string | null; pedido: boolean }
/** `abiertos`: trabajos abiertos de cada plan de las paradas sin trabajo enlazado (puede haber un mantenimiento y una reparación a la vez). */
export type PedidosHechos = { trabajos: Set<number>; planes: Set<string>; abiertos?: Map<string, TrabajoDelPlan[]> }
export const SIN_PEDIDOS: PedidosHechos = { trabajos: new Set(), planes: new Set() }

/** ¿Tiene pedido esta parada? */
export function tienePedido(h: PedidosHechos, p: ParadaPedido): boolean {
  return p.trabajo_id != null ? h.trabajos.has(p.trabajo_id) : h.planes.has(p.plan_id)
}

/**
 * Lo que falta de pedir en una salida (30/12): los trabajos ya abiertos se piden desde su trabajo (nunca se abre otro) y solo los planes
 * sin trabajo abierto van a «Preparar pedidos». Una entrega sin trabajo enlazado no se pide desde su plan: abriría un mantenimiento nuevo.
 */
export function pedidosQueFaltan(h: PedidosHechos, paradas: (ParadaPedido & { accion: string; cancelada_en?: string | null })[]): { trabajos: number[]; planes: string[] } {
  const trabajos = new Set<number>(); const planes = new Set<string>()
  for (const p of paradas) {
    if (p.cancelada_en) continue
    if (p.trabajo_id != null) { if (!tienePedido(h, p)) trabajos.add(p.trabajo_id); continue }
    const abiertos = h.abiertos?.get(p.plan_id) ?? []
    // El trabajo que corresponde a la acción; si no lo hay, los que tenga abiertos el plan, a la vista (no se elige uno al azar).
    const tipo = p.accion === 'REPARACION' ? 'REPARACION' : 'MANTENIMIENTO'
    const suyos = abiertos.filter((t) => t.tipo === tipo)
    for (const t of suyos.length ? suyos : abiertos) if (!t.pedido) trabajos.add(t.id)
    if (abiertos.length === 0 && p.accion !== 'ENTREGA' && !tienePedido(h, p)) planes.add(p.plan_id)
  }
  return { trabajos: [...trabajos], planes: [...planes] }
}

export async function leerPedidosHechos(cliente: SupabaseClient, paradas: ParadaPedido[]): Promise<PedidosHechos> {
  const planes = [...new Set(paradas.filter((p) => p.trabajo_id == null).map((p) => p.plan_id))]
  const directos = [...new Set(paradas.map((p) => p.trabajo_id).filter((x): x is number => x != null))]
  const abiertos = planes.length
    ? await cliente.from('trabajos').select('id, plan_id, tipo').in('plan_id', planes).eq('estado', 'ABIERTO').order('id')
    : { data: [] as { id: number; plan_id: string; tipo?: string | null }[], error: null }
  if (abiertos.error) throw new Error(abiertos.error.message)
  const trabajoDePlan = new Map(((abiertos.data ?? []) as { id: number; plan_id: string }[]).map((t) => [t.id, t.plan_id]))
  const conPedidos = (con: Set<number>) => {
    const m = new Map<string, TrabajoDelPlan[]>()
    for (const t of (abiertos.data ?? []) as { id: number; plan_id: string; tipo?: string | null }[]) {
      m.set(t.plan_id, [...(m.get(t.plan_id) ?? []), { id: Number(t.id), tipo: t.tipo ?? null, pedido: con.has(Number(t.id)) }])
    }
    return m
  }
  const ids = [...new Set([...directos, ...trabajoDePlan.keys()])]
  if (ids.length === 0) return SIN_PEDIDOS
  const lineas = await cliente.from('pedido_lineas').select('trabajo_id').in('trabajo_id', ids).eq('anulada', false)
  if (lineas.error) throw new Error(lineas.error.message)
  const conLineas = [...new Set(((lineas.data ?? []) as { trabajo_id: number }[]).map((l) => Number(l.trabajo_id)))]
  if (conLineas.length === 0) return { ...SIN_PEDIDOS, abiertos: conPedidos(new Set()) }
  const ficheros = await cliente.from('v_pedidos_ficheros_importables').select('trabajo_ids')
    .in('estado', ['GENERADO', 'IMPORTADO_LIDER']).overlaps('trabajo_ids', conLineas)
  if (ficheros.error) throw new Error(ficheros.error.message)
  const enFichero = new Set(((ficheros.data ?? []) as { trabajo_ids: number[] }[]).flatMap((f) => f.trabajo_ids.map(Number)))
  const con = new Set(conLineas.filter((id) => enFichero.has(id)))
  return {
    abiertos: conPedidos(con),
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

/** PC-S: pedido ya generado del trabajo abierto de un plan (el mismo criterio que «Pedido hecho» en la salida) o, desde el 30/12, de un
 *  mantenimiento cerrado hace poco: pedir otra vez abriría un mantenimiento nuevo. */
export type PedidoPrevio = { trabajo_id: number; fichero: string; generado_en: string | null; cerrado?: boolean }
/** Días en que un mantenimiento cerrado con pedido todavía se avisa. */
export const DIAS_CERRADO_RECIENTE = 60

/**
 * PC-S: para cada plan, el pedido vigente (fichero GENERADO o IMPORTADO_LIDER) de su trabajo ABIERTO con líneas sin anular.
 * Mismas lecturas que leerPedidosHechos (sin base de datos nueva). Si hay varios ficheros, el más reciente.
 */
export async function leerPedidosPrevios(cliente: SupabaseClient, planes: string[]): Promise<Map<string, PedidoPrevio>> {
  const res = new Map<string, PedidoPrevio>()
  const lista = [...new Set(planes)]
  if (lista.length === 0) return res
  const abiertos = await cliente.from('trabajos').select('id, plan_id').in('plan_id', lista).eq('estado', 'ABIERTO')
  if (abiertos.error) throw new Error(abiertos.error.message)
  const desde = new Date(Date.now() - DIAS_CERRADO_RECIENTE * 86_400_000).toISOString()
  const recientes = await cliente.from('trabajos').select('id, plan_id').in('plan_id', lista).eq('estado', 'CERRADO').eq('tipo', 'MANTENIMIENTO').gte('cerrado_en', desde)
  if (recientes.error) throw new Error(recientes.error.message)
  // Primero los abiertos: si un plan tiene los dos, manda el abierto.
  const cerrados = new Set(((recientes.data ?? []) as { id: number }[]).map((t) => Number(t.id)))
  const planDe = new Map(([...(abiertos.data ?? []), ...(recientes.data ?? [])] as { id: number; plan_id: string }[]).map((t) => [Number(t.id), t.plan_id]))
  if (planDe.size === 0) return res
  const lineas = await cliente.from('pedido_lineas').select('trabajo_id').in('trabajo_id', [...planDe.keys()]).eq('anulada', false)
  if (lineas.error) throw new Error(lineas.error.message)
  const conLineas = [...new Set(((lineas.data ?? []) as { trabajo_id: number }[]).map((l) => Number(l.trabajo_id)))]
  if (conLineas.length === 0) return res
  const ficheros = await cliente.from('v_pedidos_ficheros_importables').select('nombre_fichero, generado_en, trabajo_ids')
    .in('estado', ['GENERADO', 'IMPORTADO_LIDER']).overlaps('trabajo_ids', conLineas)
  if (ficheros.error) throw new Error(ficheros.error.message)
  const filas = ((ficheros.data ?? []) as { nombre_fichero: string; generado_en: string | null; trabajo_ids: number[] }[])
    .sort((a, b) => String(b.generado_en ?? '').localeCompare(String(a.generado_en ?? '')))
  for (const id of [...planDe.keys()].filter((x) => conLineas.includes(x))) {
    const f = filas.find((x) => x.trabajo_ids.map(Number).includes(id))
    const plan = planDe.get(id)
    if (f && plan && !res.has(plan)) res.set(plan, { trabajo_id: id, fichero: f.nombre_fichero, generado_en: f.generado_en, ...(cerrados.has(id) ? { cerrado: true } : {}) })
  }
  return res
}

/** Texto del aviso de pedido posiblemente duplicado. */
export function textoPedidoPrevio(p: PedidoPrevio): string {
  const dia = p.generado_en ? ` del ${p.generado_en.slice(0, 10).split('-').reverse().slice(0, 2).join('/')}` : ''
  if (p.cerrado) return `Ya tiene pedido de un mantenimiento cerrado hace poco (fichero ${p.fichero}${dia}, trabajo ${p.trabajo_id}): si sigues, se abre otro mantenimiento y se pide otra vez.`
  return `Ya tiene pedido (fichero ${p.fichero}${dia}, trabajo ${p.trabajo_id}): si lo generas otra vez se duplica en el ERP.`
}
