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
  /** BD-17: desinstalar sin equipos identificados (el 99% del parque aún no está registrado). Solo DES y solo sin casillas que marcar. */
  cantidad?: string
}

/** La cantidad escrita, como entero > 0, o null. */
export function cantidadDe(d: DatosTerminar): number | null {
  const t = (d.cantidad ?? '').trim()
  if (!/^\d+$/.test(t)) return null
  const n = Number(t)
  return n > 0 && n <= 9999 ? n : null
}

/** Lo que fn_trabajo_terminar exigiría, comprobado antes de enviar. */
export function validarTerminar(tipo: CodigoTerminar, d: DatosTerminar): string | null {
  const nuevos = d.nuevos.filter((n) => n.modelo.trim() || n.numero_serie.trim())
  if (nuevos.some((n) => !n.modelo.trim() || !n.numero_serie.trim())) return 'Cada equipo nuevo necesita modelo y número de serie.'
  switch (tipo) {
    case 'INC': case 'DIA': case 'REM':
      if (!d.nota.trim()) return 'Escribe la nota de cierre.'
      if (!d.resuelto) return 'Indica si está resuelto o pasa a otro trabajo.'
      return null
    case 'INS': case 'DES':
      if (!d.fecha) return `Indica la fecha de la ${tipo === 'INS' ? 'instalación' : 'desinstalación'}.`
      if (tipo === 'DES' && d.equipos.length === 0 && (d.cantidad ?? '').trim() !== '')
        return cantidadDe(d) === null ? 'La cantidad de equipos retirados tiene que ser un número entero mayor que cero.' : null
      if (d.equipos.length + nuevos.length === 0) return tipo === 'INS' ? 'Añade los equipos instalados.' : 'Marca los equipos retirados o indica cuántos se retiran.'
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
    // BD-17: solo se manda cuando hay cantidad (así la llamada sigue valiendo contra la firma de BD-14).
    ...(tipo === 'DES' && d.equipos.length === 0 && cantidadDe(d) !== null ? { p_cantidad: cantidadDe(d) } : {}),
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
