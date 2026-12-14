// Fechas de cada trabajo para el tablero del taller: cuándo se recogió y para cuándo está prevista su recogida o su
// entrega (la fecha de la salida en la que ya está). [Rediseño App PC]
// Solo lectura y solo con lo que la base ya da (salidas, paradas y el registro de la recogida). Son datos de apoyo:
// si algo no se puede leer, esa fecha no se enseña; nunca se inventa. Sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'

export type FechasTrabajo = {
  /** Día (AAAA-MM-DD) de la salida activa en la que el trabajo tiene una recogida. */
  recogidaPrevista?: string
  /** Día de la salida activa en la que el trabajo tiene una entrega. */
  entregaPrevista?: string
  /** Día de España de la última recogida registrada. */
  recogido?: string
}
/** Lo que el tablero sabe de cada trabajo en marcha: su plan y si tiene equipos por recoger o listos para entregar. */
export type TrabajoTablero = { trabajo_id: number; plan_id: string | null; porRecoger: boolean; porEntregar: boolean }

export type FechasTablero = {
  /** Se han podido leer las salidas y sus paradas. Solo quien ve TODAS las salidas (oficina y administración) puede
   *  deducir de aquí que un trabajo no está en ninguna; el técnico solo ve las suyas. */
  previstas: boolean
  porTrabajo: Map<number, FechasTrabajo>
  /** Trabajos con una parada activa de su plan que no se ha podido asignar a un trabajo concreto: de ellos no se puede
   *  decir «sin salida prevista» (recogida) ni «sin entrega prevista» (entrega), porque puede que sí la tengan. */
  sinAsignar: { recogida: Set<number>; entrega: Set<number> }
}

const SALIDAS_ACTIVAS = ['PREPARADA', 'CONFIRMADA', 'EN_CURSO']
/** Identificadores por consulta: un `in` con cientos de valores no cabe en la dirección de la petición. */
export const LOTE = 100
const FORMATO_DIA = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' })

/** Día de España (AAAA-MM-DD) de una fecha o de un instante; null si no es una fecha válida (nunca lanza). */
export function diaValido(valor: unknown): string | null {
  if (typeof valor !== 'string' || !/^\d{4}-\d{2}-\d{2}/.test(valor)) return null
  const soloDia = valor.length === 10
  const t = Date.parse(soloDia ? `${valor}T00:00:00Z` : valor)
  if (Number.isNaN(t)) return null
  if (!soloDia) return FORMATO_DIA.format(new Date(t))
  return new Date(t).toISOString().slice(0, 10) === valor ? valor : null      // 2026-02-31 no es un día
}

const lotes = <T,>(xs: T[], n = LOTE): T[][] => Array.from({ length: Math.ceil(xs.length / n) }, (_, i) => xs.slice(i * n, (i + 1) * n))

type Salida = { id: number; fecha: string; estado: string }
type Parada = { salida_id: number; plan_id: string | null; trabajo_id: number | null; accion: string; confirmacion?: string | null; cancelada_en?: string | null }
type Recogida = { registro_id: string | null; ocurrido_en: string }
type Accion = 'RECOGIDA' | 'ENTREGA'

/**
 * A qué trabajo corresponde una parada de recogida o de entrega.
 *  · Si lleva su trabajo anotado, es de ese (o de ninguno del tablero, si ese trabajo no está en marcha).
 *  · Si no lo lleva (parada hecha por plan), solo se asigna cuando el plan tiene UN único trabajo en marcha y ese trabajo
 *    tiene equipos para esa acción (por recoger, o listos para entregar). Con dos trabajos del mismo plan, o si el único
 *    no tiene nada que recoger o entregar, no se adivina: 'duda', y esos trabajos quedan como «no se sabe».
 */
export function trabajoDeParada(p: Pick<Parada, 'trabajo_id' | 'plan_id'>, accion: Accion, porPlan: Map<string, TrabajoTablero[]>, enMarcha: Set<number>): number | 'duda' | null {
  if (p.trabajo_id != null) return enMarcha.has(Number(p.trabajo_id)) ? Number(p.trabajo_id) : null
  const suyos = (p.plan_id ? porPlan.get(p.plan_id) : undefined) ?? []
  if (suyos.length === 0) return null
  const apto = (t: TrabajoTablero) => (accion === 'RECOGIDA' ? t.porRecoger : t.porEntregar)
  return suyos.length === 1 && apto(suyos[0]) ? suyos[0].trabajo_id : 'duda'
}

export async function leerFechasTablero(cliente: SupabaseClient, trabajos: TrabajoTablero[]): Promise<FechasTablero> {
  const porTrabajo = new Map<number, FechasTrabajo>()
  const sinAsignar = { recogida: new Set<number>(), entrega: new Set<number>() }
  const enMarcha = new Set(trabajos.map((t) => t.trabajo_id))
  if (enMarcha.size === 0) return { previstas: false, porTrabajo, sinAsignar }
  const de = (id: number) => { let f = porTrabajo.get(id); if (!f) { f = {}; porTrabajo.set(id, f) } return f }
  const porPlan = new Map<string, TrabajoTablero[]>()
  for (const t of trabajos) if (t.plan_id) porPlan.set(t.plan_id, [...(porPlan.get(t.plan_id) ?? []), t])

  const [salidas, ...recogidas] = await Promise.all([
    cliente.from('salidas').select('id, fecha, estado').in('estado', SALIDAS_ACTIVAS),
    // Por lotes, y de la más reciente a la más antigua: si un lote se corta por el límite de filas, se pierden las antiguas.
    ...lotes([...enMarcha].map(String)).map((ids) => cliente.from('eventos').select('registro_id, ocurrido_en')
      .eq('tipo', 'trabajo_recoger').in('registro_id', ids).order('ocurrido_en', { ascending: false })),
  ])

  for (const r of recogidas) {
    if (r.error || !Array.isArray(r.data)) continue      // dato de apoyo: sin él, esa fecha no se enseña
    for (const e of r.data as Recogida[]) {
      const id = Number(e.registro_id), dia = diaValido(e.ocurrido_en)
      if (!enMarcha.has(id) || !dia) continue
      const f = de(id)
      if (!f.recogido || dia > f.recogido) f.recogido = dia
    }
  }

  if (salidas.error || !Array.isArray(salidas.data)) return { previstas: false, porTrabajo, sinAsignar }
  const activas = new Map<number, string>()
  for (const s of salidas.data as Salida[]) {
    const dia = diaValido(s.fecha)
    if (SALIDAS_ACTIVAS.includes(s.estado) && dia) activas.set(Number(s.id), dia)
  }
  if (activas.size === 0) return { previstas: true, porTrabajo, sinAsignar }
  // '*': `cancelada_en` (#310) llega cuando la base la tenga, sin romper antes.
  const paradas = await Promise.all(lotes([...activas.keys()]).map((ids) => cliente.from('paradas').select('*').in('salida_id', ids)))
  if (paradas.some((r) => r.error || !Array.isArray(r.data))) return { previstas: false, porTrabajo, sinAsignar }
  for (const p of paradas.flatMap((r) => r.data as Parada[])) {
    if (p.confirmacion === 'APLAZADA' || p.cancelada_en) continue
    if (p.accion !== 'RECOGIDA' && p.accion !== 'ENTREGA') continue
    const fecha = activas.get(Number(p.salida_id))
    if (!fecha) continue
    const id = trabajoDeParada(p, p.accion, porPlan, enMarcha)
    if (id === null) continue
    if (id === 'duda') {
      for (const t of porPlan.get(p.plan_id ?? '') ?? []) sinAsignar[p.accion === 'RECOGIDA' ? 'recogida' : 'entrega'].add(t.trabajo_id)
      continue
    }
    const f = de(id)
    if (p.accion === 'RECOGIDA' && (!f.recogidaPrevista || fecha < f.recogidaPrevista)) f.recogidaPrevista = fecha
    if (p.accion === 'ENTREGA' && (!f.entregaPrevista || fecha < f.entregaPrevista)) f.entregaPrevista = fecha
  }
  return { previstas: true, porTrabajo, sinAsignar }
}

/** «14/12» (con el año si no es el de hoy). */
export function diaCorto(fecha: string, hoy: string): string {
  const [a, m, d] = fecha.slice(0, 10).split('-')
  return a === hoy.slice(0, 4) ? `${d}/${m}` : `${d}/${m}/${a}`
}

/** «hoy», «ayer», «hace 3 días», «mañana», «en 2 días»: días naturales entre la fecha y hoy. */
export function cuandoRelativo(fecha: string, hoy: string): string {
  const ms = (x: string) => { const [a, m, d] = x.slice(0, 10).split('-').map(Number); return Date.UTC(a, m - 1, d) }
  const n = Math.round((ms(fecha) - ms(hoy)) / 86_400_000)
  if (n === 0) return 'hoy'
  if (n === -1) return 'ayer'
  if (n === 1) return 'mañana'
  return n < 0 ? `hace ${-n} días` : `en ${n} días`
}
