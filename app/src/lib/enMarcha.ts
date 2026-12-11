// #311 · Planes con un trabajo en marcha: qué trabajo, dónde están sus equipos y si ya están en una salida.
// Solo lectura, de datos que la oficina ya ve (trabajos abiertos, trabajo_equipos, paradas de salidas no
// cerradas). Si algo no se puede leer, devuelve un mapa vacío: el listado sigue como antes.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

export type Situacion = 'EN_CLIENTE' | 'RECOGIDO' | 'EN_TALLER' | 'TERMINADO' | 'PARCIAL' | 'ENTREGADO'
export type EnMarcha = {
  trabajos: { id: number; tipo: 'MANTENIMIENTO' | 'REPARACION'; donde_se_hace: 'TALLER' | 'CENTRO' }[]
  equipos: Partial<Record<Situacion, number>>
  /** Fecha (AAAA-MM-DD) de la salida más próxima, no cerrada ni anulada, en la que está el plan. */
  salida: string | null
}

const SALIDA_VIVA = ['PREPARADA', 'CONFIRMADA', 'EN_CURSO']

export async function leerEnMarcha(cliente: SupabaseClient): Promise<Map<string, EnMarcha>> {
  const mapa = new Map<string, EnMarcha>()
  try {
    const t = await cliente.from('trabajos').select('id, plan_id, tipo, donde_se_hace').eq('estado', 'ABIERTO')
    if (t.error) return mapa
    const trabajos = (t.data ?? []) as { id: number; plan_id: string; tipo: EnMarcha['trabajos'][0]['tipo']; donde_se_hace: EnMarcha['trabajos'][0]['donde_se_hace'] }[]
    if (trabajos.length === 0) return mapa
    const dePlan = new Map(trabajos.map((x) => [x.id, x.plan_id]))
    for (const x of trabajos) {
      const m = mapa.get(x.plan_id) ?? { trabajos: [], equipos: {}, salida: null }
      m.trabajos.push({ id: x.id, tipo: x.tipo, donde_se_hace: x.donde_se_hace })
      mapa.set(x.plan_id, m)
    }
    const [eq, pa] = await Promise.all([
      cliente.from('trabajo_equipos').select('trabajo_id, situacion, cantidad, anulado').in('trabajo_id', trabajos.map((x) => x.id)),
      cliente.from('paradas').select('plan_id, confirmacion, salidas(fecha, estado)').in('plan_id', [...mapa.keys()]),
    ])
    if (!eq.error) {
      for (const e of (eq.data ?? []) as { trabajo_id: number; situacion: Situacion; cantidad: number | null; anulado?: boolean }[]) {
        if (e.anulado) continue
        const m = mapa.get(dePlan.get(e.trabajo_id) ?? '')
        if (m) m.equipos[e.situacion] = (m.equipos[e.situacion] ?? 0) + (e.cantidad ?? 1)
      }
    }
    if (!pa.error) {
      for (const p of (pa.data ?? []) as unknown as { plan_id: string; confirmacion: string; salidas: { fecha: string; estado: string } | null }[]) {
        const m = mapa.get(p.plan_id)
        if (!m || !p.salidas || p.confirmacion === 'APLAZADA' || !SALIDA_VIVA.includes(p.salidas.estado)) continue
        if (!m.salida || p.salidas.fecha < m.salida) m.salida = p.salidas.fecha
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

/** «Mantenimiento 9 · 7 en el taller · En salida del 12/12». */
export function textoEnMarcha(m: EnMarcha): string {
  const trabajos = m.trabajos.map((t) => `${TIPO[t.tipo]} ${t.id}${t.donde_se_hace === 'CENTRO' ? ' (en el centro)' : ''}`).join(', ')
  const equipos = SITUACION.filter(([s]) => (m.equipos[s] ?? 0) > 0).map(([s, f]) => f(m.equipos[s]!))
  return [trabajos, ...equipos, m.salida ? `En salida del ${fecha(m.salida)}` : null].filter(Boolean).join(' · ')
}
