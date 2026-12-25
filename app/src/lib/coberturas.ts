// Coberturas con sus parámetros (administración, 24/12/2026): Datos → Coberturas, la familia y las excepciones de cada modelo, la causa
// de una pieza cambiada y los viajes que pasan de los incluidos. Se leen directamente; se escriben SOLO con las funciones de la base
// (fn_cobertura_guardar y fn_modelo_familia_guardar, administración; fn_viaje_revisar, oficina y administración). Qué cubre cada una lo
// calcula SIEMPRE la base (fn_coberturas_calculo): aquí solo se enseña. Sin la migración 20261224130000 aplicada, las lecturas devuelven
// null y las pantallas siguen como antes. Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type Causa = 'DESGASTE' | 'CAIDA' | 'TRANSPORTE' | 'MAL_USO'
export type TransportePor = 'KING_OZONO' | 'AGENCIA' | 'CLIENTE'
export const TEXTO_CAUSA: Record<Causa, string> = { DESGASTE: 'Desgaste', CAIDA: 'Caída o golpe', TRANSPORTE: 'Rotura en el transporte', MAL_USO: 'Mal uso evidente' }
/** Ayuda que sale al elegir la causa, igual en todos los sitios donde se elige. Mal uso (administración, 24/12/2026): en la duda, se cubre. */
export const AYUDA_CAUSA: Partial<Record<Causa, string>> = { MAL_USO: 'Márcalo solo si es muy evidente y haz una foto. Si dudas, deja Desgaste.' }
export const TEXTO_TRANSPORTE: Record<TransportePor, string> = { KING_OZONO: 'King-Ozono', AGENCIA: 'La agencia', CLIENTE: 'El cliente' }
export const CAUSAS = Object.keys(TEXTO_CAUSA) as Causa[]
const enFrase = (c: Causa) => TEXTO_CAUSA[c].toLowerCase()
/** «caída o golpe, y rotura en el transporte» */
export const textoCausas = (c: Causa[]) => (c.length < 2 ? c.map(enFrase).join('') : `${c.slice(0, -1).map(enFrase).join(', ')} y ${enFrase(c[c.length - 1])}`)

export type FamiliaCubierta = { familia_id: number; modelo_familia_id: number | null }
export type Exclusion = { familia_id: number; causa: Causa }
export type Cobertura = {
  codigo: string; nombre: string; explicacion: string | null; activa: boolean; orden: number
  /** Viajes incluidos. null = sin límite. */
  viajes_ida: number | null; viajes_vuelta: number | null
  alcance: 'TODAS' | 'FAMILIAS'; cubre_mal_uso: boolean
  familias: FamiliaCubierta[]; exclusiones: Exclusion[]
  /** Cuántos planes la tienen, también los de baja. */
  planes: number
}

type ErrorPg = { code?: string; message?: string } | null
export const faltaEnLaBase = (e: ErrorPg) => !!e && (['42P01', 'PGRST205', 'PGRST202', '42883', '42703'].includes(e.code ?? '')
  || /does not exist|Could not find the (table|function)/i.test(e.message ?? ''))

export async function leerCoberturasDatos(cliente: SupabaseClient): Promise<Cobertura[] | null> {
  const { data, error } = await cliente.from('v_coberturas')
    .select('codigo, nombre, explicacion, activa, orden, viajes_ida, viajes_vuelta, alcance, cubre_mal_uso, planes, familias, exclusiones').order('orden').order('codigo')
  if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
  return (data ?? []) as Cobertura[]
}

/** Sin `codigo`, la crea (la clave la pone la base); con él, cambia solo lo que viene. */
export type CoberturaEntrada = Partial<Omit<Cobertura, 'planes'>>
export const guardarCobertura = (cliente: SupabaseClient, usuarioId: string, clave: string, cobertura: CoberturaEntrada) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_cobertura_guardar', { p_clave: clave, p_cobertura: cobertura })

/** «1 de ida y 1 de vuelta», «Sin límite», «Sin límite de ida y 1 de vuelta». */
export function textoViajes({ viajes_ida: i, viajes_vuelta: v }: Pick<Cobertura, 'viajes_ida' | 'viajes_vuelta'>): string {
  if (i == null && v == null) return 'Sin límite'
  return `${i ?? 'Sin límite'} de ida y ${v ?? 'sin límite'} de vuelta`
}

// ----------------------------------------------------------------------------- la ficha del modelo

export type CalculoPieza = { articulo_id: number; cobertura: string; regla: boolean; excepcion: boolean | null; cubre: boolean; causas_fuera: Causa[] }
/** Qué cubre cada cobertura en las piezas del modelo o, con `articulos`, en esas. null si la base aún no lo calcula. */
export async function leerCalculoModelo(cliente: SupabaseClient, modeloId: number, articulos?: number[]): Promise<CalculoPieza[] | null> {
  const { data, error } = await cliente.rpc('fn_modelo_coberturas', { p_modelo_id: modeloId, p_articulos: articulos ?? null })
  if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
  return Array.isArray(data) ? data as CalculoPieza[] : null
}

/** Familia del modelo. undefined si la base aún no la tiene. */
export async function leerFamiliaModelo(cliente: SupabaseClient, modeloId: number): Promise<number | null | undefined> {
  const { data, error } = await cliente.from('modelos_equipos').select('familia_id').eq('id', modeloId).limit(1)
  if (error) { if (faltaEnLaBase(error)) return undefined; throw new Error(error.message) }
  return ((data ?? [])[0] as { familia_id?: number | null } | undefined)?.familia_id ?? null
}
export const guardarFamiliaModelo = (cliente: SupabaseClient, usuarioId: string, clave: string, modeloId: number, familiaId: number | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_modelo_familia_guardar', { p_clave: clave, p_modelo_id: modeloId, p_familia_id: familiaId })

// ----------------------------------------------------------------------------- viajes que pasan de los incluidos

export type ViajeDeMas = {
  parada_id: number; trabajo_id: number; plan_id: string; accion: 'RECOGIDA' | 'ENTREGA' | 'MANTENIMIENTO_CENTRO'; fecha: string; trabajo_estado: string
  cobertura_nombre: string; idas: number; vueltas: number; idas_incluidas: number | null; vueltas_incluidas: number | null; ida_de_mas: boolean; vuelta_de_mas: boolean
}
const TEXTO_ACCION: Record<ViajeDeMas['accion'], string> = { RECOGIDA: 'Recogida', ENTREGA: 'Entrega', MANTENIMIENTO_CENTRO: 'Mantenimiento en el centro' }
export const textoAccionViaje = (v: ViajeDeMas) => TEXTO_ACCION[v.accion]
/** «2.º viaje de ida (incluye 1)» */
export const textoViajeDeMas = (v: ViajeDeMas) => [
  v.ida_de_mas && `${v.idas}.º viaje de ida (incluye ${v.idas_incluidas})`, v.vuelta_de_mas && `${v.vueltas}.º de vuelta (incluye ${v.vueltas_incluidas})`,
].filter(Boolean).join(' y ')

export async function leerViajesDeMas(cliente: SupabaseClient): Promise<ViajeDeMas[] | null> {
  const { data, error } = await cliente.from('v_viajes_trabajo')
    .select('parada_id, trabajo_id, plan_id, accion, fecha, trabajo_estado, cobertura_nombre, idas, vueltas, idas_incluidas, vueltas_incluidas, ida_de_mas, vuelta_de_mas')
    .eq('de_mas', true).is('revision', null).order('fecha', { ascending: false }).limit(200)
  if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
  return (data ?? []) as ViajeDeMas[]
}
export const revisarViaje = (cliente: SupabaseClient, usuarioId: string, clave: string, paradaId: number, revision: 'EN_PEDIDO' | 'NO_SE_COBRA', nota: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_viaje_revisar', { p_clave: clave, p_parada_id: paradaId, p_revision: revision, p_nota: nota })
