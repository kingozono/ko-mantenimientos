// Ficha del plan: el siguiente paso de sus trabajos abiertos, con la MISMA lógica que la lista de Trabajos (lib/pasoTrabajo y
// lib/recogidaPrevista). [C-PC] Hasta el 23/12 la ficha ofrecía «Dar entrada en el taller…» en cualquier trabajo abierto, aunque nadie
// hubiera recogido los equipos. Solo lectura. Repositorio público: sin datos.
import { useEffect, useMemo, useState } from 'react'
import type { SupabaseClient } from '@supabase/supabase-js'
import type { EquipoTrabajo, Progreso } from './ficha'
import { siguientePaso, type DatosPaso } from './pasoTrabajo'
import { faltaRecoger, useRecogidas, type LecturaRecogidas } from './recogidaPrevista'
import { resumirEquipos } from './trabajoEquipos'

export type TrabajoDelPlan = DatosPaso & {
  plan_id: string; alcance_vigente: number | null; pendientes: number | null; completo?: boolean | null; fecha_ultimo_terminado?: string | null
}

/** Un trabajo del plan, con sus equipos resumidos, como lo pide `siguientePaso`. */
export function trabajoDelPlan(t: Progreso & { fecha_ultimo_terminado?: string | null }, equipos: EquipoTrabajo[]): TrabajoDelPlan {
  return {
    id: t.trabajo_id, tipo: t.tipo, estado: t.estado, plan_id: t.plan_id, donde_se_hace: t.donde_se_hace ?? 'TALLER',
    equipos: resumirEquipos(equipos.filter((e) => e.trabajo_id === t.trabajo_id && !e.anulado)),
    se_puede_cerrar: t.se_puede_cerrar, motivo_no_cerrable: t.motivo_no_cerrable,
    alcance_vigente: t.alcance_vigente, pendientes: t.pendientes, completo: t.completo, fecha_ultimo_terminado: t.fecha_ultimo_terminado,
  }
}

/** ¿Se enseña el paso? Como en la ficha del trabajo: con el dato del cierre o si los equipos aún no están en el taller. */
export function pasoDelPlan(t: TrabajoDelPlan, rol: string) {
  const paso = siguientePaso(t, rol)
  if (!paso) return null
  return t.se_puede_cerrar != null || paso.tipo === 'entrada' || paso.tipo === 'en_cliente' ? paso : null
}

/**
 * Las recogidas previstas de los trabajos con equipos aún en el cliente. La vista del progreso no trae la fecha de apertura y sin ella
 * no se sabe si una recogida del plan es de este trabajo: se lee aparte. Si no se puede leer, se dice (no se ofrece programar otra).
 */
export function useRecogidasDelPlan(cliente: SupabaseClient, trabajos: TrabajoDelPlan[], vez: number): { lectura: LecturaRecogidas; aperturas: Map<number, string> } {
  const ids = trabajos.filter(faltaRecoger).map((t) => t.id)
  const clave = ids.length ? `${vez}|${ids.join(',')}` : ''
  const [leido, setLeido] = useState<{ clave: string; aperturas: Map<number, string> | null }>({ clave: '', aperturas: new Map() })
  useEffect(() => {
    if (!clave) return
    let vivo = true
    void (async () => {
      const r = await cliente.from('trabajos').select('id, abierto_en').in('id', ids)
      const filas = (r.data ?? []) as { id: number; abierto_en: string | null }[]
      const m = new Map(filas.flatMap((f) => (f.abierto_en ? [[f.id, f.abierto_en] as const] : [])))
      if (vivo) setLeido({ clave, aperturas: r.error || ids.some((id) => !m.has(id)) ? null : m })
    })().catch(() => { if (vivo) setLeido({ clave, aperturas: null }) })
    return () => { vivo = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cliente, clave])
  const listas = leido.clave === clave ? leido.aperturas : undefined
  const preguntar = useMemo(() => (clave && listas ? trabajos.filter((t) => listas.has(t.id)).map((t) => ({ id: t.id, plan_id: t.plan_id, abierto_en: listas.get(t.id)! })) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [clave, listas])
  const lectura = useRecogidas(cliente, preguntar, vez)
  if (!clave) return { lectura, aperturas: new Map() }
  if (listas === undefined) return { lectura: { estado: 'leyendo' }, aperturas: new Map() }
  return listas === null ? { lectura: { estado: 'error' }, aperturas: new Map() } : { lectura, aperturas: listas }
}
