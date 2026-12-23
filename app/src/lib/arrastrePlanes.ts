// Planes SAT · mover planes de un mes a otro arrastrando con el ratón (encargo del 23/12; decisión #345 del 20/12:
// mover visitas «arrastrando y con botón»). Aquí solo lo que no es pantalla: el día propuesto en el mes de destino y
// los avisos que se enseñan antes de confirmar. La escritura NO está aquí: el diálogo guarda con la misma función que
// el botón «Mover a…» (`moverVisita` de agendaPlanes, por `useMover`). Solo lectura. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { fechaCorta } from './vencimientos'

/** Más de estos días entre la fecha nueva y el vencimiento oficial: se avisa. */
export const DIAS_LEJOS_VENCIMIENTO = 90

const dosCifras = (n: number) => String(n).padStart(2, '0')

/** Mismo día del mes en el mes de destino (0 = enero), ajustado a fin de mes: 31/01 → 28/02 (29 en bisiesto). */
export function fechaEnMes(fecha: string, anio: number, mes: number): string {
  const dia = Number(fecha.slice(8, 10))
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return `${anio}-${dosCifras(mes + 1)}-${dosCifras(Math.min(dia, ultimo))}`
}

/** Día propuesto al soltar: el mismo día del mes de destino; nunca antes de hoy (no se puede guardar una fecha pasada). */
export function fechaPropuesta(fecha: string, anio: number, mes: number, hoy: string): string {
  const f = fechaEnMes(fecha, anio, mes)
  return f < hoy ? hoy : f
}

/** Días entre dos fechas AAAA-MM-DD (b - a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 86400000)
}

export type TrabajoAbierto = { id: number; tipo: string }
export type ParadaViva = { fecha: string; estado: string; confirmacion: string }
export type SituacionPlan = { trabajos: TrabajoAbierto[]; paradas: ParadaViva[]; error: string | null }

const SALIDA_VIVA = ['PREPARADA', 'CONFIRMADA', 'EN_CURSO']

/**
 * Lo que hay que saber de un plan antes de moverlo: sus trabajos abiertos y sus paradas en salidas no cerradas (con la
 * confirmación del cliente). Si una lectura falla, sale lo que se pudo leer y el error se dice (no se calla).
 */
export async function leerSituacionPlan(cliente: SupabaseClient, planId: string): Promise<SituacionPlan> {
  const errores: string[] = []
  const [t, p] = await Promise.allSettled([
    cliente.from('trabajos').select('id, tipo').eq('plan_id', planId).eq('estado', 'ABIERTO').order('id'),
    cliente.from('paradas').select('confirmacion, cancelada_en, salidas(fecha, estado)').eq('plan_id', planId).order('id'),
  ])
  let trabajos: TrabajoAbierto[] = []
  let paradas: ParadaViva[] = []
  if (t.status === 'fulfilled' && !t.value.error) trabajos = (t.value.data ?? []) as TrabajoAbierto[]
  else errores.push(`trabajos: ${t.status === 'fulfilled' ? t.value.error!.message : (t.reason as Error).message}`)
  if (p.status === 'fulfilled' && !p.value.error) {
    type P = { confirmacion: string; cancelada_en?: string | null; salidas: { fecha: string; estado: string } | null }
    paradas = ((p.value.data ?? []) as unknown as P[])
      .filter((x) => !x.cancelada_en && x.salidas && SALIDA_VIVA.includes(x.salidas.estado) && x.confirmacion !== 'APLAZADA')
      .map((x) => ({ fecha: x.salidas!.fecha, estado: x.salidas!.estado, confirmacion: x.confirmacion }))
      .sort((a, b) => a.fecha.localeCompare(b.fecha))
  } else errores.push(`salidas: ${p.status === 'fulfilled' ? p.value.error!.message : (p.reason as Error).message}`)
  return { trabajos, paradas, error: errores.length ? errores.join('; ') : null }
}

export type Aviso = { clave: 'trabajo' | 'salida' | 'confirmada' | 'lejos' | 'lectura'; texto: string }

const TEXTO_SALIDA: Record<string, string> = { PREPARADA: 'preparada', CONFIRMADA: 'confirmada', EN_CURSO: 'en curso' }

/** Avisos visibles del diálogo de arrastre. No impiden mover: administración decide. */
export function avisosArrastre(s: SituacionPlan | null, vencimiento: string | null, fecha: string): Aviso[] {
  const avisos: Aviso[] = []
  if (s?.error) avisos.push({ clave: 'lectura', texto: `No se ha podido comprobar todo (${s.error}). Revisa el plan antes de moverlo.` })
  if (s && s.trabajos.length > 0) {
    avisos.push({ clave: 'trabajo', texto: `Tiene ${s.trabajos.length === 1 ? 'un trabajo abierto' : `${s.trabajos.length} trabajos abiertos`} (nº ${s.trabajos.map((x) => x.id).join(', ')}): mover la fecha no cambia el trabajo.` })
  }
  if (s && s.paradas.length > 0) {
    avisos.push({ clave: 'salida', texto: `Está en ${s.paradas.length === 1 ? 'una salida' : `${s.paradas.length} salidas`} (${s.paradas.map((x) => `${fechaCorta(x.fecha)}, ${TEXTO_SALIDA[x.estado] ?? x.estado.toLowerCase()}`).join('; ')}): moverlo aquí no lo saca de la salida; cámbialo también en la salida.` })
  }
  // #345: una visita confirmada que se mueve pasa a «por reconfirmar». La base aún no tiene ese estado: hoy se avisa.
  if (s && s.paradas.some((x) => x.confirmacion === 'CONFIRMADA')) {
    avisos.push({ clave: 'confirmada', texto: 'La visita estaba confirmada con el cliente: llama al cliente para volver a confirmarla.' })
  }
  if (vencimiento && /^\d{4}-\d{2}-\d{2}$/.test(fecha) && Math.abs(diasEntre(vencimiento, fecha)) > DIAS_LEJOS_VENCIMIENTO) {
    const d = diasEntre(vencimiento, fecha)
    avisos.push({ clave: 'lejos', texto: `La fecha nueva queda a ${Math.abs(d)} días ${d > 0 ? 'después' : 'antes'} del vencimiento (${fechaCorta(vencimiento)}): más de ${DIAS_LEJOS_VENCIMIENTO}.` })
  }
  return avisos
}
