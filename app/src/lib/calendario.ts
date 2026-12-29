// Calendario laboral (29/12/2026): los días que no se trabaja, de toda la empresa o de una persona. De una persona no hay motivo, a propósito.
// Se lee directamente; se escribe SOLO con fn_calendario_anadir y fn_calendario_quitar (administración). La app avisa: no bloquea ni mueve fechas.
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'
import { faltaEnLaBase } from './coberturas'
import { sumarDias } from './fechas'

export type DiaNoLaborable = { id: number; persona: string | null; desde: string; hasta: string; nombre: string | null }

/** Los días vigentes que tocan ese tramo de fechas. `null`: la base aún no tiene el calendario. */
export async function leerCalendario(cliente: SupabaseClient, desde: string, hasta: string): Promise<DiaNoLaborable[] | null> {
  const { data, error } = await cliente.from('dias_no_laborables').select('id, persona, desde, hasta, nombre')
    .is('quitado_en', null).lte('desde', hasta).gte('hasta', desde).order('desde').order('id')
  if (error) { if (faltaEnLaBase(error)) return null; throw new Error(error.message) }
  return (data ?? []) as DiaNoLaborable[]
}

export const anadirDias = (cliente: SupabaseClient, usuarioId: string, clave: string, dias: Omit<DiaNoLaborable, 'id'>[]) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_calendario_anadir', { p_clave: clave, p_dias: dias })
export const quitarDias = (cliente: SupabaseClient, usuarioId: string, clave: string, id: number) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_calendario_quitar', { p_clave: clave, p_id: id })

/** 0 = lunes … 6 = domingo. */
export function diaSemana(fecha: string): number {
  const [a, m, d] = fecha.split('-').map(Number)
  return (new Date(Date.UTC(a, m - 1, d)).getUTCDay() + 6) % 7
}

export type NoSeTrabaja = { tipo: 'finde' | 'empresa' | 'persona'; texto: string }

/** Por qué no se trabaja ese día, o null si se trabaja. Con `persona` null, solo lo de toda la empresa. */
export function noSeTrabaja(dias: readonly DiaNoLaborable[], persona: string | null, fecha: string): NoSeTrabaja | null {
  const toca = (d: DiaNoLaborable) => d.desde <= fecha && fecha <= d.hasta
  const empresa = dias.find((d) => d.persona === null && toca(d))
  if (empresa) return { tipo: 'empresa', texto: empresa.nombre ?? 'Cierre' }
  const s = diaSemana(fecha)
  if (s >= 5) return { tipo: 'finde', texto: s === 5 ? 'sábado' : 'domingo' }
  return persona !== null && dias.some((d) => d.persona === persona && toca(d)) ? { tipo: 'persona', texto: 'No trabaja' } : null
}

/** El primer día que se trabaja a partir de `desde` (incluido). null si no lo hay en un año. */
export function siguienteLaborable(dias: readonly DiaNoLaborable[], persona: string | null, desde: string): string | null {
  for (let i = 0, f = desde; i <= 366; i++, f = sumarDias(f, 1)) if (!noSeTrabaja(dias, persona, f)) return f
  return null
}

const SEMANA = ['lunes', 'martes', 'miércoles', 'jueves', 'viernes', 'sábado', 'domingo']
/** «jueves 07/01/2027». */
export const fechaConDia = (f: string) => `${SEMANA[diaSemana(f)]} ${f.slice(8)}/${f.slice(5, 7)}/${f.slice(0, 4)}`

/** Las semanas de un mes, de lunes a domingo; `null` en los huecos. */
export function semanasDelMes(anio: number, mes: number): (string | null)[][] {
  const mm = String(mes).padStart(2, '0')
  const n = new Date(Date.UTC(anio, mes, 0)).getUTCDate()
  const celdas: (string | null)[] = [...Array<null>(diaSemana(`${anio}-${mm}-01`)).fill(null), ...Array.from({ length: n }, (_, i) => `${anio}-${mm}-${String(i + 1).padStart(2, '0')}`)]
  while (celdas.length % 7) celdas.push(null)
  return Array.from({ length: celdas.length / 7 }, (_, i) => celdas.slice(i * 7, i * 7 + 7))
}
