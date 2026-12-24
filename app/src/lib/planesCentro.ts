// Ficha del centro (22/12, administración): cada plan con su Tipo de SAT, vencimiento, equipos y otros datos útiles.
// Vencimiento, estado y prioridad salen de `v_vencimientos` (aquí no se recalcula nada); los equipos vigentes, de
// `plan_equipos` sin baja; los trabajos abiertos, de `trabajos`. Cada lectura falla por separado: si una no llega,
// ese dato no se muestra y el resto sí. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

export type VencPlan = {
  plan_id: string; estado: string; prioridad: string | null; vencimiento: string | null; dias: number | null
  ultimo_servicio_vigente: string | null; periodicidad_aplicada: number | null
}
export type TrabajoAbiertoPlan = { id: number; plan_id: string; tipo: string }
export type DetallePlanes = {
  /** null = no se ha podido leer la vista (no se muestra el vencimiento). */
  venc: Map<string, VencPlan> | null
  /** Equipos vigentes en cada plan; null = no se ha podido leer. */
  equipos: Map<string, number> | null
  trabajos: Map<string, TrabajoAbiertoPlan[]> | null
}

const SIN_DETALLE: DetallePlanes = { venc: null, equipos: null, trabajos: null }

export async function leerDetallePlanes(cliente: SupabaseClient, ids: string[]): Promise<DetallePlanes> {
  if (ids.length === 0) return { venc: new Map(), equipos: new Map(), trabajos: new Map() }
  const [v, pe, t] = await Promise.all([
    cliente.from('v_vencimientos').select('plan_id, estado, prioridad, vencimiento, dias, ultimo_servicio_vigente, periodicidad_aplicada')
      .in('plan_id', ids).then((r) => r, () => ({ data: null, error: { message: 'sin red' } })),
    cliente.from('plan_equipos').select('plan_id, equipo_id').in('plan_id', ids).is('baja_en', null)
      .then((r) => r, () => ({ data: null, error: { message: 'sin red' } })),
    cliente.from('trabajos').select('id, plan_id, tipo').in('plan_id', ids).eq('estado', 'ABIERTO').order('id')
      .then((r) => r, () => ({ data: null, error: { message: 'sin red' } })),
  ])
  const ok = (r: { data: unknown; error: unknown }) => !r.error && Array.isArray(r.data)
  const venc = ok(v) ? new Map((v.data as VencPlan[]).map((x) => [x.plan_id, x])) : null
  let equipos: Map<string, number> | null = null
  if (ok(pe)) {
    // Un equipo cuenta una vez por plan (el índice único ya lo garantiza; aquí solo se cuenta).
    const vistos = new Map<string, Set<number>>()
    for (const f of pe.data as { plan_id: string; equipo_id: number }[]) {
      const s = vistos.get(f.plan_id) ?? new Set<number>()
      s.add(Number(f.equipo_id))
      vistos.set(f.plan_id, s)
    }
    equipos = new Map([...vistos].map(([k, s]) => [k, s.size]))
  }
  let trabajos: Map<string, TrabajoAbiertoPlan[]> | null = null
  if (ok(t)) {
    trabajos = new Map()
    for (const f of t.data as TrabajoAbiertoPlan[]) trabajos.set(f.plan_id, [...(trabajos.get(f.plan_id) ?? []), f])
  }
  return venc || equipos || trabajos ? { venc, equipos, trabajos } : SIN_DETALLE
}

/**
 * Texto de la cantidad de equipos del plan, diciendo de dónde sale: los vigentes en el plan (identificados) o las
 * unidades previstas (plan por cantidad). En MIXTO, las dos. null = no hay nada que decir.
 * `vigentes` undefined/null = no se ha podido leer `plan_equipos`.
 */
export function textoEquiposPlan(nivelDetalle: unknown, cantidadPrevista: unknown, vigentes: number | null | undefined): string | null {
  const previstas = cantidadPrevista == null || cantidadPrevista === '' ? null : Number(cantidadPrevista)
  const ident = vigentes == null ? null : vigentes
  const eqs = (n: number) => `${n} ${n === 1 ? 'equipo' : 'equipos'}`
  const txtIdent = ident == null ? null : `${eqs(ident)} en el plan`
  const txtPrev = previstas == null ? null : `${eqs(previstas)} por cantidad`
  if (nivelDetalle === 'CANTIDAD') return txtPrev ?? 'Por cantidad, sin unidades'
  if (nivelDetalle === 'MIXTO') return [txtIdent, txtPrev].filter(Boolean).join(' + ') || null
  if (nivelDetalle === 'SIN_CANTIDAD') return ident ? txtIdent : 'Sin cantidad'
  return txtIdent // IDENTIFICADOS
}

/** «hace 3 días», «hoy», «en 20 días» (días los da la vista). */
export function textoDias(dias: number | null | undefined): string | null {
  if (dias == null) return null
  if (dias === 0) return 'hoy'
  const n = Math.abs(dias)
  return dias < 0 ? `hace ${n} ${n === 1 ? 'día' : 'días'}` : `en ${n} ${n === 1 ? 'día' : 'días'}`
}
