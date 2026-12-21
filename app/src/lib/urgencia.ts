// #540 · Urgencia de los trabajos: Urgente, Alta y Normal, con caducidad opcional. La marcan Oficina y Administración
// (decisión del 20/12/2026); el técnico la ve. Los niveles salen de la tabla `trabajo_urgencias` (R6): aquí no hay
// ninguna lista escrita a mano. Si la base de datos aún no tiene esta parte, todo devuelve «sin datos» y las pantallas
// salen como antes: la app se publica antes de que se aplique la migración.
import { useEffect, useMemo, useState } from 'react'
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

/** ¿El error es que la base de datos aún no tiene esta parte (tabla o columna sin crear: migración sin aplicar)?
 *  Solo eso se toma por «sin urgencia»; cualquier otro fallo (sin red, servidor) es un error de comunicación y se avisa
 *  (P1 del revisor sobre e1130e8: un técnico no puede creer que nada es urgente porque falló la consulta). */
export function faltaEnLaBase(e: { code?: string; message?: string } | null | undefined): boolean {
  if (!e) return false
  if (['PGRST205', 'PGRST204', '42P01', '42703'].includes(e.code ?? '')) return true
  return /could not find the table|(relation|column) \S+ does not exist/i.test(e.message ?? '')
}

/** Error de comunicación al leer la urgencia (no es que falte la migración). */
export class UrgenciaNoLeida extends Error {}

/** El catálogo de urgencias. `null` si la base de datos aún no lo tiene; si no se puede leer, lanza `UrgenciaNoLeida`. */
export async function leerNivelesUrgencia(cliente: SupabaseClient): Promise<NivelUrgencia[] | null> {
  const r = await cliente.from('trabajo_urgencias').select('codigo, nombre, orden, admite_caducidad').order('orden')
  if (r.error) { if (faltaEnLaBase(r.error)) return null; throw new UrgenciaNoLeida(r.error.message) }
  if (!Array.isArray(r.data) || r.data.length === 0) return null
  return r.data as NivelUrgencia[]
}

/** Ids por petición: la lista va en la dirección y no puede crecer sin fin (como en paneles.ts). */
const IDS_POR_PETICION = 150

/** La urgencia guardada de unos trabajos. `null` si la base de datos aún no la tiene; si no se puede leer, lanza
 *  `UrgenciaNoLeida` (un trozo que falla hace fallar el conjunto: no se enseña a medias). */
export async function leerUrgenciaDe(cliente: SupabaseClient, ids: number[]): Promise<Map<number, UrgenciaTrabajo> | null> {
  if (ids.length === 0) return new Map()
  const trozos: number[][] = []
  for (let i = 0; i < ids.length; i += IDS_POR_PETICION) trozos.push(ids.slice(i, i + IDS_POR_PETICION))
  const rs = await Promise.all(trozos.map((t) => cliente.from('trabajos').select('id, urgencia, urgencia_hasta').in('id', t)))
  const mal = rs.find((r) => r.error)
  if (mal?.error) { if (faltaEnLaBase(mal.error)) return null; throw new UrgenciaNoLeida(mal.error.message) }
  const filas = rs.flatMap((r) => (Array.isArray(r.data) ? r.data : [])) as ({ id: number } & Partial<UrgenciaTrabajo>)[]
  return new Map(filas.filter((f) => typeof f.urgencia === 'string')
    .map((f) => [Number(f.id), { urgencia: f.urgencia!, urgencia_hasta: f.urgencia_hasta ?? null }]))
}

/** Lo que una pantalla necesita para marcar: el catálogo, la urgencia vigente y la guardada de cada trabajo. */
export type MarcasUrgencia = { catalogo: NivelUrgencia[]; de: (id: number) => NivelUrgencia | null; guardada: (id: number) => UrgenciaTrabajo | null }
/** Marcas (null si no hay que marcar nada) y, si la lectura falló, el aviso que se enseña. */
export type UrgenciaPantalla = { marcas: MarcasUrgencia | null; aviso: string | null }

export const AVISO_URGENCIA_SIN_COMPROBAR = 'No se ha podido comprobar la urgencia de los trabajos: puede haber alguno urgente que no sale marcado.'
export const AVISO_URGENCIA_DESACTUALIZADA = 'No se ha podido comprobar la urgencia ahora: las marcas que ves pueden estar desactualizadas.'

/** undefined: aún no se sabe; null: la base de datos no tiene esta parte. */
type Leido = { catalogo: NivelUrgencia[] | null | undefined; mapa: Map<number, UrgenciaTrabajo> | null | undefined; fallo: boolean }

/** Urgencia vigente de unos trabajos, para las pantallas (Trabajos, Ruta del día, Taller, ficha). `recarga`: lo que la
 *  pantalla acaba de leer (p. ej. la ruta): cada lectura nueva vuelve a pedir el catálogo y la urgencia, aunque los
 *  trabajos sean los mismos (P1 de Codex en #544; P1 del revisor: «Actualizar» recupera también el catálogo).
 *  - Base sin la migración: sin marcas y sin aviso, como antes.
 *  - Fallo de comunicación sin nada leído: sin marcas y con aviso.
 *  - Fallo de una relectura con urgencias ya leídas: se conservan las marcas y se avisa de que pueden estar desactualizadas. */
export function useUrgenciaDe(cliente: SupabaseClient, ids: number[], recarga?: unknown): UrgenciaPantalla {
  const clave = [...new Set(ids)].sort((a, b) => a - b).join(',')
  const [leido, setLeido] = useState<Leido>({ catalogo: undefined, mapa: undefined, fallo: false })
  useEffect(() => {
    // Sin trabajos no se pide nada (ni hay nada que marcar): así lo conservado es siempre de una lectura con trabajos.
    if (!clave) return
    let vivo = true
    const lista = clave.split(',').map(Number)
    Promise.allSettled([leerNivelesUrgencia(cliente), leerUrgenciaDe(cliente, lista)]).then(([c, m]) => {
      // Una lectura antigua (de antes de otro «Actualizar» o de otros trabajos) no pisa a la nueva.
      if (!vivo) return
      setLeido((antes) => ({
        catalogo: c.status === 'fulfilled' ? c.value : antes.catalogo,
        mapa: m.status === 'fulfilled' ? m.value : antes.mapa,
        fallo: c.status === 'rejected' || m.status === 'rejected',
      }))
    })
    return () => { vivo = false }
  }, [cliente, clave, recarga])
  const { catalogo, mapa, fallo } = leido
  const marcas = useMemo<MarcasUrgencia | null>(() => {
    if (!catalogo || !mapa) return null
    const hoy = hoyMadrid()
    return { catalogo, guardada: (id) => mapa.get(id) ?? null, de: (id) => { const u = mapa.get(id); return u ? urgenciaVigente(u, catalogo, hoy) : null } }
  }, [catalogo, mapa])
  // Sin trabajos que marcar, o con la base sin esta parte (catálogo null), no hay nada de qué avisar.
  const aviso = fallo && clave && catalogo !== null && mapa !== null ? (marcas ? AVISO_URGENCIA_DESACTUALIZADA : AVISO_URGENCIA_SIN_COMPROBAR) : null
  return { marcas, aviso }
}

/** Marca la urgencia de un trabajo abierto (Oficina y Administración). Deja evento en la base de datos. */
export const marcarUrgencia = (cliente: SupabaseClient, usuarioId: string, clave: string, trabajoId: number, urgencia: string, hasta: string | null) =>
  rpcComoUsuario(cliente, usuarioId, 'fn_trabajo_urgencia', { p_clave: clave, p_trabajo_id: trabajoId, p_urgencia: urgencia, p_hasta: hasta })
