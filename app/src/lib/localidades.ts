// Planes SAT agrupados por localidad (28/12/2026, administración: «cuando filtro por zona, agrupe los de la misma localidad, aunque tenga
// diferente vencimiento con un margen de 100 días»). Solo ordena lo que ya da la base: no calcula ni cambia ningún vencimiento.
import type { Fila } from './vencimientos'

/** Hasta cuántos días por delante se enseña un plan para aprovechar el viaje. */
export const MARGEN_LOCALIDAD = 100

const norma = (t: string) => t.normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\s+/g, ' ').trim().toLowerCase()

/** «Bilbao - Sarriko» y «Bilbao (Santutxu)» son Bilbao. Si alguna parte ya es una localidad de la lista, manda esa («Lutxana - Barakaldo»). */
export function localidadDe(poblacion: string, conocidas: ReadonlySet<string>): string {
  const partes = poblacion.split(/\s+[-–]\s+|[()]/).map((x) => x.trim()).filter(Boolean)
  return partes.find((x) => conocidas.has(norma(x))) ?? partes[0] ?? ''
}

export type GrupoLocalidad = { clave: string; nombre: string; dentro: Fila[]; despues: Fila[] }

/**
 * Agrupa conservando el orden recibido: el primer grupo es el del plan que iba primero. `despues`: los que vencen pasado el margen;
 * nunca uno P1 (reclama, tiene un aviso o espera una decisión). Con `todo`, no se aparta ninguno.
 */
export function agruparPorLocalidad(filas: Fila[], todo = false): GrupoLocalidad[] {
  const conocidas = new Set(filas.map((x) => norma(x.poblacion)).filter((x) => x && !/ [-–] |\(/.test(x)))
  const grupos = new Map<string, GrupoLocalidad>()
  for (const x of filas) {
    const nombre = localidadDe(x.poblacion, conocidas)
    const clave = norma(nombre)
    const g = grupos.get(clave) ?? { clave, nombre: nombre || 'Sin localidad', dentro: [], despues: [] }
    grupos.set(clave, g)
    if (!todo && x.dias != null && x.dias > MARGEN_LOCALIDAD && x.prioridad !== 'P1') g.despues.push(x)
    else g.dentro.push(x)
  }
  // Al final, las localidades donde todo vence más tarde: no hay nada que hacer allí en este viaje.
  const todos = [...grupos.values()]
  return [...todos.filter((g) => g.dentro.length > 0), ...todos.filter((g) => g.dentro.length === 0)]
}
