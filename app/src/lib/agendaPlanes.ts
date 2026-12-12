// Agenda Planes (#337): previsión anual del trabajo recurrente por meses y trimestres. Solo lectura y sin
// recalcular nada oficial: la fecha sale de la fecha programada del plan si sigue pendiente o, si no, del vencimiento oficial de
// `v_vencimientos`. Las siguientes visitas del año solo se proyectan si la periodicidad es conocida (no la de
// «POR DEFECTO (12)»), con la misma suma de meses que la base de datos (fin de mes ajustado: 31/01 + 1 mes = 28/02).
// No es la agenda de disponibilidad del técnico (#327). Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { ESTADOS_POR_RESOLVER, type Fila } from './vencimientos'

export type TipoFecha = 'PROGRAMADA' | 'ESTIMADA' | 'PROYECCION'

/** Lo que la agenda necesita de cada plan además de la fila de vencimientos. */
export type DatosPlanAgenda = {
  fecha_programada: string | null
  cantidad_prevista: number | null
}

export type FilaAgenda = Fila & DatosPlanAgenda & {
  periodicidad_aplicada?: number | null
  periodicidad_origen?: string | null
  activo_efectivo?: boolean | null
}

export type Visita = {
  plan_id: string
  centro_id: number
  cliente: string
  centro: string
  zona: string
  zonaNombre: string
  fecha: string
  tipo: TipoFecha
  /** Unidades previstas del plan; null si el plan no las tiene. */
  equipos: number | null
  /** Importe neto previsto. Hoy siempre null: no hay una tarifa fiable por servicio (ver `importeConocido`). */
  importe: number | null
}

export type Indicadores = {
  visitas: number
  centros: number
  zonas: number
  centrosSinZona: number
  equipos: number
  equiposParcial: boolean
  /** Visitas sin importe conocido. */
  sinImporte: number
  /** Suma de los importes conocidos; null si no se conoce ninguno («Sin estimación», nunca 0 €). */
  importe: number | null
}

export type Agenda = {
  anio: number
  /** Visitas de cada mes, 0 = enero. */
  meses: Visita[][]
  /** Vencidos o con la fecha programada ya pasada: no se arrastran a un mes futuro. */
  atrasados: FilaAgenda[]
  /** Sin fecha programada ni vencimiento. */
  sinFecha: FilaAgenda[]
}

export const NOMBRES_MES = ['Enero', 'Febrero', 'Marzo', 'Abril', 'Mayo', 'Junio', 'Julio', 'Agosto', 'Septiembre', 'Octubre', 'Noviembre', 'Diciembre']
export const TEXTO_TIPO: Record<TipoFecha, string> = { PROGRAMADA: 'Programada', ESTIMADA: 'Estimada (vencimiento)', PROYECCION: 'Proyección' }

/** Suma meses a una fecha AAAA-MM-DD igual que Postgres (`date + make_interval(months => n)`): si el día no existe, el último del mes. */
export function sumarMeses(fecha: string, n: number): string {
  const [a, m, d] = fecha.split('-').map(Number)
  const total = a * 12 + (m - 1) + n
  const anio = Math.floor(total / 12)
  const mes = total - anio * 12
  const ultimo = new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate()
  return `${anio}-${String(mes + 1).padStart(2, '0')}-${String(Math.min(d, ultimo)).padStart(2, '0')}`
}

const PAGINA = 1000

/** Fecha programada y unidades previstas de cada plan (tabla `planes`, lectura con los permisos de quien consulta). */
export async function leerDatosAgenda(cliente: SupabaseClient): Promise<Map<string, DatosPlanAgenda>> {
  const m = new Map<string, DatosPlanAgenda>()
  for (let desde = 0; ; desde += PAGINA) {
    const { data, error } = await cliente.from('planes').select('id, fecha_programada, cantidad_prevista').order('id').range(desde, desde + PAGINA - 1)
    if (error) throw new Error(error.message)
    for (const f of (data ?? []) as ({ id: string } & DatosPlanAgenda)[]) m.set(f.id, { fecha_programada: f.fecha_programada, cantidad_prevista: f.cantidad_prevista })
    if (!data || data.length < PAGINA) return m
  }
}

/**
 * Importe neto previsto de una visita. **No hay hoy una fuente fiable**: el plan no tiene tarifa, un albarán histórico
 * no es un precio confirmado y no hay regla para cuotas periódicas. Por eso siempre null («sin importe»): cuando
 * exista una tarifa aprobada, se lee aquí.
 */
export function importeConocido(_plan: FilaAgenda): number | null {
  return null
}

/** Construye la agenda del año con las filas (ya filtradas con los filtros de la pantalla). */
export function construirAgenda(filas: FilaAgenda[], anio: number, hoy: string): Agenda {
  const meses: Visita[][] = Array.from({ length: 12 }, () => [])
  const atrasados: FilaAgenda[] = []
  const sinFecha: FilaAgenda[] = []
  const desde = `${anio}-01-01`
  const hasta = `${anio}-12-31`
  for (const f of filas) {
    if (f.activo_efectivo === false) continue            // de baja: no hay previsión
    // La fecha programada vale solo si sigue siendo una actuación pendiente (P1 de revisión sobre bfb0844):
    //  · futura (o de hoy): es la próxima visita;
    //  · pasada y el estado oficial dice que sigue pendiente (pendiente de resultado, no realizado o parcial): atrasado,
    //    no se arrastra a un mes futuro;
    //  · pasada y ya atendida (cualquier otro estado oficial): se usa el vencimiento oficial tal cual, sin recalcularlo.
    const programadaPendiente = f.fecha_programada != null && (f.fecha_programada >= hoy || ESTADOS_POR_RESOLVER.includes(f.estado))
    const base = programadaPendiente ? f.fecha_programada : f.vencimiento
    if (!base) { sinFecha.push(f); continue }
    if (base < hoy) { atrasados.push(f); continue }       // no se arrastra a un mes futuro
    const tipo: TipoFecha = programadaPendiente ? 'PROGRAMADA' : 'ESTIMADA'
    const visita = (fecha: string, t: TipoFecha): Visita => ({
      plan_id: f.plan_id, centro_id: f.centro_id, cliente: f.cliente, centro: f.centro, zona: f.zona, zonaNombre: f.zonaNombre,
      fecha, tipo: t, equipos: f.cantidad_prevista ?? null, importe: importeConocido(f),
    })
    const fechas: [string, TipoFecha][] = [[base, tipo]]
    // Proyección: solo con periodicidad conocida. Desde la última renovación si es el vencimiento oficial (misma
    // suma que la base de datos) o desde la fecha programada.
    const p = f.periodicidad_aplicada ?? null
    if (p && p > 0 && f.periodicidad_origen && f.periodicidad_origen !== 'POR DEFECTO (12)') {
      const origen = tipo === 'ESTIMADA' && f.ultimo_servicio_vigente ? f.ultimo_servicio_vigente : base
      const primero = tipo === 'ESTIMADA' && f.ultimo_servicio_vigente ? 2 : 1
      for (let k = primero; k < 200; k++) {
        const fecha = sumarMeses(origen, k * p)
        if (fecha > hasta) break
        if (fecha > base) fechas.push([fecha, 'PROYECCION'])
      }
    }
    for (const [fecha, t] of fechas) if (fecha >= desde && fecha <= hasta) meses[Number(fecha.slice(5, 7)) - 1].push(visita(fecha, t))
  }
  for (const m of meses) m.sort((a, b) => a.fecha.localeCompare(b.fecha) || a.plan_id.localeCompare(b.plan_id))
  return { anio, meses, atrasados, sinFecha }
}

/** Visitas de un trimestre (0 = T1). */
export const visitasTrimestre = (a: Agenda, t: number) => a.meses.slice(t * 3, t * 3 + 3).flat()

/** Indicadores de un periodo: centros y zonas deduplicados por identificador dentro del periodo (no se suman meses). */
export function indicadores(visitas: Visita[]): Indicadores {
  const centros = new Set(visitas.map((v) => v.centro_id))
  const zonas = new Set(visitas.filter((v) => v.zona).map((v) => v.zona))
  const sinZona = new Set(visitas.filter((v) => !v.zona).map((v) => v.centro_id))
  const conocidos = visitas.filter((v) => v.importe != null)
  return {
    visitas: visitas.length,
    centros: centros.size,
    zonas: zonas.size,
    centrosSinZona: sinZona.size,
    equipos: visitas.reduce((s, v) => s + (v.equipos ?? 0), 0),
    equiposParcial: visitas.some((v) => v.equipos == null),
    sinImporte: visitas.length - conocidos.length,
    importe: conocidos.length ? conocidos.reduce((s, v) => s + (v.importe ?? 0), 0) : null,
  }
}

const euros = new Intl.NumberFormat('es-ES', { style: 'currency', currency: 'EUR' })
/** Texto del importe previsto: nunca «0 €» como sustituto de lo que no se sabe. */
export function textoImporte(i: Indicadores): string {
  if (i.visitas === 0) return '—'
  if (i.importe == null) return `Sin estimación (${i.sinImporte} sin importe)`
  return i.sinImporte > 0 ? `${euros.format(i.importe)} (parcial: ${i.sinImporte} sin importe)` : euros.format(i.importe)
}
