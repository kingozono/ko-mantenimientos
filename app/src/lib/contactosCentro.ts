// Teléfonos y dirección de los centros, con las correcciones vigentes por delante (el mismo criterio que Confirmar visitas y la ruta
// del técnico). Solo lectura. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { enlaceTelefono, lineaDireccion } from './ruta'

export type CentroLeido = {
  id: number; nombre?: string | null; direccion?: string | null; codigo_postal?: string | null; poblacion?: string | null; provincia?: string | null
  telefono?: string | null; telefono_movil?: string | null; contacto?: string | null; clientes?: { nombre?: string | null } | null
}
export type Contacto = { cliente: string; centro: string; persona: string | null; telefono: string | null; direccion: string }
type Correccion = { centro_id: number; campo: string; valor: string }

export async function leerCorrecciones(cliente: SupabaseClient, centros?: number[]): Promise<Correccion[]> {
  if (centros && centros.length === 0) return []
  const q = cliente.from('correcciones_centro').select('centro_id, campo, valor').eq('estado', 'VIGENTE')
  const r = await (centros ? q.in('centro_id', centros) : q)
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as Correccion[]
}

/** El fijo o, si no hay, el móvil: el primero al que se pueda llamar. */
export function contactoDe(c: CentroLeido, correcciones: Correccion[]): Contacto {
  const de = (campo: 'direccion' | 'codigo_postal' | 'poblacion' | 'provincia' | 'telefono' | 'telefono_movil' | 'contacto') =>
    correcciones.find((x) => Number(x.centro_id) === Number(c.id) && x.campo === campo)?.valor ?? c[campo] ?? null
  return {
    cliente: c.clientes?.nombre ?? '', centro: c.nombre ?? '', persona: de('contacto'),
    telefono: [de('telefono'), de('telefono_movil')].find((t) => enlaceTelefono(t)) ?? null,
    direccion: lineaDireccion({ direccion: de('direccion'), codigo_postal: de('codigo_postal'), poblacion: de('poblacion'), provincia: de('provincia') }),
  }
}

/** Contacto de cada parada, por su id. */
export async function leerContactosParadas(cliente: SupabaseClient, paradas: number[]): Promise<Map<number, Contacto>> {
  if (paradas.length === 0) return new Map()
  const r = await cliente.from('paradas')
    .select('id, planes(centros(id, nombre, direccion, codigo_postal, poblacion, provincia, telefono, telefono_movil, contacto, clientes(nombre)))').in('id', paradas)
  if (r.error) throw new Error(r.error.message)
  const filas = (r.data ?? []) as unknown as { id: number; planes: { centros: CentroLeido | null } | null }[]
  const correcciones = await leerCorrecciones(cliente, [...new Set(filas.map((f) => f.planes?.centros?.id).filter((x): x is number => x != null))])
  return new Map(filas.flatMap((f) => (f.planes?.centros ? [[Number(f.id), contactoDe(f.planes.centros, correcciones)] as const] : [])))
}
