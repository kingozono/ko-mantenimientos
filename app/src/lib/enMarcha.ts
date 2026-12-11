// #311 · Planes con un trabajo en marcha: qué trabajo, dónde están sus equipos y si ya están en una salida.
// Solo lectura, de datos que la oficina ya ve (trabajos abiertos, trabajo_equipos, paradas de salidas no
// cerradas). Si algo no se puede leer, devuelve un mapa vacío: el listado sigue como antes.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

export type Situacion = 'EN_CLIENTE' | 'RECOGIDO' | 'EN_TALLER' | 'TERMINADO' | 'PARCIAL' | 'ENTREGADO'
export type TrabajoEnMarcha = {
  id: number; tipo: 'MANTENIMIENTO' | 'REPARACION'; donde_se_hace: 'TALLER' | 'CENTRO'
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

export async function leerEnMarcha(cliente: SupabaseClient): Promise<Map<string, EnMarcha>> {
  const mapa = new Map<string, EnMarcha>()
  try {
    const t = await cliente.from('trabajos').select('id, plan_id, tipo, donde_se_hace').eq('estado', 'ABIERTO')
    if (t.error) return mapa
    const filas = (t.data ?? []) as { id: number; plan_id: string; tipo: TrabajoEnMarcha['tipo']; donde_se_hace: TrabajoEnMarcha['donde_se_hace'] }[]
    if (filas.length === 0) return mapa
    const porId = new Map<number, TrabajoEnMarcha>()
    for (const x of filas) {
      const m = mapa.get(x.plan_id) ?? { trabajos: [], salidaPlan: null }
      const w: TrabajoEnMarcha = { id: x.id, tipo: x.tipo, donde_se_hace: x.donde_se_hace, equipos: {}, salida: null }
      m.trabajos.push(w)
      porId.set(x.id, w)
      mapa.set(x.plan_id, m)
    }
    const [eq, pa] = await Promise.all([
      cliente.from('trabajo_equipos').select('trabajo_id, situacion, cantidad, anulado').in('trabajo_id', [...porId.keys()]),
      cliente.from('paradas').select('plan_id, trabajo_id, confirmacion, salidas(fecha, estado)').in('plan_id', [...mapa.keys()]),
    ])
    if (!eq.error) {
      for (const e of (eq.data ?? []) as { trabajo_id: number; situacion: Situacion; cantidad: number | null; anulado?: boolean }[]) {
        const w = porId.get(e.trabajo_id)
        if (w && !e.anulado) w.equipos[e.situacion] = (w.equipos[e.situacion] ?? 0) + (e.cantidad ?? 1)
      }
    }
    if (!pa.error) {
      for (const p of (pa.data ?? []) as unknown as { plan_id: string; trabajo_id: number | null; confirmacion: string; salidas: { fecha: string; estado: string } | null }[]) {
        const m = mapa.get(p.plan_id)
        if (!m || !p.salidas || p.confirmacion === 'APLAZADA' || !SALIDA_VIVA.includes(p.salidas.estado)) continue
        if (p.trabajo_id == null) { m.salidaPlan = antes(m.salidaPlan, p.salidas.fecha); continue }
        // Enlazada a un trabajo: la fecha es de ESE trabajo (si es uno de los abiertos; si no, no es de nada en marcha).
        const w = porId.get(p.trabajo_id)
        if (w) w.salida = antes(w.salida, p.salidas.fecha)
      }
    }
  } catch {
    return new Map()
  }
  return mapa
}

const TIPO = { MANTENIMIENTO: 'Mantenimiento', REPARACION: 'Reparación' } as const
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
    return `${TIPO[t.tipo]} ${t.id}${partes.length ? `: ${partes.join(', ')}` : ''}`
  })
  return [...trabajos, ...(m.salidaPlan ? [`visita del plan en salida del ${fecha(m.salidaPlan)}, sin trabajo enlazado`] : [])].join('; ')
}
