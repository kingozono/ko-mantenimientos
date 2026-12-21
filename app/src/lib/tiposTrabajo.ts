// Nombre real del tipo de trabajo, leído del catálogo (`trabajo_tipos`, migración 190000). [C-MÓVIL] Solo lectura.
// `trabajos.tipo` guarda MANTENIMIENTO y REPARACION para MTO y REP y el código de tres letras en los otros 11 tipos.
// Si el catálogo no se puede leer (sin red, base anterior, sin permiso) se usa el catálogo que ya lleva la app: nunca se rompe una pantalla.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { CATALOGO_TIPOS, leerCatalogo, type TipoTrabajo } from './nuevoTrabajo'

/** Valor de `trabajos.tipo` → nombre. */
export type CatalogoNombres = ReadonlyMap<string, string>

/** Nombre de lo que lleva la app, por si el catálogo de la base no llega. */
const RESPALDO: CatalogoNombres = new Map(CATALOGO_TIPOS.map((t) => [t.tipo_valor ?? t.codigo, t.nombre]))

/** Nombre desde el código de tres letras (MTO, REP, INC…), para quien trabaja con códigos y no con valores de la base. */
const POR_CODIGO: CatalogoNombres = new Map(CATALOGO_TIPOS.map((t) => [t.codigo, t.nombre]))

/** «Reparación», «Fabricación»… para un `trabajos.tipo`. Un tipo desconocido se dice tal cual, nunca como «Mantenimiento».
 *  Acepta también el código de tres letras (MTO → «Mantenimiento»), pero solo como último recurso: un valor de la base
 *  se resuelve exactamente igual que antes. */
export function nombreTipo(tipo: string | null | undefined, catalogo?: CatalogoNombres): string {
  if (!tipo) return 'Trabajo'
  return catalogo?.get(tipo) ?? RESPALDO.get(tipo) ?? POR_CODIGO.get(tipo) ?? tipo
}

/** Valor de la base → código de tres letras (MANTENIMIENTO → MTO, REPARACION → REP; los demás ya lo son).
 *  Sale del catálogo, no de una lista escrita a mano. Un tipo desconocido se devuelve tal cual; vacío, vacío. */
const A_CODIGO: ReadonlyMap<string, string> = new Map(CATALOGO_TIPOS.map((t) => [t.tipo_valor, t.codigo]))
export const codigoDeTipo = (tipo: string | null | undefined): string => (tipo ? A_CODIGO.get(tipo) ?? tipo : '')

type Fila = { tipo_valor?: unknown; nombre?: unknown }

/** Lee el catálogo; si falla o viene vacío, devuelve el respaldo (nunca lanza). */
export async function leerCatalogoTipos(cliente: SupabaseClient): Promise<CatalogoNombres> {
  try {
    const r = await cliente.from('trabajo_tipos').select('tipo_valor, nombre')
    if (r.error || !Array.isArray(r.data)) return RESPALDO
    const m = new Map(RESPALDO)
    for (const f of r.data as Fila[]) if (typeof f.tipo_valor === 'string' && typeof f.nombre === 'string' && f.nombre) m.set(f.tipo_valor, f.nombre)
    return m
  } catch {
    return RESPALDO
  }
}

/** Para las pantallas: el respaldo al instante y, en cuanto llega, el catálogo de la base. */
export function useCatalogoTipos(cliente: SupabaseClient): CatalogoNombres {
  const [catalogo, setCatalogo] = useState<CatalogoNombres>(RESPALDO)
  useEffect(() => {
    let vivo = true
    leerCatalogoTipos(cliente).then((c) => { if (vivo) setCatalogo(c) })
    return () => { vivo = false }
  }, [cliente])
  return catalogo
}

/**
 * Catálogo completo (código, valor, nombre, orden, activo) para elegir un tipo en el móvil (encargo 3A, «Nuevo trabajo» del
 * técnico). Lee `trabajo_tipos` (leerCatalogo, en su orden, solo los activos); mientras llega, o si no se puede leer, el catálogo
 * que lleva la app, dicho con `deRespaldo`. Nunca una lista de tipos escrita a mano en la pantalla (R6).
 */
export function useCatalogoCompleto(cliente: SupabaseClient): { tipos: TipoTrabajo[]; deRespaldo: boolean } {
  const [c, setC] = useState<{ tipos: TipoTrabajo[]; deRespaldo: boolean }>({ tipos: CATALOGO_TIPOS, deRespaldo: true })
  useEffect(() => {
    let vivo = true
    leerCatalogo(cliente)
      .then((tipos) => { if (vivo) setC({ tipos: tipos.filter((t) => t.activo !== false), deRespaldo: false }) })
      .catch(() => { /* se queda el de la app */ })
    return () => { vivo = false }
  }, [cliente])
  return c
}
