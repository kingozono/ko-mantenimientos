// Centros a revisar (#40): lista para la oficina, de solo lectura, sobre la vista v_centros_revisar
// (centros activos con la dirección o la zona por revisar). Los motivos y los planes de cada centro
// los da la vista; aquí solo se leen, se ordenan y se filtran.
import type { SupabaseClient } from '@supabase/supabase-js'
import { todas } from './vencimientos'

export type CentroRevisar = {
  centro_id: number
  codigo_erp: string
  numero: string
  cliente: string
  centro: string | null
  direccion: string | null
  codigo_postal: string | null
  poblacion: string | null
  estado_direccion: string
  zona_codigo: string | null
  zona_estado: string | null
  motivos: string[] | null
  planes: string[] | null
}

/** Motivos de la vista, en el orden en que se muestran, con su texto. */
export const TEXTO_MOTIVO: Record<string, string> = {
  'DIRECCION POR CONFIRMAR': 'Dirección por confirmar',
  'DIRECCION REVISAR': 'Dirección a revisar',
  'SIN DIRECCION': 'Sin dirección',
  'ZONA A REVISAR': 'Zona a revisar',
  'SIN ZONA': 'Sin zona',
}

export const TEXTO_ESTADO_DIRECCION: Record<string, string> = {
  CONFIRMADA: 'Confirmada', 'POR CONFIRMAR': 'Por confirmar', REVISAR: 'A revisar', 'SIN DIRECCION': 'Sin dirección',
}

export const TEXTO_ESTADO_ZONA: Record<string, string> = {
  CONFIRMADA: 'Confirmada', PROPUESTA: 'Propuesta', REVISAR: 'A revisar',
}

export const textoMotivo = (m: string) => TEXTO_MOTIVO[m] ?? m

export async function cargarCentrosRevisar(cliente: SupabaseClient): Promise<CentroRevisar[]> {
  const filas = await todas<CentroRevisar>(cliente, 'v_centros_revisar',
    'centro_id, codigo_erp, numero, cliente, centro, direccion, codigo_postal, poblacion, estado_direccion, ' +
    'zona_codigo, zona_estado, motivos, planes', 'centro_id')
  return filas.sort((a, b) => a.cliente.localeCompare(b.cliente, 'es') || a.numero.localeCompare(b.numero, 'es', { numeric: true }))
}

/** Motivos presentes, en el orden de TEXTO_MOTIVO (los desconocidos, al final). */
export function motivosPresentes(filas: CentroRevisar[]): string[] {
  const hay = new Set(filas.flatMap((f) => f.motivos ?? []))
  const orden = Object.keys(TEXTO_MOTIVO)
  return [...hay].sort((a, b) => (orden.indexOf(a) + 1 || 99) - (orden.indexOf(b) + 1 || 99) || a.localeCompare(b))
}

export function filtrarPorMotivo(filas: CentroRevisar[], motivo: string): CentroRevisar[] {
  return motivo ? filas.filter((f) => (f.motivos ?? []).includes(motivo)) : filas
}
