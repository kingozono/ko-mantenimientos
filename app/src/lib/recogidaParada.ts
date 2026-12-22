// «Abrir trabajo de recogida» desde Preparar salida / Editar salida (mejora 1, aprobada el 21/12/2026).
// Una parada de RECOGIDA de un plan sin ningún trabajo abierto deja al técnico sin trabajo con el que registrar. Desde la
// parada, la oficina abre el mantenimiento del plan igual que Trabajos › Nuevo (fn_trabajo_abrir: tipo MANTENIMIENTO, el
// lugar lo pone la base desde el plan, equipos del plan marcados y la cantidad prevista) y lo enlaza a esa parada.
//
// Solo pantallas, sin cambiar la base:
//  · fn_trabajo_abrir con una clave ESTABLE por parada: un doble clic o un reintento devuelve el mismo trabajo.
//  · El enlace es un UPDATE de paradas.trabajo_id, que la oficina ya puede hacer (política oficina_cambia, 20261202110000;
//    es lo mismo que escribe «Guardar borrador»). Solo si la parada sigue sin ese enlace: repetir no cambia nada.
//  · Si el enlace no se pudiera escribir, la ruta del móvil (trabajoDeParada en lib/ruta.ts) ya resuelve una parada sin
//    trabajo por el ÚNICO trabajo abierto de su plan, y la base la enlaza sola al primer registro (fn_evento_enlazar_parada).
// Sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ParadaEdicion } from './salidas'
import type { TrabajoDePlan } from './salidaCandidatos'
import { abrirTrabajo, esYaAbierto, leerEquiposPlan, trabajoAbiertoDe, trabajoDeClave, type DatosNuevoTrabajo } from './nuevoTrabajo'
import { textoError } from './escritura'

/**
 * ¿Se ofrece «Abrir trabajo de recogida» en esta parada? Recogida guardada (tiene id), no aplazada ni cancelada, y su plan
 * sin NINGÚN trabajo abierto (con uno abierto el móvil ya lo usa; con un enlace a un trabajo cerrado y otro abierto en el
 * plan no se abre un tercero). `trabajos` null (sin datos): no se ofrece.
 */
export function puedeAbrirRecogida(
  p: Pick<ParadaEdicion, 'id' | 'plan_id' | 'trabajo_id' | 'accion' | 'confirmacion'> & { cancelada_en?: string | null },
  trabajos: TrabajoDePlan[] | null,
): boolean {
  if (trabajos === null || p.id === undefined || p.accion !== 'RECOGIDA') return false
  if (p.confirmacion === 'APLAZADA' || p.cancelada_en) return false
  if (trabajos.some((t) => t.plan_id === p.plan_id && t.estado === 'ABIERTO')) return false
  // Enlazada a un trabajo que sigue abierto (aunque no sea de este plan en la lista leída): no hace falta.
  if (p.trabajo_id != null) {
    const t = trabajos.find((x) => Number(x.id) === Number(p.trabajo_id))
    if (!t || t.estado === 'ABIERTO') return false
  }
  return true
}

/**
 * Clave estable de la parada para fn_trabajo_abrir (uuid). Se deriva de su id (SHA-256 de un texto fijo con el id), con
 * forma de UUID versión 8: la misma parada da siempre la misma clave, en cualquier equipo y sesión; dos paradas, claves
 * distintas. La base guarda la clave en eventos.clave_operacion: un segundo envío devuelve el trabajo ya abierto.
 */
export async function claveRecogidaParada(paradaId: number): Promise<string> {
  const datos = new TextEncoder().encode(`ko-mto:abrir-trabajo-recogida:parada:${paradaId}`)
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', datos)).slice(0, 16)
  h[6] = (h[6] & 0x0f) | 0x80   // versión 8
  h[8] = (h[8] & 0x3f) | 0x80   // variante RFC 4122
  const x = [...h].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}

/** Lo que se envía a fn_trabajo_abrir: como Trabajos › Nuevo para un mantenimiento (decisión del 15/12, #475). */
export function datosRecogida(planId: string, cantidadPrevista: number | null, equiposDelPlan: number[], salidaId: number | null): DatosNuevoTrabajo {
  const equipos = [...new Set(equiposDelPlan)].sort((a, b) => a - b)
  const cantidad = Math.max(cantidadPrevista != null && cantidadPrevista >= 1 ? cantidadPrevista : 1, equipos.length)
  return {
    codigo: 'MTO', plan_id: planId, cantidad, equipos,
    descripcion: salidaId != null ? `Abierto desde la salida ${salidaId} para la recogida` : 'Abierto desde la salida para la recogida',
  }
}

export type ResultadoRecogida =
  | { tipo: 'ok'; trabajoId: number; enlazada: boolean; yaAbierto: boolean; sinEquipos: boolean }
  | { tipo: 'error'; mensaje: string }

type Plan = { centro_id: number | null; cantidad_prevista: number | null }

/** Lee el centro y la cantidad prevista del plan. null si no se puede leer. */
async function leerPlan(cliente: SupabaseClient, planId: string): Promise<Plan | null> {
  try {
    const { data, error } = await cliente.from('planes').select('centro_id, cantidad_prevista').eq('id', planId).limit(1)
    if (error || !Array.isArray(data) || !data.length) return null
    const f = data[0] as { centro_id?: number | null; cantidad_prevista?: number | null }
    const n = Number(f.cantidad_prevista)
    return { centro_id: f.centro_id != null ? Number(f.centro_id) : null, cantidad_prevista: Number.isInteger(n) && n >= 1 ? n : null }
  } catch { return null }
}

/**
 * Enlaza la parada al trabajo, solo si sigue como estaba (sin trabajo, o con el cerrado que tenía). Devuelve true si la
 * parada queda enlazada a ese trabajo (también si ya lo estaba: segundo clic).
 */
async function enlazar(cliente: SupabaseClient, p: Pick<ParadaEdicion, 'id' | 'trabajo_id'>, trabajoId: number): Promise<boolean> {
  try {
    let q = cliente.from('paradas').update({ trabajo_id: trabajoId }).eq('id', p.id!).is('cancelada_en', null)
    q = p.trabajo_id == null ? q.is('trabajo_id', null) : q.eq('trabajo_id', p.trabajo_id)
    const r = await q.select('id')
    if (!r.error && Array.isArray(r.data) && r.data.length > 0) return true
    const leida = await cliente.from('paradas').select('id, trabajo_id').eq('id', p.id!).maybeSingle()
    return !leida.error && leida.data != null && Number((leida.data as { trabajo_id: number | null }).trabajo_id) === trabajoId
  } catch { return false }
}

/**
 * Abre (o recupera, con la misma clave) el mantenimiento del plan de la parada y lo enlaza a ella.
 * Si el plan ya tenía un mantenimiento abierto (otra persona lo abrió entretanto), no se abre otro: se enlaza ese.
 */
export async function abrirTrabajoRecogida(
  cliente: SupabaseClient, usuarioId: string, salidaId: number | null,
  p: Pick<ParadaEdicion, 'id' | 'plan_id' | 'trabajo_id'>,
): Promise<ResultadoRecogida> {
  if (p.id === undefined) return { tipo: 'error', mensaje: 'Guarda la salida antes de abrir el trabajo.' }
  const clave = await claveRecogidaParada(p.id)
  const plan = await leerPlan(cliente, p.plan_id)
  const equipos = plan?.centro_id != null ? await leerEquiposPlan(cliente, p.plan_id, plan.centro_id) : null
  const d = datosRecogida(p.plan_id, plan?.cantidad_prevista ?? null, equipos?.delPlan.map((e) => e.id) ?? [], salidaId)
  const r = await abrirTrabajo(cliente, usuarioId, clave, d)
  let trabajoId: number | null = null
  let yaAbierto = false
  if (!r.error) {
    const id = Number(r.data)
    if (Number.isInteger(id) && id > 0) trabajoId = id
  } else if (esYaAbierto(r)) {
    const mio = await trabajoDeClave(cliente, clave, usuarioId)
    if (mio.estado === 'ENCONTRADO') trabajoId = mio.id
    else {
      trabajoId = await trabajoAbiertoDe(cliente, p.plan_id)
      yaAbierto = trabajoId != null
    }
  } else {
    return { tipo: 'error', mensaje: `No se ha podido abrir el trabajo: ${textoError(r)}` }
  }
  if (trabajoId == null) return { tipo: 'error', mensaje: 'No se ha podido saber qué trabajo se ha abierto. Vuelve a cargar la salida.' }
  const enlazada = await enlazar(cliente, p, trabajoId)
  return { tipo: 'ok', trabajoId, enlazada, yaAbierto, sinEquipos: equipos === null }
}
