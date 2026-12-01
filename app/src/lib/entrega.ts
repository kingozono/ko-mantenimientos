// Entrega (#31). El técnico entrega al cliente los equipos terminados y registra el resultado del
// trabajo (servicio REALIZADO o PARCIAL). Ambas cosas se anotan en la cola del móvil
// (trabajo_entregar y trabajo_registrar_resultado). El ajuste de alcance, en cambio, solo con
// cobertura: llamada directa a fn_trabajo_alcance_ajustar (no está en la cola).
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarTrabajo, type TrabajoRecogida } from './recogida'

export type ResultadoServicio = 'REALIZADO' | 'PARCIAL'

export type TrabajoEntrega = TrabajoRecogida & {
  terminados: number
  pendientes: number
  pendientes_entrega: number
  entregados: number
  completo: boolean
  /** Servicio vigente del trabajo, si ya hay uno (REALIZADO manda sobre PARCIAL). */
  resultado: ResultadoServicio | null
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export async function cargarEntrega(cliente: SupabaseClient, trabajoId: number): Promise<TrabajoEntrega | null> {
  const [t, p, servicios] = await Promise.all([
    cargarTrabajo(cliente, trabajoId),
    cliente.from('v_trabajos_progreso').select('terminados, pendientes, pendientes_entrega, entregados, completo')
      .eq('trabajo_id', trabajoId).maybeSingle().then(comprobar),
    cliente.from('servicios').select('id, resultado').eq('trabajo_id', trabajoId).eq('anulado', false).then(comprobar),
  ]) as [TrabajoRecogida | null,
    { terminados: number; pendientes: number; pendientes_entrega: number; entregados: number; completo: boolean | null } | null,
    { id: number; resultado: string }[] | null]
  if (!t || !p) return null
  const res = (servicios ?? []).map((s) => s.resultado)
  return {
    ...t,
    terminados: p.terminados ?? 0,
    pendientes: p.pendientes ?? 0,
    pendientes_entrega: p.pendientes_entrega ?? 0,
    entregados: p.entregados ?? 0,
    completo: p.completo === true,
    resultado: res.includes('REALIZADO') ? 'REALIZADO' : res.includes('PARCIAL') ? 'PARCIAL' : null,
  }
}

/** Nombre de una fila para el técnico. */
export function nombreFilaEntrega(f: TrabajoRecogida['filas'][number]): string {
  if (f.equipo_id == null) return `${f.cantidad} ${f.cantidad === 1 ? 'equipo' : 'equipos'} sin identificar`
  return `${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}`
}
