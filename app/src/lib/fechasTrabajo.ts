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
export type FechasTablero = {
  /** Se han podido leer las salidas: solo entonces «sin salida prevista» significa que no está en ninguna. */
  previstas: boolean
  porTrabajo: Map<number, FechasTrabajo>
}

const SALIDAS_ACTIVAS = ['PREPARADA', 'CONFIRMADA', 'EN_CURSO']
const diaEnEspana = (iso: string) =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(iso))

type Salida = { id: number; fecha: string; estado: string }
type Parada = { salida_id: number; plan_id: string | null; trabajo_id: number | null; accion: string; confirmacion?: string | null; cancelada_en?: string | null }
type Recogida = { registro_id: string | null; ocurrido_en: string }

/**
 * A qué trabajo corresponde una parada: al suyo si lo lleva anotado; si no (paradas hechas por plan), al único trabajo
 * en marcha de ese plan. Con dos trabajos del mismo plan no se adivina: no se asigna a ninguno.
 */
export function trabajoDeParada(p: Pick<Parada, 'trabajo_id' | 'plan_id'>, porPlan: Map<string, Set<number>>, enMarcha: Set<number>): number | null {
  if (p.trabajo_id != null) return enMarcha.has(Number(p.trabajo_id)) ? Number(p.trabajo_id) : null
  const suyos = p.plan_id ? porPlan.get(p.plan_id) : undefined
  return suyos && suyos.size === 1 ? [...suyos][0] : null
}

export async function leerFechasTablero(cliente: SupabaseClient, trabajos: { trabajo_id: number; plan_id: string | null }[]): Promise<FechasTablero> {
  const porTrabajo = new Map<number, FechasTrabajo>()
  const enMarcha = new Set(trabajos.map((t) => t.trabajo_id))
  if (enMarcha.size === 0) return { previstas: false, porTrabajo }
  const de = (id: number) => { let f = porTrabajo.get(id); if (!f) { f = {}; porTrabajo.set(id, f) } return f }
  const porPlan = new Map<string, Set<number>>()
  for (const t of trabajos) if (t.plan_id) porPlan.set(t.plan_id, (porPlan.get(t.plan_id) ?? new Set()).add(t.trabajo_id))

  const [salidas, recogidas] = await Promise.all([
    cliente.from('salidas').select('id, fecha, estado').in('estado', SALIDAS_ACTIVAS),
    cliente.from('eventos').select('registro_id, ocurrido_en').eq('tipo', 'trabajo_recoger').in('registro_id', [...enMarcha].map(String)),
  ])

  if (!recogidas.error && Array.isArray(recogidas.data)) {
    for (const e of recogidas.data as Recogida[]) {
      const id = Number(e.registro_id)
      if (!enMarcha.has(id) || !e.ocurrido_en) continue
      const dia = diaEnEspana(e.ocurrido_en), f = de(id)
      if (!f.recogido || dia > f.recogido) f.recogido = dia
    }
  }

  if (salidas.error || !Array.isArray(salidas.data)) return { previstas: false, porTrabajo }
  const activas = new Map((salidas.data as Salida[]).filter((s) => SALIDAS_ACTIVAS.includes(s.estado)).map((s) => [Number(s.id), s.fecha]))
  if (activas.size === 0) return { previstas: true, porTrabajo }
  // '*': `cancelada_en` (#310) llega cuando la base la tenga, sin romper antes.
  const paradas = await cliente.from('paradas').select('*').in('salida_id', [...activas.keys()])
  if (paradas.error || !Array.isArray(paradas.data)) return { previstas: false, porTrabajo }
  for (const p of paradas.data as Parada[]) {
    if (p.confirmacion === 'APLAZADA' || p.cancelada_en) continue
    const fecha = activas.get(Number(p.salida_id))
    const id = trabajoDeParada(p, porPlan, enMarcha)
    if (!fecha || id == null) continue
    const f = de(id)
    if (p.accion === 'RECOGIDA' && (!f.recogidaPrevista || fecha < f.recogidaPrevista)) f.recogidaPrevista = fecha
    if (p.accion === 'ENTREGA' && (!f.entregaPrevista || fecha < f.entregaPrevista)) f.entregaPrevista = fecha
  }
  return { previstas: true, porTrabajo }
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
