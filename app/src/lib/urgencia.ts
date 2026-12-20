// #540 · Urgencia de los trabajos: Urgente, Alta y Normal, con caducidad opcional. La marcan Oficina y Administración
// (decisión del 20/12/2026); el técnico la ve. Los niveles salen de la tabla `trabajo_urgencias` (R6): aquí no hay
// ninguna lista escrita a mano. Si la base de datos aún no tiene esta parte, todo devuelve «sin datos» y las pantallas
// salen como antes: la app se publica antes de que se aplique la migración.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { rpcComoUsuario } from './cola/envio'

export type NivelUrgencia = { codigo: string; nombre: string; orden: number; admite_caducidad: boolean }
export type UrgenciaTrabajo = { urgencia: string; urgencia_hasta: string | null }

/** Hoy en Madrid, como AAAA-MM-DD: la caducidad se cuenta en días de aquí, como en la base de datos. */
export function hoyMadrid(ahora: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid', year: 'numeric', month: '2-digit', day: '2-digit' }).format(ahora)
}

/** La urgencia que vale hoy: con la fecha de caducidad pasada, la de menos peso del catálogo (Normal). */
export function urgenciaVigente(u: UrgenciaTrabajo, catalogo: NivelUrgencia[], hoy: string = hoyMadrid()): NivelUrgencia | null {
  const normal = nivelNormal(catalogo)
  if (u.urgencia_hasta && u.urgencia_hasta < hoy) return normal
  return catalogo.find((n) => n.codigo === u.urgencia) ?? normal
}

/** El nivel por defecto: el último del orden (el que no admite caducidad). */
export function nivelNormal(catalogo: NivelUrgencia[]): NivelUrgencia | null {
  return [...catalogo].sort((a, b) => b.orden - a.orden)[0] ?? null
}

/** ¿Se destaca? Solo lo que no es el nivel por defecto: Normal no lleva marca, para no llenar la pantalla de color. */
export const seDestaca = (n: NivelUrgencia | null, catalogo: NivelUrgencia[]) => !!n && n.codigo !== nivelNormal(catalogo)?.codigo

/** Tono visual por posición en el catálogo (1.º: rojo, 2.º: ámbar). Así un nivel nuevo no obliga a tocar el código. */
export function tonoUrgencia(n: NivelUrgencia | null): 'urgente' | 'alta' | null {
  if (!n) return null
  return n.orden === 1 ? 'urgente' : n.admite_caducidad ? 'alta' : null
}

/** Compara dos trabajos por urgencia (la más urgente primero); sin urgencia leída, al final de los urgentes. */
export function compararUrgencia(a: NivelUrgencia | null | undefined, b: NivelUrgencia | null | undefined): number {
  return (a?.orden ?? 99) - (b?.orden ?? 99)
}

/** El catálogo de urgencias. `null` si la base de datos aún no lo tiene o no se puede leer. */
export async function leerNivelesUrgencia(cliente: SupabaseClient): Promise<NivelUrgencia[] | null> {
  const r = await cliente.from('trabajo_urgencias').select('codigo, nombre, orden, admite_caducidad').order('orden')
  if (r.error || !Array.isArray(r.data) || r.data.length === 0) return null
  return r.data as NivelUrgencia[]
}

export function useNivelesUrgencia(cliente: SupabaseClient): NivelUrgencia[] | null {
  const [n, setN] = useState<NivelUrgencia[] | null>(null)
  useEffect(() => {
    let vivo = true
    leerNivelesUrgencia(cliente).then((x) => { if (vivo) setN(x) }).catch(() => undefined)
    return () => { vivo = false }
  }, [cliente])
  return n
}

/** La urgencia guardada de unos trabajos. `null` si la base de datos aún no la tiene o no se puede leer. */
export async function leerUrgenciaDe(cliente: SupabaseClient, ids: number[]): Promise<Map<number, UrgenciaTrabajo> | null> {
  if (ids.length === 0) return new Map()
  const r = await cliente.from('trabajos').select('id, urgencia, urgencia_hasta').in('id', ids)
  if (r.error || !Array.isArray(r.data)) return null
  return new Map((r.data as ({ id: number } & Partial<UrgenciaTrabajo>)[])
    .filter((f) => typeof f.urgencia === 'string')
    .map((f) => [Number(f.id), { urgencia: f.urgencia!, urgencia_hasta: f.urgencia_hasta ?? null }]))
}

/** Urgencia vigente de unos trabajos, para pantallas que ya tienen sus ids (Ruta del día, Taller). `recarga`: lo que la
 *  pantalla acaba de leer (p. ej. la ruta): cada lectura nueva vuelve a pedir la urgencia, aunque los trabajos sean los
 *  mismos (P1 de Codex en #544: si Oficina cambia la urgencia, «Actualizar» la trae). */
export function useUrgenciaDe(cliente: SupabaseClient, ids: number[], recarga?: unknown): { catalogo: NivelUrgencia[]; de: (id: number) => NivelUrgencia | null } | null {
  const catalogo = useNivelesUrgencia(cliente)
  const clave = [...new Set(ids)].sort((a, b) => a - b).join(',')
  const [mapa, setMapa] = useState<Map<number, UrgenciaTrabajo> | null>(null)
  useEffect(() => {
    let vivo = true
    const lista = clave ? clave.split(',').map(Number) : []
    leerUrgenciaDe(cliente, lista).then((m) => { if (vivo) setMapa(m) }).catch(() => undefined)
    return () => { vivo = false }
  }, [cliente, clave, recarga])
  if (!catalogo || !mapa) return null
  const hoy = hoyMadrid()
  return { catalogo, de: (id) => { const u = mapa.get(id); return u ? urgenciaVigente(u, catalogo, hoy) : null } }
}

/** Marca la urgencia de un trabajo abierto (Oficina y Administración). Deja evento en la base de datos. */
export const marcarUrgencia = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number, urgencia: string, hasta: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_urgencia', { p_clave: clave, p_trabajo_id: trabajoId, p_urgencia: urgencia, p_hasta: hasta })
