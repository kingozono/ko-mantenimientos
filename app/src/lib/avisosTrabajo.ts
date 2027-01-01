// Los avisos del cliente enganchados a un trabajo (01/01/2027): el técnico los ve en la recogida, el taller y la entrega, y al entregar dice si
// el fallo está resuelto. Con esa respuesta el aviso se cierra solo (migración 20270101170000; sin aplicar, no sale nada).
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { useColaSiHay } from './cola/ProveedorCola'
import type { Anotacion } from './cola/tipos'
import { faltaTabla } from './tablaNueva'

export type RespuestaAviso = 'RESUELTO' | 'NO_SE_NOTA' | 'SIGUE'
export const RESPUESTAS: RespuestaAviso[] = ['RESUELTO', 'NO_SE_NOTA', 'SIGUE']
export const TEXTO_RESPUESTA: Record<RespuestaAviso, string> = { RESUELTO: 'Resuelto', NO_SE_NOTA: 'No se ha notado el fallo', SIGUE: 'Sigue igual' }

export type AvisoTrabajo = {
  id: number; trabajo_id: number; tipo: string; descripcion: string; quien_llama: string | null; recibido_en: string
  respuesta: RespuestaAviso | null; respuesta_nota: string | null
  /** El trabajo en cuya pantalla se enseña: el del aviso o el que siguió con sus equipos (trabajo_origen_id). */
  en: number
}
/** Un pedido de mantenimiento se cierra al entregar, sin preguntar. */
export const seContesta = (a: Pick<AvisoTrabajo, 'tipo'>) => a.tipo === 'INCIDENCIA' || a.tipo === 'REPARACION'

/** Los que el técnico aún no ha contestado (ni en la base ni en este móvil). */
export const sinContestar = (avisos: AvisoTrabajo[], anotaciones: readonly Anotacion[]) => avisos.filter((a) => seContesta(a) && !a.respuesta
  && !anotaciones.some((x) => x.operacion === 'aviso_responder' && x.estado !== 'RECHAZADA' && Number(x.args.aviso_id) === a.id && Number(x.args.trabajo_id) === a.trabajo_id))

/** Avisos abiertos de esos trabajos. null si la base aún no los lleva. */
export async function leerAvisosDeTrabajos(cliente: SupabaseClient, ids: number[]): Promise<AvisoTrabajo[] | null> {
  if (ids.length === 0) return []
  // Si los equipos pasaron a otro trabajo, el aviso sigue en el primero y se ve también en el que los tiene.
  const o = await cliente.from('trabajos').select('id, trabajo_origen_id').in('id', ids)
  const origenes = ((o.error ? [] : o.data ?? []) as { id: number; trabajo_origen_id?: number | null }[])
    .filter((t) => t.trabajo_origen_id != null).map((t) => ({ id: Number(t.id), origen: Number(t.trabajo_origen_id) }))
  const r = await cliente.from('avisos').select('id, trabajo_id, tipo, descripcion, quien_llama, recibido_en, respuesta, respuesta_nota')
    .in('trabajo_id', [...new Set([...ids, ...origenes.map((x) => x.origen)])]).eq('estado', 'ABIERTO').order('id')
  if (r.error) { if (faltaTabla(r.error)) return null; throw new Error(r.error.message) }
  const avisos = ((r.data ?? []) as Omit<AvisoTrabajo, 'en'>[]).filter((a) => a.tipo !== 'PRESUPUESTO')
  return ids.flatMap((id) => avisos.filter((a) => a.trabajo_id === id || origenes.some((x) => x.id === id && x.origen === a.trabajo_id)).map((a) => ({ ...a, en: id })))
}

// Copia en el móvil, del mismo técnico: sin cobertura también se ve qué decía el cliente y se contesta. Se borra al cerrar sesión.
const CLAVE = 'ko-mto-avisos-trabajo'
const MAX = 40
type Copia = { usuarioId: string; trabajos: { id: number; avisos: AvisoTrabajo[] }[] }
function leerCopia(usuarioId: string): Copia['trabajos'] {
  try {
    const x = JSON.parse(localStorage.getItem(CLAVE) ?? 'null') as Copia | null
    return x && x.usuarioId === usuarioId && Array.isArray(x.trabajos) ? x.trabajos : []
  } catch { return [] }
}
function guardarCopia(usuarioId: string, ids: number[], avisos: AvisoTrabajo[]) {
  const nuevos = ids.map((id) => ({ id, avisos: avisos.filter((a) => a.en === id) }))
  const trabajos = [...nuevos, ...leerCopia(usuarioId).filter((t) => !ids.includes(t.id))].filter((t) => t.avisos.length > 0).slice(0, MAX)
  try { if (trabajos.length) localStorage.setItem(CLAVE, JSON.stringify({ usuarioId, trabajos } satisfies Copia)); else localStorage.removeItem(CLAVE) } catch { /* sin espacio */ }
}
export function borrarCopiaAvisos() { try { localStorage.removeItem(CLAVE) } catch { /* nada */ } }

/** Los avisos de esos trabajos; se releen cuando el servidor confirma una respuesta. Sin poder leer, lo último visto en este dispositivo. */
export function useAvisosDeTrabajos(cliente: SupabaseClient, usuarioId: string, ids: number[]): AvisoTrabajo[] {
  const clave = [...new Set(ids)].sort((a, b) => a - b).join(',')
  const [avisos, setAvisos] = useState<AvisoTrabajo[]>([])
  const cola = useColaSiHay()
  const confirmadas = (cola?.anotaciones ?? []).filter((a) => a.operacion === 'aviso_responder' && a.estado === 'REGISTRADA').length
  useEffect(() => {
    const lista = clave ? clave.split(',').map(Number) : []
    if (lista.length === 0) { setAvisos([]); return }
    let vivo = true
    leerAvisosDeTrabajos(cliente, lista)
      .then((l) => { if (!vivo) return; setAvisos(l ?? []); if (l) guardarCopia(usuarioId, lista, l) })
      .catch(() => { if (vivo) setAvisos(leerCopia(usuarioId).filter((t) => lista.includes(t.id)).flatMap((t) => t.avisos)) })
    return () => { vivo = false }
  }, [cliente, usuarioId, clave, confirmadas])
  return avisos
}
