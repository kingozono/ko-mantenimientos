// «Mis trabajos» (técnico, pestaña «Trabajos» de la barra del móvil): sus trabajos abiertos de TODOS los tipos (maqueta MovilTrabajos,
// 20/12/2026), tengan o no parada geográfica o equipos en el taller (P1-3 sobre #508), con sus equipos y lo que le toca hacer en cada uno.
// Solo lee; nada se marca aquí: los equipos se terminan en el Taller, se recogen o se revisan desde la parada de la Ruta, se entregan en
// su pantalla de entrega, y los tipos sin equipos (INC, DIA, REM, FAB, ALQ, INT) se cierran en `trabajos/:id/cerrar`. [C-MÓVIL]
import type { SupabaseClient } from '@supabase/supabase-js'
import { seCierraEnMovil, type TrabajoACerrar } from './cerrarTipoNuevo'
import { POR_HACER, nombreFila } from './taller'
import type { Situacion } from './recogida'
import { todas } from './vencimientos'

type Fila = { id: number; tipo: string; estado: string; plan_id: string | null; centro_id: number | null; tecnico_id: string | null }

export type EquipoDeTrabajo = { id: number; nombre: string; situacion: Situacion; cantidad: number }

export type TrabajoTecnico = TrabajoACerrar & {
  /** Equipos del trabajo (sin los anulados). Vacío si no tiene; `equiposError` si no se han podido leer. */
  equipos: EquipoDeTrabajo[]
  equiposError?: boolean
}

/** Qué le toca al técnico con este trabajo, y dónde se hace. Una sola acción principal por tarjeta (regla 11.7). */
export type Siguiente =
  | { tipo: 'cerrar' }                                   // INC, DIA, REM, FAB, ALQ, INT: formulario de cierre
  | { tipo: 'taller'; cuantos: number }                  // equipos recogidos, en el taller o a medias: se terminan en el Taller
  | { tipo: 'entregar'; cuantos: number }                // equipos terminados por entregar
  | { tipo: 'ruta'; cuantos: number }                    // equipos en el cliente: se recogen o se revisan desde la parada
  | { tipo: 'nada' }                                     // nada que hacer desde el móvil todavía
  | { tipo: 'desconocido' }                              // no se han podido leer los equipos: no se adivina

const unidades = (t: TrabajoTecnico, s: Situacion[]) => t.equipos.filter((e) => s.includes(e.situacion)).reduce((n, e) => n + e.cantidad, 0)

export function siguientePaso(t: TrabajoTecnico): Siguiente {
  if (seCierraEnMovil(t.tipo)) return { tipo: 'cerrar' }
  if (t.equiposError) return { tipo: 'desconocido' }
  const taller = unidades(t, POR_HACER)
  if (taller > 0) return { tipo: 'taller', cuantos: taller }
  const entregar = unidades(t, ['TERMINADO'])
  if (entregar > 0) return { tipo: 'entregar', cuantos: entregar }
  const cliente = unidades(t, ['EN_CLIENTE'])
  if (cliente > 0) return { tipo: 'ruta', cuantos: cliente }
  return { tipo: 'nada' }
}

/** «3 de 7»: unidades terminadas (o ya entregadas) frente al total de equipos del trabajo. null sin equipos. */
export function avance(t: TrabajoTecnico): { hechos: number; total: number } | null {
  const total = t.equipos.reduce((n, e) => n + e.cantidad, 0)
  return total > 0 ? { hechos: unidades(t, ['TERMINADO', 'ENTREGADO']), total } : null
}

type FilaEquipoBD = { id: number; trabajo_id: number; equipo_id: number | null; cantidad: number; situacion: Situacion; anulado: boolean
  equipos: { modelo: string | null; numero_serie: string | null } | null }

export async function cargarMisTrabajos(cliente: SupabaseClient, usuarioId: string): Promise<TrabajoTecnico[]> {
  const filas = (await todas<Fila>(cliente, 'trabajos', 'id, tipo, estado, plan_id, centro_id, tecnico_id', 'id'))
    // P1-1 del dictamen del 20/12: también los SIN técnico (la base deja que cualquier técnico los consulte y termine); nunca los de
    // otro técnico. Primero los suyos.
    .filter((t) => t.estado === 'ABIERTO' && (t.tecnico_id === usuarioId || t.tecnico_id == null))
    .sort((a, b) => Number(a.tecnico_id == null) - Number(b.tecnico_id == null) || a.id - b.id)
  const centros = [...new Set(filas.map((t) => t.centro_id).filter((x): x is number => x != null))]
  const nombres = new Map<number, { centro: string; cliente: string }>()
  if (centros.length > 0) {
    try {
      const r = await cliente.from('centros').select('id, nombre, clientes(nombre)').in('id', centros)
      for (const c of (r.data ?? []) as unknown as { id: number; nombre: string | null; clientes: { nombre: string | null } | null }[]) {
        nombres.set(c.id, { centro: c.nombre ?? '', cliente: c.clientes?.nombre ?? '' })
      }
    } catch { /* sin nombres: los trabajos se ven igual */ }
  }
  // Los equipos de estos trabajos (por RLS, el técnico solo ve los de sus trabajos o de los sin asignar). Si no se pueden leer, la
  // lista se ve igual y cada tarjeta con equipos lo dice: nunca se pinta «sin equipos» por un fallo.
  const ids = new Set(filas.filter((t) => !seCierraEnMovil(t.tipo)).map((t) => Number(t.id)))
  let porTrabajo: Map<number, EquipoDeTrabajo[]> | null = new Map()
  if (ids.size > 0) {
    try {
      const eqs = await todas<FilaEquipoBD>(cliente, 'trabajo_equipos',
        'id, trabajo_id, equipo_id, cantidad, situacion, anulado, equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie)', 'id')
      for (const f of eqs) {
        if (f.anulado || !ids.has(Number(f.trabajo_id))) continue
        const l = porTrabajo.get(Number(f.trabajo_id)) ?? []
        l.push({ id: Number(f.id), situacion: f.situacion, cantidad: Number(f.cantidad) || 0,
          nombre: nombreFila({ equipo_id: f.equipo_id, modelo: f.equipos?.modelo ?? null, numero_serie: f.equipos?.numero_serie ?? null, cantidad: Number(f.cantidad) || 0 }) })
        porTrabajo.set(Number(f.trabajo_id), l)
      }
    } catch { porTrabajo = null }
  }
  return filas.map((t) => ({ id: Number(t.id), tipo: t.tipo, estado: t.estado, plan_id: t.plan_id, sinTecnico: t.tecnico_id == null,
    cliente: t.centro_id != null ? nombres.get(t.centro_id)?.cliente ?? '' : '', centro: t.centro_id != null ? nombres.get(t.centro_id)?.centro ?? '' : '',
    equipos: porTrabajo?.get(Number(t.id)) ?? [], ...(porTrabajo == null && ids.has(Number(t.id)) ? { equiposError: true } : {}) }))
}

/** Lo guardado en el móvil (última lista vista con cobertura) con la forma de hoy: una copia anterior sin equipos no rompe nada. */
export function normalizarCopia(l: TrabajoACerrar[]): TrabajoTecnico[] {
  return l.map((t) => {
    const e = (t as Partial<TrabajoTecnico>).equipos
    return { ...t, equipos: Array.isArray(e) ? e : [], ...(Array.isArray(e) || seCierraEnMovil(t.tipo) ? {} : { equiposError: true }) }
  })
}
