// «Terminados sin entrega asignada» (propuesta Panel › entregas, aprobada por administración el 22/12/2026) [C-PC].
// Una sola lectura para la cifra del Panel y para su pantalla (/trabajos/sin-entrega): así el número y la lista coinciden.
//  · Parte de lo listo para entregar (lib/listosEntregar.ts): trabajos abiertos con todo terminado y algo por entregar, con
//    el criterio de custodia de #554 / BD-16 (en un trabajo del centro solo cuentan los terminados que están en el taller,
//    con la marca `recibido_en`).
//  · Quita los que ya tienen entrega asignada: una parada ENTREGA vigente (ni aplazada ni cancelada) en una salida abierta
//    (PREPARADA, CONFIRMADA o EN_CURSO), o un envío de equipos previsto o en camino en `transportes` (sentido SALIDA).
// Solo lee lo que la base ya da: sin vistas ni columnas nuevas. Repositorio público: sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { leerListosEntregar, type ListoEntregar } from './listosEntregar'
import { hoyEnEspana } from './fechas'
import { zonaNivel2 } from './vencimientos'

/** Estados de salida en que una entrega cuenta como asignada (la salida no está cerrada ni anulada). */
export const SALIDA_ABIERTA = ['PREPARADA', 'CONFIRMADA', 'EN_CURSO'] as const
/** Estados de un envío que cuentan como entrega prevista (aún no recibido ni anulado). */
export const ENVIO_PREVISTO = ['PREVISTO', 'EN_CAMINO'] as const

type ParadaEntrega = { trabajo_id: number | null; salida_id: number; confirmacion: string | null; cancelada_en?: string | null }

function comprobar<T>(r: { data: unknown; error: { message: string } | null }): T[] {
  if (r.error) throw new Error(r.error.message)
  return (r.data ?? []) as T[]
}

/** Trabajos (de `ids`) que ya tienen la entrega asignada en una salida abierta o con un envío previsto. Lanza si no se puede leer. */
export async function trabajosConEntregaAsignada(cliente: SupabaseClient, ids: number[]): Promise<Set<number>> {
  const con = new Set<number>()
  if (ids.length === 0) return con
  const abiertas = comprobar<{ id: number }>(await cliente.from('salidas').select('id, estado').in('estado', [...SALIDA_ABIERTA]))
  const idsSalidas = abiertas.map((s) => Number(s.id))
  if (idsSalidas.length) {
    const paradas = comprobar<ParadaEntrega>(await cliente.from('paradas').select('trabajo_id, salida_id, confirmacion, cancelada_en')
      .eq('accion', 'ENTREGA').in('trabajo_id', ids).in('salida_id', idsSalidas))
    for (const p of paradas) if (p.trabajo_id != null && p.confirmacion !== 'APLAZADA' && !p.cancelada_en) con.add(Number(p.trabajo_id))
  }
  const envios = comprobar<{ trabajo_id: number }>(await cliente.from('transportes').select('trabajo_id, sentido, estado, contenido')
    .eq('sentido', 'SALIDA').eq('contenido', 'EQUIPOS').in('estado', [...ENVIO_PREVISTO]).in('trabajo_id', ids))
  for (const e of envios) con.add(Number(e.trabajo_id))
  return con
}

/** Lo listo para entregar que aún no tiene entrega asignada. Lanza si alguna lectura falla (nunca se da por cero). */
export async function leerTerminadosSinEntrega(cliente: SupabaseClient): Promise<ListoEntregar[]> {
  const listos = await leerListosEntregar(cliente)
  const con = await trabajosConEntregaAsignada(cliente, listos.map((l) => l.trabajo_id))
  return listos.filter((l) => !con.has(l.trabajo_id))
}

/** La cifra del Panel: trabajos y equipos (terminados) de esa misma lista. */
export function contarSinEntrega(lista: ListoEntregar[]): { trabajos: number; equipos: number } {
  return { trabajos: lista.length, equipos: lista.reduce((s, l) => s + l.terminados, 0) }
}

// ----------------------------------------------------------------------------- detalle para la pantalla

export type EquipoSinEntrega = { texto: string; cantidad: number }
export type TrabajoSinEntrega = ListoEntregar & {
  poblacion: string | null; zona: string; zonaNombre: string
  /** Equipos terminados por entregar (en un trabajo del centro, solo los que están en el taller). null si no se han podido leer. */
  equipos: EquipoSinEntrega[] | null
}

type CentroLeido = { nombre: string | null; poblacion: string | null; zona_codigo: string | null; clientes?: { nombre: string | null } | null } | null
type TrabajoLeido = { id: number; donde_se_hace?: string | null; centros?: CentroLeido; planes?: { centros?: CentroLeido } | null }
type FilaEquipo = { trabajo_id: number; cantidad: number | null; situacion: string; recibido_en?: string | null; anulado?: boolean
  modelo?: string | null; equipos?: { modelo: string | null; numero_serie?: string | null } | null }

/** Agrupa las filas de equipos de un trabajo en «Modelo ×2», «Sin identificar ×3». Exportada para las pruebas. */
export function resumirEquipos(filas: FilaEquipo[], soloEnTaller: boolean): EquipoSinEntrega[] {
  const m = new Map<string, number>()
  for (const f of filas) {
    if (f.situacion !== 'TERMINADO' || f.anulado) continue
    if (soloEnTaller && !f.recibido_en) continue
    const texto = f.equipos?.modelo?.trim() || f.modelo?.trim() || 'Sin identificar'
    const n = Number.isFinite(Number(f.cantidad)) && Number(f.cantidad) > 0 ? Number(f.cantidad) : 1
    m.set(texto, (m.get(texto) ?? 0) + n)
  }
  return [...m].map(([texto, cantidad]) => ({ texto, cantidad })).sort((a, b) => a.texto.localeCompare(b.texto, 'es'))
}

/**
 * La lista de la pantalla: la misma de la cifra, con población, zona y equipos. Población y zona son ayuda: si no se pueden
 * leer, salen vacías; los equipos, si no se pueden leer, salen como «no se han podido leer» (null), nunca como cero.
 */
export async function leerTrabajosSinEntrega(cliente: SupabaseClient): Promise<TrabajoSinEntrega[]> {
  const lista = await leerTerminadosSinEntrega(cliente)
  if (lista.length === 0) return []
  const ids = lista.map((l) => l.trabajo_id)
  const [t, eq, zs] = await Promise.all([
    cliente.from('trabajos').select('id, donde_se_hace, centros(nombre, poblacion, zona_codigo, clientes(nombre)), ' +
      'planes(centros(nombre, poblacion, zona_codigo, clientes(nombre)))').in('id', ids),
    cliente.from('trabajo_equipos').select('trabajo_id, cantidad, situacion, recibido_en, anulado, equipos!trabajo_equipos_equipo_id_fkey(modelo)')
      .in('trabajo_id', ids).eq('situacion', 'TERMINADO').eq('anulado', false),
    cliente.from('zonas').select('codigo, nombre'),
  ])
  const trabajos = new Map((t.error ? [] : ((t.data ?? []) as unknown as TrabajoLeido[])).map((x) => [Number(x.id), x]))
  const filas = eq.error ? null : ((eq.data ?? []) as unknown as FilaEquipo[])
  const nombreZona = new Map((zs.error ? [] : ((zs.data ?? []) as { codigo: string; nombre: string }[])).map((z) => [z.codigo, z.nombre]))
  return lista.map((l) => {
    const tr = trabajos.get(l.trabajo_id)
    const c = tr?.planes?.centros ?? tr?.centros ?? null
    const zona = zonaNivel2(c?.zona_codigo ?? null)
    return {
      ...l,
      cliente: l.cliente ?? c?.clientes?.nombre ?? null,
      centro: l.centro ?? c?.nombre ?? null,
      poblacion: c?.poblacion ?? null,
      zona, zonaNombre: zona ? (nombreZona.get(zona) ?? '') : '',
      equipos: filas ? resumirEquipos(filas.filter((f) => Number(f.trabajo_id) === l.trabajo_id), tr?.donde_se_hace === 'CENTRO') : null,
    }
  })
}

/** Salidas a las que se puede añadir una entrega desde aquí: las que aún se pueden editar (preparada o confirmada). */
export type SalidaElegible = { id: number; fecha: string; estado: string; tecnico: string | null }

/** De hoy en adelante: una salida pasada que sigue sin cerrar no se ofrece. */
export async function leerSalidasElegibles(cliente: SupabaseClient, hoy: string = hoyEnEspana()): Promise<SalidaElegible[]> {
  const s = comprobar<{ id: number; fecha: string; estado: string; tecnico_id: string | null }>(
    await cliente.from('salidas').select('id, fecha, estado, tecnico_id').in('estado', ['PREPARADA', 'CONFIRMADA']).gte('fecha', hoy)
      .order('fecha').order('id'))
  const ids = [...new Set(s.map((x) => x.tecnico_id).filter((x): x is string => x != null))]
  const u = ids.length ? await cliente.from('usuarios').select('id, nombre').in('id', ids) : { data: [], error: null }
  const nombres = new Map((u.error ? [] : ((u.data ?? []) as { id: string; nombre: string }[])).map((x) => [x.id, x.nombre]))
  return s.map((x) => ({ id: Number(x.id), fecha: x.fecha, estado: x.estado, tecnico: x.tecnico_id ? (nombres.get(x.tecnico_id) ?? null) : null }))
}
