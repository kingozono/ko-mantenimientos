// Ciclo anclado (B2, decisiones de administración del 21/12/2026). El vencimiento según contrato y la fecha de visita
// van por separado; una visita fuera del margen deja el plan «ciclo por decidir» y administración decide.
// Todo lo calcula la base de datos (`v_vencimientos_ciclo`, `fn_plan_ciclo_decidir`); aquí solo se lee y se muestra.
// Si la base aún no tiene esta parte (migración sin aplicar), las lecturas devuelven `undefined` y las pantallas lo
// dicen (AUD-06): se sigue viendo lo de antes, sin inventar nada. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type Ciclo = {
  plan_id: string
  /** Fecha de visita (la fecha programada del plan). */
  fecha_visita: string | null
  /** Días de margen del plan (antes o después del vencimiento) en que una visita cuenta sin mover el ciclo. */
  margen_dias: number | null
  ciclo_por_decidir: boolean
  servicio_por_decidir: number | null
  fecha_por_decidir: string | null
  ciclo_base: string | null
  ciclo_numero: number | null
}

export const COLUMNAS_CICLO = 'plan_id, fecha_visita, margen_dias, ciclo_por_decidir, servicio_por_decidir, fecha_por_decidir, ciclo_base, ciclo_numero'

/** Aviso que se enseña cuando la base todavía no tiene el ciclo anclado. */
export const TEXTO_SIN_CICLO =
  'La base de datos aún no tiene el ciclo anclado: el vencimiento se calcula como antes (desde el último mantenimiento) y no se ve si una visita queda fuera del margen.'

/** La base de datos todavía no tiene la vista o la función del ciclo anclado. */
export const faltaCiclo = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || e.code === 'PGRST202' || e.code === '42883'
    || /v_vencimientos_ciclo|fn_plan_ciclo_decidir|does not exist|Could not find the (table|function)/i.test(e.message ?? ''))

const PAGINA = 1000

/** Ciclo de todos los planes visibles; `undefined` si la base aún no lo tiene. Un fallo de lectura se lanza (no es «vacío»). */
export async function leerCiclos(cliente: SupabaseClient): Promise<Map<string, Ciclo> | undefined> {
  const m = new Map<string, Ciclo>()
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await cliente.from('v_vencimientos_ciclo').select(COLUMNAS_CICLO).order('plan_id').range(desde, desde + PAGINA - 1)
    if (error) { if (faltaCiclo(error)) return undefined; throw new Error(error.message) }
    for (const f of (data ?? []) as Ciclo[]) m.set(f.plan_id, f)
    if (!data || data.length < PAGINA) return m
  }
}

/** Ciclo de un plan; `null` si no hay fila; `undefined` si la base aún no lo tiene. */
export async function leerCicloPlan(cliente: SupabaseClient, planId: string): Promise<Ciclo | null | undefined> {
  const { data, error } = await cliente.from('v_vencimientos_ciclo').select(COLUMNAS_CICLO).eq('plan_id', planId).maybeSingle()
  if (error) { if (faltaCiclo(error)) return undefined; throw new Error(error.message) }
  return (data as Ciclo | null) ?? null
}

export type DecisionCiclo = 'MANTENER' | 'REINICIAR'

/** Administración decide qué hacer con una visita fuera del margen (la base comprueba el rol y que siga pendiente). */
export const decidirCiclo = (cliente: SupabaseClient, usuarioId: string, clave: string, planId: string, servicioId: number,
  decision: DecisionCiclo, motivo: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_plan_ciclo_decidir',
    { p_clave: clave, p_plan_id: planId, p_servicio_id: servicioId, p_decision: decision, p_motivo: motivo })

/** «dd/mm» a partir de 'aaaa-mm-dd'. */
export function diaMes(iso: string): string {
  const [, m, d] = iso.split('-')
  return `${d}/${m}`
}

/**
 * Texto del estado para los listados: el estado oficial de la base, con la visita si el plan sigue VENCIDO y ya tiene
 * fecha de visita («VENCIDO · visita 20/01»), y «ciclo por decidir» si administración tiene que decidir.
 */
export function textoEstado(f: { estado: string; fecha_visita?: string | null; ciclo_por_decidir?: boolean | null }): string {
  let t = f.estado
  if (f.estado === 'VENCIDO' && f.fecha_visita) t += ` · visita ${diaMes(f.fecha_visita)}`
  if (f.ciclo_por_decidir) t += ' · ciclo por decidir'
  return t
}

/** Días entre dos fechas 'aaaa-mm-dd' (b − a). */
export function diasEntre(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000)
}

/** La fecha queda fuera del margen del vencimiento (antes o después). Sin margen conocido, no se puede decir: false.
 *  Ojo: fuera del margen NO quiere decir «quedará por decidir» (puede ser el mismo ciclo ya cubierto): ver `previsionCiclo`. */
export function fueraDelMargen(vencimiento: string | null, margen: number | null | undefined, fecha: string): boolean {
  if (!vencimiento || margen == null) return false
  return Math.abs(diasEntre(vencimiento, fecha)) > margen
}

/**
 * Qué hará la base de datos con un mantenimiento hecho en `fecha`, hasta donde la pantalla lo puede saber (P1 de la
 * revisión de 8e0de71). La fuente oficial es `fn_vencimientos`; esto solo replica su regla con lo que trae la fila:
 *   · CUBRE: dentro del margen del vencimiento pendiente (cuenta para él).
 *   · MISMO: dentro del margen del último vencimiento ya cubierto (otra visita del mismo ciclo; no renueva ni pide
 *     decisión). El último cubierto es base + (número − 1) × periodicidad, la misma suma que la base.
 *     La base también da MISMO dentro del margen de la visita que cubrió el último ciclo (`visitaCubierta`).
 *   · POR_DECIDIR: seguro que queda por decidir. Solo cuando la pantalla conoce la fecha efectiva de esa visita y la
 *     fecha queda fuera del margen del vencimiento pendiente, del último cubierto y de esa visita (la regla del SQL).
 *   · PUEDE: puede quedar por decidir; lo confirmará el sistema al registrar la visita. Es lo que sale cuando la
 *     pantalla no conoce la visita que cubrió el último ciclo: esa visita pudo hacerse muy lejos del vencimiento si
 *     administración decidió MANTENER (P1 de la revisión de 1e59fc9), así que la distancia al cubierto no basta.
 *   · SIN_DATOS: sin vencimiento o sin margen no se dice nada.
 */
export type PrevisionCiclo = 'SIN_DATOS' | 'CUBRE' | 'MISMO' | 'POR_DECIDIR' | 'PUEDE'

export type DatosPrevisionCiclo = {
  vencimiento: string | null
  margen?: number | null
  cicloBase?: string | null
  cicloNumero?: number | null
  /** Periodicidad con que calcula la base (`periodicidad_aplicada` de la fila), en meses. */
  periodicidad?: number | null
  /** Fecha efectiva de la visita que cubrió el último ciclo (la `visita` del recorrido de la base). La vista no la da
   *  todavía: sin ella, nunca se afirma POR_DECIDIR. */
  visitaCubierta?: string | null
}

/** Último vencimiento ya cubierto (base + (número − 1) × periodicidad); null si faltan datos. */
export function ultimoCubierto(d: Pick<DatosPrevisionCiclo, 'cicloBase' | 'cicloNumero' | 'periodicidad'>): string | null {
  if (!d.cicloBase || d.cicloNumero == null || d.cicloNumero < 1 || !d.periodicidad || d.periodicidad <= 0) return null
  return sumarMeses(d.cicloBase, (d.cicloNumero - 1) * d.periodicidad)
}

export function previsionCiclo(d: DatosPrevisionCiclo, fecha: string): PrevisionCiclo {
  if (!d.vencimiento || d.margen == null) return 'SIN_DATOS'
  if (!fueraDelMargen(d.vencimiento, d.margen, fecha)) return 'CUBRE'
  const cubierto = ultimoCubierto(d)
  if (!cubierto) return 'PUEDE'
  // Igual que fn_vencimientos: abs(fecha − cubierto) <= margen or abs(fecha − visita) <= margen → MISMO; si no, DECIDIR.
  if (Math.abs(diasEntre(cubierto, fecha)) <= d.margen) return 'MISMO'
  if (!d.visitaCubierta) return 'PUEDE'
  if (Math.abs(diasEntre(d.visitaCubierta, fecha)) <= d.margen) return 'MISMO'
  return 'POR_DECIDIR'
}

/** Suma meses a una fecha AAAA-MM-DD igual que Postgres (`date + make_interval(months => n)`): si el día no existe, el último del mes. */
export function sumarMeses(fecha: string, n: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const total = a * 12 + (m - 1) + n
  const anio = Math.floor(total / 12)
  const mes = total - anio * 12
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`
}
