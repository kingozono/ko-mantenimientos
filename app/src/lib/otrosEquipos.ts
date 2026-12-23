// Ficha del equipo (petición de administración del 23/12/2026, 13:43): «Otros equipos de este centro» y «Otros equipos de este
// cliente (en otros centros)». Solo LEE `equipos`, `centros` y `v_equipos_situacion`, con lo que RLS deje ver a cada perfil.
// Si una lectura falla o no se puede ver nada, el bloque no sale (sin error): no es lo principal de la ficha.
// Repositorio público: sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { todasLasPaginas } from './fichaEquipo'
import { textoDonde, type FilaEquipo } from './paneles'

/** Un equipo de la lista compacta: modelo, nº de serie, dónde está y si está de alta. */
export type OtroEquipo = {
  id: number; modelo: string | null; numero_serie: string | null
  /** false: de baja. null: no se sabe (se trata como de alta). */
  activo: boolean | null
  centro_id: number | null
  /** «centro 02 · Centro ficticio 02» (solo en la lista del cliente); null si no se sabe. */
  centro: string | null
  /** «En el cliente», «En el taller»…; null si no consta o no se puede leer. */
  donde: string | null
}

export type OtrosEquipos = { delCentro: OtroEquipo[] | null; delCliente: OtroEquipo[] | null }

type FilaLeida = { id: number; modelo: string | null; numero_serie: string | null; activo?: boolean | null; centro_id: number | null }
type CentroLeido = { id: number; numero: string | null; nombre: string | null }

const TROZO = 200
const trozos = <T,>(l: T[]) => Array.from({ length: Math.ceil(l.length / TROZO) }, (_, i) => l.slice(i * TROZO, (i + 1) * TROZO))
const COLUMNAS = 'id, modelo, numero_serie, activo, centro_id'

/** De alta primero; luego por modelo, nº de serie e id. Los de baja, al final. */
export function ordenarOtros(l: OtroEquipo[]): OtroEquipo[] {
  const t = (x: string | null) => (x ?? '').toLocaleLowerCase('es')
  return [...l].sort((a, b) => (a.activo === false ? 1 : 0) - (b.activo === false ? 1 : 0)
    || t(a.modelo).localeCompare(t(b.modelo), 'es', { numeric: true }) || t(a.numero_serie).localeCompare(t(b.numero_serie), 'es', { numeric: true }) || a.id - b.id)
}

/** Dónde está cada equipo (la vista ya lo calcula). Si no se puede leer, el mapa sale vacío y la lista sin «dónde». */
async function leerDonde(cliente: SupabaseClient, ids: number[]): Promise<Map<number, string>> {
  const donde = new Map<number, string>()
  for (const lote of trozos(ids)) {
    const r = await cliente.from('v_equipos_situacion').select('equipo_id, situacion, donde_se_hace, trabajo_visible, custodia_taller')
      .in('equipo_id', lote)
    if (r.error) return new Map()
    for (const f of (r.data ?? []) as FilaEquipo[]) {
      if (f.equipo_id == null || donde.has(f.equipo_id) || !f.situacion) continue
      donde.set(f.equipo_id, textoDonde(f))
    }
  }
  return donde
}

/**
 * Los otros equipos del centro del equipo y los de los demás centros de su cliente (sin el propio equipo). Cada lista es null
 * si no se ha podido leer (el bloque no sale) y vacía si no hay ninguno que se pueda ver.
 */
export async function leerOtrosEquipos(cliente: SupabaseClient, equipoId: number, centroId: number | null, clienteId: number | null): Promise<OtrosEquipos> {
  const delCentro = centroId == null ? Promise.resolve(null)
    : todasLasPaginas<FilaLeida>(() => cliente.from('equipos').select(COLUMNAS).eq('centro_id', centroId).order('id')).catch(() => null)
  const delCliente = clienteId == null ? Promise.resolve(null) : (async () => {
    const centros = await todasLasPaginas<CentroLeido>(() => cliente.from('centros').select('id, numero, nombre').eq('cliente_id', clienteId).order('id'))
    const otros = centros.filter((c) => c.id !== centroId)
    const filas: FilaLeida[] = []
    for (const lote of trozos(otros.map((c) => c.id))) {
      filas.push(...await todasLasPaginas<FilaLeida>(() => cliente.from('equipos').select(COLUMNAS).in('centro_id', lote).order('id')))
    }
    const nombre = new Map(otros.map((c) => [c.id, [c.numero ? `centro ${c.numero}` : null, c.nombre].filter(Boolean).join(' · ') || null]))
    return { filas, nombre }
  })().catch(() => null)

  const [a, b] = await Promise.all([delCentro, delCliente])
  const deA = (a ?? []).filter((f) => f.id !== equipoId)
  const deB = (b?.filas ?? []).filter((f) => f.id !== equipoId && f.centro_id !== centroId)
  const donde = await leerDonde(cliente, [...new Set([...deA, ...deB].map((f) => f.id))]).catch(() => new Map<number, string>())
  const pasar = (f: FilaLeida, centro: string | null): OtroEquipo => ({
    id: f.id, modelo: f.modelo, numero_serie: f.numero_serie, activo: f.activo ?? null, centro_id: f.centro_id, centro, donde: donde.get(f.id) ?? null,
  })
  return {
    delCentro: a == null ? null : ordenarOtros(deA.map((f) => pasar(f, null))),
    delCliente: b == null ? null : ordenarOtros(deB.map((f) => pasar(f, f.centro_id != null ? b.nombre.get(f.centro_id) ?? null : null))),
  }
}
