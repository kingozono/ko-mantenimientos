// #311 · Planes con un trabajo en marcha: qué trabajo, dónde están sus equipos y si ya están en una salida.
// Solo lectura, de datos que la oficina ya ve (trabajos abiertos, trabajo_equipos, paradas de salidas no
// cerradas). Si algo no se puede leer, el listado sigue como antes; `leerEnMarchaConAviso` además dice qué falló.
// Repositorio público: sin datos.
import { nombreTipo } from './tiposTrabajo'
import type { SupabaseClient } from '@supabase/supabase-js'

// 2A (21/12): TRASLADADO = el equipo pasó a otro trabajo sin entregarse (la fila de origen de un traslado REP → MTP).
export type Situacion = 'EN_CLIENTE' | 'RECOGIDO' | 'EN_TALLER' | 'TERMINADO' | 'PARCIAL' | 'ENTREGADO' | 'TRASLADADO'
export type TrabajoEnMarcha = {
  id: number; tipo: string; donde_se_hace: 'TALLER' | 'CENTRO'
  equipos: Partial<Record<Situacion, number>>
  /** Salida más próxima, no cerrada ni anulada, con una parada ENLAZADA a este trabajo (AAAA-MM-DD). */
  salida: string | null
}
export type EnMarcha = {
  trabajos: TrabajoEnMarcha[]
  /** Salida más próxima con una parada del plan SIN trabajo enlazado: es del plan, no de un trabajo concreto. */
  salidaPlan: string | null
}

const SALIDA_VIVA = ['PREPARADA', 'CONFIRMADA', 'EN_CURSO']
const antes = (a: string | null, b: string) => (!a || b < a ? b : a)

const PAGINA = 1000
const TROZO = 200   // ids por consulta `in (…)`: la dirección no crece sin límite

type Consulta = { range: (d: number, h: number) => PromiseLike<{ data: unknown[] | null; error: { message: string } | null }> }
/** Lee una consulta entera, de 1000 en 1000 (límite de la API). */
async function enteras<T>(hacer: () => Consulta): Promise<T[]> {
  const filas: T[] = []
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await hacer().range(desde, desde + PAGINA - 1)
    if (error) throw new Error(error.message)
    filas.push(...((data ?? []) as T[]))
    if (!data || data.length < PAGINA) return filas
  }
}
/** Igual, pero con los ids repartidos en trozos. */
async function porTrozos<T, K>(ids: K[], hacer: (trozo: K[]) => Consulta): Promise<T[]> {
  const res: T[] = []
  for (let i = 0; i < ids.length; i += TROZO) res.push(...(await enteras<T>(() => hacer(ids.slice(i, i + TROZO)))))
  return res
}

export async function leerEnMarcha(cliente: SupabaseClient): Promise<Map<string, EnMarcha>> {
  const r = await leerEnMarchaConAviso(cliente)
  return r.mapa
}

/**
 * Como `leerEnMarcha`, pero dice si alguna lectura ha fallado (la Agenda Planes lo enseña: una lectura que falla se ve).
 * Se lee todo, de 1000 en 1000. Si fallan los trabajos, el mapa sale vacío; si fallan los equipos o las paradas, sale
 * lo que se pudo leer (sin esos detalles) y el aviso lo dice.
 */
export async function leerEnMarchaConAviso(cliente: SupabaseClient): Promise<{ mapa: Map<string, EnMarcha>; error: string | null }> {
  const mapa = new Map<string, EnMarcha>()
  let error: string | null = null
  try {
    type T = { id: number; plan_id: string; tipo: TrabajoEnMarcha['tipo']; donde_se_hace: TrabajoEnMarcha['donde_se_hace'] }
    let filas: T[]
    try {
      filas = await enteras<T>(() => cliente.from('trabajos').select('id, plan_id, tipo, donde_se_hace').eq('estado', 'ABIERTO').order('id') as unknown as Consulta)
    } catch (e) {
      return { mapa: new Map(), error: (e as Error).message }
    }
    // Un trabajo sin plan no es de ningún plan de la agenda.
    filas = filas.filter((x) => x.plan_id)
    if (filas.length === 0) return { mapa, error }
    const porId = new Map<number, TrabajoEnMarcha>()
    for (const x of filas) {
      const m = mapa.get(x.plan_id) ?? { trabajos: [], salidaPlan: null }
      const w: TrabajoEnMarcha = { id: x.id, tipo: x.tipo, donde_se_hace: x.donde_se_hace, equipos: {}, salida: null }
      m.trabajos.push(w)
      porId.set(x.id, w)
      mapa.set(x.plan_id, m)
    }
    type E = { trabajo_id: number; situacion: Situacion; cantidad: number | null; anulado?: boolean; baja_sin_reparar_en?: string | null }
    type P = { plan_id: string; trabajo_id: number | null; confirmacion: string; salidas: { fecha: string; estado: string } | null }
    const [eq, pa] = await Promise.allSettled([
      porTrozos<E, number>([...porId.keys()], (ids) => cliente.from('trabajo_equipos').select('trabajo_id, situacion, cantidad, anulado, baja_sin_reparar_en').in('trabajo_id', ids).order('id') as unknown as Consulta),
      porTrozos<P, string>([...mapa.keys()], (ids) => cliente.from('paradas').select('plan_id, trabajo_id, confirmacion, salidas(fecha, estado)').in('plan_id', ids).order('id') as unknown as Consulta),
    ])
    if (eq.status === 'fulfilled') {
      for (const e of eq.value) {
        const w = porId.get(e.trabajo_id)
        if (w && !e.anulado && !e.baja_sin_reparar_en) w.equipos[e.situacion] = (w.equipos[e.situacion] ?? 0) + (e.cantidad ?? 1)
      }
    } else error = `dónde están los equipos: ${(eq.reason as Error).message}`
    if (pa.status === 'fulfilled') {
      for (const p of pa.value) {
        const m = mapa.get(p.plan_id)
        if (!m || !p.salidas || p.confirmacion === 'APLAZADA' || !SALIDA_VIVA.includes(p.salidas.estado)) continue
        if (p.trabajo_id == null) { m.salidaPlan = antes(m.salidaPlan, p.salidas.fecha); continue }
        // Enlazada a un trabajo: la fecha es de ESE trabajo (si es uno de los abiertos; si no, no es de nada en marcha).
        const w = porId.get(p.trabajo_id)
        if (w) w.salida = antes(w.salida, p.salidas.fecha)
      }
    } else error = [error, `salidas: ${(pa.reason as Error).message}`].filter(Boolean).join('; ')
  } catch (e) {
    return { mapa: new Map(), error: (e as Error).message }
  }
  return { mapa, error }
}

const SITUACION: [Situacion, (n: number) => string][] = [
  ['EN_TALLER', (n) => `${n} en el taller`],
  ['RECOGIDO', (n) => `${n} ${n === 1 ? 'recogido' : 'recogidos'}, de camino al taller`],
  ['TERMINADO', (n) => `${n} ${n === 1 ? 'terminado' : 'terminados'}, por entregar`],
  ['PARCIAL', (n) => `${n} a medias`],
  ['EN_CLIENTE', (n) => `${n} en el cliente`],
]
const fecha = (iso: string) => iso.split('-').reverse().slice(0, 2).join('/')

/** «Mantenimiento 9: 4 en el taller; Reparación 10: en salida del 12/12». Cada dato, con SU trabajo. */
export function textoEnMarcha(m: EnMarcha): string {
  const trabajos = m.trabajos.map((t) => {
    const partes = [
      ...(t.donde_se_hace === 'CENTRO' ? ['se hace en el centro'] : []),
      ...SITUACION.filter(([s]) => (t.equipos[s] ?? 0) > 0).map(([s, f]) => f(t.equipos[s]!)),
      ...(t.salida ? [`en salida del ${fecha(t.salida)}`] : []),
    ]
    return `${nombreTipo(t.tipo)} ${t.id}${partes.length ? `: ${partes.join(', ')}` : ''}`
  })
  return [...trabajos, ...(m.salidaPlan ? [`visita del plan en salida del ${fecha(m.salidaPlan)}, sin trabajo enlazado`] : [])].join('; ')
}
