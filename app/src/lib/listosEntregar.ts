// Aviso «listo para entregar» (decisiones del administrador, 15/12 23:32) [C-PC]:
//  · salta cuando TODOS los equipos del trabajo están terminados y queda alguno por entregar (trabajo de taller abierto);
//  · lo ven oficina, administración y el técnico (este, solo los trabajos que la base le deja ver: los suyos o sin asignar);
//  · en la ficha del trabajo, un BORRADOR de correo para el cliente, SIN PRECIOS, para copiar. La app no envía correos.
// Solo lectura de lo que ya existe (v_trabajos_progreso y trabajos): sin base de datos nueva. Sin datos reales.
import { useEffect, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import { enTrozos } from './enTrozos'
import { codigoTrabajo } from './trabajoCodigo'
import type { EquiposDelTrabajo } from './trabajoEquipos'
import { terminadasEnCustodia } from './paneles'

export type ListoEntregar = { trabajo_id: number; plan_id: string | null; tipo: string; terminados: number; cliente: string | null; centro: string | null
  /** Equipos terminados que aún faltan por entregar (`pendientes_entrega`): puede ser menos que `terminados` si ya se entregó alguno. */
  porEntregar: number }

type Progreso = { trabajo_id: number; plan_id: string | null; tipo: string; estado: string; completo: boolean | null; terminados: number; pendientes_entrega: number }
type Trabajo = { id: number; donde_se_hace: string; planes?: { centros?: { nombre: string | null; clientes?: { nombre: string | null } | null } | null } | null }

/**
 * Trabajos de taller abiertos con todo lo previsto terminado (completo) y algo aún sin entregar. Lanza si la base no responde.
 * «completo» es el de v_trabajos_progreso: lo terminado cubre el alcance vigente (sin cantidad prevista no salta).
 */
export async function leerListosEntregar(cliente: SupabaseClient): Promise<ListoEntregar[]> {
  const p = await cliente.from('v_trabajos_progreso').select('trabajo_id, plan_id, tipo, estado, completo, terminados, pendientes_entrega')
    .eq('estado', 'ABIERTO').eq('completo', true)
  if (p.error) throw new Error(p.error.message)
  const filas = ((p.data ?? []) as Progreso[]).filter((f) => f.completo === true && Number(f.pendientes_entrega) > 0)
  if (filas.length === 0) return []
  const t = await enTrozos<Trabajo, number>(filas.map((f) => f.trabajo_id), (ids) => cliente.from('trabajos')
    .select('id, donde_se_hace, planes(centros(nombre, clientes(nombre)))').in('id', ids))
  const porId = new Map(t.map((x) => [Number(x.id), x]))
  // BD-16 (P1-1 del dictamen sobre #554): un trabajo del CENTRO cuenta si tiene equipos terminados que siguen en el taller.
  const delCentro = filas.filter((f) => porId.get(Number(f.trabajo_id))?.donde_se_hace === 'CENTRO').map((f) => Number(f.trabajo_id))
  const enTaller = new Set(delCentro.length ? ((await terminadasEnCustodia(cliente, delCentro)) ?? []).map((m) => m.trabajo_id) : [])
  return filas.filter((f) => porId.get(Number(f.trabajo_id))?.donde_se_hace === 'TALLER' || enTaller.has(Number(f.trabajo_id)))
    .map((f) => {
      const c = porId.get(Number(f.trabajo_id))?.planes?.centros
      return { trabajo_id: Number(f.trabajo_id), plan_id: f.plan_id, tipo: f.tipo, terminados: Number(f.terminados), porEntregar: Number(f.pendientes_entrega),
        cliente: c?.clientes?.nombre ?? null, centro: c?.nombre ?? null }
    })
    .sort((a, b) => a.trabajo_id - b.trabajo_id)
}

/**
 * La misma lectura para todos los sitios que enseñan lo listo para entregar (Ruta del día, Mis trabajos, Avisos, inicio):
 * `null` mientras lee, `'error'` si no se ha podido leer (se dice, no se pinta como vacío). `recarga` vuelve a leer al cambiar.
 */
export function useListosEntregar(cliente: SupabaseClient, recarga: unknown = 0): ListoEntregar[] | 'error' | null {
  const [listos, setListos] = useState<ListoEntregar[] | 'error' | null>(null)
  useEffect(() => {
    let vivo = true
    leerListosEntregar(cliente).then((l) => { if (vivo) setListos(l) }).catch(() => { if (vivo) setListos('error') })
    return () => { vivo = false }
  }, [cliente, recarga])
  return listos
}

/** En la ficha: ¿está listo para entregar? Taller, abierto, algo terminado y nada pendiente salvo entregar. */
export function esListoParaEntregar(e: EquiposDelTrabajo | undefined, t: { estado: string; donde_se_hace: string }): boolean {
  if (!e || t.estado !== 'ABIERTO') return false
  // BD-16: en un trabajo del centro, solo cuenta lo terminado que sigue en el taller (lo mantenido en el cliente no se entrega).
  const terminados = t.donde_se_hace === 'TALLER' ? e.terminados : t.donde_se_hace === 'CENTRO' ? (e.terminadosEnTaller ?? 0) : 0
  return terminados > 0 && e.enCliente === 0 && e.recogidos === 0 && e.enTaller === 0 && e.aMedias === 0
}

/**
 * Borrador de correo para el cliente: qué está listo y cómo coordinar la entrega. SIN PRECIOS ni importes: se copia y se
 * envía desde el correo de siempre.
 */
export function borradorCorreoListo(d: { trabajo_id: number; plan_id: string | null; cliente: string | null; centro: string | null; equipos: number }): { asunto: string; cuerpo: string } {
  const codigo = codigoTrabajo(d.trabajo_id)
  const equipos = d.equipos === 1 ? 'el equipo' : `los ${d.equipos} equipos`
  const donde = [d.centro ? `del centro ${d.centro}` : '', d.plan_id ? `(plan ${d.plan_id})` : ''].filter(Boolean).join(' ')
  return {
    asunto: `Equipos listos para entregar · ${codigo}`,
    cuerpo: [
      `Hola${d.cliente ? `, ${d.cliente}` : ''}:`,
      '',
      `Le informamos de que ya hemos terminado ${equipos}${donde ? ` ${donde}` : ''} (trabajo ${codigo}).`,
      d.equipos === 1 ? 'Está listo para entregar.' : 'Están listos para entregar.',
      '',
      'Díganos cómo prefieren la entrega: se lo llevamos en una próxima visita, pasan a recogerlo o se lo enviamos por mensajería.',
      '',
      'Un saludo,',
      'Servicio técnico',
    ].join('\n'),
  }
}
