// Cerrar un trabajo (#151): oficina y administración, cuando ya tiene el resultado REALIZADO y todo
// entregado. La regla la decide la base de datos (fn_trabajo_cerrar y, para pintar el botón,
// se_puede_cerrar / motivo_no_cerrable de v_trabajos_progreso). Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export const cerrarTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number, notas: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_cerrar',
    { p_clave: clave, p_trabajo_id: trabajoId, p_notas: notas.trim() || null })

/** Qué se puede hacer con el cierre según lo que diga la base de datos. */
export type EstadoCierre = { tipo: 'no_disponible' } | { tipo: 'cerrado' } | { tipo: 'si' } | { tipo: 'no'; motivo: string }

export function estadoCierre(t: { estado: string; se_puede_cerrar?: boolean | null; motivo_no_cerrable?: string | null }): EstadoCierre {
  if (t.estado === 'CERRADO') return { tipo: 'cerrado' }
  if (t.estado !== 'ABIERTO') return { tipo: 'no_disponible' }
  // Sin el dato de la base de datos (migración aún no aplicada) no se ofrece: nunca se adivina la regla.
  if (t.se_puede_cerrar === undefined || t.se_puede_cerrar === null) return { tipo: 'no_disponible' }
  return t.se_puede_cerrar ? { tipo: 'si' } : { tipo: 'no', motivo: t.motivo_no_cerrable || 'Todavía no se puede cerrar.' }
}
