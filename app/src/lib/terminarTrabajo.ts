// Terminar los tipos nuevos (plan de noche del 15/12, punto 4) [C-PC]. La base de datos lo hará con fn_trabajo_terminar
// (BD-14, #487, aún SIN aplicar). Mientras no exista, la pantalla lo dice y no guarda nada: nunca simula éxito.
// Datos por tipo (decisiones del administrador, 15/12 23:12–23:20):
//  · INC, DIA y REM: nota y si está resuelto o pasa a otro trabajo (REM: con o sin cargo, lo marca la oficina);
//  · INS y DES: fecha y equipos (INS: equipos nuevos con modelo y nº de serie; DES: equipos del centro que se retiran);
//  · PRE y EST: fecha de envío y resultado (aceptado, rechazado o pendiente; pendiente deja el trabajo abierto);
//  · FAB, ALQ e INT: nota (FAB: además, los equipos fabricados que se quedan).
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export const TIPOS_TERMINAR = ['INC', 'DIA', 'REM', 'INS', 'DES', 'PRE', 'EST', 'FAB', 'ALQ', 'INT'] as const
export type CodigoTerminar = typeof TIPOS_TERMINAR[number]
export const seTerminaAqui = (tipo: string): tipo is CodigoTerminar => (TIPOS_TERMINAR as readonly string[]).includes(tipo)

export type EquipoNuevo = { modelo: string; numero_serie: string }
export type DatosTerminar = {
  nota: string
  resuelto: 'RESUELTO' | 'PASA_A_OTRO' | ''
  conCargo: 'SI' | 'NO' | ''
  fecha: string
  fechaEnvio: string
  resultado: 'ACEPTADO' | 'RECHAZADO' | 'PENDIENTE' | ''
  equipos: number[]
  nuevos: EquipoNuevo[]
}

/** Contexto de la pantalla para validar: en una DES, si TODOS sus equipos identificados ya están dados de baja con motivo. */
export type ContextoTerminar = { desTodosDeBaja?: boolean }

/** Lo que fn_trabajo_terminar exigiría, comprobado antes de enviar. */
export function validarTerminar(tipo: CodigoTerminar, d: DatosTerminar, ctx: ContextoTerminar = {}): string | null {
  const nuevos = d.nuevos.filter((n) => n.modelo.trim() || n.numero_serie.trim())
  if (nuevos.some((n) => !n.modelo.trim() || !n.numero_serie.trim())) return 'Cada equipo nuevo necesita modelo y número de serie.'
  switch (tipo) {
    case 'INC': case 'DIA': case 'REM':
      if (!d.nota.trim()) return 'Escribe la nota de cierre.'
      if (!d.resuelto) return 'Indica si está resuelto o pasa a otro trabajo.'
      return null
    case 'INS': case 'DES':
      if (!d.fecha) return `Indica la fecha de la ${tipo === 'INS' ? 'instalación' : 'desinstalación'}.`
      // Baja de equipos (21/12): una DES cuyos equipos identificados están TODOS dados de baja con motivo se termina sin marcar
      // ninguno (cuentan como retirados; la base hace la misma comprobación).
      if (d.equipos.length + nuevos.length === 0 && !(tipo === 'DES' && ctx.desTodosDeBaja))
        return tipo === 'INS' ? 'Añade los equipos instalados.' : 'Marca los equipos retirados.'
      return null
    case 'PRE': case 'EST':
      if (!d.fechaEnvio) return 'Indica la fecha de envío.'
      if (!d.resultado) return 'Indica el resultado: aceptado, rechazado o pendiente.'
      return null
    case 'FAB': case 'ALQ': case 'INT':
      if (!d.nota.trim()) return 'Escribe la nota de cierre.'
      return null
  }
}

/** Argumentos de fn_trabajo_terminar: solo los de este tipo (el resto, vacíos). */
export function argsTerminar(clave: string, usuarioId: string, trabajoId: number, tipo: CodigoTerminar, d: DatosTerminar) {
  const nuevos = d.nuevos.filter((n) => n.modelo.trim() && n.numero_serie.trim()).map((n) => ({ modelo: n.modelo.trim(), numero_serie: n.numero_serie.trim() }))
  const conNota = ['INC', 'DIA', 'REM', 'FAB', 'ALQ', 'INT'].includes(tipo)
  return {
    p_clave: clave, p_trabajo_id: trabajoId,
    p_nota: conNota ? d.nota.trim() || null : null,
    p_resuelto: ['INC', 'DIA', 'REM'].includes(tipo) ? d.resuelto || null : null,
    p_con_cargo: tipo === 'REM' && d.conCargo ? d.conCargo === 'SI' : null,
    p_fecha: tipo === 'INS' || tipo === 'DES' ? d.fecha || null : null,
    p_fecha_envio: tipo === 'PRE' || tipo === 'EST' ? d.fechaEnvio || null : null,
    p_resultado: tipo === 'PRE' || tipo === 'EST' ? d.resultado || null : null,
    p_equipos: tipo === 'DES' ? [...d.equipos].sort((a, b) => a - b) : [],
    p_equipos_nuevos: (tipo === 'INS' || tipo === 'FAB') && nuevos.length ? nuevos : null,
    p_autor: usuarioId, p_origen: 'OFICINA',
  }
}

export const huellaTerminar = (trabajoId: number, tipo: string, d: DatosTerminar) =>
  JSON.stringify([trabajoId, tipo, argsTerminar('', '', trabajoId, tipo as CodigoTerminar, d)])

/** ¿La base de datos aún no tiene fn_trabajo_terminar? (PostgREST: PGRST202 / 404). */
export const faltaFuncion = (r: { error: { code?: string; message?: string } | null; status?: number }) =>
  !!r.error && (r.error.code === 'PGRST202' || r.status === 404 || /Could not find the function/i.test(r.error.message ?? ''))

export const terminarTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number, tipo: CodigoTerminar, d: DatosTerminar) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_terminar', argsTerminar(clave, usuarioId, trabajoId, tipo, d))

/** Equipos activos del centro (para marcar los que se retiran en una desinstalación). null si no se pueden leer. */
export async function equiposDelCentro(cliente: SupabaseClient, centroId: number): Promise<{ id: number; texto: string }[] | null> {
  try {
    const r = await cliente.from('equipos').select('id, modelo, numero_serie').eq('centro_id', centroId).eq('activo', true).order('id')
    if (r.error || !Array.isArray(r.data)) return null
    return (r.data as { id: number; modelo: string | null; numero_serie: string | null }[])
      .map((e) => ({ id: Number(e.id), texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` }))
  } catch { return null }
}

/**
 * Lectura de los equipos de una DES: los de baja con motivo (resueltos), los de baja SIN motivo (P2 del dictamen sobre 9292904:
 * no cuentan como resueltos y la base rechaza el cierre sin selección mientras los haya) y los activos.
 */
export type DesLeida = { deBaja: RetiradoDeBaja[]; sinMotivo: { id: number; texto: string }[]; activos: number; activosDelTrabajo: { id: number; texto: string }[] }

/** ¿Se puede terminar la DES sin marcar ninguno? Solo si hay equipos de baja con motivo y ninguno activo ni de baja sin motivo. */
export const desTodosResueltos = (x: DesLeida | null) => !!x && x.deBaja.length > 0 && x.activos === 0 && x.sinMotivo.length === 0

/** Equipo identificado de una DES que ya está dado de baja con motivo: cuenta como retirado (21/12). */
export type RetiradoDeBaja = { id: number; texto: string; motivo: string }

/**
 * Equipos identificados de la desinstalación: los que ya están dados de baja con motivo (resueltos) y cuántos siguen activos.
 * null si no se pueden leer: la pantalla NO deja terminar la DES a ciegas y ofrece «Reintentar» (P1 del dictamen sobre bd0625d).
 */
export async function equiposDeBajaEnDes(cliente: SupabaseClient, trabajoId: number):
  Promise<DesLeida | null> {
  try {
    const leer = (columnas: string) => cliente.from('trabajo_equipos').select(`equipo_id, anulado, equipos!trabajo_equipos_equipo_id_fkey(${columnas})`)
      .eq('trabajo_id', trabajoId).eq('anulado', false)
    let r = await leer('id, modelo, numero_serie, activo, baja_motivo')
    // Base anterior a la migración de la baja (sin columna baja_motivo): se leen los equipos sin ella (ninguno cuenta como «de baja con motivo»).
    if (r.error && (r.error.code === '42703' || /baja_motivo/.test(r.error.message ?? ''))) r = await leer('id, modelo, numero_serie, activo')
    if (r.error || !Array.isArray(r.data)) return null
    type Eq = { id: number; modelo: string | null; numero_serie: string | null; activo: boolean | null; baja_motivo?: string | null }
    const filas = (r.data as unknown as { equipo_id: number | null; equipos: Eq | Eq[] | null }[])
      .map((f) => ({ equipo_id: f.equipo_id, e: Array.isArray(f.equipos) ? f.equipos[0] : f.equipos }))
      .filter((f) => f.equipo_id != null && f.e)
    const m = await cliente.from('motivos_baja_equipo').select('codigo, nombre')
    const nombres = new Map(((!m.error && Array.isArray(m.data) ? m.data : []) as { codigo: string; nombre: string }[]).map((x) => [x.codigo, x.nombre]))
    const vistos = new Set<number>()
    const deBaja: RetiradoDeBaja[] = []
    const activosDelTrabajo: { id: number; texto: string }[] = []
    const sinMotivo: { id: number; texto: string }[] = []
    let activos = 0
    for (const { e } of filas) {
      if (!e || vistos.has(Number(e.id))) continue
      vistos.add(Number(e.id))
      if (e.activo === false && e.baja_motivo) {
        deBaja.push({ id: Number(e.id), motivo: nombres.get(e.baja_motivo) ?? e.baja_motivo,
          texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` })
      } else if (e.activo !== false) {
        activos++
        activosDelTrabajo.push({ id: Number(e.id), texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` })
      } else {
        sinMotivo.push({ id: Number(e.id), texto: `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` })
      }
    }
    return { deBaja, sinMotivo, activos, activosDelTrabajo }
  } catch { return null }
}
