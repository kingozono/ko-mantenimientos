// ¿Hay recogida prevista para los equipos que siguen en el cliente? (administración, 23/12 18:29). [C-PC] Solo lectura.
// Se busca en las paradas de RECOGIDA de las salidas:
//  · la parada enlazada al trabajo (`trabajo_id`); o, si la parada no tiene trabajo (hoy, casi todas),
//  · la de su mismo plan, con la fecha de la salida no anterior a la apertura del trabajo: una recogida vieja del plan no es suya.
// «Prevista» = ni aplazada, ni cancelada, ni resuelta, en una salida sin cerrar ni anular. Con la fecha ya pasada no se dice que
// esté prevista: «La salida del dd/mm sigue sin cerrar». Si no se puede leer, se dice y no se ofrece programar otra.
// Una consulta para todos los trabajos de la pantalla (no una por fila). Repositorio público: sin datos.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { hoyEnEspana } from './fechas'
import type { DatosPaso } from './pasoTrabajo'
import type { MotivoAplazamiento } from './posponer'

export type ParadaRecogida = {
  id: number; plan_id: string; trabajo_id: number | null; accion: string; confirmacion?: string | null
  aplazada_en?: string | null; aplazada_motivo?: string | null; aplazada_notas?: string | null
  cancelada_en?: string | null
  /** #597: falta en una base sin esa migración; entonces ninguna parada consta como resuelta. */
  resuelta_como?: string | null
  salidas: { id: number; fecha: string; estado: string } | null
}
/** El trabajo del que se pregunta. `abierto_en`: fecha y hora de apertura. */
export type TrabajoRecogida = { id: number; plan_id: string | null; abierto_en: string }

export type LecturaRecogidas = { estado: 'leyendo' } | { estado: 'error' } | { estado: 'ok'; paradas: ParadaRecogida[] }

export type SituacionRecogida = {
  /** Parada de recogida pendiente de una salida sin cerrar. `pasada`: la fecha de esa salida ya pasó. */
  prevista: { salidaId: number; fecha: string; pasada: boolean } | null
  /** Última recogida aplazada de este trabajo: «Recogida aplazada el dd/mm: centro cerrado». */
  intento: string | null
}

const PAGINA = 1000
const TROZO = 100

/** Lee las paradas de recogida de esos trabajos (por trabajo o, sin trabajo enlazado, por plan). Si algo falla, lanza. */
export async function leerParadasRecogida(cliente: SupabaseClient, trabajos: TrabajoRecogida[]): Promise<ParadaRecogida[]> {
  const filas = new Map<number, ParadaRecogida>()
  for (let i = 0; i < trabajos.length; i += TROZO) {
    const trozo = trabajos.slice(i, i + TROZO)
    const planes = [...new Set(trozo.map((t) => t.plan_id).filter((p): p is string => !!p))]
    const filtro = [`trabajo_id.in.(${trozo.map((t) => t.id).join(',')})`,
      ...(planes.length ? [`and(trabajo_id.is.null,plan_id.in.(${planes.map((p) => `"${p}"`).join(',')}))`] : [])].join(',')
    for (let desde = 0; ; desde += PAGINA) {
      // '*' y no la lista: así trae `resuelta_como` (#597) si la base ya la tiene, y no falla si aún no.
      const r = await cliente.from('paradas').select('*, salidas(id, fecha, estado)').eq('accion', 'RECOGIDA').or(filtro)
        .order('id').range(desde, desde + PAGINA - 1)
      if (r.error) throw new Error(r.error.message)
      const lote = (r.data ?? []) as unknown as ParadaRecogida[]
      for (const p of lote) filas.set(p.id, p)
      if (lote.length < PAGINA) break
    }
  }
  return [...filas.values()]
}

const ddmm = (fecha: string) => `${fecha.slice(8, 10)}/${fecha.slice(5, 7)}`
const TEXTO_MOTIVO: Record<MotivoAplazamiento, string> = { CENTRO_CERRADO: 'centro cerrado', CLIENTE_SOLICITA: 'lo pidió el cliente', OTRO: '' }

function textoIntento(p: ParadaRecogida): string {
  const dia = p.aplazada_en ? hoyEnEspana(new Date(p.aplazada_en)) : p.salidas!.fecha
  const por = [TEXTO_MOTIVO[p.aplazada_motivo as MotivoAplazamiento], p.aplazada_notas?.trim()].filter(Boolean).join(' · ')
  return `Recogida aplazada el ${ddmm(dia)}${por ? `: ${por}` : ''}`
}

/** Lo que consta de la recogida de UN trabajo, con las paradas ya leídas. */
export function situacionRecogida(t: TrabajoRecogida, paradas: ParadaRecogida[], hoy = hoyEnEspana()): SituacionRecogida {
  const apertura = hoyEnEspana(new Date(t.abierto_en))
  const suyas = paradas.filter((p) => p.accion === 'RECOGIDA' && p.salidas && p.salidas.estado !== 'ANULADA' && !p.cancelada_en
    && (p.trabajo_id != null ? Number(p.trabajo_id) === t.id : !!t.plan_id && p.plan_id === t.plan_id && p.salidas.fecha >= apertura))
  const vivas = suyas.filter((p) => p.confirmacion !== 'APLAZADA' && !p.resuelta_como && p.salidas!.estado !== 'CERRADA')
    .map((p) => ({ salidaId: p.salidas!.id, fecha: p.salidas!.fecha, pasada: p.salidas!.fecha < hoy }))
    .sort((a, b) => a.fecha.localeCompare(b.fecha) || a.salidaId - b.salidaId)
  const cuando = (p: ParadaRecogida) => p.aplazada_en ? Date.parse(p.aplazada_en) : Date.parse(`${p.salidas!.fecha}T12:00:00Z`)
  const aplazada = suyas.filter((p) => p.confirmacion === 'APLAZADA').sort((a, b) => cuando(b) - cuando(a) || b.id - a.id)[0]
  return {
    // La próxima; si no hay, la última de las que ya pasaron y siguen sin cerrar.
    prevista: vivas.find((v) => !v.pasada) ?? vivas[vivas.length - 1] ?? null,
    intento: aplazada ? textoIntento(aplazada) : null,
  }
}

export type Opcion = { a: string; texto: string }
export type OpcionesEnCliente = {
  principal: Opcion | null; secundaria: Opcion | null
  /** Lo que hay que saber antes de pulsar. `aviso`: en ámbar. */
  notas: { texto: string; aviso: boolean }[]
}

export const SIN_LEER_SALIDAS = 'No se han podido leer las salidas: no se sabe si la recogida ya está prevista. Mira «Rutas» antes de programar otra.'
export const SIN_PLAN = 'Trabajo sin plan: las salidas solo recogen equipos con plan. Cuando lleguen al taller, regístralo aquí.'

/**
 * Qué se ofrece con equipos de un trabajo de taller todavía en el cliente. Preparar y ver salidas es de oficina y administración
 * (las mismas que entran en esas pantallas); a otro rol solo se le ofrece decir que han llegado.
 */
export function opcionesEnCliente(t: TrabajoRecogida, rol: string, lectura: LecturaRecogidas, hoy = hoyEnEspana()): OpcionesEnCliente {
  const llegado: Opcion = { a: `/trabajos/${t.id}/recogida`, texto: 'Han llegado al taller' }
  if (rol !== 'oficina' && rol !== 'administracion') return { principal: llegado, secundaria: null, notas: [] }
  const s = lectura.estado === 'ok' ? situacionRecogida(t, lectura.paradas, hoy) : null
  const intento = s?.intento ? [{ texto: s.intento, aviso: true }] : []
  if (s?.prevista) {
    const dia = ddmm(s.prevista.fecha)
    return {
      principal: { a: `/salidas/${s.prevista.salidaId}`, texto: `Ver la salida del ${dia}` }, secundaria: llegado,
      notas: [s.prevista.pasada ? { texto: `La salida del ${dia} sigue sin cerrar.`, aviso: true } : { texto: `Recogida prevista el ${dia}.`, aviso: false }, ...intento],
    }
  }
  if (!t.plan_id) return { principal: llegado, secundaria: null, notas: [{ texto: SIN_PLAN, aviso: false }, ...intento] }
  if (lectura.estado === 'leyendo') return { principal: null, secundaria: llegado, notas: [{ texto: 'Mirando si hay una recogida prevista…', aviso: false }] }
  if (lectura.estado === 'error') return { principal: llegado, secundaria: null, notas: [{ texto: SIN_LEER_SALIDAS, aviso: true }] }
  return { principal: { a: `/salidas/nueva?planes=${encodeURIComponent(t.plan_id)}`, texto: 'Programar recogida' }, secundaria: llegado, notas: intento }
}

/** Trabajos de los que hace falta mirar la recogida: abiertos, de taller y con equipos aún en el cliente. */
export const faltaRecoger = (t: DatosPaso) =>
  t.estado === 'ABIERTO' && t.se_puede_cerrar !== true && t.donde_se_hace === 'TALLER' && (t.equipos?.enCliente ?? 0) > 0

/** Las paradas de recogida de esos trabajos, leídas de una vez. Se releen si cambian los trabajos o `vez`. */
export function useRecogidas(cliente: SupabaseClient, trabajos: TrabajoRecogida[], vez: number): LecturaRecogidas {
  const clave = trabajos.length === 0 ? '' : `${vez}|${trabajos.map((t) => t.id).join(',')}`
  const [leido, setLeido] = useState<{ clave: string; lectura: LecturaRecogidas }>({ clave: '', lectura: { estado: 'ok', paradas: [] } })
  useEffect(() => {
    if (!clave) return
    let vivo = true
    leerParadasRecogida(cliente, trabajos)
      .then((paradas) => { if (vivo) setLeido({ clave, lectura: { estado: 'ok', paradas } }) })
      .catch(() => { if (vivo) setLeido({ clave, lectura: { estado: 'error' } }) })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, clave])
  return !clave ? { estado: 'ok', paradas: [] } : leido.clave === clave ? leido.lectura : { estado: 'leyendo' }
}
