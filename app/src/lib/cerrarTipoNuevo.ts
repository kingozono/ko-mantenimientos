// Terminar desde el móvil un trabajo de los tipos nuevos (decisiones del administrador, 15/12/2026 22:45 y 23:12). [C-MÓVIL]
//  · INC, DIA y REM: nota de cierre y si quedó resuelto o pasa a otro trabajo.
//  · FAB, ALQ e INT: cerrar con nota.
// Va por la cola del móvil (operación `trabajo_terminar` → fn_movil_enviar → fn_trabajo_terminar, BD-14, #487). Mientras esa función no
// esté aplicada en la base, la pantalla lo dice y NO anota nada: nunca simula éxito. INS, DES, PRE y EST llevan fechas y equipos: no se
// cierran desde aquí todavía. REM «con cargo» lo marca solo la oficina: el móvil nunca lo manda. Repositorio público: sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import { codigoDeTipo } from './tipoTrabajo'

export const CIERRE_CON_RESUELTO = ['INC', 'DIA', 'REM'] as const
export const CIERRE_SOLO_NOTA = ['FAB', 'ALQ', 'INT'] as const
export const TIPOS_CIERRE_MOVIL: readonly string[] = [...CIERRE_CON_RESUELTO, ...CIERRE_SOLO_NOTA]

/** ¿Este `trabajos.tipo` se puede cerrar desde el móvil? */
export const seCierraEnMovil = (tipoBase: string | null | undefined) => TIPOS_CIERRE_MOVIL.includes(codigoDeTipo(tipoBase))
const llevaResuelto = (tipoBase: string | null | undefined) => (CIERRE_CON_RESUELTO as readonly string[]).includes(codigoDeTipo(tipoBase))

export type Resuelto = 'RESUELTO' | 'PASA_A_OTRO'
export type DatosCierre = { nota: string; resuelto: Resuelto | '' }

/** Lo que fn_trabajo_terminar exigiría, comprobado antes de anotar. */
export function validarCierre(tipoBase: string, d: DatosCierre): string | null {
  if (!d.nota.trim()) return 'Escribe la nota de cierre.'
  if (llevaResuelto(tipoBase) && !d.resuelto) return 'Indica si está resuelto o pasa a otro trabajo.'
  return null
}

/** Argumentos de la operación: solo lo que este tipo guarda (la oficina marca el cargo de REM; el móvil no lo manda). */
export function argsCierre(trabajoId: number, tipoBase: string, d: DatosCierre): Record<string, unknown> {
  return { trabajo_id: trabajoId, nota: d.nota.trim(), ...(llevaResuelto(tipoBase) ? { resuelto: d.resuelto } : {}) }
}

export type TrabajoACerrar = { id: number; tipo: string; estado: string; cliente: string; centro: string; plan_id: string | null }

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** El trabajo (con lo que ve este usuario por RLS) y su cliente y centro. null si no existe o no se ve. */
export async function cargarTrabajoACerrar(cliente: SupabaseClient, trabajoId: number): Promise<TrabajoACerrar | null> {
  const t = comprobar(await cliente.from('trabajos').select('id, tipo, estado, plan_id, centro_id').eq('id', trabajoId).maybeSingle()) as
    { id: number; tipo: string; estado: string; plan_id: string | null; centro_id: number | null } | null
  if (!t) return null
  let nombreCentro = ''; let nombreCliente = ''
  if (t.centro_id != null) {
    try {
      const c = await cliente.from('centros').select('nombre, clientes(nombre)').eq('id', t.centro_id).maybeSingle()
      const fila = c.data as { nombre?: string | null; clientes?: { nombre?: string | null } | null } | null
      nombreCentro = fila?.nombre ?? ''; nombreCliente = fila?.clientes?.nombre ?? ''
    } catch { /* sin cliente ni centro: el trabajo se ve igual */ }
  }
  return { id: Number(t.id), tipo: t.tipo, estado: t.estado, cliente: nombreCliente, centro: nombreCentro, plan_id: t.plan_id }
}

/**
 * ¿La base ya tiene fn_trabajo_terminar (BD-14 aplicada)? Se pregunta con un trabajo que no existe (id 0): si la función está, rechaza
 * con «no existe» sin guardar nada; si no está, PostgREST contesta que no la encuentra (PGRST202 / 404). Sin cobertura no se sabe:
 * vale lo que se confirmó antes en este móvil (como «No realizado»). Sin confirmación previa, no se anota.
 */
export async function terminarDisponible(cliente: SupabaseClient, usuarioId: string): Promise<boolean> {
  const clave = `komto:capacidad:trabajo-terminar:${usuarioId}`
  const previa = () => { try { return localStorage.getItem(clave) === '1' } catch { return false } }
  const guardar = (v: boolean) => { try { if (v) localStorage.setItem(clave, '1'); else localStorage.removeItem(clave) } catch { /* sin almacenamiento */ } }
  const sinRed = (m: string) => /failed to fetch|networkerror|network request failed|load failed/i.test(m) || !navigator.onLine
  try {
    const r = await cliente.rpc('fn_trabajo_terminar', { p_clave: crypto.randomUUID(), p_trabajo_id: 0, p_autor: usuarioId, p_origen: 'MOVIL' }) as
      { error: { code?: string; message?: string } | null; status?: number }
    const falta = !!r.error && (r.error.code === 'PGRST202' || r.error.code === '42883' || r.status === 404 || /Could not find the function/i.test(r.error.message ?? ''))
    if (r.error && sinRed(r.error.message ?? '')) return previa()
    guardar(!falta)
    return !falta
  } catch (e) {
    return sinRed(String(e)) ? previa() : false
  }
}
