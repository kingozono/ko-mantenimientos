// Pasar equipos de un trabajo a otro sin que salgan del taller (propuesta aprobada por administración el 01/01/2027).
// Las reglas viven en la base (fn_trabajo_trasladar y fn_trabajo_abrir con trabajo de origen, migración 20261222010000): aquí
// se repiten solo para no ofrecer lo que la base rechazaría. Se confirma con la persona delante: no va por la cola del móvil.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import type { FilaParaTerminar } from './terminarTrabajo'

/** A qué tipos puede pasar un equipo, según el trabajo en el que está (la misma lista que fn_trabajo_traslado_fila). */
const DESTINOS: Record<string, readonly TipoDestino[]> = {
  REPARACION: ['MANTENIMIENTO', 'MTP'], MANTENIMIENTO: ['REPARACION'], MTP: ['REPARACION'], INC: ['REPARACION'],
}
export type TipoDestino = 'MANTENIMIENTO' | 'MTP' | 'REPARACION'
export const destinosDe = (tipo: string): readonly TipoDestino[] => DESTINOS[tipo] ?? []

export type EquipoPasable = { id: number; texto: string; terminado: boolean }

/** La custodia de la base (fn_te_custodia): recogido o en el taller; a medias o terminado, si el trabajo es de taller o llegó a entrar. */
const enCustodia = (f: FilaParaTerminar, donde: string) => f.situacion === 'RECOGIDO' || f.situacion === 'EN_TALLER'
  || ((f.situacion === 'PARCIAL' || f.situacion === 'TERMINADO') && (donde === 'TALLER' || f.recibido_en != null))

/** Los equipos que se pueden pasar (identificados y de alta) y cuántos hay sin identificar, que hay que identificar antes. */
export function equiposPasables(filas: FilaParaTerminar[], donde: string): { equipos: EquipoPasable[]; sinIdentificar: number } {
  const equipos: EquipoPasable[] = []
  let sinIdentificar = 0
  for (const f of filas) {
    if (f.anulado || !enCustodia(f, donde)) continue
    if (f.equipo_id == null) { sinIdentificar += Math.max(1, Number(f.cantidad ?? 1)); continue }
    if (f.equipo?.activo === false) continue
    equipos.push({ id: f.equipo_id, terminado: f.situacion === 'TERMINADO',
      texto: `${f.equipo?.modelo ?? 'Sin modelo'} · ${f.equipo?.numero_serie ? `nº ${f.equipo.numero_serie}` : 'sin nº de serie'}` })
  }
  return { equipos, sinIdentificar }
}

export type Destino =
  | { clase: 'existente'; clave: string; trabajoId: number; tipo: TipoDestino; planId: string | null }
  | { clase: 'nuevo'; clave: string; tipo: TipoDestino; planId: string | null; centroId: number }

type FilaTrabajo = { id: number; tipo: string; estado: string; plan_id: string | null; centro_id: number | null; planes?: { centro_id: number | null } | null }
const centroDe = (t: FilaTrabajo) => t.planes?.centro_id ?? t.centro_id ?? null

/**
 * A dónde pueden ir: los trabajos abiertos del mismo centro que los admiten y los que se pueden abrir. Lanza si algo no se ha
 * podido leer: sin la lista entera se podría abrir un trabajo que ya existe.
 */
export async function leerDestinos(cliente: SupabaseClient, trabajoId: number): Promise<Destino[]> {
  const o = await cliente.from('trabajos').select('id, tipo, estado, plan_id, centro_id, planes(centro_id)').eq('id', trabajoId).maybeSingle()
  if (o.error) throw new Error(o.error.message)
  const origen = o.data as unknown as FilaTrabajo | null
  const centro = origen ? centroDe(origen) : null
  const tipos = origen ? destinosDe(origen.tipo) : []
  if (!origen || centro == null || tipos.length === 0) return []
  const [ab, pl] = await Promise.all([
    cliente.from('trabajos').select('id, tipo, estado, plan_id, centro_id, planes(centro_id)').eq('estado', 'ABIERTO').in('tipo', [...tipos]).order('id'),
    cliente.from('planes').select('id, situacion, activo').eq('centro_id', centro).eq('activo', true).order('id'),
  ])
  if (ab.error) throw new Error(ab.error.message)
  if (pl.error) throw new Error(pl.error.message)
  const abiertos = (ab.data as unknown as FilaTrabajo[]).filter((t) => t.id !== trabajoId && centroDe(t) === centro)
  const s = abiertos.length === 0 ? { data: [], error: null }
    : await cliente.from('servicios').select('trabajo_id').in('trabajo_id', abiertos.map((t) => t.id)).eq('resultado', 'REALIZADO').eq('anulado', false)
  if (s.error) throw new Error(s.error.message)
  const hechos = new Set((s.data as { trabajo_id: number }[]).map((x) => Number(x.trabajo_id)))
  const lista: Destino[] = abiertos.filter((t) => !hechos.has(t.id))
    .map((t) => ({ clase: 'existente', clave: `t${t.id}`, trabajoId: t.id, tipo: t.tipo as TipoDestino, planId: t.plan_id }))
  for (const tipo of tipos) {
    if (tipo !== 'MANTENIMIENTO') {
      // Una reparación conserva el plan del trabajo de origen; un mantenimiento puntual nunca lleva plan.
      lista.push({ clase: 'nuevo', clave: `n${tipo}`, tipo, planId: tipo === 'REPARACION' ? origen.plan_id : null, centroId: centro })
      continue
    }
    // Un solo mantenimiento abierto por plan, aunque ya esté hecho y sin cerrar.
    const conMto = new Set(abiertos.filter((t) => t.tipo === 'MANTENIMIENTO').map((t) => t.plan_id))
    for (const p of pl.data as { id: string }[]) {
      if (!conMto.has(p.id)) lista.push({ clase: 'nuevo', clave: `n${tipo}-${p.id}`, tipo, planId: p.id, centroId: centro })
    }
  }
  return lista
}

/** Pasa los equipos: a un trabajo que ya existe o a uno que se abre en la misma operación. Devuelve el número del destino. */
export function pasarEquipos(cliente: SupabaseClient, usuarioId: string, clave: string, origenId: number, destino: Destino, equipos: number[]) {
  const ids = [...equipos].sort((a, b) => a - b)
  if (destino.clase === 'existente') {
    return rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_trasladar', { p_clave: clave, p_trabajo_origen_id: origenId,
      p_trabajo_destino_id: destino.trabajoId, p_equipos: ids, p_autor: usuarioId, p_origen: 'OFICINA' })
  }
  return rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_abrir', { p_clave: clave, p_plan_id: destino.planId, p_tipo: destino.tipo,
    p_nivel_detalle: 'IDENTIFICADOS', p_cantidad: ids.length, p_descripcion: null, p_equipos: ids, p_autor: usuarioId, p_origen: 'OFICINA',
    p_centro_id: destino.planId ? null : destino.centroId, p_trabajo_origen_id: origenId })
}

export type Pases = { a: { trabajoId: number; equipos: number }[]; de: { trabajoId: number; equipos: number }[] }

/** A qué trabajos han pasado equipos de este y de cuáles han venido. null si no se ha podido leer. */
export async function leerPases(cliente: SupabaseClient, trabajoId: number): Promise<Pases | null> {
  try {
    const r = await cliente.from('trabajo_equipos').select('*').eq('trabajo_id', trabajoId).eq('anulado', false)
    if (r.error || !Array.isArray(r.data)) return null
    const filas = r.data as { trasladado_a?: number | null; traslado_de?: number | null }[]
    const a = filas.map((f) => f.trasladado_a).filter((x): x is number => x != null)
    const de = filas.map((f) => f.traslado_de).filter((x): x is number => x != null)
    if (a.length + de.length === 0) return { a: [], de: [] }
    const o = await cliente.from('trabajo_equipos').select('id, trabajo_id').in('id', [...a, ...de])
    if (o.error || !Array.isArray(o.data)) return null
    const trabajoDe = new Map((o.data as { id: number; trabajo_id: number }[]).map((f) => [f.id, f.trabajo_id]))
    const contar = (ids: number[]) => {
      const m = new Map<number, number>()
      for (const i of ids) { const t = trabajoDe.get(i); if (t != null) m.set(t, (m.get(t) ?? 0) + 1) }
      return [...m].map(([id, n]) => ({ trabajoId: id, equipos: n })).sort((x, y) => x.trabajoId - y.trabajoId)
    }
    return { a: contar(a), de: contar(de) }
  } catch { return null }
}
