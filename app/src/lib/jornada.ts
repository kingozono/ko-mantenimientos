// Registro de jornada (#541). Se lee directamente; se escribe SOLO con las funciones de la base de datos:
//   · fn_fichar                       la persona de la sesión ficha (hora del servidor)
//   · fn_fichaje_pedir_correccion     cada uno, de lo suyo
//   · fn_fichaje_decidir_correccion   Administración
//   · fn_fichaje_ajustes_guardar / fn_fichaje_persona_guardar   Administración: puesta en marcha y quién ficha
// Fichar va SIEMPRE en línea, nunca a la cola: la hora la pone el servidor en el momento de pulsar.
// Sin la migración aplicada, las lecturas devuelven null y las pantallas dicen «Próximamente».
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type TipoFichaje = 'ENTRADA' | 'PAUSA' | 'FIN_PAUSA' | 'SALIDA'
export const TEXTO_FICHAJE: Record<TipoFichaje, string> = { ENTRADA: 'Entrada', PAUSA: 'Pausa', FIN_PAUSA: 'Fin de pausa', SALIDA: 'Salida' }

export type Ajustes = { activo: boolean; guardar_ubicacion: boolean }
export type Fichaje = { id: number; usuario_id: string; tipo: TipoFichaje; hora: string; fecha: string; origen: 'APP' | 'CORRECCION'; corregido: boolean }
export type Correccion = {
  id: number; usuario_id: string; accion: 'NUEVO' | 'CAMBIAR' | 'ANULAR'; fichaje_id: number | null; tipo: TipoFichaje | null
  hora_propuesta: string | null; motivo: string; estado: 'PENDIENTE' | 'APROBADA' | 'RECHAZADA'; pedida_en: string; respuesta: string | null
}
export type Persona = { usuario_id: string; ficha: boolean; inicio_jornada: 'NAVE' | 'PRIMER_CLIENTE' | 'SIN_DEFINIR' }
export const TEXTO_INICIO: Record<Persona['inicio_jornada'], string> = {
  NAVE: 'En la nave', PRIMER_CLIENTE: 'Yendo al primer cliente', SIN_DEFINIR: 'Sin definir',
}

const faltaTabla = (e: { code?: string; message?: string } | null) =>
  !!e && (e.code === '42P01' || e.code === 'PGRST205' || /does not exist|Could not find the table/i.test(e.message ?? ''))

/** null: la base aún no tiene el registro de jornada (se ve «Próximamente»). */
export async function leerAjustes(cliente: SupabaseClient): Promise<Ajustes | null> {
  const { data, error } = await cliente.from('fichaje_ajustes').select('activo, guardar_ubicacion').limit(1)
  if (error) { if (faltaTabla(error)) return null; throw new Error(error.message) }
  return ((data ?? [])[0] as Ajustes | undefined) ?? { activo: false, guardar_ubicacion: false }
}

export async function leerPersona(cliente: SupabaseClient, usuarioId: string): Promise<Persona | null> {
  const { data, error } = await cliente.from('fichaje_personas').select('usuario_id, ficha, inicio_jornada').eq('usuario_id', usuarioId).limit(1)
  if (error) throw new Error(error.message)
  return ((data ?? [])[0] as Persona | undefined) ?? null
}

export async function leerPersonas(cliente: SupabaseClient): Promise<Persona[]> {
  const { data, error } = await cliente.from('fichaje_personas').select('usuario_id, ficha, inicio_jornada')
  if (error) throw new Error(error.message)
  return (data ?? []) as Persona[]
}

/** Fichajes que valen entre dos días (incluidos), por hora. RLS: cada uno ve lo suyo; Administración, todo. */
export async function leerFichajes(cliente: SupabaseClient, desde: string, hasta: string, usuarioId?: string): Promise<Fichaje[]> {
  let q = cliente.from('v_fichajes_vigentes').select('id, usuario_id, tipo, hora, fecha, origen, corregido').gte('fecha', desde).lte('fecha', hasta)
  if (usuarioId) q = q.eq('usuario_id', usuarioId)
  const { data, error } = await q.order('hora')
  if (error) throw new Error(error.message)
  return (data ?? []) as Fichaje[]
}

export async function leerCorrecciones(cliente: SupabaseClient, filtro: { usuarioId?: string; pendientes?: boolean }): Promise<Correccion[]> {
  let q = cliente.from('fichaje_correcciones').select('id, usuario_id, accion, fichaje_id, tipo, hora_propuesta, motivo, estado, pedida_en, respuesta')
  if (filtro.usuarioId) q = q.eq('usuario_id', filtro.usuarioId)
  if (filtro.pendientes) q = q.eq('estado', 'PENDIENTE')
  const { data, error } = await q.order('pedida_en', { ascending: false }).limit(100)
  if (error) throw new Error(error.message)
  return (data ?? []) as Correccion[]
}

export const fichar = (cliente: SupabaseClient, usuarioId: string, clave: string, tipo: TipoFichaje,
  punto: { latitud: number; longitud: number; precision: number } | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_fichar', {
    p_clave: clave, p_tipo: tipo, p_latitud: punto?.latitud ?? null, p_longitud: punto?.longitud ?? null,
    p_precision: punto ? Math.round(punto.precision) : null, p_origen: 'MOVIL',
  })

export const pedirCorreccion = (cliente: SupabaseClient, usuarioId: string, clave: string,
  c: { accion: Correccion['accion']; fichajeId: number | null; tipo: TipoFichaje | null; hora: string | null; motivo: string }) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_fichaje_pedir_correccion', {
    p_clave: clave, p_accion: c.accion, p_fichaje_id: c.fichajeId, p_tipo: c.tipo, p_hora: c.hora, p_motivo: c.motivo,
  })

export const decidirCorreccion = (cliente: SupabaseClient, usuarioId: string, clave: string, id: number, aprobar: boolean, respuesta: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_fichaje_decidir_correccion', { p_clave: clave, p_correccion_id: id, p_aprobar: aprobar, p_respuesta: respuesta })

export const guardarAjustes = (cliente: SupabaseClient, usuarioId: string, clave: string, a: Ajustes) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_fichaje_ajustes_guardar', { p_clave: clave, p_activo: a.activo, p_guardar_ubicacion: a.guardar_ubicacion })

export const guardarPersona = (cliente: SupabaseClient, usuarioId: string, clave: string, p: Persona) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_fichaje_persona_guardar',
    { p_clave: clave, p_usuario_id: p.usuario_id, p_ficha: p.ficha, p_inicio_jornada: p.inicio_jornada })

// ----------------------------------------------------------------------------- cálculo del día

export type Situacion = 'sin_empezar' | 'trabajando' | 'en_pausa' | 'terminada'

/** Situación y minutos trabajados de un día a partir de sus fichajes (en orden). Lo que no cuadra se señala, no se
 *  corrige: una entrada sin salida cuenta hasta `ahora` si el día es hoy, y si no, el día queda «incompleto». */
export function resumenDia(fichajes: Pick<Fichaje, 'tipo' | 'hora'>[], ahora: Date | null = null) {
  let situacion: Situacion = 'sin_empezar'
  let minutos = 0
  let desde: number | null = null
  let raro = false
  for (const f of fichajes) {
    const t = new Date(f.hora).getTime()
    if (f.tipo === 'ENTRADA') { if (situacion === 'trabajando' || situacion === 'en_pausa') raro = true; desde = t; situacion = 'trabajando' }
    else if (f.tipo === 'PAUSA') { if (situacion !== 'trabajando' || desde == null) raro = true; else minutos += (t - desde) / 60000; desde = null; situacion = 'en_pausa' }
    else if (f.tipo === 'FIN_PAUSA') { if (situacion !== 'en_pausa') raro = true; desde = t; situacion = 'trabajando' }
    else { if (situacion === 'trabajando' && desde != null) minutos += (t - desde) / 60000; else if (situacion !== 'en_pausa') raro = true; desde = null; situacion = 'terminada' }
  }
  if (situacion === 'trabajando' && desde != null && ahora) minutos += Math.max(0, (ahora.getTime() - desde) / 60000)
  const incompleto = raro || (!ahora && (situacion === 'trabajando' || situacion === 'en_pausa'))
  return { situacion, minutos: Math.round(minutos), incompleto }
}

/** Qué botones tocan según la situación (nunca se impide fichar: los demás quedan en «Otro fichaje»). */
export function siguientes(s: Situacion): TipoFichaje[] {
  if (s === 'trabajando') return ['PAUSA', 'SALIDA']
  if (s === 'en_pausa') return ['FIN_PAUSA', 'SALIDA']
  return ['ENTRADA']
}

export const horas = (min: number) => `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, '0')} min`
export const horaMadrid = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit', timeZone: 'Europe/Madrid' })
export const hoyMadrid = () => new Date().toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
export const diasAtras = (n: number) => new Date(Date.now() - n * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' })
