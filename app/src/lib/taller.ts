// Taller (#30): trabajos del técnico con equipos en el taller, aunque la salida esté cerrada.
// El técnico termina equipos (todos o parte de un bloque), deja uno pendiente (parcial) o rectifica
// uno que terminó, con motivo. Todo va por la cola del móvil (#32) y fn_movil_enviar
// (trabajo_equipo_terminar, trabajo_equipo_situacion, rectificar): aquí solo se LEE.
import type { SupabaseClient } from '@supabase/supabase-js'
import { compararPlan, todas } from './vencimientos'
import type { FilaEquipos, NivelDetalle, Situacion } from './recogida'

/** En el taller: recogidas, en taller o paradas a medias; las terminadas se ven (para rectificar). */
export const SITUACIONES_TALLER: Situacion[] = ['RECOGIDO', 'EN_TALLER', 'PARCIAL', 'TERMINADO']
export const POR_HACER: Situacion[] = ['RECOGIDO', 'EN_TALLER', 'PARCIAL']

export type FilaTaller = FilaEquipos & { trabajo_id: number; actualizado_por: string | null
  /** Encargo 2 · Taller PC: último cambio de la fila y día en que se terminó (si se leyeron). */
  actualizado_en?: string | null; terminado_en?: string | null }

export type TrabajoTaller = {
  trabajo_id: number
  /** null: trabajo sin plan (#403, D09). Entonces el cliente y el centro no se conocen todavía por esta vía: van vacíos. */
  plan_id: string | null
  /** Identificadores del cliente y del centro (del plan); null si no se conocen (trabajo sin plan). Para contar sin
   *  depender del nombre: dos clientes pueden llamarse igual y uno puede venir sin nombre. */
  cliente_id: number | null
  centro_id: number | null
  nivel_detalle: NivelDetalle
  /** `trabajos.tipo` tal cual está en la base (MANTENIMIENTO, REPARACION, INC, DIA…). Vacío si no se pudo leer. */
  tipo: string
  cliente: string
  centro: string
  filas: FilaTaller[]
  porHacer: number              // unidades aún por terminar
  terminados: number            // unidades terminadas (pendientes de entrega)
  /** #359 (P1-02): recogidos que ninguna salida en curso va a traer. TRAS_CIERRE: su salida ya se cerró
   *  (llegaron o se anotaron después del cierre). SIN_SALIDA: sin salida. null: nada que confirmar. */
  sinSalida: 'TRAS_CIERRE' | 'SIN_SALIDA' | null
  /** D-T2 opción C (BD-16): el trabajo dice «en el centro», pero estos equipos están de verdad en el taller (o vienen de camino). */
  enCentro: boolean
  /** Encargo 2 · Taller PC: cuándo se abrió el trabajo y quién lo lleva (null si no se pudo leer o no tiene técnico). */
  abierto_en?: string | null
  tecnico_id?: string | null
  tecnico?: string | null
}

/**
 * D-T2 = C: en un trabajo «en el centro» la situación NO dice dónde está el equipo (un PARCIAL o un TERMINADO puede estar en el
 * cliente). Solo cuentan para el taller las filas que de verdad han entrado en él: las marcadas con `recibido_en` por
 * fn_trabajo_recibir (BD-16, #495) y aún no entregadas. Un RECOGIDO «en el centro» no se muestra: viene de camino y su llegada
 * no se puede registrar hasta BD-16 (hoy fn_trabajo_recibir rechaza los trabajos del centro), así que no se ofrece «Recibir».
 * Sin la columna (BD-16 sin aplicar), ningún equipo de un trabajo del centro está en el taller: no se inventa. (R de Codex, #500)
 */
export const SITUACIONES_TALLER_CENTRO: Situacion[] = ['EN_TALLER', 'PARCIAL', 'TERMINADO']

/** Filas recibidas en el taller (BD-16). Vacío si la columna aún no existe (42703) o no hay candidatas. */
export async function recibidasEnTaller(cliente: SupabaseClient, ids: number[]): Promise<Set<number>> {
  if (ids.length === 0) return new Set()
  const r = await cliente.from('trabajo_equipos').select('id, recibido_en').in('id', ids)
  if (r.error) {
    if ((r.error as { code?: string }).code === '42703') return new Set()   // BD-16 sin aplicar: nada de un trabajo del centro ha entrado
    throw new Error(r.error.message)
  }
  return new Set(((r.data ?? []) as { id: number; recibido_en: string | null }[]).filter((f) => f.recibido_en).map((f) => Number(f.id)))
}

type FilaBD = { id: number; trabajo_id: number; equipo_id: number | null; cantidad: number; situacion: Situacion;
  actualizado_por: string | null; anulado: boolean; equipos: { modelo: string | null; numero_serie: string | null } | null
  actualizado_en?: string | null; terminado_en?: string | null; baja_sin_reparar_en?: string | null }

function comprobar<T>(r: { data: T | null; error: { message: string } | null }): T {
  if (r.error) throw new Error(r.error.message)
  return r.data as T
}

export async function cargarTaller(cliente: SupabaseClient): Promise<TrabajoTaller[]> {
  // Por RLS, el técnico solo ve las filas de sus trabajos (o de los sin asignar).
  const filas = (await todas<FilaBD>(cliente, 'trabajo_equipos',
    'id, trabajo_id, equipo_id, cantidad, situacion, actualizado_por, actualizado_en, terminado_en, baja_sin_reparar_en, anulado, equipos!trabajo_equipos_equipo_id_fkey(modelo, numero_serie)', 'id'))
    // Un equipo dado de baja sin reparar conserva su situación (la base no deja cambiarla), pero ya no hay nada que hacer con él.
    .filter((f) => !f.anulado && !f.baja_sin_reparar_en && SITUACIONES_TALLER.includes(f.situacion))
  const ids = [...new Set(filas.map((f) => f.trabajo_id))]
  if (ids.length === 0) return []
  // Los trabajos de taller, enteros. D-T2 = C: de los trabajos «en el centro», solo los equipos que de verdad han entrado en el
  // taller (recibido_en, BD-16); ver SITUACIONES_TALLER_CENTRO.
  const [progreso, donde] = await Promise.all([
    cliente.from('v_trabajos_progreso').select('trabajo_id, plan_id, estado, nivel_detalle').in('trabajo_id', ids).then(comprobar),
    cliente.from('trabajos').select('id, donde_se_hace, tipo, tecnico_id, abierto_en, centro_id').in('id', ids).then(comprobar),
  ]) as [{ trabajo_id: number; plan_id: string | null; estado: string; nivel_detalle: NivelDetalle }[],
    { id: number; donde_se_hace: string; tipo?: string | null; tecnico_id?: string | null; abierto_en?: string | null; centro_id?: number | null }[]]
  const trabajoDe = new Map((donde ?? []).map((t) => [Number(t.id), t]))
  const dondeDe = new Map((donde ?? []).map((t) => [Number(t.id), t.donde_se_hace]))
  // El tipo de cada trabajo, para agruparlos en la lista (#505). Se lee en la misma consulta que el lugar.
  const tipoDe = new Map((donde ?? []).map((t) => [Number(t.id), t.tipo ?? '']))
  const enCentro = (id: number) => dondeDe.get(id) === 'CENTRO'
  const recibidas = await recibidasEnTaller(cliente,
    filas.filter((f) => enCentro(f.trabajo_id) && SITUACIONES_TALLER_CENTRO.includes(f.situacion)).map((f) => f.id))
  const vale = (f: FilaBD) => dondeDe.get(f.trabajo_id) === 'TALLER'
    || (enCentro(f.trabajo_id) && SITUACIONES_TALLER_CENTRO.includes(f.situacion) && recibidas.has(f.id))
  const conFilas = new Set(filas.filter(vale).map((f) => f.trabajo_id))
  const abiertos = (progreso ?? []).filter((p) => p.estado === 'ABIERTO' && conFilas.has(p.trabajo_id))
  // #403: un trabajo puede no tener plan. Solo se piden los planes que existen (nunca un `in` con vacíos).
  const planesIds = [...new Set(abiertos.map((p) => p.plan_id).filter((x): x is string => !!x))]
  const planes = planesIds.length === 0 ? [] : comprobar(await cliente.from('planes')
    .select('id, centros(id, nombre, clientes(id, nombre))').in('id', planesIds)) as unknown as
    { id: string; centros: { id?: number | null; nombre: string | null; clientes: { id?: number | null; nombre: string } | null } | null }[]
  const plan = new Map(planes.map((p) => [p.id, p]))
  // AUD-10 y dictamen del #549: un trabajo SIN plan con centro propio (reparación, incidencia…) enseña su cliente y su centro, y se
  // encuentra por ellos. Uno interno sin centro (FAB, INT) se queda sin cliente: no se inventa nada.
  const centrosIds = [...new Set(abiertos.filter((p) => !p.plan_id).map((p) => trabajoDe.get(p.trabajo_id)?.centro_id)
    .filter((x): x is number => x != null))]
  const centros = centrosIds.length === 0 ? [] : comprobar(await cliente.from('centros')
    .select('id, nombre, clientes(id, nombre)').in('id', centrosIds)) as unknown as
    { id: number; nombre: string | null; clientes: { id?: number | null; nombre: string } | null }[]
  const centroDe = new Map(centros.map((c) => [Number(c.id), c]))
  const sinSalida = await recogidosSinSalida(cliente, abiertos.map((p) => p.trabajo_id))
  // Nombres de los técnicos (oficina los puede leer; el técnico solo el suyo). Si no se pueden leer, sin nombre.
  const tecnicosIds = [...new Set(abiertos.map((p) => trabajoDe.get(p.trabajo_id)?.tecnico_id).filter((x): x is string => !!x))]
  const nombres = new Map<string, string>()
  if (tecnicosIds.length) {
    const r = await cliente.from('usuarios').select('id, nombre').in('id', tecnicosIds)
    if (!r.error) for (const u of (r.data ?? []) as { id: string; nombre: string }[]) nombres.set(u.id, u.nombre)
  }

  return abiertos.map((p) => {
    const suyas = filas.filter((f) => f.trabajo_id === p.trabajo_id && vale(f)).map((f): FilaTaller => ({
      id: f.id, trabajo_id: f.trabajo_id, equipo_id: f.equipo_id, cantidad: f.cantidad, situacion: f.situacion,
      actualizado_por: f.actualizado_por, modelo: f.equipos?.modelo ?? null, numero_serie: f.equipos?.numero_serie ?? null,
      actualizado_en: f.actualizado_en ?? null, terminado_en: f.terminado_en ?? null,
    }))
    const w = trabajoDe.get(p.trabajo_id)
    const cp = w?.centro_id != null ? centroDe.get(Number(w.centro_id)) : undefined
    const c = p.plan_id ? plan.get(p.plan_id)?.centros : cp ? { id: cp.id, nombre: cp.nombre, clientes: cp.clientes } : undefined
    return {
      trabajo_id: p.trabajo_id, plan_id: p.plan_id || null, cliente_id: c?.clientes?.id ?? null, centro_id: c?.id ?? null, nivel_detalle: p.nivel_detalle, tipo: tipoDe.get(p.trabajo_id) ?? '',
      cliente: c?.clientes?.nombre ?? '', centro: c?.nombre ?? '', filas: suyas,
      porHacer: suyas.filter((f) => POR_HACER.includes(f.situacion)).reduce((n, f) => n + f.cantidad, 0),
      terminados: suyas.filter((f) => f.situacion === 'TERMINADO').reduce((n, f) => n + f.cantidad, 0),
      sinSalida: sinSalida.get(p.trabajo_id) ?? null,
      enCentro: enCentro(p.trabajo_id),
      abierto_en: w?.abierto_en ?? null, tecnico_id: w?.tecnico_id ?? null,
      tecnico: w?.tecnico_id ? nombres.get(w.tecnico_id) ?? null : null,
    }
  })
    // Lo que queda por hacer, primero; después, por plan (los que no tienen plan, al final de su grupo).
    .sort((a, b) => Number(b.porHacer > 0) - Number(a.porHacer > 0) || compararPlan(a.plan_id, b.plan_id) || a.trabajo_id - b.trabajo_id)
}

/**
 * Cifras del taller para la cabecera (PC), en unidades (no en filas).
 *  · «Por terminar» es la suma de `porHacer` de los trabajos: el MISMO número que la insignia «N por terminar» de cada
 *    trabajo y que el filtro «Por terminar». Incluye los recogidos que vienen de camino.
 *  · «Clientes» y «Centros» se cuentan por identificador; un trabajo sin cliente o centro conocido no suma a ninguno.
 *  · «En el taller» son los que ya han llegado (en el taller, a medias o terminados): no cuenta los de camino.
 *    Por eso enTaller + deCamino = terminados + porTerminar.
 */
export function resumenTaller(trabajos: TrabajoTaller[]) {
  const uds = (sit: Situacion[]) => trabajos.reduce((n, t) => n + t.filas.filter((f) => sit.includes(f.situacion)).reduce((m, f) => m + f.cantidad, 0), 0)
  return {
    // Por identificador, no por nombre; lo que no tiene cliente o centro conocido (trabajo sin plan) no suma.
    clientes: new Set(trabajos.map((t) => t.cliente_id).filter((x) => x != null)).size,
    centros: new Set(trabajos.map((t) => t.centro_id).filter((x) => x != null)).size,
    trabajos: trabajos.length,
    enTaller: uds(['EN_TALLER', 'PARCIAL', 'TERMINADO']),
    terminados: trabajos.reduce((n, t) => n + t.terminados, 0),
    porTerminar: trabajos.reduce((n, t) => n + t.porHacer, 0),
    deCamino: uds(['RECOGIDO']),
  }
}

/** #359 (P1-02): recogidos sin salida en curso que los traiga (vista v_recogidos_sin_salida). Si el servidor aún no
 *  tiene la vista, o no se puede leer, no se marca nada: el taller sigue viendo «Recibir en taller» como hasta ahora. */
async function recogidosSinSalida(cliente: SupabaseClient, ids: number[]): Promise<Map<number, 'TRAS_CIERRE' | 'SIN_SALIDA'>> {
  const m = new Map<number, 'TRAS_CIERRE' | 'SIN_SALIDA'>()
  if (ids.length === 0) return m
  try {
    const r = await cliente.from('v_recogidos_sin_salida').select('trabajo_id, tras_cierre').in('trabajo_id', ids)
    if (r.error) return m
    for (const f of (r.data ?? []) as { trabajo_id: number; tras_cierre: boolean }[]) {
      if (f.tras_cierre || !m.has(f.trabajo_id)) m.set(f.trabajo_id, f.tras_cierre ? 'TRAS_CIERRE' : 'SIN_SALIDA')
    }
  } catch { /* sin la vista: sin marca */ }
  return m
}

/** Nombre corto de una fila: el equipo identificado o el bloque sin identificar. */
export function nombreFila(f: Pick<FilaEquipos, 'equipo_id' | 'modelo' | 'numero_serie' | 'cantidad'>): string {
  if (f.equipo_id != null) return `${f.modelo ?? 'Equipo'}${f.numero_serie ? ` · nº ${f.numero_serie}` : ''}`
  return f.cantidad === 1 ? '1 equipo sin identificar' : `${f.cantidad} equipos sin identificar`
}

/** Días enteros desde que se abrió el trabajo (hora de Madrid). null si no se sabe. */
export function diasAbierto(t: Pick<TrabajoTaller, 'abierto_en'>, hoy: Date = new Date()): number | null {
  if (!t.abierto_en) return null
  const dia = (d: Date) => { const [a, m, x] = d.toLocaleDateString('sv-SE', { timeZone: 'Europe/Madrid' }).split('-').map(Number); return Date.UTC(a, m - 1, x) }
  return Math.max(0, Math.round((dia(hoy) - dia(new Date(t.abierto_en))) / 86400000))
}

/** Unidades sin identificar (filas sin equipo) de un trabajo del taller. */
export const sinIdentificar = (t: TrabajoTaller) => t.filas.filter((f) => f.equipo_id == null).reduce((n, f) => n + f.cantidad, 0)

/** Más de este número de días abierto, el trabajo se señala (decisión del Encargo 2: «más de 10 días»). */
export const DIAS_AVISO_TALLER = 10
