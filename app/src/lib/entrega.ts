// Entrega (#31). El técnico entrega al cliente los equipos terminados y registra el resultado del
// trabajo (servicio REALIZADO o PARCIAL). Ambas cosas se anotan en la cola del móvil
// (trabajo_entregar y trabajo_registrar_resultado). El ajuste de alcance, en cambio, solo con
// cobertura: llamada directa a fn_trabajo_alcance_ajustar (no está en la cola).
import { nombreTipo } from './tiposTrabajo'
import type { SupabaseClient } from '@supabase/supabase-js'
import { cargarTrabajo, type TrabajoRecogida } from './recogida'

export type ResultadoServicio = 'REALIZADO' | 'PARCIAL'

export type TrabajoEntrega = TrabajoRecogida & {
  terminados: number
  pendientes: number
  pendientes_entrega: number
  entregados: number
  completo: boolean
  /** Día en que se terminó el último equipo (#246): desde él se renueva el vencimiento si el servicio queda realizado. */
  fecha_ultimo_terminado?: string | null
  /** Servicio vigente del trabajo, si ya hay uno (REALIZADO manda sobre PARCIAL). */
  resultado: ResultadoServicio | null
}

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export async function cargarEntrega(cliente: SupabaseClient, trabajoId: number): Promise<TrabajoEntrega | null> {
  const [t, p, servicios] = await Promise.all([
    cargarTrabajo(cliente, trabajoId),
    cliente.from('v_trabajos_progreso').select('terminados, pendientes, pendientes_entrega, entregados, completo, fecha_ultimo_terminado')
      .eq('trabajo_id', trabajoId).maybeSingle().then(comprobar),
    cliente.from('servicios').select('id, resultado').eq('trabajo_id', trabajoId).eq('anulado', false).then(comprobar),
  ]) as [TrabajoRecogida | null,
    { terminados: number; pendientes: number; pendientes_entrega: number; entregados: number; completo: boolean | null; fecha_ultimo_terminado?: string | null } | null,
    { id: number; resultado: string }[] | null]
  if (!t || !p) return null
  const res = (servicios ?? []).map((s) => s.resultado)
  return {
    ...t,
    terminados: p.terminados ?? 0,
    pendientes: p.pendientes ?? 0,
    pendientes_entrega: p.pendientes_entrega ?? 0,
    entregados: p.entregados ?? 0,
    completo: p.completo === true,
    fecha_ultimo_terminado: p.fecha_ultimo_terminado ?? null,
    resultado: res.includes('REALIZADO') ? 'REALIZADO' : res.includes('PARCIAL') ? 'PARCIAL' : null,
  }
}

/** Nombre de una fila para el técnico. */
export function nombreFilaEntrega(f: TrabajoRecogida['filas'][number]): string {
  if (f.equipo_id == null) return `${f.cantidad} ${f.cantidad === 1 ? 'equipo' : 'equipos'} sin identificar`
  return `${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}`
}

// ----------------------------------------------------------------- copia en el móvil (sin cobertura)
// Para entregar sin cobertura hay que elegir los equipos: se guardan los últimos trabajos leídos
// (solo del mismo técnico) y se borran al cerrar sesión.
const CLAVE = 'ko-mto-entrega'
const MAX_COPIAS = 20
/** reflejadas: claves de anotaciones ya confirmadas que esa lectura incluye (no se muestran «en curso»). */
export type CopiaEntrega = { leida_en: string; trabajo: TrabajoEntrega; reflejadas: string[] }
type Copias = { usuarioId: string; trabajos: CopiaEntrega[] }

function leerCopias(usuarioId: string): Copias['trabajos'] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Copias | null
    return x && x.usuarioId === usuarioId && Array.isArray(x.trabajos) ? x.trabajos : []
  } catch {
    return []
  }
}

export function guardarCopiaEntrega(usuarioId: string, trabajo: TrabajoEntrega, reflejadas: Iterable<string>, ahora = new Date()) {
  const resto = leerCopias(usuarioId).filter((c) => c.trabajo.trabajo_id !== trabajo.trabajo_id)
  const nueva: CopiaEntrega = { leida_en: ahora.toISOString(), trabajo, reflejadas: [...reflejadas] }
  const copias: Copias = { usuarioId, trabajos: [nueva, ...resto].slice(0, MAX_COPIAS) }
  try { localStorage.setItem(CLAVE, JSON.stringify(copias)) } catch { /* sin espacio: no pasa nada */ }
}

export function leerCopiaEntrega(usuarioId: string, trabajoId: number): CopiaEntrega | null {
  const c = leerCopias(usuarioId).find((x) => x.trabajo.trabajo_id === trabajoId)
  return c ? { ...c, reflejadas: Array.isArray(c.reflejadas) ? c.reflejadas : [] } : null
}

export function borrarCopiaEntrega() {
  try { localStorage.removeItem(CLAVE) } catch { /* nada */ }
}

/**
 * Texto del botón y de la línea de «Resultado del trabajo» (#246): dice qué va a pasar antes de pulsar.
 * `completo` = lo calcula el sistema (con cantidad) o lo ha dicho el técnico (sin cantidad); null = aún no.
 */
export function textoResultado(t: Pick<TrabajoEntrega, 'tipo' | 'pendientes' | 'fecha_ultimo_terminado'>, completo: boolean | null): { boton: string; linea: string } {
  if (completo === null) return { boton: 'Registrar el resultado del servicio', linea: 'Indica si está completo.' }
  if (!completo) {
    const faltan = t.pendientes > 0 ? `: ${t.pendientes === 1 ? 'falta 1' : `faltan ${t.pendientes}`} por terminar` : ''
    return { boton: 'Anotar servicio parcial', linea: `No renueva el vencimiento del plan${faltan}.` }
  }
  // 23/12: el botón dice lo que registra (el servicio realizado), no la entrega, que puede haberse hecho por otro medio.
  if (t.tipo === 'REPARACION') return { boton: 'Registrar reparación realizada', linea: 'Es una reparación: no cambia el vencimiento del plan.' }
  // Solo el mantenimiento renueva el vencimiento: los otros tipos (migración 190000) no entran en ese circuito.
  if (t.tipo !== 'MANTENIMIENTO') return { boton: 'Registrar trabajo realizado', linea: `Es ${nombreTipo(t.tipo).toLowerCase()}: no cambia el vencimiento del plan.` }
  const f = t.fecha_ultimo_terminado
  const dia = f ? ` (${f.slice(8, 10)}/${f.slice(5, 7)}/${f.slice(0, 4)})` : ''
  return { boton: 'Registrar mantenimiento realizado', linea: `Renueva el vencimiento del plan desde el día en que se terminó el último equipo${dia}.` }
}
