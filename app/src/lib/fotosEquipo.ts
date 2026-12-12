// Fotos de etiqueta de un equipo (#339), solo lectura y con los permisos actuales:
//   · fotos colgadas del propio equipo (`equipos/<id>`) y de sus intervenciones (`trabajo_equipos` del equipo);
//   · la oficina las lee por RLS (oficina_lee) y el depósito privado las sirve con enlace firmado de 5 minutos.
// No marca, sustituye ni retira nada: eso necesita la migración propuesta en docs/DISENO_339_FOTO_ETIQUETA.md.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'

export type FotoEquipo = {
  id: number; ruta_storage: string; tabla: 'equipos' | 'trabajo_equipos'; registro_id: number
  creado_en: string; trabajo_id: number | null
}

const COLS = 'id, ruta_storage, tabla, registro_id, creado_en'

/** Fotos del equipo y de sus intervenciones, de la más reciente a la más antigua. Solo las ya ENVIADAS. */
export async function leerFotosEquipo(cliente: SupabaseClient, equipoId: number): Promise<FotoEquipo[]> {
  const te = await cliente.from('trabajo_equipos').select('id, trabajo_id').eq('equipo_id', equipoId)
  if (te.error) throw new Error(te.error.message)
  const trabajoDe = new Map<number, number>()
  for (const f of (te.data ?? []) as { id: number; trabajo_id: number }[]) trabajoDe.set(Number(f.id), Number(f.trabajo_id))

  const propias = await cliente.from('fotos').select(COLS).eq('tabla', 'equipos').eq('registro_id', equipoId).eq('estado_envio', 'ENVIADA')
  if (propias.error) throw new Error(propias.error.message)
  let deTrabajos: unknown[] = []
  if (trabajoDe.size > 0) {
    const r = await cliente.from('fotos').select(COLS).eq('tabla', 'trabajo_equipos').in('registro_id', [...trabajoDe.keys()]).eq('estado_envio', 'ENVIADA')
    if (r.error) throw new Error(r.error.message)
    deTrabajos = r.data ?? []
  }
  return ordenarFotos([...(propias.data ?? []), ...deTrabajos] as Omit<FotoEquipo, 'trabajo_id'>[], trabajoDe)
}

export function ordenarFotos(filas: Omit<FotoEquipo, 'trabajo_id'>[], trabajoDe: Map<number, number>): FotoEquipo[] {
  const vistas = new Set<number>()
  return filas
    .filter((f) => (vistas.has(Number(f.id)) ? false : (vistas.add(Number(f.id)), true)))
    .map((f) => ({ ...f, id: Number(f.id), registro_id: Number(f.registro_id),
      trabajo_id: f.tabla === 'trabajo_equipos' ? trabajoDe.get(Number(f.registro_id)) ?? null : null }))
    .sort((a, b) => (a.creado_en < b.creado_en ? 1 : a.creado_en > b.creado_en ? -1 : b.id - a.id))
}

/** Enlace firmado y temporal (5 minutos) para ver una foto. */
export async function enlaceFoto(cliente: SupabaseClient, ruta: string): Promise<string> {
  const r = await cliente.storage.from('fotos').createSignedUrl(ruta, 300)
  if (r.error || !r.data?.signedUrl) throw new Error(r.error?.message ?? 'No se ha podido abrir la foto')
  return r.data.signedUrl
}
