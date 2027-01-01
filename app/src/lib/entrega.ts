// Entrega (#31). El técnico entrega al cliente los equipos terminados y registra el resultado del
// trabajo (servicio REALIZADO o PARCIAL). Ambas cosas se anotan en la cola del móvil
// (trabajo_entregar y trabajo_registrar_resultado). El ajuste de alcance, en cambio, solo con
// cobertura: llamada directa a fn_trabajo_alcance_ajustar (no está en la cola).
import type { Prestamo } from './prestamos'
import { borrarCopiaAvisos } from './avisosTrabajo'
import { leerTiposServicio } from './tiposServicio'
import { useEffect, useState } from 'react'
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
  /** Tipo de SAT del plan (planes.modalidad_sat): su código. Sin dato, null. */
  modalidad_sat?: string | null
  /** El tipo de servicio del plan mueve el equipo por agencia (tipos_servicio.movimiento), se llame como se llame. */
  por_agencia?: boolean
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
  const [modalidad, tipos] = await Promise.all([leerModalidad(cliente, t.plan_id), leerTiposServicio(cliente)])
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
    modalidad_sat: modalidad,
    por_agencia: tipos.find((x) => x.codigo === modalidad)?.movimiento === 'AGENCIA',
  }
}

/** Tipo de SAT del plan. Solo sirve para proponer el medio: si no se puede leer, null (y se propone «En mano»). */
async function leerModalidad(cliente: SupabaseClient, planId: string | null | undefined): Promise<string | null> {
  if (!planId) return null
  try {
    const { data, error } = await cliente.from('planes').select('modalidad_sat').eq('id', planId).maybeSingle()
    if (error) return null
    return (data as { modalidad_sat?: string | null } | null)?.modalidad_sat ?? null
  } catch {
    return null
  }
}

// ----------------------------------------------------------------- medio de la entrega (22/12/2026)
// Espejo del origen de la entrada al taller. En mano y «lo recoge el cliente» llevan justificante (firma o «Sin firma»);
// por mensajería no se pide firma: consta la agencia y el nº de seguimiento, y la fecha es la de envío (entregado al
// dárselo a la agencia, D-T3). Solo oficina y administración registran un envío por mensajería (como los transportes).
export type MedioEntrega = 'EN_MANO' | 'RECOGE_CLIENTE' | 'MENSAJERIA'

export const TEXTO_MEDIO: Record<MedioEntrega, string> = {
  EN_MANO: 'En mano',
  RECOGE_CLIENTE: 'Lo recoge el cliente en el taller',
  MENSAJERIA: 'Por mensajería / agencia nuestra',
}

/** Medio que se propone: «Por mensajería» si el tipo de servicio del plan va por agencia y quien entrega puede registrarla; si no, «En mano». */
export function medioPorDefecto(porAgencia: boolean | undefined, puedeMensajeria: boolean): MedioEntrega {
  return porAgencia && puedeMensajeria ? 'MENSAJERIA' : 'EN_MANO'
}

/** «Enviado por mensajería · agencia · nº seguimiento» (lo que dice el justificante de un envío). */
export function textoEnvio(agencia: string | null | undefined, seguimiento: string | null | undefined): string {
  const a = (agencia ?? '').trim()
  const s = (seguimiento ?? '').trim()
  return `Enviado por mensajería${a ? ` · ${a}` : ''}${s ? ` · nº ${s}` : ' · sin nº de seguimiento'}`
}

/** Datos del envío por mensajería: null si valen; si no, el texto del error. */
export function errorEnvio(agencia: string, seguimiento: string): string | null {
  if (agencia.trim().length === 0) return 'Escribe la agencia o mensajería.'
  if (agencia.trim().length > 100) return 'El nombre de la agencia es demasiado largo (máximo 100).'
  if (seguimiento.trim().length > 100) return 'El nº de seguimiento es demasiado largo (máximo 100).'
  return null
}

// El selector de medio solo se ofrece si el servidor ya lo admite (migración 20261224100000): se pregunta con una función
// de solo lectura y la respuesta buena se recuerda en este dispositivo (para entregar sin cobertura). Mientras no se sepa,
// la entrega se anota como siempre, sin medio.
const CLAVE_MEDIO = 'ko-mto-entrega-medio'

export async function admiteMedioEntrega(cliente: SupabaseClient): Promise<boolean | null> {
  try {
    const { data, error } = await cliente.rpc('fn_capacidad_entrega_medio', {}, { get: true })
    if (error) {
      const codigo = (error as { code?: string }).code
      return codigo === 'PGRST202' || codigo === '42883' ? false : null
    }
    return data === true
  } catch {
    return null
  }
}

export function useMedioEntregaDisponible(cliente: SupabaseClient): boolean {
  const [si, setSi] = useState(() => { try { return localStorage.getItem(CLAVE_MEDIO) === '1' } catch { return false } })
  useEffect(() => {
    let vivo = true
    void admiteMedioEntrega(cliente).then((r) => {
      if (!vivo || r === null) return
      try { if (r) localStorage.setItem(CLAVE_MEDIO, '1'); else localStorage.removeItem(CLAVE_MEDIO) } catch { /* nada */ }
      setSi(r)
    })
    return () => { vivo = false }
  }, [cliente])
  return si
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
export type CopiaEntrega = { leida_en: string; trabajo: TrabajoEntrega; reflejadas: string[]
  /** Equipos prestados que siguen en el centro (01/01/2027): sin cobertura también se ven y se recogen. */
  prestamos?: Prestamo[] }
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
  const antes = leerCopias(usuarioId)
  const resto = antes.filter((c) => c.trabajo.trabajo_id !== trabajo.trabajo_id)
  const prestamos = antes.find((c) => c.trabajo.trabajo_id === trabajo.trabajo_id)?.prestamos   // se leen aparte: se conservan hasta leerlos
  const nueva: CopiaEntrega = { leida_en: ahora.toISOString(), trabajo, reflejadas: [...reflejadas], ...(prestamos ? { prestamos } : {}) }
  const copias: Copias = { usuarioId, trabajos: [nueva, ...resto].slice(0, MAX_COPIAS) }
  try { localStorage.setItem(CLAVE, JSON.stringify(copias)) } catch { /* sin espacio: no pasa nada */ }
}

/** Añade a la copia ya guardada del trabajo los prestados que siguen en el centro. */
export function guardarPrestamosEnCopia(usuarioId: string, trabajoId: number, prestamos: Prestamo[]) {
  const trabajos = leerCopias(usuarioId).map((c) => (c.trabajo.trabajo_id === trabajoId ? { ...c, prestamos } : c))
  if (!trabajos.some((c) => c.trabajo.trabajo_id === trabajoId)) return
  try { localStorage.setItem(CLAVE, JSON.stringify({ usuarioId, trabajos } satisfies Copias)) } catch { /* sin espacio: no pasa nada */ }
}

export function leerCopiaEntrega(usuarioId: string, trabajoId: number): CopiaEntrega | null {
  const c = leerCopias(usuarioId).find((x) => x.trabajo.trabajo_id === trabajoId)
  return c ? { ...c, reflejadas: Array.isArray(c.reflejadas) ? c.reflejadas : [] } : null
}

export function borrarCopiaEntrega() {
  try { localStorage.removeItem(CLAVE) } catch { /* nada */ }
  borrarCopiaAvisos()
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
