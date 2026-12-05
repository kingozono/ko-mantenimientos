// Notas del centro (#188): horario y comentario para el técnico (en `centros`) y comentario para
// administración (tabla aparte, que el técnico no puede leer). Oficina y administración los escriben
// con `fn_centro_notas_guardar`: texto sin enviar (null) = no se toca; texto vacío = se borra.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export const MAX_NOTA = 1000
export const MAX_NOTA_ADMIN = 2000

export type NotasCentro = { horario: string; comentario_tecnico: string; comentario_administracion: string }
export const SIN_NOTAS: NotasCentro = { horario: '', comentario_tecnico: '', comentario_administracion: '' }

const t = (v: unknown) => (v == null ? '' : String(v))

/** Comentario para administración de varios centros. Para el técnico, la base de datos no devuelve nada. */
export async function leerComentariosAdmin(cliente: SupabaseClient, centros: number[]): Promise<Map<number, string>> {
  const res = new Map<number, string>()
  if (centros.length === 0) return res
  try {
    const r = await cliente.from('centros_notas_oficina').select('centro_id, comentario_administracion').in('centro_id', centros)
    if (r.error || !Array.isArray(r.data)) return res
    for (const f of r.data as { centro_id: number; comentario_administracion: string | null }[]) {
      if (f.comentario_administracion) res.set(Number(f.centro_id), f.comentario_administracion)
    }
  } catch { /* sin el comentario la pantalla sigue */ }
  return res
}

export async function leerNotas(cliente: SupabaseClient, centroId: number, fila: { horario?: unknown; comentario_tecnico?: unknown }):
  Promise<NotasCentro> {
  const admin = (await leerComentariosAdmin(cliente, [centroId])).get(centroId) ?? ''
  return { horario: t(fila.horario), comentario_tecnico: t(fila.comentario_tecnico), comentario_administracion: admin }
}

/** Solo los campos cambiados: lo que no se envía no se toca. */
export function cambiosNotas(antes: NotasCentro, ahora: NotasCentro): { error: string } | { cambios: Partial<NotasCentro> } {
  const cambios: Partial<NotasCentro> = {}
  const limite: Record<keyof NotasCentro, number> = { horario: MAX_NOTA, comentario_tecnico: MAX_NOTA, comentario_administracion: MAX_NOTA_ADMIN }
  const etiqueta: Record<keyof NotasCentro, string> = { horario: 'Horario', comentario_tecnico: 'Comentario para el técnico',
    comentario_administracion: 'Comentario para administración' }
  for (const k of Object.keys(limite) as (keyof NotasCentro)[]) {
    const nuevo = ahora[k].trim()
    if (nuevo.length > limite[k]) return { error: `«${etiqueta[k]}»: hasta ${limite[k].toLocaleString('es-ES')} caracteres.` }
    if (nuevo !== antes[k].trim()) cambios[k] = nuevo
  }
  return { cambios }
}

export const guardarNotas = (cliente: SupabaseClient, usuarioId: string, clave: string, centroId: number, cambios: Partial<NotasCentro>) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_centro_notas_guardar', {
    p_clave: clave, p_centro_id: centroId,
    p_horario: cambios.horario ?? null, p_comentario_tecnico: cambios.comentario_tecnico ?? null,
    p_comentario_administracion: cambios.comentario_administracion ?? null,
  })
