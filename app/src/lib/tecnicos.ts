// Técnico habitual del plan, predeterminado de la empresa y asignación de trabajos sin técnico (#306).
// La regla vive en la base de datos (fn_tecnico_para_plan y el disparador al abrir un trabajo): aquí solo se
// lee y se cambia, uno a uno, con clave de operación. Si la base aún no tiene esta parte (migración sin
// aplicar), todo devuelve «no disponible» y las pantallas se quedan como antes. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type Tecnico = { id: string; nombre: string }
export type OrigenTecnico = 'HABITUAL' | 'PREDETERMINADO' | 'UNICO_ACTIVO' | 'NINGUNO'
export type Prevision = { tecnico_id: string | null; origen: OrigenTecnico }

export const TEXTO_ORIGEN: Record<OrigenTecnico, string> = {
  HABITUAL: 'técnico habitual del plan',
  PREDETERMINADO: 'técnico predeterminado de la empresa',
  UNICO_ACTIVO: 'único técnico activo',
  NINGUNO: 'sin técnico: no hay habitual ni predeterminado y hay más de un técnico activo',
}

/** La base de datos todavía no tiene la parte de #306. */
const noDisponible = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42703' || e.code === '42P01' || e.code === 'PGRST202' || e.code === 'PGRST205' || /tecnico_habitual_id|ajustes_empresa|fn_tecnico_para_plan/.test(e.message ?? ''))

export async function leerTecnicosActivos(cliente: SupabaseClient): Promise<Tecnico[]> {
  const r = await cliente.from('usuarios').select('id, nombre').eq('rol', 'tecnico').eq('activo', true).order('nombre')
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as Tecnico[]
}

/** Predeterminado configurado (o null); `undefined` si la base aún no lo admite. */
export async function leerPredeterminado(cliente: SupabaseClient): Promise<string | null | undefined> {
  const r = await cliente.from('ajustes_empresa').select('tecnico_predeterminado_id').maybeSingle()
  if (r.error) { if (noDisponible(r.error)) return undefined; throw new Error(r.error.message) }
  return ((r.data as { tecnico_predeterminado_id: string | null } | null)?.tecnico_predeterminado_id) ?? null
}

/** A quién se asignará un trabajo nuevo de este plan y por qué; `undefined` si la base aún no lo admite. */
export async function preverTecnico(cliente: SupabaseClient, planId: string): Promise<Prevision | undefined> {
  const r = await cliente.rpc('fn_tecnico_para_plan', { p_plan_id: planId })
  if (r.error) { if (noDisponible(r.error)) return undefined; throw new Error(r.error.message) }
  const fila = (Array.isArray(r.data) ? r.data[0] : r.data) as { tecnico_id: string | null; origen: OrigenTecnico } | null
  return fila ? { tecnico_id: fila.tecnico_id, origen: fila.origen } : { tecnico_id: null, origen: 'NINGUNO' }
}

/** Habitual del plan (o null); `undefined` si la base aún no lo admite. */
export async function leerHabitual(cliente: SupabaseClient, planId: string): Promise<string | null | undefined> {
  const r = await cliente.from('planes').select('tecnico_habitual_id').eq('id', planId).maybeSingle()
  if (r.error) { if (noDisponible(r.error)) return undefined; throw new Error(r.error.message) }
  return ((r.data as { tecnico_habitual_id: string | null } | null)?.tecnico_habitual_id) ?? null
}

export const fijarHabitual = (cliente: SupabaseClient, usuarioId: string, clave: string, planId: string, tecnicoId: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_plan_tecnico_habitual', { p_clave: clave, p_plan_id: planId, p_tecnico_id: tecnicoId })

export const fijarPredeterminado = (cliente: SupabaseClient, usuarioId: string, clave: string, tecnicoId: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_ajuste_tecnico_predeterminado', { p_clave: clave, p_tecnico_id: tecnicoId })

export const asignarTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number, tecnicoId: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_asignar', { p_clave: clave, p_trabajo_id: trabajoId, p_tecnico_id: tecnicoId })

/** Texto para «a quién irá un trabajo nuevo». */
export function textoPrevision(p: Prevision, tecnicos: Tecnico[]): string {
  if (!p.tecnico_id) return 'Un trabajo nuevo quedará sin técnico (no hay habitual ni predeterminado y hay más de un técnico activo).'
  const nombre = tecnicos.find((t) => t.id === p.tecnico_id)?.nombre ?? 'el técnico asignado'
  return `Un trabajo nuevo se asignará a ${nombre} (${TEXTO_ORIGEN[p.origen]}).`
}
