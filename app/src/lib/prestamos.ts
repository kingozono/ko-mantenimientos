// Entregar otro equipo en lugar del que ya está terminado en el taller (01/01/2027): se queda para siempre o es un préstamo. Los préstamos
// se leen de `equipos_prestamos` (migración 20270101160000); sin aplicar, no se ofrece nada. Se anota por la cola del móvil.
import type { SupabaseClient } from '@supabase/supabase-js'
import { faltaTabla } from './tablaNueva'

export const TABLA_PRESTAMOS = 'equipos_prestamos'
export type Prestamo = { id: number; trabajo_id: number; trabajo_equipo_id: number; equipo_prestado_id: number; equipo_original_id: number; dejado_en: string; nombre: string }

const nombreDe = (e: { modelo: string | null; numero_serie: string | null } | undefined, id: number) =>
  (e ? `${e.modelo ?? 'Equipo'}${e.numero_serie ? ` · nº ${e.numero_serie}` : ''}` : `equipo ${id}`)

/** Los prestados que siguen en el centro, de un trabajo. null si la base aún no los lleva. */
export async function leerPrestamos(cliente: SupabaseClient, trabajoId: number): Promise<Prestamo[] | null> {
  const r = await cliente.from(TABLA_PRESTAMOS).select('id, trabajo_id, trabajo_equipo_id, equipo_prestado_id, equipo_original_id, dejado_en')
    .eq('trabajo_id', trabajoId).is('recogido_en', null).order('id')
  if (r.error) { if (faltaTabla(r.error)) return null; throw new Error(r.error.message) }
  const filas = (r.data ?? []) as Omit<Prestamo, 'nombre'>[]
  if (filas.length === 0) return []
  const q = await cliente.from('equipos').select('id, modelo, numero_serie').in('id', filas.map((f) => f.equipo_prestado_id))
  const eq = new Map(((q.error ? [] : q.data ?? []) as { id: number; modelo: string | null; numero_serie: string | null }[]).map((e) => [Number(e.id), e]))
  return filas.map((f) => ({ ...f, nombre: nombreDe(eq.get(Number(f.equipo_prestado_id)), Number(f.equipo_prestado_id)) }))
}
