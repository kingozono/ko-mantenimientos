// «Mis trabajos» (técnico, pestaña «Trabajos» de la barra del móvil): sus trabajos abiertos de TODOS los tipos (maqueta MovilTrabajos,
// 20/12/2026), tengan o no parada geográfica o equipos en el taller (P1-3 sobre #508), con sus equipos y lo que le toca hacer en cada uno.
// Solo lee; nada se marca aquí: los equipos se terminan en el Taller o en el mantenimiento en el centro, se recogen desde la parada de la
// Ruta, se entregan (y se registra el resultado) en su pantalla de entrega, y los tipos sin equipos (INC, DIA, REM, FAB, ALQ, INT) se
// cierran en `trabajos/:id/cerrar`. [C-MÓVIL]
import type { SupabaseClient } from '@supabase/supabase-js'
import { seCierraEnMovil, type TrabajoACerrar } from './cerrarTipoNuevo'
import { POR_HACER, SITUACIONES_TALLER_CENTRO, nombreFila, recibidasEnTaller } from './taller'
import { SE_RECIBE, type Situacion } from './recogida'
import { todas } from './vencimientos'

type Fila = { id: number; tipo: string; estado: string; plan_id: string | null; centro_id: number | null; tecnico_id: string | null
  donde_se_hace?: string | null }

/** `recibido`: el equipo de un trabajo «en el centro» ha entrado de verdad en el taller (recibido_en, BD-16). En los trabajos de taller
 *  no se usa: allí la situación ya dice dónde está. */
export type EquipoDeTrabajo = { id: number; nombre: string; situacion: Situacion; cantidad: number; recibido?: boolean
  /** Dado de baja sin reparar (`baja_sin_reparar_en`): se ve, pero ni es trabajo pendiente ni cuenta en el avance. */
  baja?: boolean }

export type TrabajoTecnico = TrabajoACerrar & {
  /** Equipos del trabajo (sin los anulados). Vacío si no tiene; `equiposError` si no se han podido leer. */
  equipos: EquipoDeTrabajo[]
  equiposError?: boolean
  /** Dónde se hace el trabajo (`trabajos.donde_se_hace`). Sin dato, TALLER (el valor por defecto de la base). */
  dondeSeHace?: 'TALLER' | 'CENTRO'
  /** Servicio vigente del trabajo (como en la Entrega: REALIZADO manda sobre PARCIAL); `resultadoError` si no se ha podido leer. */
  resultado?: 'REALIZADO' | 'PARCIAL' | null
  resultadoError?: boolean
}

/** Lo que le toca al técnico con este trabajo, y dónde se hace. */
export type Paso =
  | { tipo: 'cerrar' }                                   // INC, DIA, REM, FAB, ALQ, INT: formulario de cierre
  | { tipo: 'centro'; cuantos: number }                  // equipos que siguen en el centro: mantenimiento en el centro
  | { tipo: 'ruta'; cuantos: number }                    // trabajo de taller con equipos aún en el cliente: se recogen desde la parada
  | { tipo: 'taller'; cuantos: number }                  // equipos que están de verdad en el taller, por terminar
  | { tipo: 'entregar'; cuantos: number }                // equipos terminados en el taller, por entregar
  | { tipo: 'recibir'; cuantos: number }                 // trabajo de taller con equipos sin entrada (en el cliente o de camino): si han
                                                         // llegado (p. ej. por mensajería del cliente), se les da entrada en la Recogida
  | { tipo: 'resultado'; comprobado: boolean }           // nada por hacer con los equipos, pero falta el resultado (servicio REALIZADO)
  | { tipo: 'oficina' }                                  // todo hecho o entregado en un tipo sin resultado desde el móvil: lo cierra la oficina

/** Tipos (valor de `trabajos.tipo`) cuyo resultado se registra en `servicios` desde el móvil: los que admite
 *  `fn_trabajo_registrar_resultado` (supabase/migrations/20261215200000_terminar_tipos_y_pedidos.sql: «if v_trabajo.tipo not in
 *  ('MANTENIMIENTO', 'MTP', 'REPARACION') then raise exception …»). A los demás no se les propone esa operación: la base la rechaza. */
export const TIPOS_CON_RESULTADO: readonly string[] = ['MANTENIMIENTO', 'MTP', 'REPARACION']

export type Siguiente = { tipo: 'pasos'; pasos: Paso[] } | { tipo: 'desconocido' }

const unidades = (l: EquipoDeTrabajo[]) => l.reduce((n, e) => n + e.cantidad, 0)

/**
 * Qué le toca, en orden: el primero es la acción principal de la tarjeta (regla 11.7) y los demás van en segundo plano. Distingue
 * avance de ubicación (P1 de Codex sobre #568): en un trabajo «en el centro» solo van al Taller los equipos que han entrado en él
 * (como hace `cargarTaller`); los demás conservan el acceso al mantenimiento en el centro. Y aunque no quede nada por hacer con los
 * equipos, si el servicio REALIZADO no está registrado se ofrece registrarlo (P1 de Codex: entregar no registra el resultado).
 * Sin pasos: nada pendiente desde el móvil.
 */
/** La pantalla de mantenimiento en el centro (MantenimientoCentro.tsx) solo admite MANTENIMIENTO con `donde_se_hace = 'CENTRO'`:
 * una REPARACION con plan en el centro (fn_trabajo_abrir copia su ubicación) va por el camino del taller y la entrega
 * (P1 de Codex sobre dfeb236). */
export function vaPorElCentro(t: Pick<TrabajoTecnico, 'tipo' | 'dondeSeHace'>): boolean {
  return t.dondeSeHace === 'CENTRO' && t.tipo === 'MANTENIMIENTO'
}

export function siguientePaso(t: TrabajoTecnico): Siguiente {
  if (seCierraEnMovil(t.tipo)) return { tipo: 'pasos', pasos: [{ tipo: 'cerrar' }] }
  if (t.equiposError) return { tipo: 'desconocido' }
  const con = (f: (e: EquipoDeTrabajo) => boolean) => unidades(t.equipos.filter((e) => !e.baja && f(e)))
  const pasos: Paso[] = []
  if (t.dondeSeHace === 'CENTRO') {
    const centro = con((e) => !e.recibido && (e.situacion === 'EN_CLIENTE' || e.situacion === 'PARCIAL'))
    const taller = con((e) => !!e.recibido && (e.situacion === 'EN_TALLER' || e.situacion === 'PARCIAL'))
    const entregar = con((e) => !!e.recibido && e.situacion === 'TERMINADO')
    // Lo que sigue en el centro: el mantenimiento en el centro, o la ruta del día para los demás tipos (su pantalla no los admite).
    if (centro > 0) pasos.push(vaPorElCentro(t) ? { tipo: 'centro', cuantos: centro } : { tipo: 'ruta', cuantos: centro })
    if (taller > 0) pasos.push({ tipo: 'taller', cuantos: taller })
    if (entregar > 0) pasos.push({ tipo: 'entregar', cuantos: entregar })
  } else {
    const cliente = con((e) => e.situacion === 'EN_CLIENTE')
    const taller = con((e) => POR_HACER.includes(e.situacion))
    const entregar = con((e) => e.situacion === 'TERMINADO')
    // 21/12: lo que aún no ha entrado en el taller llega a menudo sin recogida (mensajería del cliente, lo trae él…): se ofrece
    // darle entrada. Mismas situaciones que admite «Dar entrada en el taller» en la Recogida (SE_RECIBE).
    // 23/12, administración: sin recoger primero. Si hay equipos aún EN_CLIENTE, lo primero (y la acción principal de la tarjeta)
    // es que están sin recoger: la ruta; «Dar entrada» va justo detrás, en segundo plano pero visible (por si ya han llegado).
    // Sin equipos EN_CLIENTE (p. ej. RECOGIDO de camino), dar entrada sigue siendo lo principal, como desde el 21/12.
    const recibir = con((e) => SE_RECIBE.includes(e.situacion))
    if (cliente > 0) pasos.push({ tipo: 'ruta', cuantos: cliente })
    if (recibir > 0) pasos.push({ tipo: 'recibir', cuantos: recibir })
    if (taller > 0) pasos.push({ tipo: 'taller', cuantos: taller })
    if (entregar > 0) pasos.push({ tipo: 'entregar', cuantos: entregar })
  }
  if (pasos.length === 0) {
    // Sin nada que hacer con los equipos (o sin equipos contados: MantenimientoCentro y la Entrega dejan indicar a mano si está
    // completo), falta el resultado mientras no haya servicio REALIZADO. Solo en los tipos que lo admiten (P1 de Codex sobre 5014b90).
    if (TIPOS_CON_RESULTADO.includes(t.tipo)) {
      if (t.resultadoError || t.resultado !== 'REALIZADO') pasos.push({ tipo: 'resultado', comprobado: !t.resultadoError })
    } else if (t.equipos.length > 0) pasos.push({ tipo: 'oficina' })
  }
  return { tipo: 'pasos', pasos }
}

/** «3 de 7»: unidades terminadas (o ya entregadas) frente a las que le tocan a este trabajo: sin las que pasaron a otro trabajo (se
 *  terminan allí) ni las dadas de baja sin reparar. null si no queda ninguna. */
export function avance(t: TrabajoTecnico): { hechos: number; total: number } | null {
  const suyos = t.equipos.filter((e) => !e.baja && e.situacion !== 'TRASLADADO')
  const total = unidades(suyos)
  return total > 0 ? { hechos: unidades(suyos.filter((e) => e.situacion === 'TERMINADO' || e.situacion === 'ENTREGADO')), total } : null
}

type FilaEquipoBD = { id: number; trabajo_id: number; equipo_id: number | null; cantidad: number; situacion: Situacion; anulado: boolean; baja_sin_reparar_en?: string | null
  equipos: { modelo: string | null; numero_serie: string | null } | null }

export async function cargarMisTrabajos(cliente: SupabaseClient, usuarioId: string): Promise<TrabajoTecnico[]> {
  const filas = (await todas<Fila>(cliente, 'trabajos', 'id, tipo, estado, plan_id, centro_id, tecnico_id, donde_se_hace', 'id'))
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
  const enCentro = new Set(filas.filter((t) => t.donde_se_hace === 'CENTRO').map((t) => Number(t.id)))
  // Los equipos de estos trabajos (por RLS, el técnico solo ve los de sus trabajos o de los sin asignar). Si no se pueden leer, la
  // lista se ve igual y cada tarjeta con equipos lo dice: nunca se pinta «sin equipos» por un fallo.
  const ids = new Set(filas.filter((t) => !seCierraEnMovil(t.tipo)).map((t) => Number(t.id)))
  let porTrabajo: Map<number, EquipoDeTrabajo[]> | null = new Map()
  const resultados = new Map<number, 'REALIZADO' | 'PARCIAL'>()
  let resultadoError = false
  if (ids.size > 0) {
    try {
      const eqs = (await todas<FilaEquipoBD>(cliente, 'trabajo_equipos',
        'id, trabajo_id, equipo_id, cantidad, situacion, anulado, baja_sin_reparar_en, equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie)', 'id'))
        .filter((f) => !f.anulado && ids.has(Number(f.trabajo_id)))
      // D-T2 = C (como cargarTaller): en un trabajo «en el centro», solo está en el taller lo marcado con recibido_en.
      const recibidas = await recibidasEnTaller(cliente,
        eqs.filter((f) => enCentro.has(Number(f.trabajo_id)) && SITUACIONES_TALLER_CENTRO.includes(f.situacion)).map((f) => Number(f.id)))
      for (const f of eqs) {
        const l = porTrabajo.get(Number(f.trabajo_id)) ?? []
        l.push({ id: Number(f.id), situacion: f.situacion, cantidad: Number(f.cantidad) || 0,
          nombre: nombreFila({ equipo_id: f.equipo_id, modelo: f.equipos?.modelo ?? null, numero_serie: f.equipos?.numero_serie ?? null, cantidad: Number(f.cantidad) || 0 }),
          ...(f.baja_sin_reparar_en ? { baja: true } : {}),
          ...(enCentro.has(Number(f.trabajo_id)) ? { recibido: recibidas.has(Number(f.id)) } : {}) })
        porTrabajo.set(Number(f.trabajo_id), l)
      }
    } catch { porTrabajo = null }
    // El resultado se registra aparte de la entrega (como lo lee la Entrega: servicios no anulados del trabajo).
    try {
      const r = await cliente.from('servicios').select('trabajo_id, resultado').in('trabajo_id', [...ids]).eq('anulado', false)
      if (r.error) throw new Error(r.error.message)
      for (const s of (r.data ?? []) as { trabajo_id: number; resultado: string }[]) {
        const id = Number(s.trabajo_id)
        if (s.resultado === 'REALIZADO') resultados.set(id, 'REALIZADO')
        else if (s.resultado === 'PARCIAL' && !resultados.has(id)) resultados.set(id, 'PARCIAL')
      }
    } catch { resultadoError = true }
  }
  return filas.map((t) => {
    const id = Number(t.id)
    return { id, tipo: t.tipo, estado: t.estado, plan_id: t.plan_id, sinTecnico: t.tecnico_id == null,
      cliente: t.centro_id != null ? nombres.get(t.centro_id)?.cliente ?? '' : '', centro: t.centro_id != null ? nombres.get(t.centro_id)?.centro ?? '' : '',
      dondeSeHace: enCentro.has(id) ? 'CENTRO' as const : 'TALLER' as const,
      equipos: porTrabajo?.get(id) ?? [], ...(porTrabajo == null && ids.has(id) ? { equiposError: true } : {}),
      ...(ids.has(id) ? (resultadoError ? { resultadoError: true } : { resultado: resultados.get(id) ?? null }) : {}) }
  })
}

/** Lo guardado en el móvil (última lista vista con cobertura) con la forma de hoy: una copia anterior sin equipos no rompe nada. */
export function normalizarCopia(l: TrabajoACerrar[]): TrabajoTecnico[] {
  return l.map((t) => {
    const e = (t as Partial<TrabajoTecnico>).equipos
    return { ...t, equipos: Array.isArray(e) ? e : [], ...(Array.isArray(e) || seCierraEnMovil(t.tipo) ? {} : { equiposError: true }) }
  })
}
