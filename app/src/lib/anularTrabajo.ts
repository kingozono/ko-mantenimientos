// Anular un trabajo (encargo de administración del 23/12/2026). Solo administración, con motivo. La regla vive en la base
// (fn_trabajo_anular, migración 20261223090000): aquí solo se pregunta si la función existe, se llama y se explica.
// No va por la cola del móvil: se confirma con la persona delante (llamada directa, como cerrar un trabajo).
// Repositorio público: sin datos.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

/** Mínimo de caracteres del motivo (el mismo que exige la base, tras quitar los espacios de los extremos). */
export const MINIMO_MOTIVO = 5

export const motivoValido = (motivo: string) => motivo.trim().length >= MINIMO_MOTIVO

export const anularTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number, motivo: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_anular', { p_clave: clave, p_trabajo_id: trabajoId, p_motivo: motivo.trim() })

/**
 * Cómo contesta la base a la sonda (clave vacía): la función rechaza con «Falta la clave de la operación» antes de leer ni
 * tocar nada, así que esa respuesta prueba que existe. PGRST202 / 42883 / 404 prueban que no (servidor sin la migración).
 * Cualquier otra cosa (red, sesión, 5xx): no se sabe, y no se ofrece el botón.
 */
export function clasificarSondaAnular(error: { code?: string; message?: string } | null | undefined, status?: number): boolean | null {
  if (!error) return null
  const m = error.message ?? ''
  if (error.code === 'PGRST202' || error.code === '42883' || status === 404 || /Could not find the function/i.test(m)) return false
  if (/Falta la clave de la operación/i.test(m)) return true
  return null
}

export async function sondearAnular(cliente: SupabaseClient): Promise<boolean | null> {
  try {
    const r = await cliente.rpc('fn_trabajo_anular', { p_clave: null, p_trabajo_id: 0, p_motivo: '' })
    return clasificarSondaAnular(r.error as { code?: string; message?: string } | null, r.status)
  } catch {
    return null
  }
}

/** true solo si quien mira es administración y la base ya tiene la función. Se pregunta una vez por pantalla. */
export function useAnularDisponible(cliente: SupabaseClient, rol: string): boolean {
  const [si, setSi] = useState(false)
  useEffect(() => {
    if (rol !== 'administracion') { setSi(false); return }
    let vivo = true
    sondearAnular(cliente).then((r) => vivo && setSi(r === true)).catch(() => vivo && setSi(false))
    return () => { vivo = false }
  }, [cliente, rol])
  return si
}

/** Lo que hace la anulación, para la confirmación (lo mismo que hace fn_trabajo_anular). */
export const QUE_SE_HACE = [
  'El trabajo pasa a «Anulado» y deja de salir entre los abiertos. Desde la app no se puede deshacer.',
  'Sus visitas en salidas sin cerrar (preparadas, confirmadas o en curso) se cancelan con este motivo.',
  'Si tiene un servicio parcial, se anula: el plan deja de estar «Parcial — completar».',
  'Si ya tenía un pedido generado, saldrá en «Pedidos afectados» para retirarlo.',
  'El número del trabajo no se vuelve a usar: el siguiente trabajo sigue la numeración.',
] as const

export const NO_SE_PUEDE = 'No se puede anular si tiene equipos fuera del cliente, un transporte previsto o en camino, una visita ya empezada o el servicio realizado: en esos casos la base lo rechaza y dice por qué. Un trabajo cerrado se rectifica, no se anula.'
