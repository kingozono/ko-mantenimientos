// Trabajos que abre el técnico desde el móvil: quedan a su nombre y «por confirmar» hasta que la oficina los revisa (decisión de
// administración del 21/12/2026: «la oficina lo revisa antes de generar pedido»). Migración 20270101160000: sin aplicar, no sale nada.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import { faltaTabla } from './tablaNueva'

export const TABLA_POR_CONFIRMAR = 'trabajos_por_confirmar'
export type PorConfirmar = { trabajo_id: number; abierto_por: string; abierto_en: string }

/** Los que faltan por confirmar; null si la base aún no los lleva. Cualquier otro fallo, lanza. */
export async function leerPorConfirmar(cliente: SupabaseClient): Promise<Map<number, PorConfirmar> | null> {
  const r = await cliente.from(TABLA_POR_CONFIRMAR).select('trabajo_id, abierto_por, abierto_en').is('confirmado_en', null).order('abierto_en').limit(1000)
  if (r.error) { if (faltaTabla(r.error)) return null; throw new Error(r.error.message) }
  return new Map(((r.data ?? []) as PorConfirmar[]).map((x) => [Number(x.trabajo_id), { ...x, trabajo_id: Number(x.trabajo_id) }]))
}

/** Para las pantallas de la oficina. null: leyendo, sin esta parte en la base o no se ha podido leer (no se afirma nada). */
export function usePorConfirmar(cliente: SupabaseClient, vez: unknown = 0, activo = true): Map<number, PorConfirmar> | null {
  const [m, setM] = useState<Map<number, PorConfirmar> | null>(null)
  useEffect(() => {
    if (!activo) return
    let vivo = true
    leerPorConfirmar(cliente).then((x) => { if (vivo) setM(x) }).catch(() => { if (vivo) setM(null) })
    return () => { vivo = false }
  }, [cliente, vez, activo])
  return m
}

/** Qué escribió el técnico al abrirlo y quién es (null si no se puede leer). */
export async function leerDetallePorConfirmar(cliente: SupabaseClient, x: PorConfirmar): Promise<{ quien: string | null; descripcion: string | null }> {
  const [u, a] = await Promise.all([
    cliente.from('usuarios').select('id, nombre').eq('id', x.abierto_por),
    cliente.from('trabajo_alcance').select('id, descripcion').eq('trabajo_id', x.trabajo_id).eq('tipo_registro', 'INICIAL').order('id').limit(1),
  ])
  return {
    quien: u.error ? null : ((u.data ?? []) as { nombre: string }[])[0]?.nombre ?? null,
    descripcion: a.error ? null : ((a.data ?? []) as { descripcion: string | null }[])[0]?.descripcion ?? null,
  }
}

export const confirmarTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_confirmar', { p_clave: clave, p_trabajo_id: trabajoId, p_autor: usuarioId, p_origen: 'OFICINA' })
