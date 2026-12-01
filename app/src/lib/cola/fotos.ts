// Envío de una foto de la cola (#41), con la API de la cuenta de trabajo (#103):
//  1. Subida al depósito privado `fotos`, en `tabla/registro_id/<clave>.<ext>`, sin sobrescribir.
//     «Ya existe» (409) es correcto: un intento anterior la subió; se pasa al registro.
//  2. Registro con `rpc('fn_foto_registrar', { p_clave, p_ruta })`, idempotente por clave.
//     «La foto todavía no está subida» → se reintenta más tarde (como sin red).
// Todo con la MISMA clave en cada reintento: repetir no duplica ni la foto ni su registro.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Almacen } from './almacen'
import type { Anotacion, TablaFoto } from './tipos'

type Respuesta = { data: unknown; error: { message?: string; code?: string } | null; status?: number }

export const TABLAS_FOTO: readonly TablaFoto[] = ['trabajo_equipos', 'servicios', 'paradas', 'equipos']
export const EXTENSION: Record<string, string> = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }

/** Ruta en el depósito: tabla/registro_id/<clave>.<ext> (la que exige fn_foto_permitida). */
export function rutaFoto(tabla: string, registroId: unknown, clave: string, tipo: string): string | null {
  const ext = EXTENSION[tipo]
  const id = typeof registroId === 'number' ? registroId : Number(registroId)
  if (!TABLAS_FOTO.includes(tabla as TablaFoto) || !ext || !Number.isSafeInteger(id) || id <= 0) return null
  return `${tabla}/${id}/${clave}.${ext}`
}

/** «Ya existe» al subir: la foto ya está en el depósito (un intento anterior llegó). */
export function yaSubida(error: unknown): boolean {
  const e = error as { status?: number; statusCode?: string | number; message?: string; error?: string } | null
  if (!e) return false
  return e.status === 409 || String(e.statusCode) === '409' || /already exists|duplicate/i.test(`${e.message ?? ''} ${e.error ?? ''}`)
}

function estadoDeSubida(error: unknown): number {
  const e = error as { status?: number; statusCode?: string | number } | null
  const n = Number(e?.statusCode ?? e?.status)
  return Number.isFinite(n) && n > 0 ? n : 0          // sin estado: no llegó (sin red)
}

export async function enviarFoto(
  cliente: SupabaseClient, almacen: Almacen | undefined, a: Anotacion, args: Record<string, unknown>, token: string,
): Promise<Respuesta> {
  const foto = await almacen?.leerFoto(a.clave)
  if (!foto) return { data: null, error: { message: 'La foto ya no está en el móvil' }, status: 400 }
  const ruta = rutaFoto(String(args.tabla), args.registro_id, a.clave, foto.tipo)
  if (!ruta) return { data: null, error: { message: 'Foto sin registro válido' }, status: 400 }

  const auth = { Authorization: `Bearer ${token}` }
  const subida = await cliente.storage.from('fotos').upload(ruta, new Blob([foto.datos], { type: foto.tipo }),
    { contentType: foto.tipo, upsert: false, headers: auth })
  if (subida.error && !yaSubida(subida.error)) {
    return { data: null, error: { message: subida.error.message }, status: estadoDeSubida(subida.error) }
  }

  const r = await cliente.rpc('fn_foto_registrar', { p_clave: a.clave, p_ruta: ruta }).setHeader('Authorization', auth.Authorization)
  if (r.error && /todav[ií]a no est[aá] subida/i.test(r.error.message)) {
    return { data: null, error: { message: 'La foto aún no consta como subida: se reintentará' }, status: 0 }
  }
  if (r.error) return { data: null, error: { message: r.error.message, code: r.error.code }, status: r.status }
  return { data: { estado: 'APLICADA', resultado: r.data, conflicto_id: null }, error: null, status: r.status }
}
