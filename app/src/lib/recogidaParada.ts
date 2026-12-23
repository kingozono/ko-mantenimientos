// «Abrir trabajo de recogida» desde Preparar salida / Editar salida (mejora 1, aprobada el 21/12/2026).
// Una parada de RECOGIDA de un plan sin ningún trabajo abierto deja al técnico sin trabajo con el que registrar. Desde la
// parada, la oficina abre el mantenimiento del plan igual que Trabajos › Nuevo (fn_trabajo_abrir: tipo MANTENIMIENTO, el
// lugar lo pone la base desde el plan, equipos del plan marcados y la cantidad prevista) y lo enlaza a esa parada.
//
// Solo pantallas, sin cambiar la base:
//  · fn_trabajo_abrir con una clave ESTABLE por parada: un doble clic o un reintento devuelve el mismo trabajo.
//  · El enlace es un UPDATE de paradas.trabajo_id, que la oficina ya puede hacer (política oficina_cambia, 20261202110000;
//    es lo mismo que escribe «Guardar borrador»). Solo si la parada sigue sin ese enlace: repetir no cambia nada.
//  · Si el enlace no se pudiera escribir en una parada SIN trabajo, la ruta del móvil (trabajoDeParada en lib/ruta.ts) ya la
//    resuelve por el ÚNICO trabajo abierto de su plan, y la base la enlaza sola al primer registro (fn_evento_enlazar_parada).
//    Con un trabajo cerrado puesto, el móvil no busca por el plan: la pantalla ofrece entonces «Enlazar trabajo N».
// Sin datos reales.
import type { SupabaseClient } from '@supabase/supabase-js'
import type { ParadaEdicion } from './salidas'
import type { TrabajoDePlan } from './salidaCandidatos'
import { abrirTrabajo, esYaAbierto, leerEquiposPlan, trabajoAbiertoDe, trabajoDeClave, type DatosNuevoTrabajo } from './nuevoTrabajo'
import { textoError } from './escritura'
import { faltaCanceladaEn } from './ruta'

type ParadaRecogida = Pick<ParadaEdicion, 'id' | 'plan_id' | 'trabajo_id' | 'accion' | 'confirmacion'> & { cancelada_en?: string | null }

/**
 * Qué se ofrece en una parada de recogida sin trabajo abierto con el que registrar (`trabajos` null, sin datos: nada):
 *  · 'abrir': su plan no tiene NINGÚN trabajo abierto → «Abrir trabajo de recogida».
 *  · { enlazar: id }: la parada está enlazada a un trabajo que ya no está abierto y su plan tiene UNO abierto. El móvil
 *    no lo usa (con `trabajo_id` puesto, trabajoDeParada da «enlazado_no_valido»): hay que enlazar ese (P1 de Codex, #599).
 *  · null: no hace falta (ya tiene uno abierto, o el móvil lo resuelve por el plan) o no se puede decidir solo (varios
 *    abiertos en el plan: se elige en Trabajos), o no es una recogida guardada, vigente y sin aplazar.
 */
export function accionRecogida(p: ParadaRecogida, trabajos: TrabajoDePlan[] | null): 'abrir' | { enlazar: number } | null {
  if (trabajos === null || p.id === undefined || p.accion !== 'RECOGIDA') return null
  if (p.confirmacion === 'APLAZADA' || p.cancelada_en) return null
  const abiertos = trabajos.filter((t) => t.plan_id === p.plan_id && t.estado === 'ABIERTO')
  if (p.trabajo_id != null) {
    const t = trabajos.find((x) => Number(x.id) === Number(p.trabajo_id))
    if (!t || t.estado === 'ABIERTO') return null
    if (abiertos.length === 1) return { enlazar: Number(abiertos[0].id) }
    return abiertos.length === 0 ? 'abrir' : null
  }
  return abiertos.length === 0 ? 'abrir' : null
}

/** ¿Se ofrece «Abrir trabajo de recogida» en esta parada? */
export const puedeAbrirRecogida = (p: ParadaRecogida, trabajos: TrabajoDePlan[] | null) => accionRecogida(p, trabajos) === 'abrir'

/**
 * Clave estable de la parada para fn_trabajo_abrir (uuid). Se deriva (SHA-256, con forma de UUID versión 8) de:
 *  · la parada;
 *  · quien la pulsa: fn_evento_existente solo admite reutilizar una clave a su autor. Si dos personas la pulsan, la segunda
 *    choca con trabajos_uno_abierto_idx (un mantenimiento abierto por plan) y se enlaza el de la primera: nunca hay dos;
 *  · el trabajo que la parada tenía enlazado al empezar (ninguno o uno cerrado): abrir de nuevo tras cerrar el anterior
 *    es otra apertura, no un reintento (P1 de Codex, #599);
 *  · `tras`: trabajos que esta misma clave ya devolvió y no siguen abiertos (se cerraron entretanto), en orden.
 * Mismos datos, misma clave: un doble clic o un reintento devuelven el mismo trabajo.
 */
export async function claveRecogidaParada(paradaId: number, usuarioId = '', previo: number | null = null, tras: number[] = []): Promise<string> {
  const texto = `ko-mto:abrir-trabajo-recogida:parada:${paradaId}:usuario:${usuarioId}:previo:${previo ?? '-'}:tras:${tras.join(',')}`
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(texto))).slice(0, 16)
  h[6] = (h[6] & 0x0f) | 0x80   // versión 8
  h[8] = (h[8] & 0x3f) | 0x80   // variante RFC 4122
  const x = [...h].map((b) => b.toString(16).padStart(2, '0')).join('')
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`
}

/** ¿Sigue abierto el trabajo? null si no se puede leer. */
async function estaAbierto(cliente: SupabaseClient, id: number): Promise<boolean | null> {
  try {
    const { data, error } = await cliente.from('trabajos').select('id, estado').eq('id', id).maybeSingle()
    if (error) return null
    return (data as { estado?: string } | null)?.estado === 'ABIERTO'
  } catch { return null }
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
  | { tipo: 'ok'; trabajoId: number; enlazada: boolean; yaAbierto: boolean; sinEquipos: boolean
      /** Sin enlace, ¿lo encuentra el móvil por el plan? Solo si la parada no tenía trabajo (con uno cerrado puesto, no). */
      movilPorPlan: boolean }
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
export async function enlazarParada(cliente: SupabaseClient, p: Pick<ParadaEdicion, 'id' | 'trabajo_id'>, trabajoId: number): Promise<boolean> {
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
 * Antes de abrir, lo que dice la base de la parada ahora (P1 de Codex, #599): no se abre un trabajo para una visita
 * cancelada o aplazada, ni si su enlace ha cambiado desde que se cargó la pantalla. Si no se puede leer, no se abre.
 */
export async function comprobarParada(cliente: SupabaseClient, p: Pick<ParadaEdicion, 'id' | 'trabajo_id'>): Promise<string | null> {
  try {
    const leer = (conCancelada: boolean) => cliente.from('paradas')
      .select(conCancelada ? 'id, trabajo_id, confirmacion, cancelada_en' : 'id, trabajo_id, confirmacion').eq('id', p.id!).maybeSingle()
    let r = await leer(true)
    if (r.error && faltaCanceladaEn(r.error)) r = await leer(false)
    if (r.error) return `No se ha podido comprobar la parada: ${r.error.message}`
    const f = r.data as { trabajo_id: number | null; confirmacion?: string | null; cancelada_en?: string | null } | null
    if (!f) return 'La parada ya no existe o no tienes permiso para verla. Vuelve a cargar la salida.'
    if (f.cancelada_en) return 'La visita está cancelada: no se abre ningún trabajo.'
    if (f.confirmacion === 'APLAZADA') return 'La visita está aplazada: no se abre ningún trabajo.'
    if ((f.trabajo_id == null ? null : Number(f.trabajo_id)) !== (p.trabajo_id == null ? null : Number(p.trabajo_id))) {
      return 'La parada ha cambiado desde que abriste la salida. Vuelve a cargarla.'
    }
    return null
  } catch (e) { return `No se ha podido comprobar la parada: ${String((e as Error)?.message ?? e)}` }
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
  const mal = await comprobarParada(cliente, p)
  if (mal) return { tipo: 'error', mensaje: mal }
  const plan = await leerPlan(cliente, p.plan_id)
  const equipos = plan?.centro_id != null ? await leerEquiposPlan(cliente, p.plan_id, plan.centro_id) : null
  const d = datosRecogida(p.plan_id, plan?.cantidad_prevista ?? null, equipos?.delPlan.map((e) => e.id) ?? [], salidaId)
  const previo = p.trabajo_id == null ? null : Number(p.trabajo_id)
  const tras: number[] = []
  let trabajoId: number | null = null
  let yaAbierto = false
  // Una clave ya usada devuelve su trabajo aunque se haya cerrado después (fn_evento_existente va antes de todo): si el
  // devuelto no sigue abierto, se pasa a la clave siguiente (`tras`). Pocas vueltas: cada una es un trabajo cerrado.
  for (let vuelta = 0; vuelta < 5 && trabajoId == null; vuelta++) {
    const clave = await claveRecogidaParada(p.id, usuarioId, previo, tras)
    const r = await abrirTrabajo(cliente, usuarioId, clave, d)
    let id: number | null = null
    let esDeOtro = false
    if (!r.error) {
      const n = Number(r.data)
      if (Number.isInteger(n) && n > 0) id = n
    } else if (esYaAbierto(r)) {
      const mio = await trabajoDeClave(cliente, clave, usuarioId)
      if (mio.estado === 'ENCONTRADO') id = mio.id
      else { id = await trabajoAbiertoDe(cliente, p.plan_id); esDeOtro = id != null }
    } else {
      return { tipo: 'error', mensaje: `No se ha podido abrir el trabajo: ${textoError(r)}` }
    }
    if (id == null) return { tipo: 'error', mensaje: 'No se ha podido saber qué trabajo se ha abierto. Vuelve a cargar la salida.' }
    const abierto = await estaAbierto(cliente, id)
    if (abierto === null) return { tipo: 'error', mensaje: `No se ha podido comprobar si el trabajo ${id} sigue abierto. Vuelve a pulsar (no se duplicará).` }
    if (abierto) { trabajoId = id; yaAbierto = esDeOtro }
    else if (esDeOtro || tras.includes(id) || id === previo) {
      return { tipo: 'error', mensaje: `El trabajo ${id} ya no está abierto. Vuelve a cargar la salida.` }
    } else tras.push(id)
  }
  if (trabajoId == null) return { tipo: 'error', mensaje: 'No se ha podido abrir un trabajo abierto para esta parada. Vuelve a cargar la salida.' }
  const enlazada = await enlazarParada(cliente, p, trabajoId)
  return { tipo: 'ok', trabajoId, enlazada, yaAbierto, sinEquipos: equipos === null, movilPorPlan: p.trabajo_id == null }
}
