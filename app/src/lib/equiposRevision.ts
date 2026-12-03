// Bandeja «Equipos por revisar» (#152). La base de datos (#178) abre los casos:
//   · SIN_IDENTIDAD: equipo sin modelo o sin número de serie;
//   · DUPLICADO: dos equipos activos con el mismo modelo y número de serie;
//   · MOVIMIENTO: un equipo identificado en otro centro y movido allí (por confirmar o deshacer).
// Oficina los lee; solo administración decide, con `fn_equipo_revision_resolver` (motivo obligatorio,
// idempotente por clave). Unir conserva el historial: el origen pasa a baja con `sustituido_por`.
// Repositorio público: sin datos.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type TipoCaso = 'SIN_IDENTIDAD' | 'DUPLICADO' | 'MOVIMIENTO'
export type Decision = 'UNIR' | 'SE_MOVIO' | 'DESHACER_MOVIMIENTO' | 'SON_DISTINTOS'

type CentroCaso = { nombre: string | null; poblacion: string | null; clientes: { nombre: string } | null } | null
export type EquipoCaso = {
  id: number; modelo: string | null; numero_serie: string | null; activo: boolean; centro_id: number | null; centros: CentroCaso
}
export type Caso = {
  id: number
  tipo: TipoCaso
  equipo_id: number
  otro_equipo_id: number | null
  trabajo_id: number | null
  creado_en: string
  equipo: EquipoCaso | null
  otro: EquipoCaso | null
  anterior: CentroCaso
  nuevo: CentroCaso
}

export const TEXTO_TIPO: Record<TipoCaso, string> = {
  SIN_IDENTIDAD: 'Sin modelo o sin número de serie',
  DUPLICADO: 'Posible duplicado',
  MOVIMIENTO: 'Cambio de centro por confirmar',
}

const CENTRO = 'nombre, poblacion, clientes(nombre)'
const EQUIPO = `id, modelo, numero_serie, activo, centro_id, centros(${CENTRO})`

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

/** Casos pendientes, del más antiguo al más reciente. */
export async function leerCasos(cliente: SupabaseClient): Promise<Caso[]> {
  const filas = comprobar(await cliente.from('equipos_revision')
    .select(`id, tipo, equipo_id, otro_equipo_id, trabajo_id, creado_en, equipo:equipos!equipo_id(${EQUIPO}), `
      + `otro:equipos!otro_equipo_id(${EQUIPO}), anterior:centros!centro_anterior_id(${CENTRO}), `
      + `nuevo:centros!centro_nuevo_id(${CENTRO})`)
    .is('resuelto_en', null).order('creado_en').order('id'))
  return (filas ?? []) as unknown as Caso[]
}

/** Otros equipos activos del mismo centro: posibles destinos al unir un equipo sin identidad. */
export async function equiposDelCentro(cliente: SupabaseClient, centroId: number, excluir: number): Promise<EquipoCaso[]> {
  const filas = comprobar(await cliente.from('equipos').select(EQUIPO)
    .eq('centro_id', centroId).eq('activo', true).order('modelo').order('id')) as unknown as EquipoCaso[] | null
  return (filas ?? []).filter((e) => e.id !== excluir)
}

export const textoEquipo = (e: Pick<EquipoCaso, 'modelo' | 'numero_serie'> | null) =>
  e ? `${e.modelo ?? 'Sin modelo'} · ${e.numero_serie ? `nº ${e.numero_serie}` : 'sin nº de serie'}` : 'Equipo'
export const textoCentro = (c: CentroCaso) =>
  c ? [c.clientes?.nombre, [c.nombre, c.poblacion].filter(Boolean).join(', ')].filter(Boolean).join(' · ') : 'Almacén o sin centro'

export const resolver = (cliente: SupabaseClient, usuarioId: string, clave: string, caso: number, decision: Decision,
  motivo: string, destino?: number) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_equipo_revision_resolver', {
    p_clave: clave, p_caso_id: caso, p_decision: decision, p_motivo: motivo.trim(), p_equipo_destino_id: destino ?? null,
  })

export const detectarDuplicados = (cliente: SupabaseClient, usuarioId: string, clave: string) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_equipos_detectar_duplicados', { p_clave: clave })
