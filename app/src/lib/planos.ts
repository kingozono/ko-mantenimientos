// Planos del centro (#153). Contrato de la base de datos (#181):
//   1. reservar: INSERT en `centros_planos` (id uuid del cliente, centro_id, nombre);
//   2. subir el archivo al depósito privado `planos-centros` con el id como nombre;
//   3. activar: `fn_plano_activar(p_id, p_posicion)`; si la posición tenía un plano, queda retirado
//      en el historial (con autor y evento).
// Retirar sin sustituir: `fn_plano_retirar(p_clave, p_id, p_motivo)`.
// Oficina y administración gestionan; el técnico solo ve los vigentes de los centros de sus trabajos
// abiertos (o sin asignar). Repetir cualquier paso con el mismo id no duplica nada.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type Plano = {
  id: string; centro_id: number; nombre: string; posicion: number | null
  creado_en: string; activado_en: string | null; retirado_en: string | null
}

export const DEPOSITO_PLANOS = 'planos-centros'
export const POSICIONES = [1, 2, 3, 4, 5] as const
export const TIPOS_PLANO = ['application/pdf', 'image/png', 'image/jpeg']
export const MAX_PLANO = 8 * 1024 * 1024

const COLUMNAS = 'id, centro_id, nombre, posicion, creado_en, activado_en, retirado_en'

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export const vigente = (p: Plano) => p.activado_en != null && p.retirado_en == null

/** Planos de un centro: los vigentes por posición y el historial (retirados), lo más reciente primero. */
export async function leerPlanos(cliente: SupabaseClient, centroId: number): Promise<{ vigentes: Plano[]; historial: Plano[] }> {
  const filas = (comprobar(await cliente.from('centros_planos').select(COLUMNAS).eq('centro_id', centroId)
    .order('creado_en', { ascending: false })) ?? []) as Plano[]
  return {
    vigentes: filas.filter(vigente).sort((a, b) => (a.posicion ?? 0) - (b.posicion ?? 0)),
    historial: filas.filter((p) => p.retirado_en != null && p.activado_en != null),
  }
}

/** Planos vigentes de varios centros (ruta del día). */
export async function leerPlanosVigentes(cliente: SupabaseClient, centros: number[]): Promise<Map<number, Plano[]>> {
  const mapa = new Map<number, Plano[]>()
  if (centros.length === 0) return mapa
  const filas = (comprobar(await cliente.from('centros_planos').select(COLUMNAS).in('centro_id', centros)) ?? []) as Plano[]
  for (const p of filas.filter(vigente).sort((a, b) => (a.posicion ?? 0) - (b.posicion ?? 0))) {
    mapa.set(p.centro_id, [...(mapa.get(p.centro_id) ?? []), p])
  }
  return mapa
}

/** Enlace firmado y temporal (5 minutos) para ver o descargar un plano. */
export async function enlacePlano(cliente: SupabaseClient, id: string): Promise<string> {
  const r = await cliente.storage.from(DEPOSITO_PLANOS).createSignedUrl(id, 300)
  if (r.error || !r.data?.signedUrl) throw new Error(r.error?.message ?? 'No se ha podido abrir el plano')
  return r.data.signedUrl
}

/** Comprueba el archivo antes de subirlo; devuelve el error o null. */
export function errorArchivo(a: File | null): string | null {
  if (!a) return 'Elige el archivo del plano.'
  if (!TIPOS_PLANO.includes(a.type)) return 'El plano tiene que ser PDF, PNG o JPEG.'
  if (a.size > MAX_PLANO) return 'El plano no puede pasar de 8 MB.'
  return null
}

const yaExiste = (e: { message?: string; code?: string; statusCode?: string } | null) =>
  !!e && (e.code === '23505' || e.statusCode === '409' || /duplicate key|already exists/i.test(e.message ?? ''))

/**
 * Reserva, sube y activa un plano. `id` lo genera quien llama y se repite en los reintentos: si un
 * paso ya se hizo (reserva o archivo), se sigue con el siguiente sin duplicar.
 */
export async function subirPlano(cliente: SupabaseClient, d: { id: string; centroId: number; nombre: string; posicion: number; archivo: File }) {
  const reserva = await cliente.from('centros_planos').insert({ id: d.id, centro_id: d.centroId, nombre: d.nombre.trim() })
  if (reserva.error && !yaExiste(reserva.error)) throw new Error(reserva.error.message)
  const subida = await cliente.storage.from(DEPOSITO_PLANOS).upload(d.id, d.archivo, { contentType: d.archivo.type, upsert: false })
  if (subida.error && !yaExiste(subida.error as { message?: string; statusCode?: string })) throw new Error(subida.error.message)
  comprobar(await cliente.rpc('fn_plano_activar', { p_id: d.id, p_posicion: d.posicion }))
}

export const retirarPlano = (cliente: SupabaseClient, usuarioId: string, clave: string, id: string, motivo: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_plano_retirar', { p_clave: clave, p_id: id, p_motivo: motivo.trim() })
