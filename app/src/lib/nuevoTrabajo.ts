// «Nuevo trabajo» desde el PC (PC-J, decisión del administrador 15/12 10:00). Hoy solo lo que ya existe en la base:
// Mantenimiento o Reparación sobre un plan, con fn_trabajo_abrir. Presupuesto, Remoto, Incidencia y «sin plan» se ven
// pero quedan desactivados hasta que la base de datos los tenga (encargo A-3). Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type TipoNuevoTrabajo = 'MANTENIMIENTO' | 'REPARACION' | 'PRESUPUESTO' | 'REMOTO' | 'INCIDENCIA'

/** En el orden en que se ofrecen. `disponible: false` = aún no existe en la base de datos. */
export const TIPOS_NUEVO_TRABAJO: { valor: TipoNuevoTrabajo; texto: string; disponible: boolean }[] = [
  { valor: 'MANTENIMIENTO', texto: 'Mantenimiento', disponible: true },
  { valor: 'REPARACION', texto: 'Reparación', disponible: true },
  { valor: 'PRESUPUESTO', texto: 'Presupuesto', disponible: false },
  { valor: 'REMOTO', texto: 'Remoto', disponible: false },
  { valor: 'INCIDENCIA', texto: 'Incidencia', disponible: false },
]
export const TEXTO_PENDIENTE_BD = 'pendiente de la base de datos'
export const tipoDisponible = (t: string) => TIPOS_NUEVO_TRABAJO.some((x) => x.valor === t && x.disponible)

export type DatosNuevoTrabajo = { tipo: TipoNuevoTrabajo; plan_id: string; cantidad: number; descripcion: string }

/** Lo que la base de datos exigiría, comprobado antes de enviar. */
export function validarNuevoTrabajo(d: Partial<DatosNuevoTrabajo>): string | null {
  if (!d.plan_id) return 'Elige el plan.'
  if (!d.tipo) return 'Elige el tipo de trabajo.'
  if (!tipoDisponible(d.tipo)) return `Ese tipo de trabajo aún no se puede abrir (${TEXTO_PENDIENTE_BD}).`
  if (!Number.isInteger(d.cantidad) || (d.cantidad ?? 0) < 1) return 'Indica cuántos equipos se esperan (1 o más).'
  return null
}

/** Argumentos de fn_trabajo_abrir: alcance por cantidad (los equipos se identifican después, al recoger o en el taller). */
export function argsAbrir(clave: string, usuarioId: string, d: DatosNuevoTrabajo) {
  return {
    p_clave: clave, p_plan_id: d.plan_id, p_tipo: d.tipo, p_nivel_detalle: 'CANTIDAD', p_cantidad: d.cantidad,
    p_descripcion: d.descripcion.trim() || null, p_equipos: [] as number[], p_autor: usuarioId, p_origen: 'OFICINA',
  }
}

export const abrirTrabajo = (cliente: SupabaseClient, usuarioId: string, clave: string, d: DatosNuevoTrabajo) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_abrir', argsAbrir(clave, usuarioId, d))
