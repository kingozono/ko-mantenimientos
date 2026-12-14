// Envío de un justificante de la cola (#320), con la API de la cuenta comprobada (como las fotos):
//  1. Con firma: subida del PNG al depósito privado `firmas`, en `<trabajo_id>/<clave>.png`, sin sobrescribir.
//     «Ya existe» (409) es correcto: un intento anterior la subió; se pasa al registro.
//  2. Registro con `rpc('fn_justificante_registrar', …)`, idempotente por clave.
//     «Todavía no está registrada / subida» → se reintenta más tarde (como sin red).
// La recogida o entrega va antes en la cola (y el justificante espera a que se registre): repetir no
// duplica ni la operación, ni la firma, ni el justificante. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { Almacen } from './almacen'
import type { Anotacion } from './tipos'
import { yaSubida } from './fotos'

type Respuesta = { data: unknown; error: { message?: string; code?: string } | null; status?: number }

/** Ruta de la firma en el depósito: <trabajo_id>/<clave>.png (la que exige fn_firma_permitida). */
export function rutaFirma(trabajoId: unknown, clave: string): string | null {
  const id = typeof trabajoId === 'number' ? trabajoId : Number(trabajoId)
  return Number.isSafeInteger(id) && id > 0 ? `${id}/${clave}.png` : null
}

export async function enviarJustificante(
  cliente: SupabaseClient, almacen: Almacen | undefined, a: Anotacion, args: Record<string, unknown>, token: string,
): Promise<Respuesta> {
  const auth = { Authorization: `Bearer ${token}` }
  let ruta: string | null = null
  if (args.firmado === true) {
    const firma = await almacen?.leerFoto(a.clave)
    if (!firma) return { data: null, error: { message: 'La firma ya no está en el móvil' }, status: 400 }
    ruta = rutaFirma(args.trabajo_id, a.clave)
    if (!ruta) return { data: null, error: { message: 'Justificante sin trabajo válido' }, status: 400 }
    const subida = await cliente.storage.from('firmas').upload(ruta, new Blob([firma.datos], { type: 'image/png' }),
      { contentType: 'image/png', upsert: false, headers: auth })
    if (subida.error && !yaSubida(subida.error)) {
      const e = subida.error as { status?: number; statusCode?: string | number }
      const n = Number(e.statusCode ?? e.status)
      return { data: null, error: { message: subida.error.message }, status: Number.isFinite(n) && n > 0 ? n : 0 }
    }
  }
  const r = await cliente.rpc('fn_justificante_registrar', {
    p_clave: a.clave,
    p_operacion: args.operacion,
    p_filas: Array.isArray(args.filas) ? args.filas : [],
    p_cantidad: args.cantidad,
    p_ruta: ruta,
    p_motivo: ruta ? null : (args.motivo ?? null),
    // Lo que vio el cliente al firmar (revisión de 7efbf50): se manda tal cual se anotó, aunque la ficha cambie.
    ...(Array.isArray(args.vistos) ? { p_vistos: args.vistos } : {}),
    // #322: el texto exacto que aceptó el cliente (anotaciones anteriores no lo traen).
    ...(typeof args.texto === 'string' ? { p_texto: args.texto } : {}),
  }).setHeader('Authorization', auth.Authorization)
  if (r.error && /todav[ií]a no est[aá] (registrada|subida)/i.test(r.error.message)) {
    return { data: null, error: { message: 'Aún no consta en el servidor: se reintentará' }, status: 0 }
  }
  if (r.error) return { data: null, error: { message: r.error.message, code: r.error.code }, status: r.status }
  return { data: { estado: 'APLICADA', resultado: r.data, conflicto_id: null }, error: null, status: r.status }
}

/**
 * #381: la firma de un intercambio va al depósito ANTES de la operación, en la ruta de su justificante
 * (`<trabajo_id>/<firma_clave>.png`); el servidor solo registra el intercambio si ese fichero existe.
 * «Ya existe» es correcto (intento anterior). Si la firma ya no está en el móvil, se manda la ruta igualmente:
 * si el fichero no está en el servidor, se rechaza solo el intercambio (no se queda atascado).
 */
export async function subirFirmaPrevia(
  cliente: SupabaseClient, almacen: Almacen | undefined, args: Record<string, unknown>, token: string,
): Promise<{ ruta: string } | Respuesta> {
  const clave = typeof args.firma_clave === 'string' ? args.firma_clave : ''
  const ruta = rutaFirma(args.trabajo_id, clave)
  if (!ruta || !/^[0-9a-f-]{36}$/.test(clave)) return { data: null, error: { message: 'Firma del intercambio no válida' }, status: 400 }
  const firma = await almacen?.leerFoto(clave)
  if (!firma) return { ruta }
  const subida = await cliente.storage.from('firmas').upload(ruta, new Blob([firma.datos], { type: 'image/png' }),
    { contentType: 'image/png', upsert: false, headers: { Authorization: `Bearer ${token}` } })
  if (subida.error && !yaSubida(subida.error)) {
    const e = subida.error as { status?: number; statusCode?: string | number }
    const n = Number(e.statusCode ?? e.status)
    return { data: null, error: { message: subida.error.message }, status: Number.isFinite(n) && n > 0 ? n : 0 }
  }
  return { ruta }
}
