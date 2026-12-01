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

// ----------------------------------------------------------------- copia en el móvil (sin cobertura)
// Para entregar sin cobertura hay que elegir los equipos: se guardan los últimos trabajos leídos
// (solo del mismo técnico) y se borran al cerrar sesión.
const CLAVE = 'ko-mto-entrega'
const MAX_COPIAS = 20
type Copias = { usuarioId: string; trabajos: { leida_en: string; trabajo: TrabajoEntrega }[] }

function leerCopias(usuarioId: string): Copias['trabajos'] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Copias | null
    return x && x.usuarioId === usuarioId && Array.isArray(x.trabajos) ? x.trabajos : []
  } catch {
    return []
  }
}

export function guardarCopiaEntrega(usuarioId: string, trabajo: TrabajoEntrega, ahora = new Date()) {
  const resto = leerCopias(usuarioId).filter((c) => c.trabajo.trabajo_id !== trabajo.trabajo_id)
  const copias: Copias = { usuarioId, trabajos: [{ leida_en: ahora.toISOString(), trabajo }, ...resto].slice(0, MAX_COPIAS) }
  try { localStorage.setItem(CLAVE, JSON.stringify(copias)) } catch { /* sin espacio: no pasa nada */ }
}

export function leerCopiaEntrega(usuarioId: string, trabajoId: number): { leida_en: string; trabajo: TrabajoEntrega } | null {
  return leerCopias(usuarioId).find((c) => c.trabajo.trabajo_id === trabajoId) ?? null
}

export function borrarCopiaEntrega() {
  try { localStorage.removeItem(CLAVE) } catch { /* nada */ }
}
